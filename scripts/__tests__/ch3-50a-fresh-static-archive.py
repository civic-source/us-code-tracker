#!/usr/bin/env python3
"""Test-only plain USTAR round trip of the nine independently checked fresh pages."""
from copy import deepcopy
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import runpy
import sys
import tarfile

SCRIPTS = Path(__file__).resolve().parents[1]
CAP = 128 * 1024
EDITION = "Online@119-154"
CAPSULE_PIN = "eb9df94df7da8e25bc1894b1e204ea5207fb6e915b73c66953f9bdc917560ee8"
NOTICE = "appendix/pl-119-154/title-50a/index.html"
BROWSE = "browse/title-9/chapter-3/index.html"
STATUTES = tuple(f"statute/title-9/chapter-3/section-{n}/index.html" for n in range(301, 308))


def need(ok, message):
    if not ok:
        raise ValueError(message)


def read_json(stream, cap):
    raw = stream.read(cap + 1)
    need(len(raw) <= cap, "fresh HTML archive input cap")
    return json.loads(raw)


def digest(raw):
    return sha256(raw).hexdigest()


def write_tar(path, pages):
    with path.open("x+b") as out:
        with tarfile.open(fileobj=out, mode="w", format=tarfile.USTAR_FORMAT) as tar:
            for name, raw in sorted(pages.items()):
                member = tarfile.TarInfo(name)
                member.mode = 0o644
                member.size = len(raw)
                tar.addfile(member, BytesIO(raw))
        out.seek(0)
        raw_archive = out.read(CAP + 1)
    need(len(raw_archive) <= CAP, "fresh HTML archive cap")
    return raw_archive


def refused(check, message):
    try:
        check()
    except ValueError as error:
        if str(error) == message:
            return
        raise
    raise ValueError(f"fresh HTML archive accepted invalid test input: {message}")


def main():
    # This directory belongs to the existing exclusively allocated static-test root,
    # not the output tree and never the accepted archive or upload location.
    scratch = Path(sys.argv[1])
    witness = SCRIPTS / "__tests__/fixtures/genuine-olrc/title9-ch3-paired-public-test-only.json"
    with witness.open("rb") as stream:
        capsule_raw = read_json(stream, 80 * 1024)["capsule"].encode("utf-8")
    need(digest(capsule_raw) == CAPSULE_PIN, "fixed public source capsule differs")
    bodies = json.loads(capsule_raw)["bodies"]
    need({r + "index.html" for r in bodies} == set(STATUTES), "fixed public source roster differs")
    request = read_json(sys.stdin.buffer, CAP)
    checked = request["checkedReadback"]
    pages = {path: html.encode("utf-8") for path, html in request["pages"].items()}
    need(set(pages) == set(checked) == {*STATUTES, BROWSE, NOTICE}, "fresh HTML receipt roster differs")
    need(all(0 < len(raw) <= 16 * 1024 for raw in pages.values())
         and sum(map(len, pages.values())) <= 96 * 1024, "fresh HTML byte cap")
    need({path: {"bytes": len(raw), "sha256": digest(raw)} for path, raw in pages.items()} == checked,
         "fresh HTML does not match semantic checker receipts")
    routes = {path: {"role": "statute",
                     "bindings": [[bodies[path.removesuffix("index.html")]["selected"]["owner"], None]],
                     "file": checked[path]} for path in STATUTES}
    for path, role in ((BROWSE, "browse"), (NOTICE, "notice")):
        routes[path] = {"role": role, "bindings": [], "file": checked[path]}
    reader = runpy.run_path(str(SCRIPTS / "verify-reader-search-roster.py"))
    ingress = runpy.run_path(str(SCRIPTS / "preflight-reader-partitions.py"))
    archive = scratch / "fresh-reader-fixture.tar"
    archive_raw = write_tar(archive, pages)
    # The plain profile checks paths/payload/digest; the same maintained header
    # parser's stricter mode adds exact sorted regular headers and record trailer.
    stream = reader["gate"].HashingStream(BytesIO(archive_raw))
    canonical_paths = []
    for path, directory, size in reader["physical_members"](stream, len(archive_raw), canonical_regular=True):
        need(not directory, "unexpected fresh HTML archive directory")
        canonical_paths.append(path)
        reader["read_exact"](stream, size)
    need(canonical_paths == sorted(routes) and not stream.read(1), "wrong canonical fresh archive roster")
    # A test-owned physical seal, not independently issued archive/source authority.
    recipe = digest(b"public-ch3-50a-fresh-static-plain-archive-test/v1")
    part = {"routes": routes, "assets": {}}
    plan = {"schema": ingress["TYPED_SCHEMA"], "edition": EDITION, "recipe": recipe, "cap": CAP,
            "archiveSha256": stream.digest.hexdigest(), "partitions": {"chapter-notice-fixture": part}}
    claims = [{"id": "chapter-notice-fixture", "edition": EDITION, "recipe": recipe, **deepcopy(part)}]
    verify = ingress["physical_ingress"]
    result = verify(plan, claims, archive)
    need(result["fileCount"] == 9 and result["ownerCount"] == 7
         and result["fileBytesVerified"] is True and result["releaseEligible"] is False,
         "wrong plain physical ingress scope")

    bad_roles = deepcopy(claims)
    bad_routes = bad_roles[0]["routes"]
    bad_routes[BROWSE]["role"], bad_routes[NOTICE]["role"] = "notice", "browse"
    refused(lambda: verify(plan, bad_roles, archive), "wrong literal destination role")
    # Same closed count and paths, with two checked payloads exchanged. No re-pin.
    swapped = dict(pages)
    a, b = STATUTES[:2]
    swapped[a], swapped[b] = swapped[b], swapped[a]
    bad_archive = scratch / "fresh-reader-fixture-swapped.tar"
    write_tar(bad_archive, swapped)
    refused(lambda: verify(plan, claims, bad_archive),
            "wrong physical member path or size" if len(pages[a]) != len(pages[b]) else "wrong physical member digest")
    print(json.dumps(result, sort_keys=True))


if __name__ == "__main__":
    main()
