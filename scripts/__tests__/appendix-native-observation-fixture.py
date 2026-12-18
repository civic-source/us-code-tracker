"""Private, pure native wire test. argv: module, exact detached result transcript, Rule 2 decoded observation."""
from pathlib import Path
import copy
import json
import runpy
import sys
import xml.etree.ElementTree as ET

module = runpy.run_path(sys.argv[1])
transcript = Path(sys.argv[2]).read_bytes()
if len(transcript) != 6702 or module["sha"](transcript) != "c8549c69166dc8d0e796fc87b2db23b7bdfc0bb3645d29faa0b8b31bcd2b5af5":
    raise ValueError("Wrong independently observed digest transcript")
raw, line_pin, end = transcript.split(b"\n")
if end or line_pin != module["sha"](raw).encode("ascii"):
    raise ValueError("Wrong detached digest transcript envelope")
verify_batch = module["_native_batch"]
pin = "e80101afee3224e42583148382e1f4f585e8501491a3a65f45251bde7a7564a9"
rows = verify_batch(raw, pin)
wire, sha = module["_native_wire"], module["sha"]


def refuse(fn, phrase):
    try:
        fn()
    except ValueError as error:
        if phrase == str(error):
            return
        raise
    raise ValueError("Accepted wrong private native test input")


swapped = json.loads(raw)
swapped["rows"][0], swapped["rows"][1] = swapped["rows"][1], swapped["rows"][0]
bad = wire(swapped)
refuse(lambda: verify_batch(bad, sha(bad)), "wrong detached native batch")
refuse(lambda: verify_batch(raw + b" " * 16384, pin), "wrong detached native batch")

captured = json.loads(Path(sys.argv[3]).read_bytes())


def element(leaf):
    node = ET.Element(leaf["qname"], leaf["attrs"])
    node.text, node.tail = leaf["text"], leaf["tail"]
    for child in leaf["children"]:
        node.append(element(child))
    return node


source = []
for i, ancestor in enumerate(captured["ancestry"], 1):
    source.append({"role": ancestor["qname"].split("}")[1], "publisherId": ancestor["attrs"]["id"],
                   "identifier": ancestor["attrs"]["identifier"],
                   "locator": "/*" + "".join(f"/*[{n}]" for n in captured["ordinal"][:i])})
appendix, court_rules, parent, owner = source
owner["parents"] = [court_rules, parent]
root = element(captured["owner"])
observe = module["_native_observation"]
observed = observe(owner, root, appendix, [0, 0])
if sha(observed) != rows[0]["nativeObservationSha256"]:
    raise ValueError("Existing independent Rule 2 native digest differs")
# Real decoded source atoms, synthetic ElementTree reconstruction; no publisher raw parse.
outside = copy.deepcopy(root)
outside.tail = "OUTSIDE THE VERIFIED SCOPE"
if observe(owner, outside, appendix, [0, 0]) != observed:
    raise ValueError("Exterior tail leaked into the native observation wire")
changed = copy.deepcopy(root)
leaf = changed[4][0][1]
leaf.text = "\u00a0" + leaf.text
if sha(observe(owner, changed, appendix, [0, 0])) == rows[0]["nativeObservationSha256"]:
    raise ValueError("Native UTF-8 whitespace was silently discarded")
refuse(lambda: observe(owner, root, appendix, [100000, 0]), "native tree cap")
# Synthetic legacy-only comparator tests the old read_member return shape.
legacy = b"""<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"
  xmlns:dc="http://purl.org/dc/elements/1.1/">
<meta><docNumber>50a</docNumber><docPublicationName>Online@119-154</docPublicationName>
<dc:type>USCTitleAppendix</dc:type><dc:publisher>OLRC</dc:publisher></meta>
<appendix><num value="50a">50A</num><heading>Legacy test notice</heading>
<note><p>First legacy paragraph.</p></note><notes><note><p>Second legacy paragraph.</p></note></notes>
</appendix></uscDoc>"""
legacy_pin = ("50a", len(legacy), sha(legacy), {})
legacy_result = module["read_member"]("usc50A.xml", legacy, legacy_pin)
if legacy_result != {
    "member":"usc50A.xml", "title":"50a", "memberSha256":sha(legacy), "memberBytes":len(legacy),
    "owners":[], "roleCounts":{}, "notice":{"role":"document-notice", "locator":"/*/*[2]",
        "displayLabel":"50A", "heading":"Legacy test notice",
        "paragraphs":["First legacy paragraph.", "Second legacy paragraph."]},
}:
    raise ValueError("Legacy inventory return shape changed")
print("private native observation wire; existing Rule 2 digest and mutation diagnostics only")
