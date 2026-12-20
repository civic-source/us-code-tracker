"""Independently inventory pinned OLRC appendix owners; never produce routes or release evidence."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import xml.etree.ElementTree as ET
import zipfile

NS = "{http://xml.house.gov/schemas/uslm/1.0}"
DC = "{http://purl.org/dc/elements/1.1/}"
EDITION = "PL 119-154"
ARCHIVE_SHA = "c86f7ded723834e42a5daad41b7f1d30d93435d83587e8dbdf309b33b00c2b4e"
ARCHIVE_LIMIT = 128 * 1024 * 1024
MAX_MEMBER = 8 * 1024 * 1024
ROLES = {"section", "courtRule", "reorganizationPlan"}
CONTAINERS = {"article", "compiledAct", "courtRules", "level", "part", "reorganizationPlans", "title"}
EDITORIAL = {"note", "notes", "num", "heading", "subheading", "quotedContent", "toc", "sourceCredit"}
# member: (title, bytes, digest, counts of source-owned elements; not inferred from compiler output)
PINS = {
    "usc05A.xml": ("5a", 1610407, "8b229015ce070bacbbeb10bbc11f015474ab1e905f9d6bf23f32968fd5af95cb", {"section": 19, "reorganizationPlan": 107}),
    "usc11a.xml": ("11a", 2125502, "795676ac094f3519541a3b669fe7082528bf2f739eb75e3ee80de3ef4d9a98c2", {"courtRule": 230}),
    "usc18a.xml": ("18a", 2034700, "fcc5809f248e3b1cea51546bf65c2d961b2c5bf4ca567a76012f64aa38e6eda1", {"section": 27, "courtRule": 77}),
    "usc28a.xml": ("28a", 4671439, "b53a496849bb81beb50d02a7052907a2b9858284c2fe26f68547f1424553dd16", {"courtRule": 238}),
    "usc50A.xml": ("50a", 1627, "bd9b68af0fcc8d90752ab1c7a7792fdccb3fddaec4e89f3e9672e36c5624c62b", {}),
}


def sha(data):
    return hashlib.sha256(data).hexdigest()


def role(tag):
    return tag.removeprefix(NS) if tag.startswith(NS) else None


def text(node):
    return " ".join("".join(node.itertext()).split()) if node is not None else ""


def one(node, tag):
    nodes = node.findall(tag)
    if len(nodes) != 1:
        raise ValueError(f"Expected one direct {tag} element")
    return nodes[0]


def locator(base, position):
    return f"{base}/*[{position}]"


def metadata(node, loc):
    return {
        "role": role(node.tag), "identifier": node.get("identifier"), "publisherId": node.get("id"),
        "heading": text(node.find(NS + "heading")), "locator": loc,
    }


def owners(node, loc, parents, records, *, native_selected=None, _pair=None):
    for n, child in enumerate(node, 1):
        kind = role(child.tag)
        path = locator(loc, n)
        if kind in EDITORIAL:
            continue
        if kind in ROLES:
            row = metadata(child, path)
            number = child.find(NS + "num")
            row.update(
                declaredStatus=child.get("status"), displayLabel=text(number),
                numericValue=number.get("value") if number is not None else None, parents=parents,
            )
            if not row["publisherId"] or any(key.rsplit("}", 1)[-1] in {"id", "identifier", "status"} and key.startswith("{") for key in child.attrib):
                raise ValueError(f"Missing or qualified source-owner identity at {path}")
            records.append(row)
            if _pair is not None:
                _pair.append((row, child))
            if native_selected is not None and row["publisherId"] in native_selected:
                require_native(native_selected[row["publisherId"]] is None, "repeated native owner selection")
                native_selected[row["publisherId"]] = (row, child)
        elif kind in CONTAINERS:
            owners(child, path, [*parents, metadata(child, path)], records,
                   native_selected=native_selected, _pair=_pair)
        elif any(x.tag.rsplit("}", 1)[-1] in ROLES for x in child.iter()):
            raise ValueError(f"Unqualified appendix owner container at {path}")


def _read_member(name, raw, pin, *, native_selected=None, _pair=None):
    edition, pair = _pair if _pair is not None else (EDITION, None)
    title, size, digest, required = pin
    if size > MAX_MEMBER or len(raw) != size or sha(raw) != digest:
        raise ValueError(f"Wrong size/digest for appendix member {name}")
    source = raw.decode("utf-8")
    if re.search(r"<!\s*(?:DOCTYPE|ENTITY)\b", source, re.I):
        raise ValueError("DTD or entity declaration prohibited")
    root = ET.fromstring(source)
    if root.tag != NS + "uscDoc":
        raise ValueError("Expected direct USLM document root")
    meta, app = one(root, NS + "meta"), one(root, NS + "appendix")
    if any(child.tag not in {NS + "meta", NS + "appendix"} for child in root):
        raise ValueError("Unexpected sibling of publisher appendix")
    if [text(one(meta, tag)) for tag in (NS + "docNumber", NS + "docPublicationName", DC + "type", DC + "publisher")] != [title, "Online@" + edition[3:], "USCTitleAppendix", "OLRC"]:
        raise ValueError(f"Wrong publisher edition/member identity: {name}")
    number = one(app, NS + "num")
    heading = one(app, NS + "heading")
    if number.get("value") != title:
        raise ValueError(f"Wrong appendix number: {name}")
    app_path = locator("/*", list(root).index(app) + 1)
    rows = []
    owners(app, app_path, [], rows, native_selected=native_selected, _pair=pair)
    counts = {}
    seen = set()
    for record in rows:
        oid = record["publisherId"]
        if oid in seen:
            raise ValueError(f"Duplicate source owner in {name}")
        seen.add(oid)
        kind = record["role"]
        counts[kind] = counts.get(kind, 0) + 1
    if (pair is None or required is not None) and counts != required:
        raise ValueError(f"Source owner census differs for {name}: {counts}")
    result = {"member": name, "title": title, "memberSha256": digest, "memberBytes": size,
              "owners": rows, "roleCounts": counts}
    if title == "50a":
        if rows or app.get("id") or app.get("identifier"):
            raise ValueError("Title 50 Appendix notice is not a statute owner")
        paragraphs = [
            text(p) for lane in (NS + "note", NS + "notes")
            for outer in app.findall(lane) for p in outer.iter(NS + "p")
        ]
        if not paragraphs or not all(paragraphs):
            raise ValueError("Missing publisher notice paragraphs")
        result["notice"] = {"role": "document-notice", "locator": app_path,
                            "displayLabel": text(number), "heading": text(heading), "paragraphs": paragraphs}
    if pair is not None:
        return root, pair
    return result, (metadata(app, app_path) if native_selected is not None else None)


def _read_title18a_edition_pair_member(raw, *, edition):
    """Private candidate comparison only; no generic edition/size/digest selector."""
    from zlib import crc32

    if edition == "119-154":
        pin, crc = PINS["usc18a.xml"], 0xaf5540f7
    elif edition == "119-162not155":
        pin = ("18a", 2034712,
               "06bbd4cf1ce9b567d85a5a34a723fd00d2f94c2b8830750b9ab1af7b52bde388", None)
        crc = 0xc0819bf3
    else:
        raise ValueError("Unsupported Title 18A pair edition")
    if type(raw) is not bytes or len(raw) != pin[1] or crc32(raw) != crc or sha(raw) != pin[2]:
        raise ValueError("Wrong Title 18A pair member")
    return _read_member("usc18a.xml", raw, pin, _pair=("PL " + edition, []))


def read_member(name, raw, pin):
    return _read_member(name, raw, pin)[0]



# Private optional input boundary. No default call site, CLI, file I/O or release role.
_NATIVE_BATCH_PIN = "e80101afee3224e42583148382e1f4f585e8501491a3a65f45251bde7a7564a9"
_NATIVE_WIRE = "sorted-compact-utf8-no-lf-reduced-ancestry-owner-exterior-tail-excluded-v1"
_NATIVE_COHORT_PIN = "e4e26b1a24000112cd22267b436529feb0e5b8e6703f725769599464f609d13d"
_NATIVE_SOURCE_CENSUS = "6b6958c9b221b2c3cc168f7a55b94b3ba173ade9dca957af7e6691dc7c784a8c"
_NATIVE_REGISTRY = "0709f9cbf5fc2fb34cae4b43928b64f33dfe8f9628117f53fb40f840b3fcd868"
_NATIVE_SHA = re.compile(r"[0-9a-f]{64}")
_NATIVE_OWNER = re.compile(r"id[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}")


def require_native(ok, message):
    if not ok:
        raise ValueError(message)


def _native_wire(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":"),
                      allow_nan=False).encode("utf-8")


def _unique_source_pairs(pairs):
    obj = dict(pairs)
    require_native(len(obj) == len(pairs), "duplicate native batch key")
    return obj


def _native_batch(raw, expected_pin):
    require_native(type(raw) is bytes and 0 < len(raw) <= 16 * 1024 and
                   expected_pin == _NATIVE_BATCH_PIN and sha(raw) == expected_pin, "wrong detached native batch")
    batch = json.loads(raw.decode("utf-8"), object_pairs_hook=_unique_source_pairs)
    require_native(type(batch) is dict and _native_wire(batch) == raw and
        set(batch) == {"schema", "edition", "member", "memberBytes", "memberSha256", "censusSha256",
                       "registrySha256", "routeListSha256", "nativeWire", "historicHeld",
                       "typedAdmission", "candidateOnly", "releaseEligible", "rows"} and
        batch["schema"] == "usct.appendix-native-observation-digests/v1" and batch["edition"] == "Online@119-154" and
        batch["member"] == "usc18a.xml" and batch["memberBytes"] == PINS["usc18a.xml"][1] and
        batch["memberSha256"] == PINS["usc18a.xml"][2] and batch["censusSha256"] == _NATIVE_SOURCE_CENSUS and
        batch["registrySha256"] == _NATIVE_REGISTRY and batch["routeListSha256"] == _NATIVE_COHORT_PIN and
        batch["nativeWire"] == _NATIVE_WIRE and batch["historicHeld"] == 50 and
        batch["typedAdmission"] is False and batch["candidateOnly"] is True and batch["releaseEligible"] is False,
        "wrong detached native batch scope")
    rows = batch["rows"]
    require_native(type(rows) is list and len(rows) == 27, "wrong detached native owner count")
    for row in rows:
        require_native(type(row) is dict and set(row) == {"owner", "route", "nativeObservationSha256"} and
                       type(row["owner"]) is str and _NATIVE_OWNER.fullmatch(row["owner"]) and
                       type(row["route"]) is str and re.fullmatch(
                           r"appendix/pl-119-154/title-18a/criminal-procedure/rule-[a-z0-9-]+/index\.html", row["route"]) and
                       type(row["nativeObservationSha256"]) is str and
                       _NATIVE_SHA.fullmatch(row["nativeObservationSha256"]), "wrong detached native row")
    ordered = [[row["owner"], row["route"]] for row in rows]
    require_native(len({row[0] for row in ordered}) == len({row[1] for row in ordered}) == 27 and
                   sha(_native_wire(ordered)) == _NATIVE_COHORT_PIN, "wrong detached native cohort")
    return rows


def _native_observation(owner_row, node, appendix, budget):
    parents = [appendix, *owner_row["parents"], owner_row]
    require_native([row["role"] for row in parents] == ["appendix", "courtRules", "title", "courtRule"] and
        parents[0]["identifier"] == "/us/usc/t18a" and
        parents[1]["identifier"] == "/us/usc/t18a/courtRules/Crim" and
        all(type(row["publisherId"]) is str and _NATIVE_OWNER.fullmatch(row["publisherId"]) and
            type(row["identifier"]) is str and row["identifier"] for row in parents),
        "wrong native court-rule ancestry")
    ordinal = [int(value) for value in re.findall(r"/\*\[([1-9][0-9]*)\]", owner_row["locator"])]
    require_native(len(ordinal) == 4 and [row["locator"] for row in parents] ==
                   ["/*" + "".join(f"/*[{n}]" for n in ordinal[:i]) for i in range(1, 5)],
                   "wrong native court-rule ordinal")
    reduced = [{"qname": NS + row["role"], "attrs": {"id": row["publisherId"], "identifier": row["identifier"]}}
               for row in parents]

    def native(item, depth=0):
        budget[0] += 1
        require_native(depth <= 63 and budget[0] <= 100_000 and type(item.tag) is str, "native tree cap")
        require_native(len(item.attrib) <= 64 and sum(len(k)+len(v) for k,v in item.attrib.items()) <= 8192,
                       "native attribute cap")
        # Exterior owner tail is deliberately excluded by the independent wire.
        # Every descendant tail and all direct text stay byte-for-byte UTF-8.
        tail = None if depth == 0 else item.tail
        budget[1] += len((item.text or "").encode("utf-8")) + len((tail or "").encode("utf-8"))
        require_native(budget[1] <= 512 * 1024, "native text cap")
        return {"qname": item.tag, "attrs": dict(item.attrib), "text": item.text, "tail": tail,
                "children": [native(child, depth + 1) for child in item]}

    raw = _native_wire({"admitted": False, "ancestry": reduced, "ordinal": ordinal, "owner": native(node)})
    require_native(0 < len(raw) <= 256 * 1024, "native observation byte cap")
    return raw


def prepare_pinned_native_court_rules(raw_member, independent_batch_raw, *, expected_batch_sha256):
    """Pure retained bytes only. Candidate evidence, not typed admission or permission to save/serve."""
    expected = _native_batch(independent_batch_raw, expected_batch_sha256)
    require_native(type(raw_member) is bytes, "expected bounded immutable raw member")
    selected = dict.fromkeys(row["owner"] for row in expected)
    # Existing size/hash/metadata and complete 104-owner source inventory run
    # first, in the same ElementTree parse. Only selected node references retained.
    document, appendix = _read_member("usc18a.xml", raw_member, PINS["usc18a.xml"], native_selected=selected)
    source_order = [row["publisherId"] for row in document["owners"] if row["publisherId"] in selected]
    require_native(appendix is not None and source_order == list(selected) and
                   all(v is not None for v in selected.values()), "wrong selected native owner roster")

    budget = [0, 0]
    total = 0
    prepared = []
    for row in expected:
        metadata_row, item = selected[row["owner"]]
        observed = _native_observation(metadata_row, item, appendix, budget)
        total += len(observed)
        require_native(total <= 2 * 1024 * 1024 and sha(observed) == row["nativeObservationSha256"],
                       "pinned native observation mismatch: " + row["owner"])
        prepared.append((row["owner"], row["route"], observed))
    return tuple(prepared)


# Distinct opt-in, source-observation only profile for two current criminal rules.
_CURRENT_PAIR_PIN = "faae7cbb02a65d9aebdcbce93e678390e7f2db407b66b4b435a0576f1f569736"
_CURRENT_PAIR_EDITION = "119-162not155"
_CURRENT_PAIR_PREFIX = "/us/usc/t18a/courtRules/Crim/"
_CURRENT_PAIR_ROUTES = {
    _CURRENT_PAIR_PREFIX + f"rule{number}":
        f"appendix/pl-{_CURRENT_PAIR_EDITION}/title-18a/criminal-procedure/rule-{number}/index.html"
    for number in (2, 8)
}


def _current_pair_batch(raw, expected_pin):
    require_native(type(raw) is bytes and 0 < len(raw) <= 4 * 1024 and
                   expected_pin == _CURRENT_PAIR_PIN and sha(raw) == expected_pin,
                   "wrong detached current appendix pair")
    batch = json.loads(raw.decode("utf-8"), object_pairs_hook=_unique_source_pairs)
    require_native(type(batch) is dict and set(batch) == {
        "schema", "edition", "member", "memberBytes", "memberSha256", "ownerCount", "criminalRuleCount",
        "candidateOnly", "releaseEligible", "typedAdmission", "rows",
    } and _native_wire(batch) == raw and
        batch["schema"] == "usct.appendix-current-native-pair/v1" and
        batch["edition"] == "Online@" + _CURRENT_PAIR_EDITION and batch["member"] == "usc18a.xml" and
        batch["memberBytes"] == 2034712 and type(batch["memberSha256"]) is str and
        _NATIVE_SHA.fullmatch(batch["memberSha256"]) and
        batch["ownerCount"] == 104 and batch["criminalRuleCount"] == 77 and
        batch["candidateOnly"] is True and batch["releaseEligible"] is False and
        batch["typedAdmission"] is False, "wrong detached current pair scope")
    rows = batch["rows"]
    require_native(type(rows) is list and len(rows) == len(_CURRENT_PAIR_ROUTES), "wrong detached current pair count")
    owners = set()
    for row, (identifier, route) in zip(rows, _CURRENT_PAIR_ROUTES.items(), strict=True):
        require_native(type(row) is dict and set(row) == {
            "identifier", "owner", "ordinal", "route", "observationSha256",
        } and row["identifier"] == identifier and row["route"] == route and
            type(row["owner"]) is str and _NATIVE_OWNER.fullmatch(row["owner"]) and row["owner"] not in owners and
            type(row["ordinal"]) is list and len(row["ordinal"]) == 4 and
            all(type(n) is int and n > 0 for n in row["ordinal"]) and
            type(row["observationSha256"]) is str and _NATIVE_SHA.fullmatch(row["observationSha256"]),
            "wrong detached current pair row")
        owners.add(row["owner"])
    return batch


def prepare_pinned_current_criminal_rule_pair(raw_member, independent_batch_raw, *, expected_batch_sha256):
    """Verify the two detached native observations, not typed or route admission.

    Accepts held bytes only, performs no filesystem or network I/O, and preserves the
    separate historical profile. Other criminal rules stay explicitly held.
    """
    expected = _current_pair_batch(independent_batch_raw, expected_batch_sha256)
    root, all_owners = _read_title18a_edition_pair_member(raw_member, edition=_CURRENT_PAIR_EDITION)
    require_native(sha(raw_member) == expected["memberSha256"] and len(all_owners) == expected["ownerCount"],
                   "current pair member census differs")
    app = one(root, NS + "appendix")
    appendix = metadata(app, locator("/*", list(root).index(app) + 1))
    criminal = [(row, node) for row, node in all_owners if row["role"] == "courtRule" and
                isinstance(row["identifier"], str) and row["identifier"].startswith(_CURRENT_PAIR_PREFIX)]
    require_native(len(criminal) == expected["criminalRuleCount"] and
                   len({row["identifier"] for row, _ in criminal}) == len(criminal),
                   "current criminal-rule source census differs")
    candidates = {row["identifier"]: row for row in expected["rows"]}
    budget, selected, held = [0, 0], [], []
    for row, node in criminal:
        identifier = row["identifier"]
        expected_row = candidates.get(identifier)
        if expected_row is None:
            held.append((row["publisherId"], identifier, "not-qualified-by-current-pair"))
            continue
        observation = _native_observation(row, node, appendix, budget)
        ordinal = json.loads(observation)["ordinal"]
        require_native(row["publisherId"] == expected_row["owner"] and ordinal == expected_row["ordinal"] and
                       sha(observation) == expected_row["observationSha256"],
                       "current pair observation differs")
        selected.append((row["publisherId"], expected_row["route"], observation))
    require_native([e[0] for e in selected] == [e["owner"] for e in expected["rows"]] and
                   len(held) == expected["criminalRuleCount"] - len(expected["rows"]),
                   "current pair order or coverage differs")
    return {"candidateOnly": True, "releaseEligible": False, "typedAdmission": False,
            "selected": tuple(selected), "heldCriminalRules": tuple(held),
            "outsideCriminalRuleScope": len(all_owners) - len(criminal)}


def appendix_members(archive):
    matches = [entry for entry in archive.infolist() if re.search(r"(^|[/\\])usc\d{2}a\.xml$", entry.filename, re.I)]
    if sorted(entry.filename for entry in matches) != sorted(PINS):
        raise ValueError("Missing, extra, duplicate, or mis-cased official appendix ZIP member")
    for entry in sorted(matches, key=lambda row: row.filename.lower()):
        pin = PINS[entry.filename]
        if entry.is_dir() or entry.file_size != pin[1] or entry.file_size > MAX_MEMBER:
            raise ValueError(f"Wrong archive member size: {entry.filename}")
        with archive.open(entry) as f:
            raw = f.read(MAX_MEMBER + 1)
        yield read_member(entry.filename, raw, pin)


def read_archive(path):
    def opener(filename, _):
        return os.open(filename, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with open(path, "rb", opener=opener) as archive:
        info = os.fstat(archive.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_size > ARCHIVE_LIMIT:
            raise ValueError("Expected bounded regular publisher ZIP")
        data = archive.read(ARCHIVE_LIMIT + 1)
    if len(data) != info.st_size or sha(data) != ARCHIVE_SHA:
        raise ValueError("Publisher ZIP digest mismatch")
    import io
    with zipfile.ZipFile(io.BytesIO(data)) as zf:
        return list(appendix_members(zf))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", required=True, type=Path)
    args = parser.parse_args()
    docs = read_archive(args.archive)
    print(json.dumps({
        "schema": "usct.appendix-expected-owner-inventory/v1", "edition": EDITION,
        "sourceArchiveSha256": ARCHIVE_SHA, "candidateOnly": True, "releaseEligible": False,
        "documents": docs, "expectedOwnerCount": sum(len(doc["owners"]) for doc in docs),
    }, ensure_ascii=False, sort_keys=True, separators=(",", ":")))


if __name__ == "__main__":
    main()
