"""Invented retained-member batch transport tests. No publisher files."""
import contextlib
import io
import json
from pathlib import Path
import tempfile
import unittest
import zlib
from xml.etree import ElementTree as ET
from unittest.mock import patch

from current_owner_frame_fold import canon, digest
from private_restored_batch_runner import ident, stamp
from private_neutral_notes_batch import run_batch
from test_neutral_notes_ast_oracle import full_fixture
from neutral_notes_ast_fixture import XML, N, U, OWNER, TITLE, CHAPTER, TITLE_LOC, CHAPTER_LOC, uid, fixture_events


def wire(obj):
    return canon(obj) + b"\n"


def mixed_fixture(size=4):
    source, kw, expected = full_fixture()
    second = XML.replace(OWNER, uid(11)).replace("/s1", "/s2")
    for n in range(4, 9):
        second = second.replace(uid(n), uid(n+10))
    second = second.replace('value="1">1</num>', 'value="2">2</num>')
    absent = f'<section xmlns="{U}" id="{uid(21)}" identifier="{TITLE_LOC}/s3"><num value="3">3</num></section>'
    held = (f'<section xmlns="{U}" id="{uid(22)}" identifier="{TITLE_LOC}/s4"><num value="4">4</num>'
            f'<notes id="{uid(23)}" type="uscNote"><note id="{uid(24)}" topic="invented" style="invalid">'
            '<heading class="centered smallCaps">Invented held</heading></note></notes></section>')
    additions = [second, absent, held]
    for n in range(5,size+1):
        additions.append(f'<section xmlns="{U}" id="{uid(30+n)}" identifier="{TITLE_LOC}/s{n}"><num value="{n}">{n}</num></section>')
    source = source.replace(b"</chapter>", ("".join(additions)+"</chapter>").encode())
    p = json.loads(kw["selection_raw"])
    scopes = json.loads(kw["scopes_raw"])
    inventory = json.loads(kw["inventory_raw"])
    roster = kw["roster_raw"]
    member = digest(source)
    scopes["scopes"][0][0]["memberSha256"] = member
    scopes["scopes"][0][1] = digest(canon(scopes["scopes"][0][0]))
    context = [[N+"title", TITLE_LOC, TITLE], [N+"chapter", CHAPTER_LOC, CHAPTER]]
    wire_row=lambda x:json.dumps(x,ensure_ascii=True,separators=(",",":"),allow_nan=False).encode()
    domain=lambda k,v:digest(k.encode()+b"\0"+wire_row(v))
    for i, xml in enumerate(additions,1):
        node=ET.fromstring(xml)
        owner, locator = node.get("id"), node.get("identifier")
        coordinate=[[U+" uscDoc",0,TITLE_LOC,None],[U+" main",1,None,None],[U+" title",0,TITLE_LOC,TITLE],
                    [U+" chapter",1,CHAPTER_LOC,CHAPTER],[U+" section",i+1,locator,owner]]
        roster += wire_row([1,i,"native",domain("usct-native-owner-id-v1",owner),domain("usct-native-locator-v1",locator),
                            "active",domain("usct-large-coordinate-v1",coordinate),"unseen"])+b"\n"
        frame=canon(dict(context=context,events=list(fixture_events(node)),ownerOrdinal=i,outcome="ordinary"))
        scope=scopes["scopes"][0][0] | dict(owner=owner,identifier=locator,ownerOrdinal=i,
                  physicalOrdinals=[0,1,0,1,i+1],frameSha256=digest(frame))
        scopes["scopes"].append([scope,digest(canon(scope))])
        inventory["records"].append(dict(publisherId=owner,identifier=locator,label=str(i+1),chapterIdentifier=CHAPTER_LOC,
                                      sourceStatus=None,disposition="chapter",path="invented",members=None))
    inventory["sourceSha256"]=member
    p.update(memberBytes=len(source),memberSha256=member,memberCrc32=f"{zlib.crc32(source):08x}",
             rosterSha256=digest(roster),count=size)
    kw.update(selection_raw=canon(p),roster_raw=roster,scopes_raw=wire(scopes),inventory_raw=canon(inventory))
    return source,kw,expected


class Batch(unittest.TestCase):
    def prepare(self, root, mode, fixture=full_fixture):
        source, kw, expected = fixture()
        src = root / "invented.xml"
        src.write_bytes(source)
        src.chmod(0o400)
        stage, out = root / "inputs", root / "output"
        stage.mkdir(mode=0o700)
        out.mkdir(mode=0o700)
        leaves = {"selection.json": kw["selection_raw"], "roster.ndjson": kw["roster_raw"],
                  "scopes.json": kw["scopes_raw"], "inventory.json":kw["inventory_raw"]}
        if mode == "candidate-frame":
            independent=root/"independent"
            independent.mkdir(mode=0o700)
            prior,_,_,prior_out,_=self.prepare(independent,"independent-et",fixture)
            self.call(prior)
            leaves["expected.json"]=(prior_out/"expected.json").read_bytes()
            leaves["et-receipt.json"]=(prior_out/"receipt.json").read_bytes()
        for name, raw in leaves.items():
            (stage / name).write_bytes(raw)
            (stage / name).chmod(0o400)
        control = dict(schema="usct.private-neutral-notes-batch-control/v2", mode=mode,
                       source=[str(src), stamp(src.lstat())],
                       inputs=[str(stage), ident(stage.lstat())], output=[str(out), ident(out.lstat())],
                       files={n:[len(v), digest(v)] for n,v in leaves.items()})
        if mode=="candidate-frame":
            control["reviewedEtReceiptSha256"]=digest(leaves["et-receipt.json"])
        return control, src, stage, out, expected

    def call(self, control):
        raw = wire(control)
        return run_batch(raw, digest(raw))

    def test_two_modes_real_invented_and_no_stdout(self):
        for mode in ("independent-et","candidate-frame"):
            with self.subTest(mode=mode), tempfile.TemporaryDirectory() as tmp:
                c,_,_,out,want = self.prepare(Path(tmp),mode)
                stdout, stderr = io.StringIO(), io.StringIO()
                with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                    receipt=self.call(c)
                self.assertEqual((stdout.getvalue(),stderr.getvalue()),("",""))
                self.assertTrue(receipt["candidateOnly"])
                self.assertFalse(receipt["roleAuthority"])
                self.assertFalse(receipt["releaseAuthority"])
                if mode=="independent-et":
                    self.assertEqual((out/"expected.json").read_bytes(),want)
                    self.assertNotIn(b"Invented", (out/"receipt.json").read_bytes())
                else:
                    frame=(out/"frame-0000.json").read_bytes()
                    scope=json.loads((Path(c["inputs"][0])/"scopes.json").read_bytes())["scopes"][0][0]
                    self.assertEqual(digest(frame),scope["frameSha256"])
                    self.assertNotIn(b"Invented",(out/"receipt.json").read_bytes())
                self.assertEqual(json.loads((out/"receipt.json").read_bytes()),receipt)
                with self.assertRaises(ValueError):self.call(c)

    def test_mixed_four_exact_order_absent_held_distinct(self):
        for mode in ("independent-et","candidate-frame"):
            with self.subTest(mode=mode), tempfile.TemporaryDirectory() as tmp:
                c,_,stage,out,_=self.prepare(Path(tmp),mode,mixed_fixture)
                receipt=self.call(c)
                scopes=json.loads((stage/"scopes.json").read_bytes())["scopes"]
                self.assertEqual(receipt["orderedScopes"],[
                    dict(ownerOrdinal=s["ownerOrdinal"],scopeSha256=pin) for s,pin in scopes])
                if mode=="independent-et":
                    self.assertEqual([r["phase"] for r in receipt["report"]["rows"]],[
                        "neutral-ast-plan-row","neutral-ast-plan-row","neutral-ast-notes-absent","neutral-ast-source-shape-held"])
                    self.assertEqual([r["ownerOrdinal"] for r in json.loads((out/"expected.json").read_bytes())["owners"]],[0,1])
                else:
                    self.assertEqual(set(receipt["outputs"]),{f"frame-{i:04d}.json" for i in range(2)})
                    self.assertEqual([r["phase"] for r in receipt["independentReport"]["rows"]],[
                        "neutral-ast-plan-row","neutral-ast-plan-row","neutral-ast-notes-absent","neutral-ast-source-shape-held"])
                    self.assertEqual([r["ownerOrdinal"] for r in receipt["observedScopes"]],[0,1])
                    for i,(scope,_) in enumerate(scopes[:2]):
                        self.assertEqual(digest((out/f"frame-{i:04d}.json").read_bytes()),scope["frameSha256"])

    def test_shifted_chapter_selection_held(self):
        with tempfile.TemporaryDirectory() as tmp:
            c,_,stage,out,_=self.prepare(Path(tmp),"candidate-frame",mixed_fixture)
            path=stage/"selection.json";raw=json.loads(path.read_bytes());raw["start"]=1
            altered=canon(raw);path.chmod(0o600);path.write_bytes(altered);path.chmod(0o400)
            c["files"]["selection.json"]=[len(altered),digest(altered)]
            with self.assertRaises(ValueError):self.call(c)
            self.assertEqual(list(out.iterdir()),[])

    def test_independent_plan_mismatch_and_coherent_malformed_repins(self):
        for fault in ("swapped","non-subset","width","hash","canonical","stale-pin","reviewed-pin","empty","inventory"):
            with self.subTest(fault=fault), tempfile.TemporaryDirectory() as tmp:
                c,_,stage,out,_=self.prepare(Path(tmp),"candidate-frame",mixed_fixture)
                plan=stage/"expected.json";receipt=stage/"et-receipt.json"
                obj=json.loads(plan.read_bytes());r=json.loads(receipt.read_bytes())
                if fault=="swapped":obj["owners"].reverse()
                elif fault=="non-subset":obj["owners"][0]["ownerOrdinal"]=3
                elif fault=="width":obj["owners"][0]["modelBytes"]=True
                elif fault=="hash":obj["owners"][0]["modelSha256"]="not-a-hash"
                elif fault=="stale-pin":obj["owners"][0]["modelSha256"]="a"*64
                elif fault=="empty":obj["owners"]=[]
                elif fault=="inventory":obj["inventorySha256"]="a"*64
                raw=canon(obj)+(b" " if fault=="canonical" else b"")
                if fault=="reviewed-pin":
                    c["reviewedEtReceiptSha256"]="a"*64
                else:
                    plan.chmod(0o600);plan.write_bytes(raw);plan.chmod(0o400)
                    c["files"]["expected.json"]=[len(raw),digest(raw)]
                    if fault!="stale-pin":
                        r["outputs"]["expected.json"]=[len(raw),digest(raw)]
                        new_receipt=wire(r);receipt.chmod(0o600);receipt.write_bytes(new_receipt);receipt.chmod(0o400)
                        c["files"]["et-receipt.json"]=[len(new_receipt),digest(new_receipt)]
                        c["reviewedEtReceiptSha256"]=digest(new_receipt)
                with patch("private_neutral_notes_batch.observe_retained_regular_native_notes") as observer:
                    with self.assertRaises(ValueError):self.call(c)
                    observer.assert_not_called()
                self.assertEqual(list(out.iterdir()),[])

    def test_exact_eight_and_nine_preflight(self):
        for count, mode in ((8,"independent-et"),(8,"candidate-frame"),(9,"candidate-frame")):
            with self.subTest(count=count,mode=mode), tempfile.TemporaryDirectory() as tmp:
                c,_,stage,out,_=self.prepare(Path(tmp),mode,lambda:mixed_fixture(min(count,8)))
                if count==9:
                    path=stage/"selection.json";obj=json.loads(path.read_bytes());obj["count"]=9
                    raw=canon(obj);path.chmod(0o600);path.write_bytes(raw);path.chmod(0o400)
                    c["files"]["selection.json"]=[len(raw),digest(raw)]
                    with self.assertRaises(ValueError):self.call(c)
                    self.assertEqual(list(out.iterdir()),[])
                else:
                    receipt=self.call(c)
                    self.assertEqual(len(receipt["orderedScopes"]),8)
                    if mode=="candidate-frame":
                        self.assertEqual(len(receipt["observedScopes"]),2)

    def test_no_supported_expectation_emits_no_plan(self):
        def fixture():
            src,kw,want=mixed_fixture()
            s=json.loads(kw["selection_raw"]);s.update(start=2,count=2)
            scopes=json.loads(kw["scopes_raw"]);scopes["scopes"]=scopes["scopes"][2:]
            kw.update(selection_raw=canon(s),scopes_raw=wire(scopes))
            return src,kw,want
        with tempfile.TemporaryDirectory() as tmp:
            c,_,_,out,_=self.prepare(Path(tmp),"independent-et",fixture)
            receipt=self.call(c)
            self.assertEqual(receipt["report"]["phase"],"neutral-ast-no-supported-rows")
            self.assertEqual(receipt["outputs"],{})
            self.assertEqual(set(p.name for p in out.iterdir()),{"receipt.json","attempt.json"})
            self.assertEqual([r["phase"] for r in receipt["report"]["rows"]],
                             ["neutral-ast-notes-absent","neutral-ast-source-shape-held"])

    def test_reordered_output_and_postflight_hold_no_receipt(self):
        from private_neutral_notes_batch import observe_retained_regular_native_notes
        for defect in ("order","source","input"):
            with self.subTest(defect=defect), tempfile.TemporaryDirectory() as tmp:
                c,src,stage,out,_=self.prepare(Path(tmp),"candidate-frame",mixed_fixture)
                def altered(*a,**kw):
                    report,frames=observe_retained_regular_native_notes(*a,**kw)
                    if defect=="source":
                        src.chmod(0o600);src.chmod(0o400)
                    elif defect=="input":
                        path=stage/"selection.json";path.chmod(0o600);path.chmod(0o400)
                    return report,frames[::-1] if defect=="order" else frames
                with patch("private_neutral_notes_batch.observe_retained_regular_native_notes",side_effect=altered):
                    with self.assertRaises(ValueError):self.call(c)
                self.assertEqual([p.name for p in out.iterdir()],["attempt.json"])

    def test_preflight_shape_path_and_pin_holds(self):
        with tempfile.TemporaryDirectory() as tmp:
            c,_,stage,out,_=self.prepare(Path(tmp),"candidate-frame")
            for bad in (c|{"mode":"auto"},c|{"releaseAuthority":True},
                        c|{"files":c["files"]|{"unexpected.json":[1,"a"*64]}},
                        c|{"source":[c["source"][0], [True]*9]},
                        c|{"output":c["inputs"]}):
                with self.assertRaises(ValueError):self.call(bad)
                self.assertEqual(list(out.iterdir()),[])
            raw=wire(c)
            with self.assertRaises(ValueError):run_batch(raw,"a"*64)
            (stage/"alias").symlink_to(stage/"selection.json")
            with self.assertRaises(ValueError):self.call(c)
            self.assertEqual(list(out.iterdir()),[])
            (stage/"alias").unlink()
            path=stage/"selection.json";path.chmod(0o600);path.write_bytes(b"x");path.chmod(0o400)
            with self.assertRaises(ValueError):self.call(c)
            self.assertEqual(list(out.iterdir()),[])

    def test_source_changed_and_observer_failure_consumed_locally(self):
        with tempfile.TemporaryDirectory() as tmp:
            c,src,_,out,_=self.prepare(Path(tmp),"candidate-frame")
            src.chmod(0o600);src.write_bytes(src.read_bytes()+b" ");src.chmod(0o400)
            with self.assertRaises(ValueError):self.call(c)
            self.assertEqual(list(out.iterdir()),[])
        with tempfile.TemporaryDirectory() as tmp:
            c,_,_,out,_=self.prepare(Path(tmp),"candidate-frame")
            with patch("private_neutral_notes_batch.observe_retained_regular_native_notes",return_value=({},())):
                with self.assertRaises(ValueError):self.call(c)
            self.assertEqual([p.name for p in out.iterdir()],["attempt.json"])
            with self.assertRaises(ValueError):self.call(c)


if __name__=="__main__":unittest.main()
