"""Invented structural AST oracle regressions; no genuine source fixtures."""
from collections import Counter
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from xml.etree import ElementTree as ET
import json,zlib

from neutral_notes_ast_oracle import project, issue_retained_neutral_notes_ast_plan
from neutral_notes_ast_fixture import XML, ROOT, WANT, SCOPE, PIN, COUNTS, FRAME, N, U, uid, canon, sha
from neutral_notes_ast_fixture import OWNER,TITLE,CHAPTER,LOC,TITLE_LOC,CHAPTER_LOC

EXPECTED_SHA="a3e8dfcab06891829b0dd684b694a26c3d45682d29540106a767bb1412747f31"
def counts(node):return Counter(x.get("id") for x in node.iter() if x.get("id") is not None)

class TestStructuralAst(unittest.TestCase):
    def test_exact_shared_literal(self):
        want=canon(WANT)
        self.assertEqual((len(want),sha(want)),(3672,EXPECTED_SHA))
        self.assertEqual(project(ROOT,SCOPE,PIN,COUNTS),want)
        self.assertEqual(len(WANT["wrapper"]["notes"][-1]["paragraphs"]),7)
        self.assertEqual(WANT["wrapper"]["notes"][1]["paragraphs"][0]["atoms"][3]["locator"],"urn:invented:opaque")
    def test_exact_same_display_and_boundaries(self):
        for old,new in (
            ('/us/usc/t99/s2','/us/usc/t99/s8'),
            ('date="2024-02-29"','date="2024-02-28"'),
            ('unclassified publisher topic','unclassified alternate topic'),
            ('</notes>\t','</notes> '),
            ('</b>\t','</b> '),
            ('Invented literal 1.','Invented literal 2.'),
        ):
            node=ET.fromstring(XML.replace(old,new,1))
            self.assertNotEqual(project(node,SCOPE,PIN,counts(node)),canon(WANT))
        node=ET.fromstring(XML);block=node[-1][-1]
        block[1],block[2]=block[2],block[1]
        self.assertNotEqual(project(node,SCOPE,PIN,counts(node)),canon(WANT))
    def test_malformed_and_caps_hold(self):
        for old,new in (
            ('date="2024-02-29"','date="2024-02-30"'),
            ('href="urn:invented:opaque"','href=""'),
            ('href="urn:invented:opaque"','href="'+("x"*1025)+'"'),
            ('unclassified publisher topic','x'*129),
            ('style="-uslm-lc:I86"','style="-uslm-lc:I00"'),
            ('role="crossHeading"','role="invented"'),
            ('<heading class="centered">','<heading class="centered" unexpected="x">'),
            ('<b>Invented cross heading</b>','<i>Invented cross heading</i>'),
            ('<ref href="/us/pl/120/1">PL</ref>','<unknown>PL</unknown>'),
            ('</heading>\n','</heading> unexpected'),
            ('<note id="'+uid(6)+'"','<note id="'+uid(5)+'"'),
            ('<p class="indent0"','<p xmlns="urn:foreign" class="indent0"'),
            ('>Invented literal 1.</p>','>'+("x"*32768)+'</p>'),
        ):
            with self.subTest(old=old,new=new[:80]):
                self.assertNotEqual(old,new)
                node=ET.fromstring(XML.replace(old,new,1))
                with self.assertRaises(ValueError):project(node,SCOPE,PIN,counts(node))
        node=ET.fromstring(XML);block=node[-1][-1]
        for _ in range(26):block.append(ET.fromstring('<p xmlns="'+U+'" class="indent0" style="-uslm-lc:I21">More</p>'))
        with self.assertRaises(ValueError):project(node,SCOPE,PIN,counts(node))
        node=ET.fromstring(XML);p=node[-1][-1][1]
        for _ in range(260):p.append(ET.fromstring('<ref xmlns="'+U+'" href="urn:invented">x</ref>'))
        with self.assertRaises(ValueError):project(node,SCOPE,PIN,counts(node))
        node=ET.fromstring(XML);node[-1][-1][0].text="\x00"
        with self.assertRaises(ValueError):project(node,SCOPE,PIN,counts(node))
        with self.assertRaises(ValueError):project(ROOT,SCOPE,"a"*64,COUNTS)
        for altered in (SCOPE|dict(extra=True), SCOPE|dict(physicalOrdinals=[0,True,0,1,1]), SCOPE|dict(ownerOrdinal=True)):
            with self.assertRaises(ValueError):project(ROOT,altered,sha(canon(altered)),COUNTS)
        with self.assertRaises(ValueError):project(ROOT,SCOPE,PIN,COUNTS|Counter({uid(5):2}))
    def test_absence_is_not_a_model(self):
        node=ET.fromstring(XML);node.remove(node[-1])
        self.assertIsNone(project(node,SCOPE,PIN,counts(node)))

def full_fixture():
    source=(f'<uscDoc xmlns="{U}" identifier="{TITLE_LOC}"><meta><docNumber>99</docNumber>'
            '<docPublicationName>Online@120-1</docPublicationName></meta><main>'
            f'<title id="{TITLE}" identifier="{TITLE_LOC}"><num value="99">99</num>'
            f'<chapter id="{CHAPTER}" identifier="{CHAPTER_LOC}"><num value="1">1</num>'
            +XML+'</chapter></title></main></uscDoc>').encode()
    co=[[U+" uscDoc",0,TITLE_LOC,None],[U+" main",1,None,None],[U+" title",0,TITLE_LOC,TITLE],
        [U+" chapter",1,CHAPTER_LOC,CHAPTER],[U+" section",1,LOC,OWNER]]
    wire=lambda x:json.dumps(x,ensure_ascii=True,separators=(",",":"),allow_nan=False).encode()
    domain=lambda k,v:sha(k.encode()+b"\0"+wire(v))
    roster=wire([1,0,"native",domain("usct-native-owner-id-v1",OWNER),domain("usct-native-locator-v1",LOC),
       "active",domain("usct-large-coordinate-v1",co),"unseen"])+b"\n"
    member_pin=sha(source)
    selection=canon(dict(schema="usct.private-regular-chapter-frame-selection/v1",member="usc99.xml",
                 edition="Online@120-1",memberBytes=len(source),memberSha256=member_pin,memberCrc32=f"{zlib.crc32(source):08x}",
                 rosterSha256=sha(roster),titleId=TITLE,chapterId=CHAPTER,chapterIdentifier=CHAPTER_LOC,start=0,count=1))
    scope=SCOPE|dict(memberSha256=member_pin);pin=sha(canon(scope))
    scopes=canon(dict(report=dict(censusAuthority=False,custody="retained-member-bytes-verified",
                      phase="neutral-chapter-frame-pins-observed",releaseAuthority=False,roleAuthority=False),
                      scopes=[[scope,pin]]))+b"\n"
    inventory=canon(dict(schema="usct.publisher-owner-inventory/v1",sourceSha256=member_pin,title="99",release="PL 120-1",
        records=[dict(publisherId=OWNER,identifier=LOC,label="1",chapterIdentifier=CHAPTER_LOC,
                      sourceStatus=None,disposition="chapter",path="invented",members=None)]))
    model=canon(WANT|dict(memberSha256=member_pin,scopeSha256=pin))
    result=canon(dict(schema="usct.private-neutral-notes-ast-plan/v1",selectionSha256=sha(selection),
        scopeFileSha256=sha(scopes),inventorySha256=sha(inventory),memberSha256=member_pin,edition="Online@120-1",
        owners=[dict(owner=OWNER,ownerOrdinal=0,scopeSha256=pin,modelBytes=len(model),modelSha256=sha(model))]))
    return source,dict(selection_raw=selection,selection_sha256=sha(selection),roster_raw=roster,scopes_raw=scopes,
                       scopes_sha256=sha(scopes),inventory_raw=inventory,inventory_sha256=sha(inventory)),result

class TestIndependentRetainedPlan(unittest.TestCase):
    def test_actual_invented_retained_and_wrong_pins(self):
        source,kw,want=full_fixture()
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/"invented.xml";path.write_bytes(source)
            report,raw=issue_retained_neutral_notes_ast_plan(path,**kw)
            self.assertEqual(report["phase"],"neutral-ast-plan-ready")
            self.assertEqual(raw,want)
            self.assertEqual(report["rows"],[dict(ownerOrdinal=0,phase="neutral-ast-plan-row")])
            for key in ("censusAuthority","roleAuthority","routeAuthority","searchAuthority","releaseAuthority"):
                self.assertIs(report[key],False)
            self.assertNotIn(b"Invented",raw)
            for key in ("scopes_sha256","selection_sha256","inventory_sha256"):
                self.assertIsNone(issue_retained_neutral_notes_ast_plan(path,**(kw|{key:"a"*64}))[1])
            path.write_bytes(source+b" ")
            self.assertIsNone(issue_retained_neutral_notes_ast_plan(path,**kw)[1])
if __name__=="__main__":unittest.main()
