# Two scoped opinion citations

**United States v. Mingo Flores**, 336 F.3d 760 (8th Cir.), is row 554 of the archived COLD historical sample. The sample records a filing date of August 25, 2003. Harvard Library Innovation Lab prepared COLD with Free Law Project. The pinned dataset card declares CC0-1.0 and links to the historical JSONL sample. The exporter joins opinions to the opinion-cluster ID, retained as case ID 782784 here. [COLD data card](https://huggingface.co/datasets/harvard-lil/cold-cases/blob/5d8d0d8457ef63b6463af9737da21d3badd924ad/README.md) · [Pinned exporter](https://github.com/harvard-lil/cold-cases-export/blob/5907c8453ffdfb5a6798d4fb8cb8faebdfc1025f/cold_cases_export/export.py) · [Case](https://www.courtlistener.com/opinion/782784/united-states-v-mingo-flores/)

The scope comprises two selected occurrences in lead representation 9496239. The combined representation 782784 independently contains the same suspect literal and supplies an alternate witness outside that denominator. Its role comes from the source. These files contain only the selected literal strings and their offsets. Extractor candidates and target lookup provide no reviewed holding, interpretation or finding of source error.

| Representation | Half-open Unicode span | Original literal | Expanded PL 119-142 inventory |
| --- | --- | --- | --- |
| Lead | [2348, 2370) | `18 U.S.C. 841(b)(1)(A)` | No exact identifier. § 841(b) is a parent. |
| Lead | [12323, 12345) | `18 U.S.C. § 3553(c)(2)` | One exact identifier, `/us/usc/t18/s3553/c/2`. |
| Combined | [3068, 3090) | `18 U.S.C. 841(b)(1)(A)` | Alternate representation of the suspect literal. |

The [inventory](inventory.json) pins the capture and release, source object, exact record bytes including LF, producer and prior projection, original opinion roles, literal offsets, and complete decoded text digests. Use UTF-8 and Unicode codepoints without whitespace processing or normalization. The file, capture, court and target-edition dates describe different events.

## Verify a retained record

Use the **4,088,966-byte** archived bundle for the exact snapshot in the receipt. Verify its SHA-256 before selecting any archive members. Its original 12,907,287-byte source object and 269,191-byte projection are addressed by their SHA-256 under `objects/`. Both selected lead literals and the alternate literal reproduce the archived candidate matches’ case, opinion, field, decoded text digest and offsets. [Retained archive](https://github.com/civic-source/cap-citation-pipeline/releases/tag/precedent-data-af6d3b2ef9d22f24-13f38ee5491d7210)

From the fixture directory, set `OPINION_ARCHIVE` to the path to this retained bundle and run:

```sh
python3 - <<'PY'
import hashlib, json, os, tarfile
from pathlib import Path
h = lambda raw: hashlib.sha256(raw).hexdigest()
receipt = json.loads(Path("inventory.json").read_bytes())
src, case = receipt["source"], receipt["case"]
archive = Path(os.environ["OPINION_ARCHIVE"])
assert archive.stat().st_size == src["archiveByteLength"]
assert h(archive.read_bytes()) == src["archiveSha256"]
with tarfile.open(archive, "r:gz") as bundle:
    member = bundle.getmember("objects/" + src["sourceSha256"])
    assert member.isfile() and member.size == src["sourceByteLength"]
    raw = bundle.extractfile(member).read()
assert h(raw) == src["sourceSha256"]
row = raw.splitlines(keepends=True)[case["recordLine"] - 1]
start = case["recordStart"]
assert raw[start:start + case["recordByteLength"]] == row
assert h(row) == case["recordSha256"]
record = json.loads(row)
assert record["id"] == case["caseId"]
for key in ("primary", "alternate"):
    witness = receipt[key]
    opinion = record["opinions"][witness["opinionIndex"]]
    assert opinion["opinion_id"] == witness["opinionId"]
    text = opinion["opinion_text"]
    assert h(text.encode("utf-8")) == witness["textSha256"]
    excerpts = Path(witness["path"]).read_bytes()
    assert h(excerpts) == witness["sha256"]
    for span in json.loads(excerpts):
        assert text[span["start"]:span["end"]] == span["text"]
PY
```

## Verify target scope

Both inventories use the original Office of the Law Revision Counsel PL 119-142 Title 18 XML. Verify the archive and full member digests in `targetSource`. For each selected section, take the exact half-open **byte** range from that member, check its digest in `targets.<inventory>.ranges`, and compare those bytes with the selected XML. Both derived files retain original publisher metadata and enclosing title, part and chapter identities. The baseline retains § 841. The expanded subset adds § 3553 from the same member. The two target inventories support a reproducible recheck without changing the court text or claiming a change in law. [OLRC release](https://uscode.house.gov/download/releasepoints/us/pl/119/142/xml_usc18@119-142.zip)

A match identifies a literal target in PL 119-142. Applicability to this 2003 case remains unknown. The source’s `18` is preserved; neither an alternative title nor an editorial correction is inferred. The two retained source representations remain independently attributable. [Existing editorial investigation](https://github.com/civic-source/cap-citation-pipeline/issues/18)
