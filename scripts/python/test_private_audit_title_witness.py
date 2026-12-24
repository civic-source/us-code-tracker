"""Invented-only parity and exact plan rejection for private title witness."""
import hashlib,json,os,subprocess,sys,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
from uslm_fidelity import prepare_source
from uslm_fidelity_inventory import source_inventory
import uslm_fidelity_batch as old_batch
import private_audit_title_witness as worker


def pretty(v):return (json.dumps(v,ensure_ascii=False,indent=2)+"\n").encode()
def compact(v):return (json.dumps(v,ensure_ascii=False,sort_keys=True)+"\n").encode()
def digest(b):return hashlib.sha256(b).hexdigest()
def pin(b):return {"bytes":len(b),"sha256":digest(b)}


class TestTitleWitness(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory(prefix="invented-title-witness-");self.root=Path(self.temp.name).resolve()
        (self.root/"records").mkdir(mode=0o700)
        sections=[]
        for i in range(1,102):
            sections.append(f'<section identifier="/us/usc/t18/s{i}"><num>{i}.</num><heading>Invented heading</heading><content>Invented body.</content></section>')
        raw=('<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"><meta><docPublicationName>Online@120-1</docPublicationName></meta><main><title identifier="/us/usc/t18"><num>18</num><division><subdivision><chapter identifier="/us/usc/t18/ch1"><num>1</num>'+''.join(sections)+
             '<section identifier="/us/usc/t18/s102-103"><num>102-103.</num><content>Invented grouped held.</content></section></chapter></subdivision></division></title></main></uscDoc>').encode()
        self.raw=raw;source=self.put("input.xml",raw)
        self.source=prepare_source(source,digest(raw))
        inv=source_inventory(self.source,"18","PL 120-1",aggregate_subdivisions=True)
        self.assertEqual(inv["topLevelSourceRecords"],102)
        self.assertTrue(all(row.get("nativeSubdivision") is True for row in inv["records"][:101]))
        self.assertNotIn("nativeSubdivision",inv["records"][101])
        iraw=compact(inv);self.put("inventory.stdout.json",iraw)
        windows=[]
        for w,start in enumerate((1,101)):
            number=100 if w==0 else 1;name=f"batch-{w:04d}"
            ss=[str(i) for i in range(start,start+number)]
            # Two emitted owners in first window, one in second. All remaining
            # canonical owners explicitly held, not absent from the plan.
            emitted=ss[:2]
            candidate={"schemaVersion":"usct.source-correction-candidate/v1","state":"candidate",
                "source":{"sha256":digest(raw),"byteLength":len(raw)},"title":"18","releaseLabel":"PL 120-1",
                "sections":ss,"files":[{"section":s} for s in emitted],
                "heldSections":[{"section":s,"reason":"owner-not-emitted"} for s in ss if s not in emitted]}
            craw=pretty(candidate);self.put(name+"-candidate-manifest.json",craw)
            checks=[];html=[]
            for s in emitted:
                id=f"{s}-candidate";p=f"records/{id}.html"
                # Exact actual old witness shapes, one intentionally wrong body.
                page=f'<h1>{s}. Invented heading</h1><p>{"Incorrect body." if s=="101" else "Invented body."}</p>'.encode()
                self.put(p,page);checks.append({"id":id,"section":"/us/usc/t18/s"+s,"html":p,"fragment":True})
                html.append({"id":id,"html":p,**pin(page)})
            ck=pretty({"schemaVersion":"usct.fidelity-batch/v1","checks":checks});self.put(name+"-checks.json",ck)
            hp=pretty({"schema":"usct.private-title-witness-html-pins/v1","rows":html});self.put(name+"-witness-pins.json",hp)
            windows.append({"name":name,"candidateManifest":pin(craw),"checks":pin(ck),"htmlPins":pin(hp)})
        self.plan={"schema":"usct.private-audit-title-witness-plan/v2","maxOutputBytes":16*1024**2,
            "source":{**pin(raw),"stamp":[str(x) for x in worker.stamp(source.lstat())],"title":"18","edition":"PL 120-1"},
            "rootIdentity":worker.identity(self.root.lstat()),"inventory":pin(iraw),"windows":windows}

    def tearDown(self):self.temp.cleanup()
    def put(self,name,raw):
        p=self.root/name
        with p.open("xb") as f:f.write(raw)
        p.chmod(0o400)
        return p
    def save_plan(self,plan=None):
        raw=pretty(self.plan if plan is None else plan);self.put(worker.PLAN,raw);return digest(raw)

    def test_actual_one_parse_matches_old_independent_batch_bytes_and_codes(self):
        expected={}
        for w in self.plan["windows"]:
            old=subprocess.run([sys.executable,"-B",old_batch.__file__,"--xml",str(self.root/"input.xml"),
                                "--expected-source-sha256",digest(self.raw),"--manifest",str(self.root/(w["name"]+"-checks.json")),
                                "--aggregate-editorial","--aggregate-footnotes","--aggregate-notes-tables"],capture_output=True,timeout=15)
            self.assertEqual(old.stderr,b"")
            expected[w["name"]]=(old.stdout,old.returncode)
        self.assertEqual([v[1] for v in expected.values()],[0,1])
        plan_sha=self.save_plan()
        original=worker.prepare_source
        with patch.object(worker,"prepare_source",wraps=original) as call:
            self.assertEqual(worker.run(self.root,plan_sha),1);self.assertEqual(call.call_count,1)
        out=self.root/worker.OUT;receipt=json.loads((out/"receipt.json").read_bytes())
        self.assertEqual(receipt["planSha256"],plan_sha);self.assertEqual(receipt["sourceSha256"],digest(self.raw))
        self.assertEqual(receipt["exitCode"],1);self.assertFalse(receipt["releaseAuthority"])
        for row in receipt["windows"]:
            raw,code=expected[row["name"]];self.assertEqual((out/(row["name"]+".stdout.json")).read_bytes(),raw)
            self.assertEqual((row["sha256"],row["bytes"],row["exitCode"]),(digest(raw),len(raw),code))

    def test_true_cli_exit_and_finite_terminal(self):
        plan_sha=self.save_plan()
        r=subprocess.run([sys.executable,"-B",worker.__file__,str(self.root),plan_sha],capture_output=True,timeout=15)
        self.assertEqual(r.returncode,1);self.assertEqual(r.stdout,b"");self.assertEqual(r.stderr,b"")
        receipt=json.loads((self.root/worker.OUT/"receipt.json").read_bytes())
        self.assertEqual(receipt["exitCode"],r.returncode)

    def test_missing_duplicate_renamed_window_and_bad_pin_refuse_before_source(self):
        for windows in [self.plan["windows"][:1],[self.plan["windows"][0]]*2,
                        [self.plan["windows"][1],self.plan["windows"][0]],
                        [{**self.plan["windows"][0],"checks":{"bytes":1,"sha256":"0"*64}},self.plan["windows"][1]]]:
            plan={**self.plan,"windows":windows};sha=self.save_plan(plan)
            with patch.object(worker,"prepare_source",side_effect=RuntimeError("must not read")),self.assertRaises(ValueError):
                worker.run(self.root,sha)
            self.assertFalse((self.root/worker.OUT).exists());(self.root/worker.PLAN).unlink()

    def test_all_held_window_explicit_not_missing(self):
        p=self.root/"batch-0001-candidate-manifest.json";c=json.loads(p.read_bytes())
        c["files"]=[];c["heldSections"]=[{"section":"101","reason":"owner-not-emitted"}]
        raw=pretty(c);p.chmod(0o600);p.write_bytes(raw);p.chmod(0o400)
        (self.root/"batch-0001-checks.json").unlink();(self.root/"batch-0001-witness-pins.json").unlink()
        self.plan["windows"][1]={"name":"batch-0001","candidateManifest":pin(raw),"checks":None,"htmlPins":None}
        sha=self.save_plan();self.assertEqual(worker.run(self.root,sha),0)
        receipt=json.loads((self.root/worker.OUT/"receipt.json").read_bytes())
        self.assertEqual(receipt["windows"][1],{"name":"batch-0001","checks":0,"exitCode":None,"bytes":0,"sha256":None})
        self.assertFalse((self.root/worker.OUT/"batch-0001.stdout.json").exists())

    def test_changed_html_pin_holds_no_terminal(self):
        p=self.root/"records/101-candidate.html";p.chmod(0o600);p.write_bytes(b"changed invented");p.chmod(0o400)
        sha=self.save_plan()
        with self.assertRaises(ValueError):worker.run(self.root,sha)
        self.assertFalse((self.root/worker.OUT/"receipt.json").exists())

    def test_missing_independent_subdivision_marker_coherent_repin_refused(self):
        p=self.root/"inventory.stdout.json";inv=json.loads(p.read_bytes())
        del inv["records"][0]["nativeSubdivision"]
        p.chmod(0o600);raw=compact(inv);p.write_bytes(raw);p.chmod(0o400)
        self.plan["inventory"]=pin(raw);sha=self.save_plan()
        with self.assertRaises(ValueError):worker.run(self.root,sha)
        self.assertFalse((self.root/worker.OUT/"receipt.json").exists())

    def test_coherent_wrong_base_json_types_and_key_presence_refused(self):
        p=self.root/"inventory.stdout.json";old=p.read_bytes()
        for row,field,value in [(0,"nativeSubdivision",1),(101,"nativeSubdivision",None),
                                (0,"otherAuthority",True),(0,"index",False)]:
            inv=json.loads(old);inv["records"][row][field]=value
            p.chmod(0o600);raw=compact(inv);p.write_bytes(raw);p.chmod(0o400)
            self.plan["inventory"]=pin(raw);sha=self.save_plan()
            # Each coherent refusal needs a fresh isolated output namespace.
            # Only this invented test may clean its empty partial directory.
            with self.assertRaises(ValueError):worker.run(self.root,sha)
            self.assertFalse((self.root/worker.OUT/"receipt.json").exists())
            out=self.root/worker.OUT
            if out.exists():out.rmdir()
            (self.root/worker.PLAN).unlink()

    def test_earlier_window_same_bytes_replaced_during_later_window_held(self):
        p=self.root/"records/1-candidate.html";raw=p.read_bytes()
        actual=worker.batch_checks
        def change_after_early_window(source,manifest,*args):
            result=actual(source,manifest,*args)
            if manifest.name=="batch-0001-checks.json":
                replacement=p.with_name("invented-replacement.html")
                replacement.write_bytes(raw);replacement.chmod(0o400)
                os.replace(replacement,p)
            return result
        sha=self.save_plan()
        with patch.object(worker,"batch_checks",side_effect=change_after_early_window),self.assertRaises(ValueError):
            worker.run(self.root,sha)
        self.assertFalse((self.root/worker.OUT/"receipt.json").exists())

    def test_worker_cumulative_output_budget_fails_without_terminal(self):
        self.plan["maxOutputBytes"]=1
        sha=self.save_plan()
        with self.assertRaises(ValueError):worker.run(self.root,sha)
        self.assertEqual(list((self.root/worker.OUT).iterdir()),[])

    def test_missing_emitted_check_coherent_repin_refused(self):
        name="batch-0000";p=self.root/(name+"-checks.json");checks=json.loads(p.read_bytes());checks["checks"].pop()
        p.chmod(0o600);raw=pretty(checks);p.write_bytes(raw);p.chmod(0o400)
        hp=self.root/(name+"-witness-pins.json");v=json.loads(hp.read_bytes());v["rows"].pop();hp.chmod(0o600)
        hraw=pretty(v);hp.write_bytes(hraw);hp.chmod(0o400)
        self.plan["windows"][0]["checks"]=pin(raw);self.plan["windows"][0]["htmlPins"]=pin(hraw)
        sha=self.save_plan()
        with patch.object(worker,"prepare_source",side_effect=RuntimeError("must not read")),self.assertRaises(ValueError):
            worker.run(self.root,sha)
        self.assertFalse((self.root/worker.OUT).exists())

if __name__=="__main__":unittest.main()
