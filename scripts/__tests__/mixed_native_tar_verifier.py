"""Test-only final TAR receipt check; no source, rendering, indexing or release."""
import hashlib
import json
import re
import runpy
from pathlib import Path, PurePosixPath

EDITION = "pl-119-162not155"
BASE = "/us-code-tracker/"
SHA = re.compile(r"[0-9a-f]{64}")
OWNERS = [f"statute/title-9/chapter-2/section-{n}/" for n in range(201, 209)]
HTML = {s + "index.html" for s in OWNERS} | {
    "browse/title-9/chapter-2/index.html", "statute/title-42/chapter-21/section-1983/index.html",
}

CH2_SCHEMA = "usct.private-current-ch2-mixed-tar-receipt/v1"
APPENDIX_PAIR_SCHEMA = "usct.private-current-ch2-appendix-mixed-tar-receipt/v1"
APPENDIX_PAIR = {
    "appendix/pl-119-162not155/title-18a/criminal-procedure/rule-2/index.html": {
        "bytes": 2328, "sha256": "7f8237da51d8aafa523195cfb161b6035fbc54ca53e26d43c751d61c45e081f5",
    },
    "appendix/pl-119-162not155/title-18a/criminal-procedure/rule-8/index.html": {
        "bytes": 2846, "sha256": "5417e28c2fd97b110a85506d8e8ca93bc1db5d895fe8662107d5d7dc99a1d95a",
    },
}
APPENDIX_PAIR_HTML = (HTML - {"statute/title-42/chapter-21/section-1983/index.html"}) | APPENDIX_PAIR.keys()
HELD = "statute/title-42/chapter-21/section-1985/index.html"
ORACLE = "8fb6960db1e1469323daabe93915d308c4a67389255413b025dea58e00b461a8"
HTML_CAP = 96 * 1024
ASSET_CAP = 2 * 1024 * 1024
TAR_CAP = 5 * 1024 * 1024 // 2
ASSET = re.compile(
    r"(?:pagefind-entry\.json|pagefind\.js|wasm\.(?:en|unknown)\.pagefind"
    r"|pagefind\.en_[0-9a-f]{1,32}\.pf_meta|fragment/en_[0-9a-f]{1,32}\.pf_fragment"
    r"|index/en_[0-9a-f]{1,32}\.pf_index|pagefind-(?:highlight\.js|worker\.js"
    r"|(?:ui|modular-ui|component-ui)\.(?:js|css)))"
)


def need(ok, reason):
    if not ok:
        raise ValueError(reason)


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def is_pin(value):
    return type(value) is str and SHA.fullmatch(value) is not None


def no_duplicates(pairs):
    out = dict(pairs)
    need(len(out) == len(pairs), "duplicate mixed TAR receipt key")
    return out


def manifest(raw, expected_sha):
    need(type(raw) is bytes and 0 < len(raw) <= 16 * 1024 and is_pin(expected_sha)
         and sha(raw) == expected_sha, "unbound mixed TAR receipt")
    current = json.loads(raw, object_pairs_hook=no_duplicates)
    need(type(current) is dict and set(current) == {
        "schema", "edition", "candidateOnly", "releaseEligible", "oracleSha256",
        "html", "assets", "nativeUrls", "nativeResultSha256", "physicalReceiptSha256",
    } and current["schema"] in (CH2_SCHEMA, APPENDIX_PAIR_SCHEMA)
        and current["edition"] == EDITION and current["oracleSha256"] == ORACLE
        and current["candidateOnly"] is True and current["releaseEligible"] is False
        and is_pin(current["nativeResultSha256"]) and is_pin(current["physicalReceiptSha256"])
        and current["nativeUrls"] == [BASE + s for s in OWNERS], "wrong mixed TAR receipt scope")
    appendix_pair = current["schema"] == APPENDIX_PAIR_SCHEMA
    pages, assets = current["html"], current["assets"]
    need(type(pages) is dict and pages.keys() == (APPENDIX_PAIR_HTML if appendix_pair else HTML)
         and type(assets) is dict and 4 <= len(assets) <= 64, "wrong mixed TAR leaf roster")
    need(all(ASSET.fullmatch(k) for k in assets), "unexpected Pagefind asset path")
    need({"pagefind-entry.json", "pagefind.js", "wasm.en.pagefind", "wasm.unknown.pagefind"} <= assets.keys()
         and sum(k.endswith(".pf_meta") for k in assets) == 1
         and sum(k.startswith("fragment/") for k in assets) == 8
         and any(k.startswith("index/") for k in assets), "incomplete native asset roster")
    for roster, per, total in ((pages, 16 * 1024, HTML_CAP), (assets, 256 * 1024, ASSET_CAP)):
        need(all(type(row) is dict and set(row) == {"bytes", "sha256"}
                 and type(row["bytes"]) is int and 0 < row["bytes"] <= per and is_pin(row["sha256"])
                 for row in roster.values()), "invalid mixed TAR leaf pin")
        need(sum(row["bytes"] for row in roster.values()) <= total, "mixed TAR payload cap")
    if appendix_pair:
        need({leaf: pages[leaf] for leaf in APPENDIX_PAIR} == APPENDIX_PAIR,
             "wrong exact current appendix pages")
    else:
        need(pages["statute/title-42/chapter-21/section-1983/index.html"] == {
            "bytes":4931, "sha256":"ab7d58562d0af977037e7ff88fe4b720044d3f012e950ca45a140669dbb3403a",
        }, "wrong noindex Title 42 witness")
    return current


def approved_json(raw, external_pin, limit, message):
    need(type(raw) is bytes and 0 < len(raw) <= limit and is_pin(external_pin)
         and sha(raw) == external_pin, message)
    document = json.loads(raw, object_pairs_hook=no_duplicates)
    need(type(document) is dict, message)
    return document


def bind_prior_reports(current, *, physical_raw, native_raw, physical_pin, native_pin):
    # These pins are held by the witness coordinator before TAR assembly,
    # never supplied by the TAR or recovered from its join receipt.
    appendix_pair = current["schema"] == APPENDIX_PAIR_SCHEMA
    physical_profile = ("private-current-ch2-appendix-mixed-physical-readback/v1" if appendix_pair
                        else "private-ch2-current-positive-physical-readback/v1")
    native_scope = ("private-current-ch2-appendix-fresh-native-only/v1" if appendix_pair
                    else "private-current-ch2-fresh-static-native-fixture-only")
    physical = approved_json(physical_raw, physical_pin, 16*1024, "unbound prior physical report")
    native = approved_json(native_raw, native_pin, 32*1024, "unbound prior native result")
    need(current["physicalReceiptSha256"] == physical_pin and current["nativeResultSha256"] == native_pin,
         "mixed receipt prior evidence pins differ")
    need(set(physical) == {"capsuleSha256","edition","installationSha256","pages","profile","routeSha256"}
         and physical["profile"] == physical_profile
         and physical["edition"] == EDITION
         and physical["capsuleSha256"] == "fae904042a90c80149b05e223cd2ff2cee1a9be30b5d1c1443f74962fc9a1837"
         and physical["installationSha256"] == "69b198f4e9d10f2abdbdc7bd8babc7c5937d368f87036b55d330dbfe7edbacfa"
         and physical["routeSha256"] == "c475d89488218304e0443a62390b7c3bc38d348e253a355ff7cbe19973845907"
         and physical["pages"] == current["html"], "physical page report differs")
    need(set(native) == {"evidenceScope","version","nativeUrls","queries","assetManifest","loaded",
                         "requests","freshPageBytes","physicalReceiptSha256","candidateOnly","releaseEligible"}
         and native["evidenceScope"] == native_scope
         and native["version"] == "1.5.2" and native["candidateOnly"] is True
         and native["releaseEligible"] is False and native["physicalReceiptSha256"] == physical_pin
         and native["freshPageBytes"] == physical["pages"] == current["html"]
         and native["assetManifest"] == current["assets"]
         and native["nativeUrls"] == current["nativeUrls"], "native report does not bind exact pages and assets")
    queries = {"operative201":[BASE + OWNERS[0]], "operative207":[BASE + OWNERS[6]], "excludedCredit201":[]}
    queries.update({"excludedRule2": [], "excludedRule8": []} if appendix_pair else {"excludedTitle42": []})
    need(native["queries"] == queries, "wrong native semantic query result")
    loaded, requests = native["loaded"], native["requests"]
    assets = current["assets"]
    require_assets = {"pagefind-entry.json", "wasm.en.pagefind",
                      next(k for k in assets if k.endswith(".pf_meta"))}
    need(type(loaded) is list and 0 < len(loaded) <= len(assets)
         and all(type(k) is str and k in assets and (k in require_assets or k.startswith(("fragment/","index/")))
                 for k in loaded)
         and loaded == sorted(set(loaded)) and require_assets <= set(loaded)
         and any(k.startswith("fragment/") for k in loaded) and any(k.startswith("index/") for k in loaded)
         and type(requests) is int and len(loaded) <= requests <= 128, "missing exact native broker usage")


def verify_mixed_candidate_tar(artifact, *, receipt_raw, expected_receipt_sha256,
                               physical_raw, expected_physical_sha256, native_raw, expected_native_sha256,
                               expected_asset_packet=None):
    # expected_receipt_sha256 is obtained independently of the TAR, from the
    # prior same-buffer physical readback and native worker run. This verifier
    # neither creates nor approves the receipt, nor interprets native code.
    current = manifest(receipt_raw, expected_receipt_sha256)
    bind_prior_reports(current, physical_raw=physical_raw, native_raw=native_raw,
                       physical_pin=expected_physical_sha256, native_pin=expected_native_sha256)
    need(expected_asset_packet is None or (type(expected_asset_packet) is bytes
         and 4 < len(expected_asset_packet) <= ASSET_CAP + 16 * 1024 + 4),
         "unbound native asset packet expectation")
    stream, meter, packet = _scan_bound_mixed_archive(
        artifact, current["html"], current["assets"], capture_assets=expected_asset_packet is not None,
    )
    if expected_asset_packet is not None:
        need(packet == expected_asset_packet, "held archive assets differ from the exact native packet")
    return dict(candidateOnly=True, releaseEligible=False, liveAdmissionChecked=False,
                nativeRuntimeReexecuted=False, scope="physical-parity-to-checked-asset-and-page-receipt",
                htmlFiles=len(current["html"]), assetFiles=len(current["assets"]),
                archiveBytes=stream.count, archiveSha256=stream.digest.hexdigest(),
                expectedReceiptSha256=expected_receipt_sha256, **meter)


def _scan_bound_mixed_archive(artifact, pages, assets, *, capture_assets):
    # Internal seam only: owner/path policy and report pins belong to the caller.
    # The synthetic regression exercises these exact held scans without Pagefind.
    need(type(pages) is dict and type(assets) is dict and 0 < len(pages) <= 32
         and 0 < len(assets) <= 64 and all(ASSET.fullmatch(k) for k in assets),
         "wrong internal mixed leaf roster")
    asset_paths = {"pagefind/" + k: v for k, v in assets.items()}
    need(not (pages.keys() & asset_paths.keys()), "mixed TAR HTML and asset paths overlap")
    files = {**pages, **asset_paths}
    for listing, per, cap in ((pages, 16 * 1024, HTML_CAP), (assets, 256 * 1024, ASSET_CAP)):
        need(all(type(row) is dict and set(row) == {"bytes", "sha256"}
                 and type(row["bytes"]) is int and 0 < row["bytes"] <= per and is_pin(row["sha256"])
                 for row in listing.values()), "invalid internal mixed leaf pin")
        need(sum(row["bytes"] for row in listing.values()) <= cap, "mixed internal payload cap")
    dirs = {""}
    for path in files:
        dirs.update("" if str(p) == "." else str(p) for p in PurePosixPath(path).parents)
    reader = runpy.run_path(str(Path(__file__).resolve().parents[1] / "verify-reader-archive.py"))
    seen_files, seen_dirs = set(), set()
    held_assets = {}
    meter = dict(regularFiles=0, directories=0, payloadBytes=0, statuteFiles=0)

    def visit(tar, member, path):
        if member.isdir():
            need(path in dirs, "unexpected mixed TAR directory")
            seen_dirs.add(path)
            return
        need(path in files and member.size == files[path]["bytes"], "unexpected mixed TAR file or width")
        digest, remaining = hashlib.sha256(), member.size
        retained = bytearray() if capture_assets and path in asset_paths else None
        with tar.extractfile(member) as data:
            while remaining:
                chunk = data.read(min(remaining, 64 * 1024))
                need(0 < len(chunk) <= remaining, "incomplete mixed TAR leaf")
                digest.update(chunk)
                if retained is not None:
                    retained.extend(chunk)
                remaining -= len(chunk)
        need(digest.hexdigest() == files[path]["sha256"], "mixed TAR leaf digest mismatch")
        if retained is not None:
            held_assets[path] = bytes(retained)
        seen_files.add(path)

    stream,_ = reader["_scan_held_archive"](artifact, TAR_CAP, lambda fd:
        reader["inspect_archive"](fd, None, None, meter=meter, visit=visit))
    need(seen_files == files.keys() and seen_dirs == dirs, "incomplete mixed TAR roster")
    packet = None
    if capture_assets:
        keys = sorted(assets)
        # Match the existing native worker FD3 canonical header and sorted payload.
        header = json.dumps([{"name": name, "bytes": assets[name]["bytes"], "sha256": assets[name]["sha256"]}
                             for name in keys],
                            separators=(",", ":"), ensure_ascii=False).encode()
        need(0 < len(header) <= 16 * 1024, "native asset header cap")
        packet = b"".join([len(header).to_bytes(4, "big"), header,
                           *(held_assets["pagefind/" + name] for name in keys)])
    return stream, meter, packet


# Opt-in candidate-only composition for independently pinned ordinary chapter scopes.
def _bind_scoped_mixed_candidate(*, plan_raw, expected_plan_sha256,
                                 native_raw, expected_native_sha256, asset_packet, expected_asset_packet_sha256):
    """Bind independently normalized physical/source expectations before touching a TAR.

    The plan is the normalized physical witness: source-owned scope relationships, exact
    pre-index HTML leaf pins, independently checked source query oracle pins and query sets.
    The caller independently pins this witness and the exact baseline native observation and
    transferred packet. This parse never creates authority from emitted archive contents.
    """
    plan = approved_json(plan_raw, expected_plan_sha256, 16 * 1024, "unbound private scope plan")
    native = approved_json(native_raw, expected_native_sha256, 32 * 1024, "unbound scoped native observation")
    need(set(plan) == {"schema", "edition", "scopes", "queries"} and
         plan["schema"] == "usct.private-ordinary-chapter-search-plan/v1" and
         type(plan["edition"]) is str and re.fullmatch(r"pl-[1-9][0-9]{0,2}-[1-9][0-9]{0,4}(?:not[1-9][0-9]{0,4}(?:and[1-9][0-9]{0,4})*)?", plan["edition"])
         and type(plan["scopes"]) is list and 2 <= len(plan["scopes"]) <= 8, "invalid private scope plan")
    pages, source_members, registered, order, owners, coordinates = {}, {}, [], [], set(), set()
    oracles = []
    for scope in plan["scopes"]:
        need(type(scope) is dict and set(scope) == {"chapter", "memberSha256", "sourceOracleSha256", "browse", "owners"}
             and type(scope["chapter"]) is str and is_pin(scope["memberSha256"]) and is_pin(scope["sourceOracleSha256"])
             and type(scope["owners"]) is list and 1 <= len(scope["owners"]) <= 30, "invalid private chapter scope")
        match = re.fullmatch(r"title-([1-9][0-9]?)/chapter-([1-9][0-9]{0,6})", scope["chapter"])
        need(match is not None and scope["chapter"] not in order, "unknown or duplicate private chapter scope")
        title, chapter = match.groups()
        need(title not in source_members or source_members[title] == scope["memberSha256"],
             "private title member changed between scopes")
        source_members[title] = scope["memberSha256"]
        order.append(scope["chapter"])
        oracles.append(scope["sourceOracleSha256"])
        pages["browse/" + scope["chapter"] + "/index.html"] = scope["browse"]
        for row in scope["owners"]:
            need(type(row) is dict and set(row) == {"owner", "identifier", "section", "page"} and
                 type(row["owner"]) is str and re.fullmatch(r"id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", row["owner"])
                 and type(row["section"]) is str and re.fullmatch(r"[1-9][0-9]{0,7}", row["section"])
                 and row["identifier"] == f"/us/usc/t{title}/s{row['section']}",
                 "invalid private ordinary owner coordinates")
            route = f"statute/{scope['chapter']}/section-{row['section']}/"
            need(row["owner"] not in owners and row["identifier"] not in coordinates and route + "index.html" not in pages,
                 "duplicate private owner or path")
            owners.add(row["owner"]); coordinates.add(row["identifier"])
            pages[route + "index.html"] = row["page"]
            registered.append(BASE + route)
    need(len(pages) <= 32, "private chapter page roster exceeds bound")
    queries = plan["queries"]
    need(type(queries) is dict and 2 <= len(queries) <= 24
         and all(re.fullmatch(r"[A-Za-z][A-Za-z0-9]{0,47}", k) and type(v) is list
                 and len(v) <= len(registered) and all(type(u) is str and u in registered for u in v)
                 and len(set(v)) == len(v) for k,v in queries.items())
         and any(queries.values()) and not all(queries.values()), "wrong private query oracle")
    old_baseline = native.get("scope") == "fixed-current-two-chapter-private-native-only"
    normalized_baseline = native.get("scope") == "usct.private-scoped-native-baseline/v1"
    need((old_baseline and len(order)==2 and "archiveAssetQueryOnly" not in native
          and "baselineNativeBuild" not in native)
         or (normalized_baseline and native.get("archiveAssetQueryOnly") is False
             and native.get("baselineNativeBuild") is True), "expected witnessed baseline native observation")
    need(native.get("sourceOracleSha256") == oracles, "scoped native source query witness differs")
    need(native.get("edition") == plan["edition"] and native.get("candidateOnly") is True
         and native.get("releaseEligible") is False and native.get("version") == "1.5.2"
         and native.get("checkedMarkedPages") == pages
         and native.get("expectedNativeUrls") == registered and native.get("nativeUrls") == sorted(registered)
         and native.get("queries") == queries, "native report does not bind approved scoped generation")
    # Existing real host reports one scalar when every source scope is the same title.
    # The future multi-title host must explicitly report its exact independently checked source member map.
    if "sourceMembers" in native:
        need("sourceMemberSha256" not in native and native["sourceMembers"] == source_members,
             "native title member map differs")
    else:
        need(len(source_members) == 1 and native.get("sourceMemberSha256") == next(iter(source_members.values())),
             "native scalar source member cannot bind these scopes")
    page_assets = native.get("assetManifest")
    need(type(page_assets) is dict and 4 <= len(page_assets) <= 64
         and all(ASSET.fullmatch(k) for k in page_assets)
         and {"pagefind-entry.json", "pagefind.js", "wasm.en.pagefind", "wasm.unknown.pagefind"} <= page_assets.keys()
         and sum(k.endswith(".pf_meta") for k in page_assets) == 1
         and sum(k.endswith(".pf_fragment") for k in page_assets) == len(registered)
         and any(k.startswith("index/") for k in page_assets), "wrong scoped native asset roster")
    need(sha(json.dumps(page_assets, separators=(",", ":"), ensure_ascii=False).encode()) ==
         native.get("assetManifestSha256"), "scoped native manifest digest differs")
    loaded=native.get("loaded")
    need(type(loaded) is list and 0 < len(loaded) <= len(page_assets)
         and all(type(k) is str and k in page_assets for k in loaded)
         and sorted(set(loaded)) == loaded and {"pagefind-entry.json","wasm.en.pagefind"} <= set(loaded)
         and any(k.endswith(".pf_meta") for k in loaded) and any(k.startswith("index/") for k in loaded)
         and any(k.startswith("fragment/") for k in loaded)
         and type(native.get("requests")) is int and len(loaded) <= native["requests"] <= 128,
         "missing scoped native broker observations")
    for listing, per, cap in ((pages, 16 * 1024, HTML_CAP), (page_assets, 256 * 1024, ASSET_CAP)):
        need(all(type(row) is dict and set(row) == {"bytes", "sha256"}
                 and type(row["bytes"]) is int and 0 < row["bytes"] <= per and is_pin(row["sha256"])
                 for row in listing.values()), "invalid scoped physical/native leaf pin")
        need(sum(row["bytes"] for row in listing.values()) <= cap, "scoped payload cap")
    need(type(asset_packet) is bytes and 4 < len(asset_packet) <= ASSET_CAP + 16 * 1024 + 4
         and is_pin(expected_asset_packet_sha256) and sha(asset_packet) == expected_asset_packet_sha256,
         "unbound scoped native asset packet")
    return pages,page_assets,len(order)


def read_scoped_mixed_candidate_tar(artifact, *, plan_raw, expected_plan_sha256,
                                    native_raw, expected_native_sha256, asset_packet, expected_asset_packet_sha256):
    pages,assets,scope_count = _bind_scoped_mixed_candidate(plan_raw=plan_raw,
        expected_plan_sha256=expected_plan_sha256,native_raw=native_raw,expected_native_sha256=expected_native_sha256,
        asset_packet=asset_packet,expected_asset_packet_sha256=expected_asset_packet_sha256)
    stream,meter,packet = _scan_bound_mixed_archive(artifact,pages,assets,capture_assets=True)
    need(packet == asset_packet, "held archive assets differ from exact scoped native packet")
    return (dict(candidateOnly=True,releaseEligible=False,nativeRuntimeReexecuted=False,
                 scope="private-planned-chapter-snapshot-parity-only",scopeCount=scope_count,
                 expectedPlanSha256=expected_plan_sha256,expectedNativeSha256=expected_native_sha256,
                 archiveBytes=stream.count,archiveSha256=stream.digest.hexdigest(),**meter),packet)
