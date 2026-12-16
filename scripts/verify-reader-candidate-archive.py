#!/usr/bin/env python3
"""Check a pinned, explicitly nonpublishing mixed-source fixture with the Pages TAR primitives."""
import argparse
from collections import Counter
from html.parser import HTMLParser
import importlib.util
import json
import os
from pathlib import Path
import re
import stat
import tarfile
from urllib.parse import urljoin, urlsplit

spec = importlib.util.spec_from_file_location("reader_archive_gate", Path(__file__).with_name("verify-reader-archive.py"))
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)

SCHEMA = "usct.reader-candidate-archive/v2"
SCOPE = "mixed-component-fixture-only"
ASSET_SCOPE = "mixed-component-direct-page-assets-only"
SITE_HOST = "civic-source.github.io"
BASE = "/us-code-tracker/"
ASSET = re.compile(r"(?:_astro|pagefind)/[A-Za-z0-9][A-Za-z0-9._-]*|favicon\.svg|feed\.xml")
FIXTURE_LIMIT = 2 * 1024 * 1024
PID = re.compile(r"id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")
EDITION = re.compile(r"Online@(\d{1,3}-\d{1,5})")
APPENDIX = re.compile(r"appendix/pl-[0-9]+-[0-9]+/title-(?:5a|11a|18a|28a|50a)/[a-z0-9-]+/rule-[a-z0-9.]+/index\.html")
HEADER = {"schema","scope","releaseEligible","wholeCorpusRenderReady","sourceBundleSha256",
          "sourceCensusSha256","edition","fixturePolicySha256","maxArchiveBytes","entries"}
ENTRY = {"kind","path","sha256"}
OWNER = ENTRY | {"status","publisherId","sourceMemberSha256","componentArchiveSha256"}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def strict_json(raw):
    def unique(pairs):
        fields = dict(pairs)
        require(len(fields) == len(pairs), "duplicate JSON field")
        return fields
    return json.loads(raw, object_pairs_hook=unique)


class DirectAssetParser(HTMLParser):
    """Inspect resource attributes, not inline CSS or transitive dependencies."""

    resource_rels = frozenset({
        "stylesheet", "icon", "apple-touch-icon", "manifest", "preload", "modulepreload", "alternate",
    })

    def __init__(self, route):
        super().__init__(convert_charrefs=True)
        self.page_url = f"https://{SITE_HOST}{BASE}{route.removesuffix('index.html')}"
        self.paths = set()

    def handle_starttag(self, tag, attrs):
        fields = dict(attrs)
        require(len(fields) == len(attrs), "duplicate HTML asset attributes")
        require(tag != "base" and fields.keys().isdisjoint({"srcset", "imagesrcset", "srcdoc"}),
                "unsupported HTML asset reference syntax")
        keys = ["src"] if "src" in fields else []
        if tag == "video" and "poster" in fields:
            keys.append("poster")
        if tag == "object" and "data" in fields:
            keys.append("data")
        if tag == "link" and self.resource_rels.intersection((fields.get("rel") or "").lower().split()):
            keys.append("href")
        if tag in {"image", "use", "feimage", "script"}:
            svg_keys = fields.keys() & {"href", "xlink:href"}
            require(len(svg_keys) + int("src" in fields) <= 1, "ambiguous SVG asset attributes")
            for key in svg_keys:
                href = fields.get(key)
                if href and href.startswith("#"):
                    continue
                self.add_url(href)
        for key in keys:
            self.add_url(fields.get(key))

    def add_url(self, raw):
        require(raw and not any(c in ("\\", "%") or ord(c) <= 32 or ord(c) == 127 for c in raw),
                "noncanonical HTML asset URL")
        target = urlsplit(urljoin(self.page_url, raw))
        if target.scheme in ("http", "https") and target.hostname != SITE_HOST:
            return
        require(target.scheme == "https" and target.netloc == SITE_HOST and target.path.startswith(BASE),
                "invalid local HTML asset origin or base")
        path = target.path.removeprefix(BASE)
        require(gate.archive_path(path) == path and gate.is_pattern(ASSET, path), "invalid local HTML asset path")
        self.paths.add(path)


def direct_assets(raw, route):
    parser = DirectAssetParser(route)
    parser.feed(raw.decode("utf-8"))
    parser.close()
    return parser.paths


def expectations(p):
    require(isinstance(p, dict) and set(p) == HEADER and p["schema"] == SCHEMA and p["scope"] in (SCOPE, ASSET_SCOPE) and
            p["wholeCorpusRenderReady"] is False and p["releaseEligible"] is False,
            "manifest is not explicitly candidate-only")
    require(gate.is_pattern(EDITION,p["edition"]) and type(p["maxArchiveBytes"]) is int and
            0 < p["maxArchiveBytes"] <= FIXTURE_LIMIT and
            all(gate.is_pattern(gate.SHA,p[k]) for k in ("sourceBundleSha256","sourceCensusSha256","fixturePolicySha256")) and
            isinstance(p["entries"],list) and 3 <= len(p["entries"]) <= 100, "invalid candidate coverage header")
    edition = "pl-" + EDITION.fullmatch(p["edition"])[1]
    rows = {}
    owners = set()
    for row in p["entries"]:
        require(isinstance(row,dict) and set(row) in (ENTRY,OWNER) and isinstance(row["path"],str)
                and gate.archive_path(row["path"]) == row["path"] and row["path"] not in rows
                and gate.is_pattern(gate.SHA,row["sha256"]), "invalid or duplicate candidate row")
        kind, path = row["kind"], row["path"]
        if kind == "fixture-evidence":
            require(set(row)==ENTRY and path=="fixture-readback.json","unexpected fixture evidence path")
        elif kind == "asset":
            require(p["scope"] == ASSET_SCOPE and set(row) == ENTRY and gate.is_pattern(ASSET, path),
                    "unapproved asset entry")
        else:
            require(set(row)==OWNER and gate.is_pattern(PID,row["publisherId"]) and row["publisherId"] not in owners
                    and all(gate.is_pattern(gate.SHA,row[k]) for k in ("sourceMemberSha256","componentArchiveSha256")),
                    "invalid and nonunique candidate owner")
            if kind == "statute":
                slug = path.removeprefix("statute/").removesuffix("/index.html")
                require(gate.is_pattern(gate.SLUG,slug) and path == f"statute/{slug}/index.html"
                        and isinstance(row["status"],str) and row["status"] in gate.STATUS,"wrong current-statute candidate")
            elif kind == "rule-disposition":
                require(gate.is_pattern(APPENDIX,path) and path.startswith(f"appendix/{edition}/")
                        and row["status"] in ("reserved","transferred","renumbered"),"wrong appendix candidate lane")
            else:
                raise ValueError("unknown typed candidate row")
            owners.add(row["publisherId"])
        rows[path]=row
    expected_kinds = {"statute", "rule-disposition", "fixture-evidence"}
    if p["scope"] == ASSET_SCOPE:
        expected_kinds.add("asset")
    require({row["kind"] for row in rows.values()} == expected_kinds, "candidate coverage missing a lane")
    return rows


def check_fixture_receipt(raw, rows, expected):
    data = strict_json(raw)
    want = [{"route":path,"lane":row["kind"],"edition":expected["edition"],
             "integrationKey":expected["fixturePolicySha256"],"sourceMemberSha256":row["sourceMemberSha256"],
             "publisherId":row["publisherId"],"status":row["status"],"pageSha256":row["sha256"],
             "componentArchiveSha256":row["componentArchiveSha256"]}
            for path,row in sorted(rows.items()) if row["kind"] not in ("fixture-evidence", "asset")]
    require(isinstance(data,dict) and data.get("releaseEligible") is False and data ==
            {"scope":"nonpublishing-two-route-composite","releaseEligible":False,"rows":want},
            "fixture receipt disagrees with independently pinned source and render components")


def verify_archive(path, expected):
    rows = expectations(expected)
    count = Counter()
    seen = set()
    asset_refs = set()
    check_assets = expected["scope"] == ASSET_SCOPE
    fd = os.open(path,os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW)
    with os.fdopen(fd,"rb") as source:
        before = os.fstat(source.fileno())
        require(stat.S_ISREG(before.st_mode) and 0 < before.st_size <= expected["maxArchiveBytes"],
                "uncompressed archive exceeds the candidate archive budget or is not regular")
        stream = gate.HashingStream(source)
        with tarfile.open(fileobj=stream,mode="r|") as tar:
            for member in tar:
                route = gate.archive_path(member.name)
                require(route in rows and route not in seen and member.isreg(),"unexpected candidate archive entry")
                seen.add(route)
                row=rows[route]
                limit=gate.RECEIPT_LIMIT if row["kind"]=="fixture-evidence" else gate.PAGE_LIMIT
                require(0 < member.size <= limit,"candidate archive record exceeds its lane budget")
                with tar.extractfile(member) as item:
                    raw = item.read()
                require(gate.sha256(raw)==row["sha256"],f"candidate entry bytes differ: {route}")
                if row["kind"]=="fixture-evidence":
                    check_fixture_receipt(raw, rows, expected)
                elif check_assets and row["kind"] in ("statute", "rule-disposition"):
                    asset_refs.update(direct_assets(raw, route))
                count[row["kind"]]+=1
            end=tar.offset
        require(seen==set(rows),"candidate archive omitted planned paths")
        if check_assets:
            require(asset_refs == {route for route, row in rows.items() if row["kind"] == "asset"},
                    "direct local page assets differ from archive roster")
        while stream.read(1024*1024):
            pass
        gate.verify_trailer(source,end,before.st_size)
        after=os.fstat(source.fileno())
        require(stream.count==before.st_size and before.st_ctime_ns==after.st_ctime_ns
                and before.st_mtime_ns==after.st_mtime_ns,"archive changed during verification")
    return {"scope":expected["scope"],"releaseEligible":False,"wholeCorpusRenderReady":False,
            "directPageAssetsChecked":check_assets,
            "archiveSha256":stream.digest.hexdigest(),"archiveBytes":stream.count,"lanes":dict(count)}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive",type=Path)
    parser.add_argument("expected_coverage",type=Path)
    parser.add_argument("--expected-coverage-sha256",required=True)
    args=parser.parse_args()
    try:
        with args.expected_coverage.open("rb") as file:
            raw=file.read(gate.MANIFEST_LIMIT+1)
        require(len(raw)<=gate.MANIFEST_LIMIT and gate.sha256(raw)==args.expected_coverage_sha256,
                "expected coverage bytes do not match the reviewed digest")
        print(json.dumps(verify_archive(args.archive,strict_json(raw)),sort_keys=True))
    except (ValueError, OSError, tarfile.TarError, UnicodeError) as exc:
        parser.exit(1,f"Candidate archive refused: {exc}\n")


if __name__=="__main__":
    main()
