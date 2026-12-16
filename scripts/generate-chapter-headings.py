"""Generate Tracker's regular-title chapter navigation from pinned OLRC USLM archives."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import xml.etree.ElementTree as ET
import zipfile

NS = {"u": "http://xml.house.gov/schemas/uslm/1.0"}
# The trusted, edition-specific archive is verified before processing any member.
SOURCES = {
    "pl-119-142": (
        "https://uscode.house.gov/download/releasepoints/us/pl/119/142/xml_uscAll@119-142.zip",
        "a216a8b0fc4ebc8500ae3c7dc626d9731804c00def2ba2e6e7900a0e34e856f0",
    ),
    "pl-119-154": (
        "https://uscode.house.gov/download/releasepoints/us/pl/119/154/xml_uscAll@119-154.zip",
        "c86f7ded723834e42a5daad41b7f1d30d93435d83587e8dbdf309b33b00c2b4e",
    ),
}
OUTPUT = Path(__file__).resolve().parents[1] / "apps/web/src/data/official-chapter-headings.json"


def source_label(number: str, label: str) -> str | dict[str, str | bool]:
    """USLM may open a bracket in the chapter number and close it in the heading."""
    if not label:
        return ""
    bracketed = number.startswith("[")
    if bracketed:
        if not label.endswith("]"):
            return ""
        label = label[:-1].rstrip()
    depth = 0
    for char in label:
        depth += (char == "[") - (char == "]")
        if depth < 0:
            return ""
    if not label or depth:
        return ""
    return {"label": label, "bracketed": True} if bracketed else label


TITLE_IDS = tuple(str(n) for n in range(1, 55) if n != 53)
APPENDIX_MEMBERS = {"usc05A.xml", "usc11a.xml", "usc18a.xml", "usc28a.xml", "usc50A.xml"}
STRUCTURAL = {f"{{{NS['u']}}}{tag}" for tag in ("subtitle", "part", "subpart", "division", "subdivision")}
CHAPTER = f"{{{NS['u']}}}chapter"
# The route's key grammar is narrower than USLM's. Do not truncate or alias a number.
ROUTE_CHAPTER = re.compile(r"[0-9]+[A-Za-z-]*")
Label = str | dict[str, str | bool]


def structural_chapters(parent: ET.Element):
    """Only recurse through title containers; notes and quoted statutes have no route owner."""
    for child in parent:
        if child.tag == CHAPTER:
            yield parent, child
        elif child.tag in STRUCTURAL:
            yield from structural_chapters(child)


def read_title(xml: bytes, title_id: str) -> tuple[dict[str, Label], list[dict]]:
    titles = ET.fromstring(xml).findall("./u:main/u:title", NS)
    root = f"/us/usc/t{title_id}"
    if len(titles) != 1 or titles[0].get("identifier") != root:
        raise ValueError(f"Expected one official Title {title_id} root")
    found: dict[str, list[tuple[str, Label]]] = {}
    holds = []
    for parent, chapter in structural_chapters(titles[0]):
        number = chapter.find("./u:num", NS)
        value = number.get("value", "") if number is not None else ""
        number_text = "".join(number.itertext()).strip() if number is not None else ""
        identifier = chapter.get("identifier") or ""
        parent_id = parent.get("identifier") or ""
        if not ROUTE_CHAPTER.fullmatch(value):
            holds.append({"number": value, "identifier": identifier, "numberText": number_text, "reason": "not-a-single-collected-chapter-key"})
            continue
        # Keep even invalid candidates in the route-key group so a second owner never wins by default.
        heading = chapter.find("./u:heading", NS)
        label = " ".join((heading.text or "").split()) if heading is not None and not len(heading) else ""
        anchored = (parent_id == root or parent_id.startswith(root + "/")) and identifier == parent_id + "/ch" + value
        found.setdefault(value.lower(), []).append((identifier, source_label(number_text, label) if anchored else ""))
    headings = {}
    for key, candidates in sorted(found.items()):
        if len(candidates) == 1 and candidates[0][1]:
            headings[key] = candidates[0][1]
        else:
            holds.append({"number": key, "identifiers": [x[0] for x in candidates], "reason": "ambiguous-owner" if len(candidates) != 1 else "no-safe-heading"})
    return headings, holds


def read_headings(archive: Path, archive_sha: str) -> tuple[dict, dict]:
    expected = {f"usc{int(n):02d}.xml": n for n in TITLE_IDS}
    with archive.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != archive_sha:
            raise ValueError(f"Unexpected OLRC archive digest: {archive.name}")
        stream.seek(0)
        with zipfile.ZipFile(stream) as zf:
            members = {Path(info.filename).name: info for info in zf.infolist()}
            if len(members) != len(zf.infolist()) or set(members) != set(expected) | APPENDIX_MEMBERS:
                raise ValueError("Unexpected regular/appendix XML archive inventory")
            headings, provenance = {}, {}
            for member, title in expected.items():
                data = zf.read(members[member])
                headings[title], holds = read_title(data, title)
                provenance[title] = {"memberSha256": hashlib.sha256(data).hexdigest(), "headings": len(headings[title]), "holds": holds}
    return headings, provenance


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    for release in SOURCES:
        parser.add_argument("--" + release, required=True, type=Path)
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--audit", type=Path)
    args = vars(parser.parse_args())
    result, evidence = {}, {}
    for release, (url, archive_sha) in SOURCES.items():
        headings, evidence[release] = read_headings(args[release.replace("-", "_")], archive_sha)
        result[release] = {
            "sourceUrl": url,
            "archiveSha256": archive_sha,
            "headings": headings,
        }
    if args["audit"]:
        args["audit"].write_text(json.dumps(evidence, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    serialized = json.dumps(result, ensure_ascii=False, indent=2) + "\n"
    if args["check"]:
        if OUTPUT.read_text(encoding="utf-8") != serialized:
            raise SystemExit("Chapter heading catalog differs from pinned OLRC XML")
    else:
        OUTPUT.write_text(serialized, encoding="utf-8")


if __name__ == "__main__":
    main()
