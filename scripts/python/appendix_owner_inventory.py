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


def owners(node, loc, parents, records):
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
        elif kind in CONTAINERS:
            owners(child, path, [*parents, metadata(child, path)], records)
        elif any(x.tag.rsplit("}", 1)[-1] in ROLES for x in child.iter()):
            raise ValueError(f"Unqualified appendix owner container at {path}")


def read_member(name, raw, pin):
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
    if [text(one(meta, tag)) for tag in (NS + "docNumber", NS + "docPublicationName", DC + "type", DC + "publisher")] != [title, "Online@" + EDITION[3:], "USCTitleAppendix", "OLRC"]:
        raise ValueError(f"Wrong publisher edition/member identity: {name}")
    number = one(app, NS + "num")
    heading = one(app, NS + "heading")
    if number.get("value") != title:
        raise ValueError(f"Wrong appendix number: {name}")
    app_path = locator("/*", list(root).index(app) + 1)
    rows = []
    owners(app, app_path, [], rows)
    counts = {}
    seen = set()
    for record in rows:
        oid = record["publisherId"]
        if oid in seen:
            raise ValueError(f"Duplicate source owner in {name}")
        seen.add(oid)
        kind = record["role"]
        counts[kind] = counts.get(kind, 0) + 1
    if counts != required:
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
    return result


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
