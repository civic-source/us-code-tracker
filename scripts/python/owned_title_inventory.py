"""Make an independent USLM title ownership witness, never a release approval."""
import argparse
import hashlib
import json
import os
import re
import stat
import xml.etree.ElementTree as ET
from pathlib import Path

NS = "{http://xml.house.gov/schemas/uslm/1.0}"
MAX_XML_BYTES = 128 * 1024 * 1024
CONTAINERS = {NS + name for name in (
    "chapter", "division", "level", "part", "subchapter", "subdivision", "subpart", "subtitle",
)}
EDITORIAL = {NS + name for name in ("note", "notes", "heading", "subheading", "sourceCredit", "toc", "num")}
COORDINATE = re.compile(r"[0-9][A-Za-z0-9]*(?:[-–][A-Za-z0-9]+)*")


def require_one(node, local):
    elements = node.findall(NS + local)
    if len(elements) != 1:
        raise ValueError(f"Expected one publisher {local}")
    return elements[0]


def section_owners(node, chapter=None):
    for child in node:
        if child.tag == NS + "section":
            yield child, chapter
        elif child.tag in CONTAINERS:
            yield from section_owners(child, child if child.tag == NS + "chapter" else chapter)
        elif child.tag not in EDITORIAL and any(el.tag.rsplit("}", 1)[-1] == "section" for el in child.iter()):
            raise ValueError(f"Unclassified section-bearing branch: {child.tag}")


def disposition(identity, label, status, title_prefix, chapter, title):
    suffix = identity.removeprefix(title_prefix)
    if not identity.startswith(title_prefix):
        raise ValueError(f"Unexpected source owner: {identity}")
    if label == suffix and COORDINATE.fullmatch(label):
        if chapter is None:
            return "chapterless", None, None
        coordinate = require_one(chapter, "num").attrib["value"]
        if not COORDINATE.fullmatch(coordinate):
            raise ValueError("Unclassified chapter coordinate")
        path = f"statutes/title-{title}/chapter-{coordinate}/section-{label}.md"
        return "chapter", path.replace("–", "-"), None
    if status not in {"repealed", "omitted", "reserved", "transferred", "renumbered"}:
        raise ValueError(f"Unclassified nonoperative record: {identity}")
    if "..." in suffix:
        members = suffix.split("...")
        if len(members) == 2 and all(COORDINATE.fullmatch(x) for x in members) and label.replace(" through ", " to ") == " to ".join(members):
            return "range", None, members
    ids = identity.split(" ")
    members = [x.removeprefix(title_prefix) for x in ids]
    if len(ids) > 1 and all(x.startswith(title_prefix) for x in ids) and all(COORDINATE.fullmatch(x) for x in members):
        if len(set(members)) == len(members) and label == ", ".join(members):
            return "list", None, members
    raise ValueError(f"Unclassified grouped record: {identity}")


def read_source(source, pin):
    if not re.fullmatch(r"[0-9a-f]{64}", pin):
        raise ValueError("Invalid source XML digest pin")
    flags = os.O_RDONLY | getattr(os, "O_BINARY", 0) | getattr(os, "O_NONBLOCK", 0) | getattr(os, "O_NOFOLLOW", 0)
    with open(source, "rb", opener=lambda path, _: os.open(path, flags)) as xml:
        metadata = os.fstat(xml.fileno())
        if not stat.S_ISREG(metadata.st_mode):
            raise ValueError("Source XML must be a regular file")
        if metadata.st_size > MAX_XML_BYTES:
            raise ValueError("Source XML is oversized")
        data = xml.read(MAX_XML_BYTES + 1)
    if len(data) > MAX_XML_BYTES:
        raise ValueError("Source XML is oversized")
    if len(data) != metadata.st_size or hashlib.sha256(data).hexdigest() != pin:
        raise ValueError("Pinned source XML digest mismatch")
    if re.search(rb"<!\s*(?:DOCTYPE|ENTITY)\b", data, re.I):
        raise ValueError("Unsupported XML declaration")
    return data


def source_inventory(source, pin, title, release):
    data = read_source(source, pin)
    root = ET.fromstring(data.decode("utf-8"))
    if root.tag != NS + "uscDoc":
        raise ValueError("Unexpected OLRC namespace")
    publication = require_one(require_one(root, "meta"), "docPublicationName")
    if "".join(publication.itertext()).strip() != "Online@" + release.removeprefix("PL "):
        raise ValueError("Source release mismatch")
    title_el = require_one(require_one(root, "main"), "title")
    title_id = f"/us/usc/t{title}"
    if title_el.attrib.get("identifier") != title_id or require_one(title_el, "num").attrib.get("value") != title:
        raise ValueError("Source title mismatch")
    rows = {}
    for section, chapter in section_owners(title_el):
        publisher_id = section.attrib["id"]
        identifier = section.attrib["identifier"]
        label = require_one(section, "num").attrib["value"]
        status = section.attrib.get("status")
        kind, path, members = disposition(identifier, label, status, title_id + "/s", chapter, title)
        if not publisher_id or publisher_id in rows:
            raise ValueError(f"Missing or duplicate publisher owner: {publisher_id}")
        rows[publisher_id] = dict(
            publisherId=publisher_id, identifier=identifier, label=label,
            chapterIdentifier=chapter.attrib["identifier"] if chapter is not None else None,
            sourceStatus=status, disposition=kind, path=path, members=members,
        )
    if not rows:
        raise ValueError("Empty owner inventory")
    return dict(schema="usct.publisher-owner-inventory/v1", sourceSha256=pin, title=title,
                release=release, records=[rows[key] for key in sorted(rows)])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--xml", type=Path, required=True)
    parser.add_argument("--source-sha256", required=True)
    parser.add_argument("--title", required=True)
    parser.add_argument("--release", required=True)
    args = parser.parse_args()
    witness = source_inventory(args.xml, args.source_sha256, args.title, args.release)
    print(json.dumps(witness, sort_keys=True, separators=(",", ":"), ensure_ascii=False))


if __name__ == "__main__":
    main()
