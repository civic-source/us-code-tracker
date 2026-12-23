"""Literal invented ordinary Derivation model and independently authored neutral binding."""
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import tempfile
from xml.etree import ElementTree as ET
import unittest
import zlib

from regular_ordinary_notes_oracle import issue_retained_ordinary_notes_plan, project

U = "http://xml.house.gov/schemas/uslm/1.0"
N = "{" + U + "}"
TITLE_LOC = "/us/usc/t54"
CHAPTER_LOC = TITLE_LOC + "/ch1"
EDITION = "PL 120-2"
ACT = "/us/act/1900-01-01/ch1/s1"
STAT = "/us/stat/1/2"
RUN_TEXT = "Before \u2000"
TITLE_ID = "id00000000-0000-0000-0000-000000000071"
CHAPTER_ID = "id00000000-0000-0000-0000-000000000072"


def uid(i):
    return f"id00000000-0000-0000-0000-{i:012d}"


def sha(raw):
    return sha256(raw).hexdigest()


def wire(value, ordered=False):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), sort_keys=not ordered).encode("utf-8")


def domain(prefix, value):
    return sha(prefix.encode("ascii") + b"\0" + wire(value, ordered=True))


def frame_events(i, note=None, *, href=ACT, tail="", note_role=None):
    ident = TITLE_LOC + f"/s{i}"
    events = [
        ["open", N+"section", [["id", uid(i)], ["identifier", ident]]],
        ["open", N+"num", [["value", str(i)]]], ["text", str(i)], ["close", N+"num"],
    ]
    if note:
        attrs = [["id", uid(i+20)], ["style", "-uslm-lc:I74"], ["topic", "derivation"]]
        if note_role:
            attrs.append(["role", note_role])
        events += [
            ["open", N+"notes", [["id", uid(i+10)], ["type", "uscNote"]]],
            ["open", N+"note", sorted(attrs)],
            ["open", N+"heading", [["class", "centered smallCaps"]]], ["text", "Derivation"], ["close", N+"heading"],
            ["open", N+"p", [["class", "indent0"], ["style", "-uslm-lc:I21"]]],
            ["text", RUN_TEXT],
            ["open", N+"ref", [["href", href]]], ["text", "Act"], ["close", N+"ref"], ["tail", ", "],
            ["open", N+"ref", [["href", STAT]]], ["text", "Stat"], ["close", N+"ref"], ["tail", "."],
            ["close", N+"p"], ["close", N+"note"], ["close", N+"notes"],
        ]
        if tail:
            events.append(["tail", tail])
    return events + [["close", N+"section"]]


def section(i, note=False, *, href=ACT, tail="", note_role=None):
    attrs = f'id="{uid(i)}" identifier="{TITLE_LOC}/s{i}"'
    raw = f'<section {attrs}><num value="{i}">{i}</num>'
    if note:
        role = "" if note_role is None else f' role="{note_role}"'
        raw += (f'<notes id="{uid(i+10)}" type="uscNote"><note id="{uid(i+20)}"'
                f' topic="derivation" style="-uslm-lc:I74"{role}>'
                '<heading class="centered smallCaps">Derivation</heading><p class="indent0" style="-uslm-lc:I21">'
                f'{RUN_TEXT}<ref href="{href}">Act</ref>, <ref href="{STAT}">Stat</ref>.</p></note></notes>{tail}')
    return raw + "</section>"


def fixture(*, href=ACT, tail="", duplicate_wrapper=False, unsupported=False, inventory_conflict=False):
    root = [[U+" uscDoc",0,TITLE_LOC,None],[U+" main",1,None,None],[U+" title",0,TITLE_LOC,TITLE_ID]]
    chapter = [U+" chapter",2,CHAPTER_LOC,CHAPTER_ID]
    subchapter = [U+" subchapter",2,CHAPTER_LOC+"/subch1",None]
    second_role = "crossHeading"
    raw = (
        f'<uscDoc xmlns="{U}" identifier="{TITLE_LOC}"><meta><docNumber>54</docNumber>'
        '<docPublicationName>Online@120-2</docPublicationName></meta><main>'
        f'<title id="{TITLE_ID}" identifier="{TITLE_LOC}"><num value="54">54</num>{section(1)}'
        f'<chapter id="{CHAPTER_ID}" identifier="{CHAPTER_LOC}"><num value="1">1</num>'
        f'{section(2, True, href=href, tail=tail, note_role="crossHeading" if unsupported else None)}'
        f'<subchapter identifier="{CHAPTER_LOC}/subch1"><num value="1">1</num>{section(3)}</subchapter>'
        f'{section(4, True, note_role=second_role)}{section(5)}'
        '</chapter></title></main></uscDoc>'
    )
    if duplicate_wrapper:
        raw = raw.replace("<meta>", f'<meta><other id="{uid(12)}"/>')
    src = raw.encode("utf-8")
    m = sha(src)
    coordinates = [(1,0,root,1),(2,0,root+[chapter],1),(2,1,root+[chapter,subchapter],1),
                   (2,2,root+[chapter],3),(2,3,root+[chapter],4)]
    rows = []
    for i, (bucket, ordinal, parents, slot) in enumerate(coordinates, 1):
        loc = TITLE_LOC+f"/s{i}"
        rows.append([bucket, ordinal, "native", domain("usct-native-owner-id-v1", uid(i)),
                     domain("usct-native-locator-v1", loc), "active",
                     domain("usct-large-coordinate-v1", parents+[[U+" section",slot,loc,uid(i)]]),
                     "unseen"])
    roster = b"".join(wire(row) + b"\n" for row in rows)
    selection = dict(schema="usct.private-regular-chapter-frame-selection/v1",
                     member="usc54.xml", memberBytes=len(src), memberSha256=m,
                     memberCrc32=f"{zlib.crc32(src):08x}", edition="Online@120-2", rosterSha256=sha(roster),
                     titleId=TITLE_ID, chapterId=CHAPTER_ID, chapterIdentifier=CHAPTER_LOC, start=0, count=3)
    scopes = []
    for i, slot in ((2,1),(4,3),(5,4)):
        frame = dict(outcome="ordinary", ownerOrdinal=i-1,
                     context=[[N+"title",TITLE_LOC,TITLE_ID],[N+"chapter",CHAPTER_LOC,CHAPTER_ID]],
                     events=frame_events(i, note=i!=5, href=href if i==2 else ACT, tail=tail if i==2 else "",
                                         note_role=("crossHeading" if unsupported else None) if i==2 else
                                         second_role if i==4 else None))
        scope = dict(schema="usct.private-owner-notes-frame-scope/v1", member="usc54.xml", edition="Online@120-2",
                     memberSha256=m, frameSha256=sha(wire(frame)), owner=uid(i),
                     identifier=TITLE_LOC+f"/s{i}", physicalOrdinals=[0,1,0,2,slot],
                     ownerOrdinal=i-1, ownerQName=N+"section", publisherStatus=None)
        scopes.append([scope, sha(wire(scope))])
    scope_raw = wire(dict(report=dict(censusAuthority=False, custody="retained-member-bytes-verified",
                                       phase="neutral-chapter-frame-pins-observed", releaseAuthority=False,
                                       roleAuthority=False), scopes=scopes))+b"\n"
    inventory = dict(schema="usct.publisher-owner-inventory/v1", sourceSha256=m, title="54", release=EDITION,
                     records=[dict(publisherId=uid(i), identifier=TITLE_LOC+f"/s{i}", label=str(i),
                                   chapterIdentifier=None if i==1 else CHAPTER_LOC,
                                   sourceStatus="repealed" if inventory_conflict and i == 2 else None,
                                   disposition="chapterless" if i==1 else "chapter",
                                   path=None if i==1 else f"statutes/title-54/chapter-1/section-{i}.md",
                                   members=None) for i in range(1,6)])
    inventory_raw = wire(inventory)+b"\n"
    selection_raw = wire(selection)
    return src, dict(selection_raw=selection_raw, selection_sha256=sha(selection_raw), roster_raw=roster,
                     scopes_raw=scope_raw, scopes_sha256=sha(scope_raw),
                     inventory_raw=inventory_raw, inventory_sha256=sha(inventory_raw))


def literal_model(member_pin, href=ACT):
    # This invented expected wire is literal and independent of issuer construction.
    return wire({"owner":uid(2),"identifier":"/us/usc/t54/s2","edition":"PL 120-2","memberSha256":member_pin,
                 "chapterIdentifier":"/us/usc/t54/ch1","chapterId":CHAPTER_ID,"wrapper":uid(12),
                 "notes":[{"id":uid(22),"topic":"derivation","publisherRole":None,
                           "heading":{"level":3,"text":"Derivation","strong":False},
                           "paragraph":[{"kind":"text","text":"Before \u2000"},{"kind":"locator","locator":href,"text":"Act"},
                                        {"kind":"text","text":", "},{"kind":"locator","locator":"/us/stat/1/2","text":"Stat"},
                                        {"kind":"text","text":"."}]}],"titleId":TITLE_ID,"wrapperSlot":1}, ordered=True)


class TestOrdinaryOracle(unittest.TestCase):
    def run_fixture(self, src, pins):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder)/"invented.xml"
            path.write_bytes(src)
            return issue_retained_ordinary_notes_plan(path, **pins)

    def test_literals_format_ancestry_order_and_only_supported_rows(self):
        src, pins = fixture()
        report, raw = self.run_fixture(src, pins)
        self.assertEqual(report["phase"], "ordinary-model-plan-ready")
        for key in ("roleAuthority", "routeAuthority", "releaseAuthority"):
            self.assertIs(report[key], False)
        self.assertEqual(report["rows"], [
            {"ownerOrdinal":1, "phase":"ordinary-plan-row"},
            {"ownerOrdinal":3, "phase":"ordinary-source-shape-held"},
            {"ownerOrdinal":4, "phase":"ordinary-notes-absent"}])
        want = {"schema":"usct.private-ordinary-notes-oracle-plan/v1","scopeFileSha256":pins["scopes_sha256"],
                "selectionSha256":pins["selection_sha256"],"inventorySha256":pins["inventory_sha256"],
                "memberSha256":sha(src),"edition":EDITION,"title":"54","titleId":TITLE_ID,"chapterId":CHAPTER_ID,
                "chapterIdentifier":CHAPTER_LOC,
                "owners":[{"owner":uid(2),"ownerOrdinal":1,"projectionSha256":sha(literal_model(sha(src)))}]}
        self.assertEqual(raw, wire(want))
        self.assertNotIn(b"Derivation", raw)

    def test_exact_locator_and_literal_preserve_the_full_ordered_model(self):
        src, pins = fixture(href=ACT[:-1]+"9")
        result = json.loads(self.run_fixture(src,pins)[1])["owners"][0]["projectionSha256"]
        self.assertEqual(result, sha(literal_model(sha(src), ACT[:-1]+"9")))
        self.assertNotEqual(result, sha(literal_model(sha(src), ACT)))

    def test_no_plan_on_scope_roster_inventory_or_eof_mismatch(self):
        src,pins=fixture()
        for name in ("scopes_sha256","inventory_sha256","selection_sha256"):
            with self.subTest(name=name):
                self.assertIsNone(self.run_fixture(src, pins | {name:"a"*64})[1])
        self.assertIsNone(self.run_fixture(src+b" ",pins)[1])
        selection = json.loads(pins["selection_raw"])
        for key,value in (("start",1),("chapterId",uid(99)),("edition","Online@120-3")):
            changed=wire(selection | {key:value})
            self.assertIsNone(self.run_fixture(src,pins|dict(selection_raw=changed,selection_sha256=sha(changed)))[1])
        bundle=json.loads(pins["scopes_raw"])
        bundle["scopes"][0][0]["physicalOrdinals"][4]=0
        bundle["scopes"][0][1]=sha(wire(bundle["scopes"][0][0]))
        raw=wire(bundle)+b"\n"
        self.assertIsNone(self.run_fixture(src,pins|dict(scopes_raw=raw,scopes_sha256=sha(raw)))[1])
        rows = [json.loads(line) for line in pins["roster_raw"].splitlines()]
        rows[1][5] = "repealed"
        roster=b"".join(wire(row)+b"\n" for row in rows)
        changed=wire(selection | {"rosterSha256":sha(roster)})
        self.assertIsNone(self.run_fixture(src,pins|dict(roster_raw=roster,selection_raw=changed,selection_sha256=sha(changed)))[1])
        changed_src,changed_pins=fixture(inventory_conflict=True)
        self.assertIsNone(self.run_fixture(changed_src,changed_pins)[1])

    def test_hold_unsupported_tail_role_and_duplicate_wrapper_id_even_with_repins(self):
        for params in (dict(tail="Source trailing text"),dict(unsupported=True),dict(duplicate_wrapper=True)):
            with self.subTest(params=params):
                src,pins=fixture(**params)
                report,result=self.run_fixture(src,pins)
                self.assertIn(report["phase"], ("ordinary-no-supported-rows", "ordinary-custody-roster-or-scope-held"))
                self.assertIsNone(result)

class StyledEffectiveDateTests(unittest.TestCase):
    def test_legacy_derivation_literal_digest_unchanged(self):
        node = ET.fromstring(section(2, True).replace('<section ', f'<section xmlns="{U}" ', 1))
        scope = dict(owner=uid(2), identifier=TITLE_LOC+"/s2")
        counts = Counter([uid(2), uid(12), uid(22)])
        plan = dict(memberSha256="a"*64, chapterIdentifier=CHAPTER_LOC, chapterId=CHAPTER_ID, titleId=TITLE_ID)
        self.assertEqual(project(node, scope, counts, plan, EDITION), sha(literal_model("a"*64)))

    def test_exact_independently_literal_typed_projection(self):
        for second in (False, True):
            with self.subTest(second=second):
                raw, scope, counts, plan = self.fixture(second)
                atoms = [{"kind": "text", "text": " Lead "},
                         {"kind": "date", "iso": "2024-02-29", "text": "Date display"},
                         {"kind": "text", "text": "; "}]
                if second:
                    atoms += [{"kind": "date", "iso": "2020-02-29", "text": "Date display"},
                              {"kind": "text", "text": ", "}]
                atoms += [{"kind": "locator", "locator": "/us/pl/120/2/s3", "text": "Same display"},
                          {"kind": "text", "text": " and "},
                          {"kind": "locator", "locator": "/us/usc/t54/s9", "text": "Same display"},
                          {"kind": "text", "text": "."}]
                want = dict(owner=uid(1), identifier=TITLE_LOC+"/s1", edition=EDITION,
                            memberSha256="a"*64, chapterIdentifier=CHAPTER_LOC, chapterId=CHAPTER_ID,
                            wrapper=uid(11), notes=[
                                dict(id=uid(21), topic="statutoryNotes", publisherRole="crossHeading",
                                     heading=dict(level=3, text="Invented Statutory", strong=True), paragraph=None),
                                dict(id=uid(22), topic="effectiveDate", publisherRole=None,
                                     heading=dict(level=4, text="Invented Effective", strong=False), paragraph=atoms)],
                            titleId=TITLE_ID, wrapperSlot=1)
                expected = sha(wire(want, ordered=True))
                self.assertEqual(project(ET.fromstring(raw), scope, counts, plan, EDITION), expected)
                for changed in (raw.replace("; ", ", ", 1), raw.replace("/s9", "/s8", 1),
                                raw.replace("2024-02-29", "2024-02-28", 1),
                                raw.replace("Date display", "Changed display", 1)):
                    self.assertNotEqual(project(ET.fromstring(changed), scope, counts, plan, EDITION), expected)

    def test_holds_wrong_role_shape_count_order_calendar_locator_and_identity(self):
        raw, scope, counts, plan = self.fixture(False)
        for bad in (raw.replace('role="crossHeading"', 'role="other"'),
                    raw.replace('-uslm-lc:I21', '-uslm-lc:I20'),
                    raw.replace('2024-02-29', '2024-02-30'),
                    raw.replace('2024-02-29', '0000-01-01'),
                    raw.replace('/us/pl/120/2/s3', '/us/pl/120/2'),
                    raw.replace('/us/usc/t54/s9', '/us/pl/120/2/s4'),
                    raw.replace('topic="effectiveDate"', 'topic="derivation"'),
                    raw.replace('<date date="2024-02-29">Date display</date>;', 'No date;'),
                    raw.replace('</heading><p class=', '</heading>unexpected<p class='),
                    raw.replace(uid(22), uid(21))):
            with self.subTest():
                self.assertNotEqual(raw, bad)
                with self.assertRaises(ValueError):
                    project(ET.fromstring(bad), scope, counts, plan, EDITION)
        root = ET.fromstring(raw)
        wrapper = root[-1]
        wrapper[:] = list(reversed(wrapper))
        with self.assertRaises(ValueError):
            project(root, scope, counts, plan, EDITION)
        counts[uid(22)] = 2
        with self.assertRaises(ValueError):
            project(ET.fromstring(raw), scope, counts, plan, EDITION)


    def test_classless_quote_preserves_source_bound_atoms(self):
        source = "/us/pl/120/2/s3"
        for form in ("plain", "date", "ref-date", "ref-date-inline"):
            with self.subTest(form=form):
                raw, scope, counts, plan = self.fixture(False)
                owner = ET.fromstring(raw)
                p = owner[-1][-1][-1]
                nested = {"plain": "“Invented quote”",
                          "date": '“Before <date date="2021-01-01">Date display</date> after”',
                          "ref-date": '“Before <ref href="/us/usc/t54/s9">Same display</ref> near '
                                      '<date date="2021-01-01">Date display</date> after”',
                          "ref-date-inline": '“Before <ref href="/us/usc/t54/s9">Same display</ref> near '
                                             '<date date="2021-01-01">Date display</date> after”'}[form]
                outside = ' on <date date="2022-01-01">Date display</date>.' if form in ("date", "ref-date") else " "
                owner[-1][-1][-1] = ET.fromstring(
                    f'<p xmlns="{U}"><ref href="{source}">PL</ref>, '
                    '<date date="2020-01-01">Date display</date>, <ref href="/us/stat/1/2">Stat</ref>, provided that: '
                    f'<quotedContent origin="{source}">{nested}</quotedContent>{outside}</p>')
                q = [{"kind": "text", "text": "“Invented quote”"}]
                if form != "plain":
                    q = [{"kind": "text", "text": "“Before "}]
                    if form in ("ref-date", "ref-date-inline"):
                        q += [{"kind": "locator", "locator": "/us/usc/t54/s9", "text": "Same display"},
                              {"kind": "text", "text": " near "}]
                    q += [{"kind": "date", "iso": "2021-01-01", "text": "Date display"},
                          {"kind": "text", "text": " after”"}]
                atoms = [{"kind": "locator", "locator": source, "text": "PL"}, {"kind": "text", "text": ", "},
                         {"kind": "date", "iso": "2020-01-01", "text": "Date display"},
                         {"kind": "text", "text": ", "}, {"kind": "locator", "locator": "/us/stat/1/2", "text": "Stat"},
                         {"kind": "text", "text": ", provided that: "},
                         {"kind": "quote", "origin": source, "children": q},
                         {"kind": "text", "text": " " if form in ("plain", "ref-date-inline") else " on "}]
                if form in ("date", "ref-date"):
                    atoms += [{"kind": "date", "iso": "2022-01-01", "text": "Date display"}, {"kind": "text", "text": "."}]
                model = dict(owner=uid(1), identifier=TITLE_LOC+"/s1", edition=EDITION, memberSha256="a"*64,
                             chapterIdentifier=CHAPTER_LOC, chapterId=CHAPTER_ID, wrapper=uid(11), notes=[
                                 dict(id=uid(21), topic="statutoryNotes", publisherRole="crossHeading",
                                      heading=dict(level=3, text="Invented Statutory", strong=True), paragraph=None),
                                 dict(id=uid(22), topic="effectiveDate", publisherRole=None,
                                      heading=dict(level=4, text="Invented Effective", strong=False), paragraph=atoms)],
                             titleId=TITLE_ID, wrapperSlot=1)
                pin = sha(wire(model, ordered=True))
                self.assertEqual(project(owner, scope, counts, plan, EDITION), pin)
                quote = owner[-1][-1][-1][3]
                if form == "ref-date-inline":
                    # Same visible locator and whitespace-only tail remain exact source atoms.
                    quote[0].set("href", "/us/usc/t54/s8")
                    self.assertNotEqual(project(owner, scope, counts, plan, EDITION), pin)
                    quote[0].set("href", "/us/usc/t54/s9")
                    quote.tail = " \t"
                    self.assertNotEqual(project(owner, scope, counts, plan, EDITION), pin)
                    quote.tail = " unexpected"
                    with self.assertRaises(ValueError):
                        project(owner, scope, counts, plan, EDITION)
                    quote.tail = " "
                    self.assertEqual(project(owner, scope, counts, plan, EDITION), pin)
                quote.set("origin", "/us/pl/120/2/s4")
                with self.assertRaises(ValueError):
                    project(owner, scope, counts, plan, EDITION)
                quote.set("origin", source)
                quote.text = "Missing delimiter"
                with self.assertRaises(ValueError):
                    project(owner, scope, counts, plan, EDITION)
                owner[-1][-1][-1] = p

    @staticmethod
    def fixture(second):
        optional = '<date date="2020-02-29">Date display</date>, ' if second else ""
        raw = (f'<section xmlns="{U}" id="{uid(1)}" identifier="{TITLE_LOC}/s1"><num value="1">1</num>'
               f'<notes id="{uid(11)}" type="uscNote"><note id="{uid(21)}" topic="statutoryNotes" '
               'style="-uslm-lc:I74" role="crossHeading"><heading class="centered">'
               '<b>Invented Statutory</b></heading></note>'
               f'<note id="{uid(22)}" topic="effectiveDate" style="-uslm-lc:I74">'
               '<heading class="centered smallCaps">Invented Effective</heading>'
               '<p class="indent0" style="-uslm-lc:I21"> Lead <date date="2024-02-29">Date display</date>; '
               f'{optional}<ref href="/us/pl/120/2/s3">Same display</ref> and '
               '<ref href="/us/usc/t54/s9">Same display</ref>.</p></note></notes></section>')
        scope = dict(owner=uid(1), identifier=TITLE_LOC+"/s1")
        counts = Counter([uid(1), uid(11), uid(21), uid(22)])
        plan = dict(memberSha256="a"*64, chapterIdentifier=CHAPTER_LOC, chapterId=CHAPTER_ID, titleId=TITLE_ID)
        return raw, scope, counts, plan

