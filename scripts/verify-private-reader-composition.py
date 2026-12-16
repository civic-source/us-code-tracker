#!/usr/bin/env python3
"""Verify bounded composition against separately trusted caller policy and digest.

No issuer authentication, source-text reconciliation, browser CSS visibility,
live search, or release admission. Native fragments bind archived URLs only.
"""
import argparse
from collections import Counter
import gzip
import importlib.util
from html.parser import HTMLParser
import io
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat
import tarfile

spec = importlib.util.spec_from_file_location("reader_archive", Path(__file__).with_name("verify-reader-archive.py"))
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)
CAP = 4 * 1024 * 1024
ROW_CAP = 200
SCHEMA = "usct.private-reader-composition/v1"
ROLES = {"reader", "reader-variant", "chooser", "browse", "regular-notice", "appendix-notice", "asset", "index"}
SEARCHABLE = {"reader", "reader-variant"}
GROUPS = {"regular-notice", "appendix-notice"}
PID = re.compile(r"id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")
EDITION = re.compile(r"PL [0-9]+-[0-9]+")
FRAGMENT = re.compile(r"pagefind/fragment/[a-z0-9-]+_[0-9a-f]+\.pf_fragment")
PATH = re.compile(r"[A-Za-z0-9._/-]+")


def need(condition, message):
    if not condition:
        raise ValueError(message)


def strict_json(raw):
    def fields(pairs):
        result = dict(pairs)
        need(len(result) == len(pairs), "duplicate JSON field")
        return result
    return json.loads(raw, object_pairs_hook=fields)


def read_regular(path, limit):
    fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW)
    with os.fdopen(fd, "rb") as source:
        before = os.fstat(source.fileno())
        need(stat.S_ISREG(before.st_mode) and 0 < before.st_size <= limit, "input not a bounded regular file")
        data = source.read(limit + 1)
        after = os.fstat(source.fileno())
        need(len(data) == before.st_size and (before.st_mtime_ns, before.st_ctime_ns) ==
             (after.st_mtime_ns, after.st_ctime_ns), "input changed while reading")
        return data


def portable_path(path):
    return (gate.is_pattern(PATH, path) and gate.archive_path(path) == path and
            all(x not in {".", "..", "publication-receipt.json"} for x in path.split("/")))


def coverage(expected):
    need(isinstance(expected, dict) and set(expected) == {"schema", "releaseEligible", "edition", "members"}
         and expected["schema"] == SCHEMA and expected["releaseEligible"] is False
         and gate.is_pattern(EDITION, expected["edition"]), "invalid private composition header")
    members, seen = expected["members"], set()
    need(isinstance(members, dict) and 1 <= len(members) <= ROW_CAP, "invalid member roster")
    for path, row in members.items():
        need(portable_path(path) and isinstance(row, dict) and set(row) == {"role", "sha256", "owners"}
             and isinstance(row["role"], str) and row["role"] in ROLES and gate.is_pattern(gate.SHA, row["sha256"])
             and isinstance(row["owners"], list), "invalid typed member")
        role, owners = row["role"], row["owners"]
        html = path.endswith("/index.html")
        need((role not in {"asset", "index"}) == html and (role == "index") == path.startswith("pagefind/"),
             "path and lane disagree")
        need((len(owners) == 1 if role in SEARCHABLE else
              1 <= len(owners) <= 32 if role in GROUPS else len(owners) == 0), "wrong owner cardinality")
        for owner in owners:
            need(isinstance(owner, dict) and set(owner) == {"id", "status", "fragment", "sourceSha256"}
                 and gate.is_pattern(PID, owner["id"]) and owner["id"] not in seen
                 and isinstance(owner["status"], str) and owner["status"] in gate.STATUS
                 and isinstance(owner["fragment"], str)
                 and (gate.is_pattern(gate.SHA, owner["sourceSha256"]) if role != "reader-variant"
                      else owner["sourceSha256"] is None), "invalid independent owner identity")
            fragment = ("notice-" + owner["id"] if role == "regular-notice" else owner["id"]
                        if role == "appendix-notice" else "current-statute-body")
            need(owner["fragment"] == fragment and (role not in GROUPS or owner["status"] != "active"),
                 "invalid owner role or fragment")
            seen.add(owner["id"])
    return members


def read_ustar(raw, names):
    """Canonical files-only USTAR: stdlib's header encoder is the exact header oracle."""
    found = {}
    offset = 0
    with tarfile.open(fileobj=io.BytesIO(raw), mode="r:") as tar:
        for member in tar:
            name = member.name
            need(portable_path(name) and name in names and name not in found and member.offset == offset,
                 "unexpected physical path or extension header")
            need(member.type == tarfile.REGTYPE and not member.pax_headers and member.size > 0,
                 "unsupported physical member")
            model = tarfile.TarInfo(name)
            model.size, model.mode = member.size, 0o644
            need(raw[offset:offset + 512] == model.tobuf(format=tarfile.USTAR_FORMAT), "noncanonical USTAR header")
            start, end = offset + 512, offset + 512 + member.size
            offset = (end + 511) // 512 * 512
            need(offset <= len(raw) and not any(raw[end:offset]), "nonzero TAR member padding")
            found[name] = raw[start:end]
    need(list(found) == sorted(names), "missing or unsorted physical member")
    gate.verify_trailer(io.BytesIO(raw), offset, len(raw))
    need(len(raw) == (offset + 1024 + 10239) // 10240 * 10240, "noncanonical TAR terminal padding")
    return found


class Roles(HTMLParser):
    def __init__(self, lane, edition):
        super().__init__(convert_charrefs=True)
        self.lane, self.edition, self.stack, self.owner_nodes = lane, edition, [], []
        self.markers, self.fragments, self.notices, self.root_pin = [], Counter(), [], None
        self.root_frame, self.mains, self.bodies = None, 0, []

    def handle_startendtag(self, tag, attrs):
        need(tag in gate.VOID, "self-closed nonvoid HTML")
        self.handle_starttag(tag, attrs)

    def handle_starttag(self, tag, kv):
        attrs = dict(kv)
        need(len(attrs) == len(kv), "duplicate HTML attribute")
        hidden = gate.hidden(tag, attrs) or "style" in attrs or "aria-hidden" in attrs
        hidden = hidden or bool(self.stack and self.stack[-1][1])
        parent = self.stack[-1] if self.stack else None
        frame = (tag, hidden, attrs)
        if tag not in gate.VOID:
            self.stack.append(frame)
        if tag == "main":
            self.mains += 1
        if self.lane in SEARCHABLE and attrs.get("id") == "current-statute-body":
            need(tag == "div" and not hidden and parent and parent[0] == "article"
                 and len(self.stack) >= 3 and self.stack[-3][0] == "main"
                 and "data-pagefind-body" in parent[2]
                 and not any("data-pagefind-ignore" in row[2] for row in self.stack),
                 "invalid visible statutory body boundary")
            self.bodies.append((attrs, parent[2]))
        if "id" in attrs:
            self.fragments[attrs["id"]] += 1
        if "data-pagefind-body" in attrs:
            self.markers.append((tag, hidden))
            if self.lane in SEARCHABLE:
                need(tag == "article" and parent and parent[0] == "main" and not hidden
                     and attrs["data-pagefind-body"] in ("", None)
                     and not any("data-pagefind-ignore" in row[2] for row in self.stack), "native search lane mismatch")
        need(not (tag == "meta" and attrs.get("name") == "accepted-release"), "unexpected accepted metadata")
        pid = attrs.get("data-publisher-id")
        if self.lane == "appendix-notice" and tag == "main" and pid is not None:
            need(self.root_frame is None and not hidden and parent and parent[0] == "body"
                 and len(self.stack) == 3 and self.stack[0][0] == "html"
                 and pid == "id99cb630b-f24e-11f1-841c-9e54cabf3cf6"
                 and attrs.get("data-member-sha256") == "fcc5809f248e3b1cea51546bf65c2d961b2c5bf4ca567a76012f64aa38e6eda1"
                 and attrs.get("data-source-member") == "usc18a.xml" and attrs.get("data-pagefind-ignore") == "all"
                 and attrs.get("data-edition") == self.edition.lower().replace(" ", "-"), "wrong appendix document role")
            self.root_frame = frame
            self.root_pin = attrs.get("data-member-sha256")
            return
        if self.lane == "appendix-notice" and tag == "li" and "data-publisher-status" in attrs:
            need(len(self.stack) == 6 and self.stack[2] is self.root_frame
                 and [node[0] for node in self.stack[3:]] == ["section", "ul", "li"], "wrong appendix list ancestry")
            pid = attrs.get("id")
            fields = pid, attrs.get("data-publisher-status"), pid, self.root_pin
        elif pid is not None:
            if self.lane == "regular-notice":
                need(tag == "section" and attrs.get("data-role") == "grouped-notice"
                     and attrs.get("data-edition") == self.edition, "wrong regular notice role")
                fields = pid, attrs.get("data-status"), attrs.get("id"), attrs.get("data-source-member-sha256")
            else:
                variant = self.lane == "reader-variant"
                need(self.lane in SEARCHABLE and tag == ("div" if variant else "article")
                     and attrs.get("data-statute-release" if not variant else "data-statute-edition") == self.edition,
                     "wrong statutory owner role")
                fields = pid, attrs.get("data-statute-status"), "current-statute-body", attrs.get("data-source-sha256")
        else:
            return
        need(not hidden, "hidden typed owner")
        self.owner_nodes.append(fields)

    def handle_endtag(self, tag):
        need(bool(self.stack) and self.stack[-1][0] == tag, "unexpected HTML end tag")
        self.stack.pop()

    def compare(self, expected):
        need(not self.stack, "unterminated HTML")
        if self.lane in SEARCHABLE:
            need(self.mains == len(self.bodies) == 1 and len(expected) == 1, "invalid visible statutory body boundary")
            body, article = self.bodies[0]
            owner, other = (body, article) if self.lane == "reader-variant" else (article, body)
            need(owner.get("data-publisher-id") == expected[0]["id"] and "data-publisher-id" not in other,
                 "wrong body owner binding")
        if self.lane == "appendix-notice":
            need(self.mains == 1 and self.root_frame is not None, "wrong appendix document role")
        want = [(x["id"], x["status"], x["fragment"], x["sourceSha256"]) for x in expected]
        need(Counter(self.owner_nodes) == Counter(want), "same-count owner/role mismatch")
        need(all(self.fragments[x["fragment"]] == 1 for x in expected), "missing or duplicate owner fragment")
        need(self.markers == ([("article", False)] if self.lane in SEARCHABLE else []), "native search lane mismatch")


def native_url(data):
    with gzip.GzipFile(fileobj=io.BytesIO(data)) as stream:
        raw = stream.read(CAP + 1)
    magic = b"pagefind_dcd"
    need(len(raw) <= CAP and raw.startswith(magic), "invalid native Pagefind fragment")
    obj = strict_json(raw[len(magic):])
    need(isinstance(obj, dict) and isinstance(obj.get("url"), str), "invalid native fragment URL")
    return obj["url"]


def verify(raw, expected):
    need(0 < len(raw) <= CAP, "private archive byte budget")
    rows = coverage(expected)
    files = read_ustar(raw, rows)
    urls = []
    for path, payload in files.items():
        row = rows[path]
        if path.endswith("/index.html"):
            parser = Roles(row["role"], expected["edition"])
            parser.feed(payload.decode("utf-8")); parser.close(); parser.compare(row["owners"])
        if FRAGMENT.fullmatch(path):
            urls.append(native_url(payload))
    required = ["/" + p.removesuffix("index.html") for p, r in rows.items() if r["role"] in SEARCHABLE]
    need(bool(required) and Counter(urls) == Counter(required), "native fragment URL roster mismatch")
    for path, payload in files.items():
        need(gate.sha256(payload) == rows[path]["sha256"], "pinned member bytes mismatch: " + path)
    return {"scope": SCHEMA, "releaseEligible": False, "archiveSha256": gate.sha256(raw),
            "archiveBytes": len(raw), "members": len(files), "nativeUrls": len(urls)}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("archive", type=Path)
    p.add_argument("expected", type=Path)
    p.add_argument("--expected-sha256", required=True)
    a = p.parse_args()
    try:
        witness = read_regular(a.expected, CAP)
        need(gate.sha256(witness) == a.expected_sha256, "independent expectation SHA mismatch")
        print(json.dumps(verify(read_regular(a.archive, CAP), strict_json(witness)), sort_keys=True))
    except (OSError, ValueError, tarfile.TarError, EOFError, UnicodeError) as exc:
        p.exit(1, f"Private composition refused: {exc}\n")


if __name__ == "__main__":
    main()
