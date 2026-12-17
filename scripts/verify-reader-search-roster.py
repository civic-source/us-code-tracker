#!/usr/bin/env python3
"""Offline search-roster readback for exactly one independently reviewed Pages TAR.

No index generation, publishing, browser/query claims, or release decision.
Use alongside (not instead of) verify-reader-archive.py on the same TAR digest.
"""
import argparse
import gzip
import io
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat
from urllib.parse import urlsplit
import zlib

import importlib.util
_spec = importlib.util.spec_from_file_location("reader_archive", Path(__file__).with_name("verify-reader-archive.py"))
gate = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(gate)

SCHEMA = "usct.reader-search-roster/v1"
BASE = "/us-code-tracker/"
PREFIX = "pagefind/"
FILE_CAP = 8 * 1024 * 1024
EXPANDED_FRAG_CAP = 2 * 1024 * 1024
EXPANDED_INDEX_CAP = 512 * 1024 * 1024
INDEX_CAP = 256 * 1024 * 1024
MEMBER_CAP = 500_000
ASSET_CAP = 200_000
MANIFEST_CAP = 32 * 1024 * 1024
FRAGMENT = re.compile(r"pagefind/fragment/en_[0-9a-f]+\.pf_fragment")
ASSET = re.compile(r"pagefind/[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)*")
MAGIC = b"pagefind_dcd"


def need(ok, message):
    if not ok:
        raise ValueError(message)


def strict(raw):
    def fields(seq):
        value = dict(seq)
        need(len(value) == len(seq), "duplicate JSON field")
        return value
    return json.loads(raw.decode("utf-8"), object_pairs_hook=fields)


def policy(raw, digest):
    need(0 < len(raw) <= MANIFEST_CAP and gate.is_pattern(gate.SHA, digest)
         and gate.sha256(raw) == digest, "untrusted search-roster policy")
    data = strict(raw)
    need(type(data) is dict and set(data) == {"schema", "archiveSha256", "assets", "urls"}
         and data["schema"] == SCHEMA and gate.is_pattern(gate.SHA, data["archiveSha256"]),
         "wrong search-roster policy shape")
    assets, urls = data["assets"], data["urls"]
    need(type(assets) is dict and 1 <= len(assets) <= ASSET_CAP and type(urls) is list
         and 1 <= len(urls) <= ASSET_CAP, "search-roster count budget")
    for name, sha in assets.items():
        need(len(name) <= 240 and ASSET.fullmatch(name) and gate.archive_path(name) == name
             and gate.is_pattern(gate.SHA, sha), "invalid search asset pin")
    for uri in urls:
        need(type(uri) is str and len(uri) <= 300 and uri.startswith(BASE)
             and uri.endswith("/") and gate.SLUG.fullmatch(uri[len(BASE+"statute/"):-1])
             and uri.startswith(BASE+"statute/") and not urlsplit(uri).query
             and not urlsplit(uri).fragment, "invalid independently admitted search URL")
    need(len(set(urls)) == len(urls), "duplicate independently admitted search URL")
    need(sum(bool(FRAGMENT.fullmatch(p)) for p in assets) == len(urls),
         "inconsistent independent fragment roster")
    return data


def read_exact(stream, size):
    data = stream.read(size)
    need(len(data) == size, "short physical TAR read")
    return data


def drain(stream, size, *, zero=False):
    for remaining in range(size, 0, -(1024 * 1024)):
        data = read_exact(stream, min(remaining, 1024 * 1024))
        if zero:
            need(not data.strip(b"\x00"), "unexpected content after the TAR terminator")


def physical_members(stream, length, *, canonical_regular=False):
    """Yield checked headers and require their payloads to be read on the same stream.

    This narrow GNU short-name / plain USTAR profile does not interpret extensions.
    Header, payload, padding and terminator bytes are each hashed as consumed.
    """
    count = 0
    previous = ""
    while stream.count + 512 <= length:
        offset = stream.count
        block = read_exact(stream, 512)
        if not any(block):
            need(length - offset >= 1024 and length % 512 == 0, "incomplete TAR terminator")
            if canonical_regular:
                need((offset + 1024 + 10239) // 10240 * 10240 == length,
                     "noncanonical composed TAR trailer length")
            drain(stream, length - stream.count, zero=True)
            return
        need(count < MEMBER_CAP, "physical TAR member ceiling")
        count += 1
        kind = block[156:157]
        need(kind in (b"0", b"5"), "unsupported physical TAR type or extension")
        magic = block[257:265]
        need(magic in (b"ustar\x0000", b"ustar  \x00"), "unsupported physical TAR format")
        need(re.fullmatch(rb"[0-7]{11}\x00", block[124:136]), "invalid physical TAR size encoding")
        checksum = block[148:156]
        need(re.fullmatch(rb"[0-7]{6}\x00 ", checksum)
             and int(checksum[:6], 8) == sum(block[:148]) + 256 + sum(block[156:]),
             "invalid physical TAR checksum")

        def field(raw):
            word, sep, pad = raw.partition(b"\x00")
            need(not sep or not any(pad), "unapproved physical TAR path padding")
            return word.decode("ascii")

        name = field(block[:100])
        need(bool(name) and not any(block[157:257]), "physical TAR path/link header")
        if magic == b"ustar\x0000":
            prefix = field(block[345:500])
            need(not any(block[500:512]), "unsupported physical USTAR trailer fields")
            if prefix:
                name = prefix + "/" + name
        else:
            need(not any(block[345:]), "unsupported extended GNU header fields")
        need(not name.startswith("/") and not name.endswith("//")
             and (kind == b"5" or not name.endswith("/")), "unsafe physical TAR path spelling")
        path = gate.archive_path(name)
        need(path or name in {".", "./"}, "unsafe physical TAR root spelling")
        size = int(block[124:135], 8)
        need(len(path) <= 255 and (path or kind == b"5") and (kind != b"5" or size == 0),
             "invalid physical TAR path/kind/size")
        if canonical_regular:
            import tarfile
            need(kind == b"0" and name == path and path > previous and size > 0,
                 "noncanonical composed regular path order or spelling")
            member = tarfile.TarInfo(path)
            member.size = size
            member.mode = 0o644
            need(block == member.tobuf(format=tarfile.USTAR_FORMAT),
                 "noncanonical composed member header")
            previous = path
        end = offset + 512 + size
        next_offset = (end + 511) // 512 * 512
        need(next_offset + 1024 <= length, "physical TAR member exceeds envelope")
        yield path, kind == b"5", size
        need(stream.count == end, "physical TAR payload accounting mismatch")
        need(not any(read_exact(stream, next_offset - end)), "nonzero physical TAR member padding")
    raise ValueError("incomplete physical TAR terminator")


def inspect(stream, expected, length):
    seen, regular, parents, found, urls = set(), set(), set(), set(), set()
    actual_entry = None
    consumed = expanded = 0
    for path, directory, size in physical_members(stream, length):
        need(path not in seen, "duplicate or unsupported archive path")
        ancestors = set(p.as_posix() for p in PurePosixPath(path).parents)
        need(not ancestors & regular and (directory or path not in parents), "archive path kind conflict")
        parents.update(ancestors)
        seen.add(path)
        if directory:
            need(size == 0 and path not in expected["assets"], "wrong archive directory kind")
            continue
        regular.add(path)
        if path != PREFIX.rstrip("/") and not path.startswith(PREFIX):
            drain(stream, size)
            continue
        need(path in expected["assets"], "unplanned or foreign Pagefind asset")
        cap = 64 * 1024 if path == PREFIX+"pagefind-entry.json" else FILE_CAP
        need(0 < size <= cap and consumed + size <= INDEX_CAP, "Pagefind byte budget")
        data = read_exact(stream, size)
        need(gate.sha256(data) == expected["assets"][path], "Pagefind member digest mismatch")
        consumed += size
        found.add(path)
        if path == PREFIX+"pagefind-entry.json":
            actual_entry = strict(data)
        elif FRAGMENT.fullmatch(path):
            try:
                with gzip.GzipFile(fileobj=io.BytesIO(data)) as f:
                    decoded = f.read(EXPANDED_FRAG_CAP + 1)
            except (EOFError, gzip.BadGzipFile, zlib.error):
                raise ValueError("invalid native fragment compression") from None
            need(len(decoded) <= EXPANDED_FRAG_CAP and decoded.startswith(MAGIC), "invalid native fragment envelope")
            expanded += len(decoded)
            need(expanded <= EXPANDED_INDEX_CAP, 'expanded native data budget')
            obj = strict(decoded[len(MAGIC):])
            uri = obj.get("url") if type(obj) is dict else None
            need(type(uri) is str and uri not in urls, "native fragment URL roster mismatch")
            urls.add(uri)
    need(found == expected["assets"].keys(), "missing Pagefind asset")
    need(urls == set(expected["urls"]), "native fragment URL roster mismatch")
    need({u.removeprefix(BASE)+"index.html" for u in urls} <= regular, "indexed reader HTML absent from physical TAR")
    need(type(actual_entry) is dict and actual_entry.get("version") == "1.5.2"
         and type(actual_entry.get("languages")) is dict and set(actual_entry["languages"]) == {"en"},
         "wrong reviewed Pagefind entry generation")
    en = actual_entry["languages"]["en"]
    need(type(en) is dict and type(en.get("page_count")) is int and en["page_count"] == len(urls) and en.get("wasm") == "en"
         and type(en.get("hash")) is str and re.fullmatch(r"en_[0-9a-f]+", en["hash"]),
         "wrong reviewed Pagefind entry generation")
    need({x for x in found if x.endswith(".pf_meta")} == {PREFIX+"pagefind."+en["hash"]+".pf_meta"}
         and {"pagefind/pagefind.js", "pagefind/wasm.en.pagefind"} <= found
         and any(re.fullmatch(r"pagefind/index/en_[0-9a-f]+\.pf_index", x) for x in found),
         "mixed or incomplete Pagefind entry generation")
    return len(urls), len(found), consumed


def verify(path, expected):
    fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW)
    with os.fdopen(fd, "rb") as g:
        before = os.fstat(g.fileno())
        need(stat.S_ISREG(before.st_mode) and 0 < before.st_size <= gate.CAPACITY, "physical Pages TAR budget")
        stream = gate.HashingStream(g)
        count, assets, size = inspect(stream, expected, before.st_size)
        need(not stream.read(1), "archive grew during search verification")
        after = os.fstat(g.fileno())
        need((before.st_dev, before.st_ino, before.st_size, before.st_mtime_ns, before.st_ctime_ns) ==
             (after.st_dev, after.st_ino, after.st_size, after.st_mtime_ns, after.st_ctime_ns)
             and stream.count == before.st_size, "archive changed during search verification")
        need(stream.digest.hexdigest() == expected["archiveSha256"], "wrong physical Pages TAR digest")
    return {"scope": SCHEMA, "releaseEligible": False, "archiveSha256": stream.digest.hexdigest(),
            "archiveBytes": stream.count, "searchUrls": count, "nativeAssets": assets, "nativeBytes": size}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("archive", type=Path)
    p.add_argument("policy", type=Path)
    p.add_argument("--policy-sha256", required=True)
    args = p.parse_args()
    try:
        fd = os.open(args.policy, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd, "rb") as f:
            need(stat.S_ISREG(os.fstat(f.fileno()).st_mode), "not a regular policy file")
            expected = policy(f.read(MANIFEST_CAP + 1), args.policy_sha256)
        print(json.dumps(verify(args.archive, expected), sort_keys=True))
    except (ValueError, OSError, EOFError, RecursionError) as exc:
        p.exit(1, f"Search roster refused: {exc}\n")


if __name__ == "__main__":
    main()
