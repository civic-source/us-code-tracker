#!/usr/bin/env python3
"""Verify current-law pages and receipt in an exact uncompressed Pages TAR."""

import argparse
import hashlib
from html.parser import HTMLParser
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat
import tarfile

CAPACITY = 1_000_000_000
PAGE_LIMIT = 8 * 1024 * 1024
MANIFEST_LIMIT = 32 * 1024 * 1024
RECEIPT_LIMIT = 32 * 1024
SITE = "https://civic-source.github.io/us-code-tracker"
SLUG = re.compile(r"title-[1-9][0-9]*[a-z]?/(?:[a-z0-9][a-z0-9._-]*/)*section-[a-z0-9][a-z0-9._-]*")
SHA = re.compile(r"[0-9a-f]{64}")
COMMIT = re.compile(r"[0-9a-f]{40}")
RELEASE = re.compile(r"pl-\d+-\d+(?:not\d+)*(?:(?:-|\.)\d+)?")
STATUS = {"active", "omitted", "repealed", "renumbered", "reserved", "transferred"}
BOUNDARY = {"p", "div", "section", "header", "footer", "li", "ul", "ol", "dd", "dt", "dl",
            "br", "hr", "tr", "td", "th", "table", "caption", "blockquote", "pre",
            "h1", "h2", "h3", "h4", "h5", "h6"}


def sha256(payload):
    return hashlib.sha256(payload).hexdigest()


def is_pattern(pattern, value):
    return isinstance(value, str) and pattern.fullmatch(value) is not None


def expectation(manifest):
    if not isinstance(manifest, dict) or manifest.get("schema") != "usct.reader-archive-coverage/v1":
        raise ValueError("unknown expected reader-coverage schema")
    if not (is_pattern(RELEASE, manifest.get("release")) and is_pattern(COMMIT, manifest.get("dataCommit"))
            and is_pattern(SHA, manifest.get("receiptSha256")) and isinstance(manifest.get("pages"), list)):
        raise ValueError("invalid reader-coverage header")
    rows = {}
    for row in manifest["pages"]:
        if (not isinstance(row, dict) or set(row) != {"slug", "edition", "status", "textSha256"}
                or not is_pattern(SLUG, row["slug"]) or row["slug"] in rows
                or not isinstance(row["edition"], str) or not row["edition"].startswith("PL ")
                or not isinstance(row["status"], str) or row["status"] not in STATUS
                or not is_pattern(SHA, row["textSha256"])):
            raise ValueError("invalid or duplicate reader-coverage row")
        rows[row["slug"]] = row
    if not rows:
        raise ValueError("expected coverage must contain current-law pages")
    return rows


VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param",
        "source", "track", "wbr"}
INERT = {"template", "script", "style", "noscript"}
NOTE_ID = re.compile(r"civic-fn-([A-Za-z][A-Za-z0-9_-]{0,95})")
NOTE_LABEL = re.compile(r"[0-9]{1,6}")
HIDDEN_STYLE = re.compile(r"(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse))\b", re.I)


def hidden(tag, attrs):
    return ("hidden" in attrs or "inert" in attrs or attrs.get("aria-hidden") == "true"
            or bool(HIDDEN_STYLE.search(attrs.get("style") or ""))
            or (tag == "details" and "open" not in attrs) or tag in INERT)


class StatuteHTML(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.release = []
        self.canonical = []
        self.identity = []
        self.stack = []
        self.owner_depth = None
        self.backlink = None
        self.note_returns = {}
        self.headings = 0
        self.text = []

    def handle_starttag(self, tag, attrs):
        attr = dict(attrs)
        if len(attr) != len(attrs):
            raise ValueError("duplicate HTML attribute")
        if not any(node in INERT for node, *_ in self.stack) and any(node == "head" for node, *_ in self.stack):
            if tag == "meta" and attr.get("name") == "accepted-release":
                self.release.append(attr.get("content"))
            if tag == "link" and "canonical" in (attr.get("rel") or "").split():
                self.canonical.append(attr.get("href"))
        blocked = hidden(tag, attr)
        if attr.get("id") == "current-statute-body":
            contexts = [(node, node_attrs) for node, node_attrs, _ in self.stack]
            reader = next((i for i, (node, values) in enumerate(contexts)
                           if node == "main" and values.get("id") == "main-content"), None)
            if (tag != "div" or self.identity or blocked or any(flag for _, _, flag in self.stack)
                    or reader is None or not any(node == "article" and "data-pagefind-body" in values
                                                for node, values in contexts[reader + 1:])):
                raise ValueError("statute owner is hidden, duplicated, or outside the main reader")
            self.identity.append((attr.get("data-statute-route"), attr.get("data-statute-edition"),
                                  attr.get("data-statute-status")))
            self.owner_depth = len(self.stack)
        if self.owner_depth is not None:
            if blocked or "data-current-source-fallback" in attr:
                raise ValueError("current statute body contains unavailable or non-reading content")
            if self.backlink is not None:
                raise ValueError("footnote backlink must contain plain text only")
            if tag == "h1":
                self.headings += 1
            if tag in BOUNDARY:
                self.text.append(" ")
            if tag == "a" and attr.get("role") == "doc-backlink":
                self.start_backlink(attr)
        if tag not in VOID:
            self.stack.append((tag, attr, blocked))

    def start_backlink(self, attrs):
        parent, parent_attrs, _ = self.stack[-1]
        match = NOTE_ID.fullmatch(parent_attrs.get("id") or "")
        if parent != "p" or parent_attrs.get("role") != "doc-footnote" or not match:
            raise ValueError("footnote backlink outside a source note paragraph")
        note = match[1]
        occurrence, marker = self.note_returns.get(note, (1, None))
        suffix = "" if occurrence == 1 else f"--occ-{occurrence}"
        if attrs.get("href") != f"#civic-fnref-{note}{suffix}":
            raise ValueError("footnote backlink has incorrect occurrence or note target")
        self.backlink = (note, occurrence, marker, attrs.get("aria-label"), [])

    def finish_backlink(self):
        note, occurrence, marker, label, parts = self.backlink
        text = "".join(parts)
        if occurrence == 1:
            marker = text
            if not NOTE_LABEL.fullmatch(marker) or label not in {
                f"Back to reference {marker}", f"Back to reference 1 of note {marker}",
            }:
                raise ValueError("footnote backlink has unexpected source marker")
            self.text.append(text)
        elif text != f"↩ {occurrence}" or label != f"Back to reference {occurrence} of note {marker}":
            raise ValueError("footnote backlink has unexpected visible text")
        self.note_returns[note] = (occurrence + 1, marker)
        self.backlink = None

    def handle_startendtag(self, tag, attrs):
        # HTML browsers ignore the slash on non-void elements. Reject the
        # ambiguous spelling rather than let the audited DOM diverge.
        if tag not in VOID:
            raise ValueError("unsupported self-closing non-void HTML element")
        self.handle_starttag(tag, attrs)

    def handle_endtag(self, tag):
        index = next((i for i in range(len(self.stack) - 1, -1, -1) if self.stack[i][0] == tag), None)
        if index is None:
            return
        if self.owner_depth is not None:
            if self.backlink is not None:
                if tag != "a":
                    raise ValueError("unterminated footnote backlink")
                self.finish_backlink()
            if tag in BOUNDARY:
                self.text.append(" ")
            if index <= self.owner_depth:
                if index != self.owner_depth:
                    raise ValueError("unterminated statute owner")
                self.owner_depth = None
        del self.stack[index:]

    def handle_data(self, data):
        if self.backlink is not None:
            self.backlink[-1].append(data)
        elif self.owner_depth is not None:
            self.text.append(data)


def check_page(data, row, release):
    slug = row["slug"]
    page = StatuteHTML()
    page.feed(data.decode("utf-8"))
    page.close()
    if page.release != [release]:
        raise ValueError(f"{slug}: incorrect accepted release marker")
    if page.canonical != [f"{SITE}/statute/{slug}/"]:
        raise ValueError(f"{slug}: canonical URL does not bind to the expected route")
    if page.owner_depth is not None or page.identity != [(slug, row["edition"], row["status"])] or page.headings != 1:
        raise ValueError(f"{slug}: statute identity, status, or primary heading does not match")
    normalized = " ".join("".join(page.text).split())
    if sha256(normalized.encode("utf-8")) != row["textSha256"]:
        raise ValueError(f"{slug}: visible statute text differs from the independent expectation")


def check_receipt(raw, expected):
    if sha256(raw) != expected["receiptSha256"]:
        raise ValueError("archived publication receipt bytes do not match the exact accepted receipt")
    receipt = json.loads(raw)
    if (not isinstance(receipt, dict) or receipt.get("acceptedDataTag") != expected["release"]
            or receipt.get("acceptedDataCommitSha") != expected["dataCommit"]
            or receipt.get("trackerSubmodulePinSha") != expected["dataCommit"]
            or receipt.get("validationPassed") is not True or receipt.get("requiredScopesComplete") is not True):
        raise ValueError("archived receipt does not agree with the accepted release identity")


def archive_path(name):
    path = name.removeprefix("./").rstrip("/")
    if path in {"", "."}:
        return ""
    if (name.startswith("/") or "\\" in path or any(part in {"", ".", ".."} for part in path.split("/"))
            or PurePosixPath(path).as_posix() != path or any(ord(c) < 32 for c in path)):
        raise ValueError(f"unsafe archive path: {name!r}")
    return path


class HashingStream:
    def __init__(self, stream):
        self.stream = stream
        self.digest = hashlib.sha256()
        self.count = 0

    def read(self, size):
        chunk = self.stream.read(size)
        self.digest.update(chunk)
        self.count += len(chunk)
        return chunk


class _MeterTarInfo(tarfile.TarInfo):
    @staticmethod
    def _meter_raw(buf):
        if len(buf) == tarfile.BLOCKSIZE and buf != tarfile.NUL * tarfile.BLOCKSIZE:
            if buf[257:265] != tarfile.GNU_MAGIC:
                raise ValueError("Pages metering requires GNU TAR header magic")
            raw_name = buf[:100].split(tarfile.NUL, 1)[0]
            root_alias = raw_name.removeprefix(b"./").rstrip(b"/") in (b"", b".")
            if raw_name.startswith(b"/") or (root_alias and raw_name not in (b".", b"./")):
                raise ValueError("absolute or invalid root path in Pages metering header")
    @staticmethod
    def _meter_info(info):
        # The pinned Pages producer is GNU tar, not PAX or GNU sparse.
        if info.type not in (tarfile.REGTYPE, tarfile.AREGTYPE, tarfile.DIRTYPE, tarfile.GNUTYPE_LONGNAME):
            raise ValueError("unsupported Pages metering TAR header")
        if info.type == tarfile.GNUTYPE_LONGNAME and not 0 < info.size <= 1024:
            raise ValueError("oversized GNU long path header")
        return info

    @classmethod
    def frombuf(cls, buf, encoding, errors):
        # Older CPython stream readers call this method directly.
        if not hasattr(tarfile.TarInfo, "_frombuf"):
            cls._meter_raw(buf)
            return cls._meter_info(super().frombuf(buf, encoding, errors))
        return super().frombuf(buf, encoding, errors)

    @classmethod
    def _frombuf(cls, buf, encoding, errors, **kwargs):
        # Updated CPython calls this directly, including for a GNU longname's target.
        cls._meter_raw(buf)
        return cls._meter_info(super()._frombuf(buf, encoding, errors, **kwargs))

    def _proc_gnulong(self, tar):
        if getattr(tar, "_meter_longname", False):
            raise ValueError("stacked GNU long path headers")
        tar._meter_longname = True
        try:
            member = super()._proc_gnulong(tar)
            if not member.name or member.name.startswith("/") or member.name.rstrip("/") == ".":
                raise ValueError("absolute or invalid root path in GNU longname")
            return member
        finally:
            tar._meter_longname = False


def inspect_archive(stream, expected, rows, *, meter=None, visit=None):
    seen = set()
    files = set()
    implied_directories = set()
    routes = set()
    receipt_verified = False
    # tarfile and the collision checks retain O(bounded archive roster) metadata.
    # The byte budget is for archive names, not an RSS claim (Python objects cost more).
    roster_bytes = 0
    tar_options = {"tarinfo": _MeterTarInfo} if meter is not None else {}
    with tarfile.open(fileobj=stream, mode="r|", **tar_options) as tar:
        for member in tar:
            path = archive_path(member.name)
            if meter is not None:
                if not path and member.name not in (".", "./"):
                    raise ValueError("noncanonical normalized root path in Pages TAR")
                if len(seen) >= 250_000 or len(member.name) > 1024 or path.count("/") > 16:
                    raise ValueError("Pages metering roster exceeds its bounds")
                if member.size < 0 or (member.isdir() and member.size != 0):
                    raise ValueError("invalid Pages metering member size")
                if member.isdir():
                    meter["directories"] += 1
                else:
                    meter["regularFiles"] += 1
                    meter["payloadBytes"] += member.size
                    if re.fullmatch(r"statute/.+/index[.]html", path):
                        meter["statuteFiles"] += 1
            if path in seen or not (member.isdir() or member.isreg()) or (not path and not member.isdir()):
                raise ValueError(f"duplicate or unsupported archive entry: {member.name!r}")
            parents = tuple(parent.as_posix() for parent in PurePosixPath(path).parents)
            if any(parent in files for parent in parents) or (member.isreg() and path in implied_directories):
                raise ValueError(f"archive path type conflict: {member.name!r}")
            if meter is not None:
                roster_bytes += len(os.fsencode(member.name))
                roster_bytes += sum(len(os.fsencode(p)) for p in parents if p not in implied_directories)
                if roster_bytes > 24 * 1024 * 1024:
                    raise ValueError("Pages metering name roster exceeds its byte budget")
            implied_directories.update(parents)
            if member.isreg():
                files.add(path)
            seen.add(path)
            if meter is not None:
                if len(implied_directories) > 250_000:
                    raise ValueError("Pages metering parent roster exceeds its bounds")
                if visit is not None:
                    visit(tar, member, path)
                continue
            is_route = path.startswith("statute/") and path.endswith(".html")
            if path != "publication-receipt.json" and not is_route:
                continue
            if not member.isreg() or member.size > (PAGE_LIMIT if is_route else RECEIPT_LIMIT):
                raise ValueError(f"unsupported receipt or page size/type: {path!r}")
            payload = tar.extractfile(member)
            if payload is None:
                raise ValueError(f"cannot read archive entry: {path!r}")
            with payload:
                data = payload.read()
            if not is_route:
                check_receipt(data, expected)
                receipt_verified = True
                continue
            slug = path.removeprefix("statute/").removesuffix("/index.html")
            if path != f"statute/{slug}/index.html" or slug not in rows or slug in routes:
                raise ValueError(f"unplanned or duplicate current-law page: {path!r}")
            check_page(data, rows[slug], expected["release"])
            routes.add(slug)
    if meter is None and (not receipt_verified or len(routes) != len(rows)):
        missing = sorted(rows.keys() - routes)
        raise ValueError(f"missing receipt or {len(missing)} planned pages: {missing[:5]}")
    return len(routes), tar.offset


def verify_trailer(source, offset, size):
    if size - offset < 1024 or size % 512:
        raise ValueError("incomplete TAR terminator")
    source.seek(offset)
    while chunk := source.read(1024 * 1024):
        if chunk.strip(b"\x00"):
            raise ValueError("unexpected content after the TAR terminator")


def _scan_held_archive(artifact, limit, inspector):
    fd = os.open(artifact, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW)
    with os.fdopen(fd, "rb") as source:
        before = os.fstat(source.fileno())
        if not stat.S_ISREG(before.st_mode) or not 0 < before.st_size <= limit:
            raise ValueError("uncompressed TAR exceeds the archive budget or is not a regular file")
        stream = HashingStream(source)
        result, trailer_offset = inspector(stream)
        while stream.read(1024 * 1024):
            pass
        verify_trailer(source, trailer_offset, before.st_size)
        after = os.fstat(source.fileno())
        if stream.count != before.st_size or before.st_mtime_ns != after.st_mtime_ns or before.st_ctime_ns != after.st_ctime_ns:
            raise ValueError("archive changed during verification")
    return stream, result


def measure_archive(artifact, *, archive_sha256=None):
    """Compute measurements only; no accepted manifest, correctness or publication decision."""
    if archive_sha256 is not None and not is_pattern(SHA, archive_sha256):
        raise ValueError("malformed expected archive digest")
    counts = dict(regularFiles=0, directories=0, payloadBytes=0, statuteFiles=0)
    stream, _ = _scan_held_archive(
        artifact, CAPACITY, lambda reader: inspect_archive(reader, None, None, meter=counts))
    digest = stream.digest.hexdigest()
    if archive_sha256 is not None and digest != archive_sha256:
        raise ValueError("archive bytes differ from the pinned archive digest")
    if not counts["regularFiles"]:
        raise ValueError("Pages metering requires a nonempty file roster")
    return {"scope": "complete-tar-measurements-only", "releaseEligible": False,
            "archiveBytes": stream.count, "archiveSha256": digest,
            "remainingArchiveBytes": CAPACITY - stream.count, **counts}


def verify_static_scope_archive(artifact, *, approved_roster_raw, approved_roster_sha256, snapshots):
    """Join check for separately source-checked snapshots; no source/publish qualification.

    Snapshot HTML bytes are opaque physical observations from earlier validators.
    The independent roster fixes destinations/scopes, not their output-byte hashes.
    This profile does not render, write/assemble files, index, or authorize anything.
    """
    if (type(approved_roster_raw) is not bytes or not 0 < len(approved_roster_raw) <= 16384
            or not is_pattern(SHA, approved_roster_sha256)
            or sha256(approved_roster_raw) != approved_roster_sha256):
        raise ValueError("unbound independently approved static scope roster")

    def distinct(pairs):
        obj = dict(pairs)
        if len(obj) != len(pairs):
            raise ValueError("duplicate static scope roster key")
        return obj

    approved = json.loads(approved_roster_raw, object_pairs_hook=distinct)
    if (type(approved) is not dict or set(approved) != {"schema", "edition", "scopes"}
            or approved["schema"] != "usct.private-static-scope-roster/v1"
            or not is_pattern(RELEASE, approved["edition"])):
        raise ValueError("invalid static scope roster profile")
    scopes = approved["scopes"]
    if (type(scopes) is not dict or not 2 <= len(scopes) <= 8
            or type(snapshots) is not dict or snapshots.keys() != scopes.keys()):
        raise ValueError("missing or extraneous static scope snapshot")

    files, parent_dirs = {}, {""}
    total = 0
    for name, paths in scopes.items():
        if (re.fullmatch(r"[a-z0-9][a-z0-9-]{0,31}", name) is None or type(paths) is not dict
                or not 1 <= len(paths) <= 32 or type(snapshots[name]) is not dict
                or snapshots[name].keys() != paths.keys()):
            raise ValueError("static scope snapshot path roster differs")
        for path, role in paths.items():
            is_statute = re.fullmatch(r"statute/title-[0-9]+/chapter-[0-9a-z]+/section-[0-9a-z.]+/index\.html", path)
            is_browse = re.fullmatch(r"browse/title-[0-9]+/chapter-[0-9a-z]+/index\.html", path)
            if (archive_path(path) != path or len(path) > 96
                    or not ((role == "statute" and is_statute) or (role == "browse" and is_browse))):
                raise ValueError("unapproved static scope destination role")
            if path in files:
                raise ValueError("duplicate static scope route")
            raw = snapshots[name][path]
            if type(raw) is not bytes or not 0 < len(raw) <= 24 * 1024:
                raise ValueError("static scope snapshot size invalid")
            total += len(raw)
            if len(files) >= 32 or total > 192 * 1024:
                raise ValueError("static scope snapshot exceeds private budget")
            files[path] = (len(raw), sha256(raw))
            parent_dirs.update("" if p.as_posix() == "." else p.as_posix() for p in PurePosixPath(path).parents)

    seen_files, seen_dirs = set(), set()
    counts = dict(regularFiles=0, directories=0, payloadBytes=0, statuteFiles=0)

    def visit(tar, member, path):
        if member.isdir():
            if path not in parent_dirs:
                raise ValueError("unapproved static scope archive directory")
            seen_dirs.add(path)
            return
        if path not in files or member.size != files[path][0]:
            raise ValueError("wrong static scope archive path or width")
        with tar.extractfile(member) as item:
            raw = item.read(24 * 1024 + 1)
        if (len(raw), sha256(raw)) != files[path]:
            raise ValueError("wrong static scope archive bytes")
        seen_files.add(path)

    stream, _ = _scan_held_archive(artifact, 256 * 1024,
        lambda reader: inspect_archive(reader, None, None, meter=counts, visit=visit))
    if seen_files != files.keys() or seen_dirs != parent_dirs:
        raise ValueError("incomplete static scope physical roster")
    return {"scope": "static-snapshot-readback-only", "edition": approved["edition"],
            "scopeCount": len(scopes), "releaseEligible": False, "nativeSearchChecked": False,
            "sourceFidelityReverified": False, "artifactDigestIndependentlyPinned": False,
            "archiveBytes": stream.count, "archiveSha256": stream.digest.hexdigest(), **counts}


def verify_archive(artifact, expected, limit=CAPACITY):
    rows = expectation(expected)
    stream, current_pages = _scan_held_archive(
        artifact, limit, lambda reader: inspect_archive(reader, expected, rows))
    return {"scope": "current-route-and-text-readback", "release": expected["release"],
            "dataCommit": expected["dataCommit"], "archiveSha256": stream.digest.hexdigest(),
            "archiveBytes": stream.count, "currentPages": current_pages}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("expected_coverage", type=Path)
    parser.add_argument("--expected-coverage-sha256", required=True, help="digest from reviewed release policy")
    args = parser.parse_args()
    try:
        with args.expected_coverage.open("rb") as file:
            raw = file.read(MANIFEST_LIMIT + 1)
        if len(raw) > MANIFEST_LIMIT or sha256(raw) != args.expected_coverage_sha256:
            raise ValueError("expected coverage bytes are oversized or do not match the reviewed digest")
        print(json.dumps(verify_archive(args.archive, json.loads(raw)), sort_keys=True))
    except (ValueError, OSError, tarfile.TarError) as error:
        parser.exit(1, f"Reader archive refused: {error}\n")


if __name__ == "__main__":
    main()
