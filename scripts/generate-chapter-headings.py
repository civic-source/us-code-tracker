"""Generate Tracker's Title 18 chapter navigation from pinned OLRC USLM archives."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import xml.etree.ElementTree as ET
import zipfile

NS = {"u": "http://xml.house.gov/schemas/uslm/1.0"}
# Both the whole archive and exact member are checked before parsing or emitting output.
SOURCES = {
    "pl-119-142": (
        "https://uscode.house.gov/download/releasepoints/us/pl/119/142/xml_usc18@119-142.zip",
        "14d9cf0ecaeb557246546fb837d2fa2e0871ae0d73e27ab8ea954d0f1de57836",
        "d7cee2875371e43ada68ec936bc43fe5e8be62b86fa8175cabd8c80c261232c2",
    ),
    "pl-119-154": (
        "https://uscode.house.gov/download/releasepoints/us/pl/119/154/xml_uscAll@119-154.zip",
        "c86f7ded723834e42a5daad41b7f1d30d93435d83587e8dbdf309b33b00c2b4e",
        "1ce4a9e0431b93302168b3d6146c5862e09ce95a70e9e1b529fd26ffbc41b7c2",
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
    if not label or label.count("[") != label.count("]"):
        return ""
    return {"label": label, "bracketed": True} if bracketed else label


def read_headings(archive: Path, archive_sha: str, member_sha: str) -> dict[str, str | dict[str, str | bool]]:
    with archive.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != archive_sha:
            raise ValueError(f"Unexpected OLRC archive digest: {archive.name}")
        stream.seek(0)
        with zipfile.ZipFile(stream) as zf:
            members = [info for info in zf.infolist() if Path(info.filename).name == "usc18.xml"]
            if len(members) != 1:
                raise ValueError("Expected exactly one Title 18 XML member")
            xml = zf.read(members[0])
    if hashlib.sha256(xml).hexdigest() != member_sha:
        raise ValueError("Unexpected Title 18 XML digest")
    title = ET.fromstring(xml).find("./u:main/u:title", NS)
    if title is None or title.get("identifier") != "/us/usc/t18":
        raise ValueError("Expected official Title 18 root")
    chapters = title.findall("./u:chapter", NS) + title.findall("./u:part/u:chapter", NS)
    if not chapters:
        raise ValueError("No direct structural chapters found")
    headings: dict[str, list[str | dict[str, str | bool]]] = {}
    for chapter in chapters:
        number = chapter.find("./u:num", NS)
        value = number.get("value", "") if number is not None else ""
        identifier = chapter.get("identifier", "")
        if not re.fullmatch(r"[0-9]+[A-Z]*", value) or not re.fullmatch(
            r"/us/usc/t18/(?:pt[A-Za-z0-9]+/)?ch" + re.escape(value), identifier
        ):
            raise ValueError(f"Unexpected chapter owner: {identifier}")
        heading = chapter.find("./u:heading", NS)
        label = " ".join("".join(heading.itertext()).split()) if heading is not None else ""
        number_text = "".join(number.itertext()).strip() if number is not None else ""
        headings.setdefault(value.lower(), []).append(source_label(number_text, label))
    return {k: labels[0] for k, labels in sorted(headings.items()) if len(labels) == 1 and labels[0]}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    for release in SOURCES:
        parser.add_argument("--" + release, required=True, type=Path)
    parser.add_argument("--check", action="store_true")
    args = vars(parser.parse_args())
    result = {}
    for release, (url, archive_sha, member_sha) in SOURCES.items():
        result[release] = {
            "sourceUrl": url,
            "archiveSha256": archive_sha,
            "memberSha256": member_sha,
            "headings": {"18": read_headings(args[release.replace("-", "_")], archive_sha, member_sha)},
        }
    serialized = json.dumps(result, ensure_ascii=False, indent=2) + "\n"
    if args["check"]:
        if OUTPUT.read_text(encoding="utf-8") != serialized:
            raise SystemExit("Chapter heading catalog differs from pinned OLRC XML")
    else:
        OUTPUT.write_text(serialized, encoding="utf-8")


if __name__ == "__main__":
    main()
