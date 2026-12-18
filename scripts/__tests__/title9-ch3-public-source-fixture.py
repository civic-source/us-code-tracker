"""Bounded public OLRC witness; exercises the protected ownerless Notes event model only."""
from copy import deepcopy
import json
from pathlib import Path
import runpy
import sys

NS = "http://xml.house.gov/schemas/uslm/1.0|"
CH = "/us/usc/t9/ch3"
TITLE = "id7c9e5670-76cd-11f0-b8ae-e369934592a4"
CHAPTER = "id7ca5820d-76cd-11f0-b8ae-e369934592a4"
WRAPPER = "id7ca5820f-76cd-11f0-b8ae-e369934592a4"
EDITORIAL = "id7ca58210-76cd-11f0-b8ae-e369934592a4"
AMENDMENTS = "id7ca58211-76cd-11f0-b8ae-e369934592a4"
SECTION = "id7ca5821c-76cd-11f0-b8ae-e369934592a4"
MEMBER = "817af17f4d426b6fa4a3c561cb4a22591cb6ff53f7c7ca5101ca4a587589ca2e"


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def children(node, name, attrs):
    require(type(node) is dict and node.keys() == {"qname", "attrs", "children"}
            and node["qname"] == NS + name and node["attrs"] == attrs
            and type(node["children"]) is list, "changed native " + name)
    return node["children"]


def project(root):
    lf1, head, lf2, amendment, lf3 = children(root, "notes", {"id": WRAPPER, "type": "uscNote"})
    require((lf1, lf2, lf3) == ("\n",) * 3, "changed wrapper tails")
    h, = children(head, "note", {"id": EDITORIAL, "role": "crossHeading",
                                "style": "-uslm-lc:I74", "topic": "editorialNotes"})
    b, = children(h, "heading", {"class": "centered"})
    editorial, = children(b, "b", {})
    h, p, lf = children(amendment, "note", {"id": AMENDMENTS, "style": "-uslm-lc:I74", "topic": "amendments"})
    require(lf == "\n", "changed amendment tail")
    amendments, = children(h, "heading", {"class": "centered smallCaps"})
    atoms = []
    for x in children(p, "p", {"class": "indent0", "style": "-uslm-lc:I21"}):
        if type(x) is str:
            atoms.append({"kind": "text", "text": x})
        else:
            name, key = ("date", "date") if x["qname"] == NS + "date" else ("ref", "href")
            value = x["attrs"][key]
            label, = children(x, name, {key: value})
            atoms.append({"kind": name, key: value, "text": label})
    return {"id": WRAPPER, "notes": [
        {"id": EDITORIAL, "topic": "editorialNotes", "role": "crossHeading", "heading": editorial},
        {"id": AMENDMENTS, "topic": "amendments", "role": None, "heading": amendments, "paragraphs": [atoms]},
    ]}


def check(native, event_model):
    # Independent literal expectations, not produced by the collector.
    expected_atoms = [
        {"kind": "text", "text": "2022—"},
        {"kind": "ref", "text": "Pub. L. 117–90, § 2(b)(2)(B)", "href": "/us/pl/117/90/s2/b/2/B"},
        {"kind": "text", "text": ", "},
        {"kind": "date", "text": "Mar. 3, 2022", "date": "2022-03-03"},
        {"kind": "text", "text": ", "},
        {"kind": "ref", "text": "136 Stat. 27", "href": "/us/stat/136/27"},
        {"kind": "text", "text": ", substituted “Application” for “Chapter 1; residual application” in item 307."},
    ]
    value = project(native)
    require(value["notes"][1]["paragraphs"] == [expected_atoms], "changed seven ordered amendment atoms")
    require([n["heading"] for n in value["notes"]] == ["Editorial Notes", "Amendments"], "changed native heading")
    events = event_model(value)
    require([(e[1], e[2]) for e in events if e[0] == "start"] == [
        ("section", {"id": WRAPPER, "aria-labelledby": WRAPPER + "-heading"}),
        ("h2", {"id": WRAPPER + "-heading"}),
        ("div", {"id": EDITORIAL, "data-note-topic": "editorialNotes", "data-note-role": "crossHeading"}),
        ("h3", {}), ("b", {}),
        ("div", {"id": AMENDMENTS, "data-note-topic": "amendments"}), ("h4", {}), ("p", {}),
        ("span", {"data-source-locator": "/us/pl/117/90/s2/b/2/B"}),
        ("time", {"datetime": "2022-03-03"}),
        ("span", {"data-source-locator": "/us/stat/136/27"}),
    ], "changed ownerless presentation event roles")
    require([e[1] for e in events if e[0] == "text"] ==
            ["Chapter notes", "Editorial Notes", "Amendments"] +
            [" ".join(a["text"].split()) for a in expected_atoms], "changed ownerless presentation text")


def swapped(xs, i, j):
    xs[i], xs[j] = xs[j], xs[i]


def main():
    fixture = json.loads(Path(sys.argv[2]).read_text(encoding="utf-8"))
    p, n = fixture["provenance"], fixture["native"]
    require((p["edition"], p["member"], p["memberBytes"], p["memberSha256"]) ==
            ("PL 119-154", "usc09.xml", 109532, MEMBER), "wrong public source provenance")
    ancestry = [
        ("uscDoc", "/us/usc/t9", None, 0), ("main", None, None, 1),
        ("title", "/us/usc/t9", TITLE, 0), ("chapter", CH, CHAPTER, 8),
    ]
    for key, extra in [
        ("chapterSourceAncestry", []), ("chapterNotesAncestry", [("notes", None, WRAPPER, 3)]),
        ("section303NativeAncestry", [("section", "/us/usc/t9/s303", SECTION, 6)]),
    ]:
        require(n[key] == [{"qname": NS + q, "identifier": i, "id": ident, "ordinal": o}
                           for q, i, ident, o in ancestry + extra], "changed " + key)
    for key, num, printed, heading in [
        ("chapterLabels", "3", "CHAPTER 3—", "INTER-AMERICAN CONVENTION ON INTERNATIONAL COMMERCIAL ARBITRATION"),
        ("section303Labels", "303", "§ 303.", " Order to compel arbitration; appointment of arbitrators; locale"),
    ]:
        a, b = n[key]
        require(children(a, "num", {"value": num}) == [printed]
                and children(b, "heading", {}) == [heading], "changed " + key)
    event_model = runpy.run_path(sys.argv[1])["chapter_note_events"]
    root = n["nativeNotes"]
    check(root, event_model)
    for mutate, reason in [
        (lambda r, a: a[3]["attrs"].update(date="2022-03-04"), "changed seven ordered amendment atoms"),
        (lambda r, a: a[1]["attrs"].update(href="/us/pl/117/90/s2/b/1/C"), "changed seven ordered amendment atoms"),
        (lambda r, a: a[1].update(qname="urn:foreign|ref"), "changed native ref"),
        (lambda r, a: swapped(a, 1, 5), "changed seven ordered amendment atoms"),
        (lambda r, a: swapped(r["children"], 1, 3), "changed native note"),
    ]:
        changed = deepcopy(root)
        mutate(changed, changed["children"][3]["children"][1]["children"])
        try:
            check(changed, event_model)
        except ValueError as e:
            require(str(e) == reason, "unexpected rejection: " + str(e))
        else:
            raise ValueError("accepted changed public source witness")
    print("public Title 9 Chapter 3 Notes model and five mutations; no routes or rendering")


if __name__ == "__main__":
    main()
