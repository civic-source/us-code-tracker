"""Manifest-only conservative preflight for a bounded nonpublishing reader rehearsal."""
import re
from pathlib import Path, PurePosixPath

CAP = 1_000_000_000
MAX_PARTITIONS = 512
MAX_CLAIMS = 200_000
# The matching writer uses ./ prefixes, directory trailing slash, USTAR and 20-block records.
MAX_PATH = 97
PARTITION = re.compile(r'[A-Za-z0-9][A-Za-z0-9._-]{0,63}')
ROUTE = re.compile(r"(?:statute|appendix)/[a-z0-9_.\-/]+/index\.html")
ASSET = re.compile(r"_astro/[A-Za-z0-9][A-Za-z0-9._-]*")
SHA = re.compile(r"[a-f0-9]{64}")


def require(ok, message):
    if not ok:
        raise ValueError(message)


def exact_map(value, keys):
    require(type(value) is dict and value.keys() == set(keys), "invalid manifest fields")
    return value


def unique_list(values, label):
    require(type(values) is list and all(type(v) is str for v in values), f"invalid {label}")
    require(len(values) == len(set(values)), f"duplicate {label}")
    return set(values)


def check_path(path):
    require(type(path) is str and len(path) <= MAX_PATH and path.isascii()
            and all(part not in ("", ".", "..") for part in path.split("/")),
            "outside bounded USTAR path scope")


def check_entry(entry):
    exact_map(entry, ("sha256", "bytes"))
    require(type(entry["sha256"]) is str and SHA.fullmatch(entry["sha256"])
            and type(entry["bytes"]) is int and 0 < entry["bytes"] <= CAP, "bad member metadata")


_PUBLISHER_EDITION = re.compile(r"Online@[1-9][0-9]{0,2}-([1-9][0-9]{0,4})(?:not([1-9][0-9]{0,4}(?:and[1-9][0-9]{0,4})*))?")


def _exact_publisher_edition(value):
    """Validate exact spelling only; plans still bind the untouched edition."""
    if type(value) is not str or not (match := _PUBLISHER_EDITION.fullmatch(value)):
        return False
    through = int(match[1])
    prior = 0
    for item in match[2].split("and") if match[2] is not None else ():
        excluded = int(item)
        if not prior < excluded <= through:
            return False
        prior = excluded
    return True


def preflight(plan, partitions):
    """Validate decoded, size-bounded manifests against an independently pinned plan.

    Claims are not actual file bytes. The caller must bound raw JSON and reject duplicate keys.
    Projection applies to GNU tar style ./ names, trailing directory slash and 20-block USTAR records.
    """
    exact_map(plan, ("edition", "recipe", "cap", "partitions"))
    require(_exact_publisher_edition(plan["edition"])
            and type(plan["recipe"]) is str and SHA.fullmatch(plan["recipe"])
            and type(plan["cap"]) is int and 0 < plan["cap"] <= CAP
            and type(plan["partitions"]) is dict and 1 <= len(plan["partitions"]) <= MAX_PARTITIONS, "invalid independent plan")
    require(type(partitions) is list and len(partitions) <= MAX_PARTITIONS, "invalid partition manifests")
    claims = 0
    files, identities, directories, seen = {}, set(), set(), set()

    def register(path, entry, shared):
        check_path(path)
        check_entry(entry)
        require(path not in directories, "file-vs-directory collision")
        ancestors = {str(parent) for parent in PurePosixPath(path).parents} - {"."}
        require(not ancestors.intersection(files), "file-vs-directory collision")
        directories.update(ancestors)
        require(path not in files or (shared and files[path] == entry), "duplicate route or conflicting shared asset")
        files[path] = entry

    for partition in partitions:
        exact_map(partition, ("id", "edition", "recipe", "routes", "assets"))
        name = partition["id"]
        require(type(name) is str and PARTITION.fullmatch(name) and name in plan["partitions"] and name not in seen,
                "missing, unknown or repeated partition")
        require(partition["edition"] == plan["edition"] and partition["recipe"] == plan["recipe"],
                "wrong edition or recipe")
        seen.add(name)
        target = exact_map(plan["partitions"][name], ("owners", "assets"))
        require(type(target["owners"]) is dict and target["owners"]
                and type(partition["routes"]) is dict and type(partition["assets"]) is dict
                and type(target["assets"]) is list, "invalid route roster")
        claims += len(partition["routes"]) + len(partition["assets"])
        require(claims <= MAX_CLAIMS and len(target["assets"]) <= MAX_CLAIMS, "manifest claim limit")
        require(partition["routes"].keys() == target["owners"].keys()
                and partition["assets"].keys() == unique_list(target["assets"], "asset routes"),
                "partition path roster mismatch")
        for path, row in partition["routes"].items():
            exact_map(row, ("owner", "file"))
            owner = row["owner"]
            require(type(owner) is str and 1 <= len(owner) <= 256 and owner == target["owners"][path]
                    and owner not in identities, "source owner mismatch or repeated owner")
            check_path(path)
            require(ROUTE.fullmatch(path), "invalid owner route")
            register(path, row["file"], False)
            identities.add(owner)
        for path, entry in partition["assets"].items():
            check_path(path)
            require(ASSET.fullmatch(path), "invalid shared asset path")
            register(path, entry, True)
    require(seen == plan["partitions"].keys(), "missing partition")
    # USTAR-only projection: one header each; include root, directories, trailer,
    # and GNU tar's standard 20-block record padding. No extensions are admitted.
    blocks = 1 + len(directories) + 2 + sum(1 + (row["bytes"] + 511) // 512 for row in files.values())
    tar_bytes = ((blocks + 19) // 20) * 10240
    require(tar_bytes <= plan["cap"], "bounded USTAR projection exceeds cap")
    return {"releaseEligible": False, "fileBytesVerified": False, "projectedUstarBytes": tar_bytes,
            "ownerCount": len(identities), "fileCount": len(files), "partitionCount": len(seen)}


# Versioned opt-in physical ingress. The existing preflight() stays unchanged.
TYPED_SCHEMA = "usct.reader-partitions-physical/v1"
COMPOSED_SCHEMA = "usct.reader-composed-query-physical/v1"
STYLED_SCHEMA = "usct.reader-styled-physical/v1"
STYLED_SCOPED_SCHEMA = "usct.reader-styled-scoped-physical/v1"
QUERY_ASSET = re.compile(
    r"pagefind/(?:pagefind-entry\.json|pagefind\.js|wasm\.en\.pagefind|"
    r"pagefind\.en_[0-9a-f]+\.pf_meta|fragment/en_[0-9a-f]+\.pf_fragment|index/en_[0-9a-f]+\.pf_index)"
)
QUERY_FRAGMENT = re.compile(r"pagefind/fragment/en_[0-9a-f]+\.pf_fragment")
QUERY_SHARD = re.compile(r"pagefind/index/en_[0-9a-f]+\.pf_index")
QUERY_ENTRY = "pagefind/pagefind-entry.json"
QUERY_REQUIRED = {QUERY_ENTRY, "pagefind/pagefind.js", "pagefind/wasm.en.pagefind"}
QUERY_FILE_CAP = 8 * 1024 * 1024
QUERY_TOTAL_CAP = 256 * 1024 * 1024
QUERY_BASE = "/us-code-tracker/"

def composed_search(plan):
    assets = plan["queryAssets"]
    require(type(assets) is dict and len(QUERY_REQUIRED) <= len(assets) <= MAX_CLAIMS,
            "invalid composed query asset roster")
    total = 0
    for path, meta in assets.items():
        check_path(path)
        require(QUERY_ASSET.fullmatch(path), "unsupported composed query asset")
        check_entry(meta)
        cap = 64 * 1024 if path == QUERY_ENTRY else QUERY_FILE_CAP
        total += meta["bytes"]
        require(meta["bytes"] <= cap and total <= QUERY_TOTAL_CAP, "composed query byte budget")
    require(QUERY_REQUIRED <= assets.keys()
            and sum(bool(QUERY_ASSET.fullmatch(p) and p.endswith(".pf_meta")) for p in assets) == 1
            and any(QUERY_SHARD.fullmatch(p) for p in assets), "missing composed query dependencies")
    return assets

TITLE27_CATALOG_ROLE = "title27-nonoperative-catalog"
TITLE27_STATUS_COUNTS = {"repealed": 15, "omitted": 7, "transferred": 1}
PUBLISHER_UUID = re.compile(r"id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")
TYPED_PATH = {
    TITLE27_CATALOG_ROLE: r"private-reader/{edition}/title27-dispositions/index\.html",
    "statute": r"(?:private-reader/{edition}/title9-proof/)?statute/title-[0-9]+/chapter-[a-z0-9-]+/section-[a-z0-9.-]+/index\.html",
    "browse": r"(?:private-reader/{edition}/title9-proof/)?browse/title-[0-9]+/(?:chapter-[a-z0-9-]+/)?index\.html",
    "appendix": r"appendix/{edition}/title-(?:5a|11a|18a|28a)/[a-z0-9_.\-/]+/index\.html",
    "grouped": r"appendix/{edition}/title-(?:5a|18a)/dispositions/index\.html",
    "notice": r"appendix/{edition}/title-50a/index\.html",
    "appendix-index": r"appendix/index\.html",
}
BINDING = re.compile(r"[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}")
INPUT_CAP = 64 * 1024 * 1024


def typed_member(path, row, edition):
    check_path(path)
    exact_map(row, ("role", "bindings", "file"))
    role, bindings = row["role"], row["bindings"]
    require(type(role) is str and role in TYPED_PATH
            and re.fullmatch(TYPED_PATH[role].format(edition=edition), path), "wrong literal destination role")
    require(not path.startswith("private-reader/") or "/title-9/" in path or role == TITLE27_CATALOG_ROLE,
            "wrong title in bounded private route")
    require(role != "appendix" or not path.endswith("/dispositions/index.html"), "wrong literal destination role")
    require(type(bindings) is list and len(bindings) <= 1024, "invalid owner bindings")
    check_entry(row["file"])
    if role == TITLE27_CATALOG_ROLE:
        # Frozen PL119-154 transport profile only. The independently pinned plan
        # supplies exact ordered publisher IDs, fragments and nonoperative roles.
        require(edition == "pl-119-154" and len(bindings) == 23, "wrong Title 27 catalog release or cardinality")
        counts = dict.fromkeys(TITLE27_STATUS_COUNTS, 0)
        ids = set()
        for binding in bindings:
            require(type(binding) is list and len(binding) == 3, "invalid Title 27 catalog binding")
            owner, fragment, status = binding
            require(type(owner) is str and PUBLISHER_UUID.fullmatch(owner)
                    and fragment == owner and owner not in ids, "invalid Title 27 owner fragment")
            require(type(status) is str and status in counts, "invalid Title 27 nonoperative status")
            counts[status] += 1
            ids.add(owner)
        require(counts == TITLE27_STATUS_COUNTS, "wrong Title 27 catalog status census")
        return role, tuple(tuple(binding) for binding in bindings), row["file"]
    if role in {"browse", "notice", "appendix-index"}:
        require(not bindings, "non-owner destination has owner bindings")
    elif role == "grouped":
        require(bool(bindings), "missing grouped bindings")
    else:
        require(len(bindings) == 1, "ordinary destination needs one owner")
    owners, fragments, pairs = set(), set(), set()
    for pair in bindings:
        require(type(pair) is list and len(pair) == 2, "invalid owner binding")
        owner, fragment = pair
        require(type(owner) is str and BINDING.fullmatch(owner) and owner not in owners,
                "invalid or duplicate owner binding")
        if role == "grouped":
            require(type(fragment) is str and BINDING.fullmatch(fragment)
                    and fragment not in fragments, "invalid or duplicate owner fragment")
            fragments.add(fragment)
        else:
            require(fragment is None, "ordinary destination cannot claim grouped fragment")
        owners.add(owner)
        pairs.add((owner, fragment))
    return role, pairs, row["file"]


def styled_assets(chrome, pages):
    """Bind a closed independently attested asset graph, not parsed resource semantics."""
    exact_map(chrome, ("contextSha256", "assets", "edges"))
    assets, edges = chrome["assets"], chrome["edges"]
    require(type(assets) is dict and 0 < len(assets) <= 256 and not assets.keys() & pages.keys(),
            "wrong styled asset roster")
    roles = dict.fromkeys(pages, "page")
    members = {}
    for path, row in assets.items():
        check_path(path)
        exact_map(row, ("role", "file"))
        suffix = PurePosixPath(path).suffix
        role = "icon" if path == "favicon.svg" else {".css": "css", ".js": "script", ".woff": "font",
                                                     ".woff2": "font"}.get(suffix)
        require((path == "favicon.svg" or ASSET.fullmatch(path)) and role and row["role"] == role,
                "wrong styled asset role")
        check_entry(row["file"])
        require(row["file"]["bytes"] <= 1024 * 1024, "styled asset too large")
        members[path] = row["file"]
        roles[path] = role
    require("favicon.svg" in members and sum(row["bytes"] for row in members.values()) <= 8 * 1024 * 1024,
            "wrong styled asset budget or missing favicon")
    require(type(edges) is dict and edges.keys() == roles.keys(), "wrong styled asset graph")
    scopes = {"page": {"css", "icon", "script"}, "css": {"font"}, "script": {"script"},
              "font": set(), "icon": set()}
    count = 0
    for path, links in edges.items():
        require(type(links) is list and len(links) <= 32, "wrong styled asset edge")
        deps = unique_list(links, "asset graph neighbors")
        count += len(deps)
        require(count <= MAX_CLAIMS and path not in deps and all(roles.get(d) in scopes[roles[path]] for d in deps),
                "wrong styled asset edge")
        if path in pages:
            require("favicon.svg" in deps and sum(roles[d] == "css" for d in deps) == 1, "wrong styled page roots")
    seen, pending = set(pages), list(pages)
    while pending:
        for path in edges[pending.pop()]:
            if path not in seen:
                seen.add(path)
                pending.append(path)
    require(seen == roles.keys(), "unreachable styled asset")
    return members


def typed_plan(plan, claims):
    composed = type(plan) is dict and plan.get("schema") == COMPOSED_SCHEMA
    scoped = type(plan) is dict and plan.get("schema") == STYLED_SCOPED_SCHEMA
    styled = scoped or type(plan) is dict and plan.get("schema") == STYLED_SCHEMA
    fields = ("schema", "edition", "recipe", "cap", "archiveSha256", "partitions")
    exact_map(plan, fields + (("queryAssets",) if composed else ("chrome",) if styled else ()))
    require(plan["schema"] in (TYPED_SCHEMA, COMPOSED_SCHEMA, STYLED_SCHEMA, STYLED_SCOPED_SCHEMA)
            and _exact_publisher_edition(plan["edition"])
            and type(plan["recipe"]) is str and SHA.fullmatch(plan["recipe"])
            and type(plan["archiveSha256"]) is str and SHA.fullmatch(plan["archiveSha256"])
            and type(plan["cap"]) is int and 0 < plan["cap"] <= CAP, "invalid independent typed plan")
    edition = plan["edition"].replace("Online@", "pl-")
    parts = plan["partitions"]
    require(type(parts) is dict and 0 < len(parts) <= MAX_PARTITIONS and type(claims) is list
            and len(claims) == len(parts), "wrong typed partition count")
    files, dirs, seen, owners = {}, set(), set(), set()
    count = 0
    indexed = set()

    def register(path, meta, shared):
        check_path(path)
        check_entry(meta)
        parents = {p.as_posix() for p in PurePosixPath(path).parents} - {"."}
        require(path not in dirs and not parents & files.keys(), "file-vs-directory collision")
        require(path not in files or (shared and files[path] == meta), "duplicate destination or conflicting shared asset")
        dirs.update(parents)
        files[path] = meta

    for claim in claims:
        fields = ("id", "edition", "recipe", "routes", "assets")
        exact_map(claim, fields + (("contextSha256",) if styled else ()))
        if styled:
            chrome = exact_map(plan["chrome"], ("contextSha256", "assets", "edges"))
            context = claim["contextSha256"]
            require(type(context) is str and SHA.fullmatch(context) and context == chrome["contextSha256"],
                    "wrong shared chrome context")
        name = claim["id"]
        require(type(name) is str and PARTITION.fullmatch(name) and name in parts
                and name not in seen, "wrong typed partition identity")
        seen.add(name)
        require(claim["edition"] == plan["edition"] and claim["recipe"] == plan["recipe"], "wrong edition or recipe")
        target = exact_map(parts[name], ("routes", "assets"))
        for field in ("routes", "assets"):
            require(type(target[field]) is dict and type(claim[field]) is dict
                    and target[field].keys() == claim[field].keys(), "typed destination roster mismatch")
            count += len(target[field])
        require(bool(target["routes"]) and count <= MAX_CLAIMS, "typed member count limit")
        require(not composed or (not claim["assets"] and not target["assets"]),
                "composed query scope rejects partition assets")
        require(not styled or not (claim["assets"] or target["assets"]), "styled assets must use shared authority")
        for path, row in claim["routes"].items():
            approved = target["routes"][path]
            if scoped:
                require(path != "index.html", "private styled scope forbids a home")
            if styled and path == "index.html":
                for candidate in (row, approved):
                    exact_map(candidate, ("role", "bindings", "file"))
                    require(candidate["role"] == "home" and candidate["bindings"] == [],
                            "wrong ownerless styled home role")
                    check_entry(candidate["file"])
                meta, want = ("home", (), row["file"]), ("home", (), approved["file"])
            else:
                meta, want = typed_member(path, row, edition), typed_member(path, approved, edition)
            require(meta == want, "typed role, owner, fragment or member mismatch")
            ids = {binding[0] for binding in want[1]}
            count += len(ids)
            require(count <= MAX_CLAIMS and not ids & owners, "owner count limit or repeated source owner")
            owners.update(ids)
            register(path, want[2], False)
            if composed and row["role"] == "statute":
                require(path.startswith("statute/"), "composed runtime requires once-based statute destinations")
                indexed.add(QUERY_BASE + path.removesuffix("index.html"))
        for path, meta in claim["assets"].items():
            check_path(path)
            require(ASSET.fullmatch(path) and meta == target["assets"][path], "wrong scoped asset claim")
            check_entry(target["assets"][path])
            register(path, meta, True)
    if styled and not scoped:
        require("index.html" in files, "missing ownerless styled home")
    assets = composed_search(plan) if composed else styled_assets(plan["chrome"], files) if styled else {}
    require(not composed or (indexed and len(indexed) == sum(bool(QUERY_FRAGMENT.fullmatch(p)) for p in assets)),
            "composed search coverage does not match operative routes")
    for path, entry in assets.items():
        count += 1
        require(count <= MAX_CLAIMS, "composed member count limit")
        register(path, entry, False)
    overhead = 2 if composed or styled else 1 + len(dirs) + 2
    blocks = overhead + sum(1 + (row["bytes"] + 511) // 512 for row in files.values())
    projected = ((blocks + 19) // 20) * 10240
    require(projected <= plan["cap"], "bounded USTAR projection exceeds cap")
    return files, dirs, len(owners), projected


SOURCE_PLACEMENT_SCHEMA = "usct.reader-independent-source-placement/v1"
STYLED_SCOPED_PLACEMENT = "usct.reader-independent-source-placement/styled-scoped-v1"
TITLE9_SCOPED_MEMBER = "817af17f4d426b6fa4a3c561cb4a22591cb6ff53f7c7ca5101ca4a587589ca2e"
TITLE9_SCOPED_INVENTORY = "890a3131a287aa24022e61a29a62b4bdb8cf9939478caf8d60940ccf959c69c3"
TITLE9_NAV_ARTIFACT = "2774898eb0cfd9c62ee866c6d9d350c73a0c9b7aeebb8b0fd830453f8b2c767a"
TITLE9_NAV_ORDER = "dc5e1f4f3bfa7fde689d5bb63f21ea54e1167e929899ab3d2166c7f933b11c7e"
STYLED_SCOPED_ROLES = {
    "browse/title-9/index.html": "browse",
    "browse/title-9/chapter-4/index.html": "browse",
    "statute/title-9/chapter-4/section-402/index.html": "statute",
    "browse/title-27/index.html": "browse",
    "browse/title-27/chapter-8/index.html": "browse",
    "statute/title-27/chapter-8/section-201/index.html": "statute",
    "private-reader/pl-119-154/title27-dispositions/index.html": "title27-nonoperative-catalog",
}
SOURCE_PLACEMENT_CATALOG_SCHEMA = "usct.reader-independent-source-placement/v2"
TITLE27_SOURCE_MEMBER = "3fb529fc14e35bc45fe4e80d7e3118434f435bb210acb45bc3ed2a6711b70d6e"
TITLE27_SOURCE_INVENTORY = "bfcb4d80bf94ea412ac4c135015552a0ed6d2ae512d269cabab3a90db7fc60c5"
PLACEMENT_LIMIT = 4096
REGULAR_MEMBER = re.compile(r"usc(0[1-9]|[1-4][0-9]|5[0-4])\.xml")
APPENDIX_MEMBERS = {"usc05A.xml", "usc11a.xml", "usc18a.xml", "usc28a.xml", "usc50A.xml"}
GROUPED_SOURCE_STATUS = {"omitted", "renumbered", "repealed", "transferred", "vacant"}
HELD_DISPOSITIONS = {
    "grouped-disposition-required": {"range", "list"},
    "chapterless-routing-required": {"chapterless"},
    "ambiguous-owner-required": {"ambiguous"},
    "common-shell-unproved": {"chapter"},
    "nonoperative-placement-required": {"chapter"},
}


def catalog_placement_rows(plan):
    """Normalize already typed ordinary and catalog bindings; never guess tuple shape."""
    from collections import namedtuple

    placement = namedtuple("Placement", ("role", "path", "fragment", "status"))
    ownerless, routes, ordered_catalog = set(), {}, []
    epoch = plan["edition"].replace("Online@", "pl-")
    for part in plan["partitions"].values():
        require(not part["assets"], "source placement requires an assetless retained plan")
        for path, row in part["routes"].items():
            role, bindings, _ = typed_member(path, row, epoch)
            if not bindings:
                require(role == "browse", "V2 does not admit appendix or unknown ownerless scope")
                ownerless.add(path)
                continue
            require(role in {"statute", TITLE27_CATALOG_ROLE}, "not an admitted V2 source owner role")
            for entry in bindings:
                if role == TITLE27_CATALOG_ROLE:
                    owner, fragment, status = entry
                    ordered_catalog.append(owner)
                else:
                    owner, fragment = entry
                    status = None
                require(owner not in routes, "duplicate V2 source owner route")
                routes[owner] = placement(role, path, fragment, status)
    require(len(ordered_catalog) == 23, "V2 requires the exact scoped catalog")
    return ownerless, routes, ordered_catalog


def scoped_title9_navigation(rows, served):
    """Check declared browse projection only; no claim about actual HTML visibility."""
    from hashlib import sha256
    import json

    exact_map(rows, ("sourceArtifactSha256", "rows"))
    require(rows["sourceArtifactSha256"] == TITLE9_NAV_ARTIFACT, "wrong independent Title 9 navigation source")
    tabs = exact_map(rows["rows"], ("browse/title-9/", "browse/title-9/chapter-4/"))
    ordered = {}
    for route, entries in tabs.items():
        require(type(entries) is list and len(entries) == (4 if route == "browse/title-9/" else 2),
                "missing or additional original navigation row")
        ordered[route] = []
        for row in entries:
            exact_map(row, ("target", "label", "href", "availabilityLabel"))
            target, label = row["target"], row["label"]
            require(type(target) is str and target.endswith("/") and type(label) is str and 0 < len(label) <= 256,
                    "invalid original navigation target or label")
            ordered[route].append([target, label])
            active = target + "index.html" in served
            require(row["href"] == (QUERY_BASE + target if active else None)
                    and row["availabilityLabel"] == (None if active else "Unavailable in this rehearsal"),
                    "unserved navigation row must retain visible unavailability without a link")
    compact = json.dumps(ordered, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode()
    require(sha256(compact).hexdigest() == TITLE9_NAV_ORDER, "original navigation label, target or publisher order mismatch")


def source_placement(plan, plan_pin, policy, inventory_loader, *, catalog=False):
    """Join a bounded, externally pinned source roster to the existing physical plan.

    The roster and recipe must be issued independently of workers. This gate does
    not authenticate XML, attest a shell, parse HTML, or grant any release rights.
    """
    scoped = plan["schema"] == STYLED_SCOPED_SCHEMA
    fields = ("schema", "edition", "physicalPlanSha256", "sourceRecipe", "assetPolicy", "ownerlessPaths", "members")
    exact_map(policy, fields + (("contextSha256", "sourceNavigation") if scoped else ()))
    require(not scoped or catalog, "styled scoped placement requires explicit catalog source join")
    schema = STYLED_SCOPED_PLACEMENT if scoped else SOURCE_PLACEMENT_CATALOG_SCHEMA if catalog else SOURCE_PLACEMENT_SCHEMA
    require(policy["schema"] == schema and (scoped or plan["schema"] == TYPED_SCHEMA)
            and policy["edition"] == plan["edition"] and policy["physicalPlanSha256"] == plan_pin
            and policy["sourceRecipe"] == plan["recipe"]
            and policy["assetPolicy"] == ("private-preindex-styled-scoped" if scoped else "private-preindex-html-only"),
            "incompatible pinned source/route/shell/asset policy")
    if scoped:
        require(policy["contextSha256"] == plan["chrome"]["contextSha256"], "wrong independently pinned scoped chrome context")
        scoped_routes = {p: row["role"] for part in plan["partitions"].values() for p, row in part["routes"].items()}
        require(scoped_routes == STYLED_SCOPED_ROLES, "wrong private styled rehearsal route and role roster")
        scoped_title9_navigation(policy["sourceNavigation"], scoped_routes)
        require(type(policy["members"]) is dict and set(policy["members"]) == {"usc09.xml", "usc27.xml"},
                "wrong scoped source member pair")
        scoped_title9 = exact_map(policy["members"]["usc09.xml"], ("memberSha256", "inventorySha256", "ownerCount", "rows"))
        require(scoped_title9["memberSha256"] == TITLE9_SCOPED_MEMBER
                and scoped_title9["inventorySha256"] == TITLE9_SCOPED_INVENTORY
                and scoped_title9["ownerCount"] == 33, "wrong exact scoped Title 9 source inventory")
    ownerless = unique_list(policy["ownerlessPaths"], "independent ownerless routes")
    if catalog:
        actual_ownerless, routes, physical_catalog = catalog_placement_rows(plan)
    else:
        routes = {}
        actual_ownerless = set()
        for part in plan["partitions"].values():
            require(not part["assets"], "source placement requires an assetless retained plan")
            for path, row in part["routes"].items():
                if not row["bindings"]:
                    actual_ownerless.add(path)
                for owner, fragment in row["bindings"]:
                    routes[owner] = (row["role"], path, fragment)
    require(actual_ownerless == ownerless, "ownerless route closure differs from independent policy")

    members = policy["members"]
    require(type(members) is dict and 1 <= len(members) <= 58, "bad independent source member roster")
    if catalog:
        member_titles = {str(int(m[1])) for name in members
                         if type(name) is str and (m := REGULAR_MEMBER.fullmatch(name))}
        epoch = plan["edition"].replace("Online@", "pl-")
        require(all((m := re.fullmatch(rf"(?:private-reader/{epoch}/title9-proof/)?"
                                     r"browse/title-([1-9][0-9]*)/(?:chapter-[a-z0-9-]+/)?index\.html", p))
                    and m[1] in member_titles for p in actual_ownerless),
                "V2 ownerless browse crossed independent member scope")
    expected, joined, held = set(), set(), {}
    source_catalog = []
    catalog_status = dict.fromkeys(TITLE27_STATUS_COUNTS, 0)
    for name, member in members.items():
        regular = REGULAR_MEMBER.fullmatch(name) if type(name) is str else None
        require(regular is not None or (type(name) is str and name in APPENDIX_MEMBERS),
                "bad independently attested literal source member")
        exact_map(member, ("memberSha256", "inventorySha256", "ownerCount", "rows"))
        for k in ("memberSha256", "inventorySha256"):
            require(type(member[k]) is str and SHA.fullmatch(member[k]), "bad independent source pin")
        rows = member["rows"]
        require(type(rows) is list and type(member["ownerCount"]) is int
                and 0 < member["ownerCount"] == len(rows) <= PLACEMENT_LIMIT - len(expected),
                "incomplete or oversized independent source member")
        matching = []
        for row in rows:
            fields = ("owner", "disposition", "sourceStatus", "route", "heldReason")
            exact_map(row, fields + (("fragment", "identifier", "chapterIdentifier") if catalog else ()))
            owner = row["owner"]
            require(type(owner) is str and BINDING.fullmatch(owner) and owner not in expected,
                    "missing/duplicate independent source owner")
            expected.add(owner)
            d, status, path, reason = (row[k] for k in ("disposition", "sourceStatus", "route", "heldReason"))
            require(type(d) is str and d in {"chapter", "chapterless", "range", "list", "ambiguous"}
                    and (status is None or type(status) is str and 0 < len(status) <= 32),
                    "invalid independent source disposition")
            placed = routes.get(owner)
            fragment = row["fragment"] if catalog else None
            if reason is not None:
                require(fragment is None and type(reason) is str and d in HELD_DISPOSITIONS.get(reason, set())
                        and path is None and owner not in routes
                        and (reason != "nonoperative-placement-required" or status is not None)
                        and (reason != "grouped-disposition-required" or status in GROUPED_SOURCE_STATUS),
                        "held source owner cannot claim an unofficial route")
                held[reason] = held.get(reason, 0) + 1
            elif catalog and placed is not None and placed.role == TITLE27_CATALOG_ROLE:
                require(name == "usc27.xml" and plan["edition"] == "Online@119-154"
                        and member["memberSha256"] == TITLE27_SOURCE_MEMBER
                        and member["inventorySha256"] == TITLE27_SOURCE_INVENTORY
                        and type(status) is str and status in TITLE27_STATUS_COUNTS
                        and d in {"chapter", "range", "list"}
                        and fragment == owner and placed == (TITLE27_CATALOG_ROLE, path, owner, status),
                        "wrong independently placed source member, owner, catalog status or fragment")
                source_catalog.append(owner)
                catalog_status[status] += 1
                joined.add(owner)
            else:
                expected_statute = ("statute", path, None, None) if catalog else ("statute", path, None)
                require(d == "chapter" and status is None and fragment is None and type(path) is str
                        and placed == expected_statute,
                        "unreviewed or mismatched operative source assignment")
                # A valid owner/regular route still belongs to exactly its publisher member.
                # The existing typed plan already validated the full literal route grammar.
                # Only its two admitted regular-route namespaces have a title coordinate here.
                epoch = plan["edition"].replace("Online@", "pl-")
                route_title = re.fullmatch(
                    rf"(?:private-reader/{epoch}/title9-proof/)?statute/title-([1-9][0-9]*)/"
                    r"chapter-[a-z0-9-]+/section-[a-z0-9.-]+/index\.html", path)
                require(regular is not None and route_title is not None
                        and str(int(regular[1])) == route_title[1],
                        "independent source member title/category does not own this route")
                joined.add(owner)
            matching.append((owner, d, status, row["identifier"], row["chapterIdentifier"])
                            if catalog else (owner, d, status))
        # This private role only packages current regular source data. Ownerless
        # appendix notices remain possible in the exact independent ownerless plan;
        # an appendix owner roster requires its own typed publisher witness.
        require(regular is not None, "appendix owner disposition requires a different independent source witness")
        title = str(int(regular[1]))
        inv = inventory_loader(title, member["inventorySha256"])
        require(type(inv) is dict and inv.get("schema") == "usct.publisher-owner-inventory/v1"
                and inv.get("release") == plan["edition"].replace("Online@", "PL ")
                and inv.get("title") == title and inv.get("sourceSha256") == member["memberSha256"]
                and type(inv.get("records")) is list and len(inv["records"]) == len(matching),
                "stale/wrong independent publisher inventory or owner count")
        require(all(type(r) is dict and {"publisherId", "disposition", "sourceStatus"} <= r.keys()
                    for r in inv["records"]), "incomplete independent publisher inventory row")
        if catalog:
            require(all("identifier" in r and "chapterIdentifier" in r for r in inv["records"]),
                    "missing original publisher branch coordinates")
            source = [(r["publisherId"], r["disposition"], r["sourceStatus"], r["identifier"], r["chapterIdentifier"])
                      for r in inv["records"]]
        else:
            source = [(r["publisherId"], r["disposition"], r["sourceStatus"]) for r in inv["records"]]
        require(source == matching, "source owner ordinal or original disposition mismatch")
        for row in inv["records"]:
            owner = row["publisherId"]
            if owner not in joined or (catalog and routes[owner].role == TITLE27_CATALOG_ROLE):
                continue
            origin = row.get("path")
            source_path = re.fullmatch(
                rf"statutes/(title-{title}/chapter-[a-z0-9-]+/section-[a-z0-9.-]+)\.md",
                origin if type(origin) is str else "")
            require(source_path is not None, "unapproved independent source owner path")
            rel = "statute/" + source_path[1] + "/index.html"
            active = routes[owner][1]
            prefix = "private-reader/" + plan["edition"].replace("Online@", "pl-") + "/title9-proof/"
            require(active == rel or (title == "9" and active == prefix + rel),
                    "independent publisher chapter/section path does not own this route")
    require(joined == routes.keys(), "unexpected/missing independently assigned source owners")
    if catalog:
        require(source_catalog == physical_catalog and catalog_status == TITLE27_STATUS_COUNTS,
                "exact source/catalog owner order or original status census differs")
    return {"sourcePlacementScope": schema, "sourceMembersDeclared": len(members),
            "sourceOwnersDeclared": len(expected), "sourceOwnersBound": len(joined),
            "sourceOwnersHeld": sum(held.values()), "heldSourceDispositions": held,
            **({"sourceCatalogOwnersBound": len(source_catalog), "sourceCatalogStatusCounts": catalog_status,
                "sourceOperativeOwnersBound": len(joined) - len(source_catalog)} if catalog else {})}


def physical_ingress(plan, claims, artifact, *, source_policy=None, plan_pin=None, inventory_loader=None,
                     source_catalog_v2=False):
    """Verify one exact TAR against the external plan and its declared member hashes.

    Edition, ownership and recipe are plan assertions, not facts recovered from
    the HTML or writer. The projection assumes the chosen GNU-style USTAR writer;
    measured archiveBytes may differ even when both values satisfy the cap.
    """
    import hashlib
    import os
    import runpy
    import stat

    files, dirs, owner_count, projected = typed_plan(plan, claims)
    require(not source_catalog_v2 or source_policy is not None, "V2 requires an independently pinned source policy")
    require(plan["schema"] != STYLED_SCOPED_SCHEMA or (source_catalog_v2 and source_policy is not None and plan_pin),
            "styled scoped physical ingress requires independent source and navigation placement")
    placement = (source_placement(plan, plan_pin, source_policy, inventory_loader, catalog=source_catalog_v2)
                 if source_policy is not None else {})
    reader = runpy.run_path(str(Path(__file__).with_name("verify-reader-search-roster.py")))
    composed = plan["schema"] == COMPOSED_SCHEMA
    styled = plan["schema"] in (STYLED_SCHEMA, STYLED_SCOPED_SCHEMA)
    expected_search = None
    if composed:
        expected_search = {
            "assets": {p: row["sha256"] for p, row in plan["queryAssets"].items()},
            "urls": [QUERY_BASE + p.removesuffix("index.html") for part in plan["partitions"].values()
                     for p, row in part["routes"].items() if row["role"] == "statute"],
        }
    fd = os.open(artifact, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as archive:
        before = os.fstat(fd)
        require(stat.S_ISREG(before.st_mode) and 0 < before.st_size <= plan["cap"], "wrong physical archive envelope")
        require(not composed or before.st_size == projected, "wrong exact composed USTAR length")
        require(not styled or before.st_size == projected, "wrong exact styled USTAR length")
        stream = reader["gate"].HashingStream(archive)
        seen, seen_files = set(), set()
        members = reader["physical_members"](stream, before.st_size, canonical_regular=True) if composed or styled else (
            reader["physical_members"](stream, before.st_size)
        )
        for path, directory, size in members:
            require(path not in seen, "duplicate physical destination")
            seen.add(path)
            if directory:
                require(path == "" or path in dirs, "unexpected physical directory")
                continue
            require(path in files and size == files[path]["bytes"], "wrong physical member path or size")
            digest = hashlib.sha256()
            for left in range(size, 0, -1048576):
                digest.update(reader["read_exact"](stream, min(left, 1048576)))
            require(digest.hexdigest() == files[path]["sha256"], "wrong physical member digest")
            seen_files.add(path)
        require(seen_files == files.keys() and not stream.read(1), "incomplete physical archive")
        first_count = stream.count
        require(stream.digest.hexdigest() == plan["archiveSha256"], "wrong sealed archive digest")
        if composed:
            # The second bounded pass uses the same open descriptor and exact digest.
            # Reuse the existing Pagefind generation/fragment reader instead of a new parser.
            archive.seek(0)
            stream = reader["gate"].HashingStream(archive)
            readback, search_assets, _ = reader["inspect"](stream, expected_search, before.st_size)
            require(not stream.read(1) and stream.digest.hexdigest() == plan["archiveSha256"],
                    "composed search pass differs from sealed archive")
        after = os.fstat(fd)
        key = lambda st: (st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns)
        require(key(before) == key(after) and stream.count == before.st_size, "physical archive changed")
    return {**placement, **({"navigationClaimsChecked": True, "navigationHtmlChecked": False,
                "scopedHomeEmitted": False} if plan["schema"] == STYLED_SCOPED_SCHEMA else {}),
            "scope": plan["schema"], "releaseEligible": False, "htmlFidelityChecked": False,
            "sourceIdentityChecked": False, "writerRecipeVerified": False,
            "fileBytesVerified": True, "fileCount": len(files), "ownerCount": owner_count,
            "edition": plan["edition"], "archiveSha256": plan["archiveSha256"],
            "archiveBytes": first_count, "chosenWriterProjectedUstarBytes": projected,
            **({"chromeAssetCount": len(plan["chrome"]["assets"]), "assetSemanticsChecked": False} if styled else {}),
            **({"nativeAssetCount": search_assets, "indexedStatuteCount": readback,
                "nativePositionsChecked": False, "queryBehaviorChecked": False} if composed else {})}


def typed_cli():
    import argparse
    import hashlib
    import json
    import os
    import stat

    parser = argparse.ArgumentParser(description="Opt-in typed physical candidate ingress; no HTML or release qualification.")
    parser.add_argument("plan", type=Path)
    parser.add_argument("claims", type=Path)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--plan-sha256", required=True)
    styled_options = parser.add_mutually_exclusive_group()
    styled_options.add_argument("--styled", action="store_true", help="Allow only the nonpublishing styled profile.")
    styled_options.add_argument("--styled-scoped", action="store_true", help="Allow only the no-home private rehearsal.")
    parser.add_argument("--source-placement", type=Path, help="Private preindex approved source-policy join")
    parser.add_argument("--source-placement-sha256")
    parser.add_argument("--source-placement-v2", action="store_true",
                        help="Explicit opt-in to the scoped nonoperative catalog source join")
    parser.add_argument("--source-inventory-directory", type=Path)
    opts = parser.parse_args()

    def pairs(seq):
        value = dict(seq)
        require(len(value) == len(seq), "duplicate JSON keys")
        return value

    def load(path, pin=None, cap=INPUT_CAP):
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd, "rb") as f:
            require(stat.S_ISREG(os.fstat(fd).st_mode), "not an ordinary JSON input")
            raw = f.read(cap + 1)
        require(0 < len(raw) <= cap, "JSON input size limit")
        if pin is not None:
            require(SHA.fullmatch(pin) and hashlib.sha256(raw).hexdigest() == pin, "wrong independent plan digest")
        return json.loads(raw.decode("utf-8"), object_pairs_hook=pairs)

    try:
        plan = load(opts.plan, opts.plan_sha256)
        require(opts.styled == (type(plan) is dict and plan.get("schema") == STYLED_SCHEMA)
                and opts.styled_scoped == (type(plan) is dict and plan.get("schema") == STYLED_SCOPED_SCHEMA),
                "styled profile requires matching explicit flag")
        require(len({bool(opts.source_placement), bool(opts.source_placement_sha256),
                     bool(opts.source_inventory_directory)}) == 1,
                "source placement, independently approved digest and inventory directory are required together")
        policy = load(opts.source_placement, opts.source_placement_sha256) if opts.source_placement else None
        require(not opts.source_placement or type(policy) is dict, "expected explicit source placement policy")
        def inventory(title, pin):
            return load(opts.source_inventory_directory / f"title-{title}.json", pin, 3 * 1024 * 1024)

        print(json.dumps(physical_ingress(plan, load(opts.claims), opts.archive,
                                         source_policy=policy, plan_pin=opts.plan_sha256,
                                         inventory_loader=inventory, source_catalog_v2=opts.source_placement_v2), sort_keys=True))
    except (ValueError, OSError, RecursionError) as exc:
        parser.exit(1, f"Typed candidate refused: {exc}\n")


if __name__ == "__main__":
    typed_cli()
