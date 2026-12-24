"""Invented compact private title plan/CLI parity; original source never used."""
import gzip,hashlib,json,os,subprocess,sys,unittest
from pathlib import Path
from unittest.mock import patch
import test_private_audit_title_witness as fixture
import private_audit_title_witness as worker
from private_audit_compact_evidence import wire,index_value,verify_compact_evidence
from uslm_fidelity_batch import batch_checks

def sha(raw):return hashlib.sha256(raw).hexdigest()
def pretty(v):return (json.dumps(v,ensure_ascii=False,indent=2)+"\n").encode()
def result_bytes(v):return (json.dumps(v,ensure_ascii=False,sort_keys=True)+"\n").encode()
def pin(raw):return {"bytes":len(raw),"sha256":sha(raw)}
def put(p,raw):
    if p.exists():
        p.chmod(0o600);p.write_bytes(raw);p.chmod(0o400)
    else:
        with p.open("xb") as f:f.write(raw)
        p.chmod(0o400)
    return p
class TestCompactTitleWitness(unittest.TestCase):
    def setUp(self):
        self.old=fixture.TestTitleWitness();self.old.setUp()
        self.root=self.old.root;self.plan=self.old.plan
    def tearDown(self):self.old.tearDown()
    def compact(self):
        compact=self.root/"compact-evidence";compact.mkdir(mode=0o700)
        descriptors=[];old_results=[]
        for ordinal,start,count in ((0,1,100),(1,101,1)):
            name=f"batch-{ordinal:04d}";w=self.plan["windows"][ordinal]
            cpath=self.root/(name+"-candidate-manifest.json");candidate=json.loads(cpath.read_bytes())
            candidate["files"]=[{"section":str(i)} for i in range(start,start+count)];candidate["heldSections"]=[]
            cr=pretty(candidate);put(cpath,cr);w["candidateManifest"]=pin(cr)
            checks=[];html=[];expected=[];rows=[];frames=[];offset=raw_bytes=0
            for i in range(start,start+count):
                ident=f"{i}-candidate";path=f"records/{ident}.html"
                b=f'<h1>{i}. Invented heading</h1><p>{"Incorrect body." if i==101 else "Invented body."}</p>'.encode()
                put(self.root/path,b);checks.append({"id":ident,"section":f"/us/usc/t18/s{i}","html":path,"fragment":True})
                html.append({"id":ident,"html":path,**pin(b)})
                e={"path":path,"byteLength":len(b),"sha256":sha(b)};expected.append(e)
                frame=gzip.compress(b,compresslevel=6,mtime=0);frames.append(frame)
                rows.append({**e,"offset":offset,"frameBytes":len(frame),"frameSha256":sha(frame)});offset+=len(frame);raw_bytes+=len(b)
            m=pretty({"schemaVersion":"usct.fidelity-batch/v1","checks":checks})
            mp=put(self.root/(name+"-checks.json"),m);w["checks"]=pin(m)
            h=pretty({"schema":"usct.private-title-witness-html-pins/v1","rows":html});put(self.root/(name+"-witness-pins.json"),h);w["htmlPins"]=pin(h)
            old_results.append(result_bytes(batch_checks(self.old.source,mp,True,True,True)))
            packed=compact/f"packed-{ordinal:04d}";packed.mkdir(mode=0o700)
            put(packed/"evidence.gzframes",b"".join(frames));iraw=wire(index_value(rows,offset,raw_bytes));put(packed/"evidence-index.json",iraw)
            index_sha=sha(iraw);packed_relative=str(packed.relative_to(self.root))
            vp={"schema":"usct.private-compact-html-verify-plan/v1","batch":name,"packedRelative":packed_relative,"indexSha256":index_sha,"expected":expected,
                "archiveBytes":offset,"rawBytes":raw_bytes,"candidateOnly":True,"releaseAuthority":False}
            vr=pretty(vp);put(self.root/(name+"-compact-html-verify-plan.json"),vr)
            actual=verify_compact_evidence(packed,expected,index_sha);vraw=wire(actual);put(self.root/(name+"-compact-html-verify-receipt.json"),vraw)
            # Invented fixture only: original loose files are our own scratch,
            # already byte-verified by the independently decoded compact pack.
            for e in expected:(self.root/e["path"]).unlink()
            retirement={"schema":"usct.private-compact-html-retirement/v1","batch":name,"planSha256":sha(vr),"verificationSha256":sha(vraw),"indexSha256":index_sha,
                        "retiredScratchLeaves":len(expected),"candidateOnly":True,"releaseAuthority":False}
            rr=pretty(retirement);put(self.root/(name+"-compact-html-retirement.json"),rr)
            descriptors.append({"batch":name,"packedRelative":packed_relative,"indexSha256":index_sha,"indexBytes":len(iraw),"archiveBytes":offset,"rawBytes":raw_bytes,
                                "planSha256":sha(vr),"verificationSha256":sha(vraw),"retirementSha256":sha(rr)})
        (self.root/"records").rmdir()
        self.plan={**self.plan,"schema":"usct.private-audit-title-witness-plan/v3","compactProfile":"compact-html-window/v1",
                   "compactWindows":descriptors,"compactScratchRelative":"compact-witness-scratch"}
        raw=pretty(self.plan);put(self.root/worker.PLAN,raw);return sha(raw),old_results
    def check_result(self,plan_sha,old):
        d=self.root/worker.OUT;r=json.loads((d/"receipt.json").read_bytes())
        self.assertEqual(r["schema"],"usct.private-audit-title-witness-result/v2")
        self.assertEqual(r["planSha256"],plan_sha);self.assertEqual(r["compactProfile"],"compact-html-window/v1")
        self.assertEqual(r["compactWindowsSha256"],sha(pretty(self.plan["compactWindows"])))
        self.assertTrue(r["compactTransportOnly"]);self.assertFalse(r["releaseAuthority"]);self.assertEqual(r["exitCode"],1)
        self.assertEqual(sum(w["checks"] for w in r["windows"]),101)
        self.assertEqual([w["exitCode"] for w in r["windows"]],[0,1])
        for w,b in zip(r["windows"],old):self.assertEqual((d/(w["name"]+".stdout.json")).read_bytes(),b)
        self.assertFalse((self.root/"records").exists())
        scratch=self.root/"compact-witness-scratch"
        self.assertEqual(set(x.name for x in scratch.iterdir()),{"witness-window-0000","witness-window-0001"})
        for x in scratch.iterdir():self.assertEqual(list((x/"records").iterdir()),[])
    def test_explicit_compact_two_windows_one_prepared_source_matches_loose_bytes(self):
        plan_sha,old=self.compact()
        with patch.object(worker,"prepare_source",wraps=worker.prepare_source) as call:
            self.assertEqual(worker.run(self.root,plan_sha,True),1);self.assertEqual(call.call_count,1)
        self.check_result(plan_sha,old)
    def test_actual_compact_cli_exit_and_no_implicit_profile(self):
        plan_sha,old=self.compact()
        rejected=subprocess.run([sys.executable,"-B",worker.__file__,str(self.root),plan_sha],capture_output=True,timeout=30)
        self.assertEqual(rejected.returncode,2);self.assertFalse((self.root/worker.OUT).exists())
        r=subprocess.run([sys.executable,"-B",worker.__file__,str(self.root),plan_sha,"--compact-html-window-v1"],capture_output=True,timeout=60)
        self.assertEqual(r.returncode,1,r.stderr);self.assertEqual(r.stdout,b"");self.assertEqual(r.stderr,b"")
        self.check_result(plan_sha,old)
    def test_missing_verification_and_mixed_profile_refused_before_parse(self):
        plan_sha,_=self.compact();(self.root/"batch-0000-compact-html-verify-receipt.json").unlink()
        with patch.object(worker,"prepare_source",side_effect=RuntimeError("must not parse")),self.assertRaises((ValueError,OSError)):
            worker.run(self.root,plan_sha,True)
        self.assertFalse((self.root/worker.OUT).exists());self.assertFalse((self.root/"compact-witness-scratch").exists())
    def test_late_same_byte_witness_result_rebind_refuses_terminal(self):
        import private_audit_compact_title_windows as dispatcher
        plan_sha,_=self.compact();original=dispatcher.run_compact_title_windows
        def rebind(*args,**kw):
            result=original(*args,**kw)
            p=self.root/worker.OUT/"batch-0000.stdout.json";b=p.read_bytes()
            p.rename(self.root/"old-witness-result.json");put(p,b)
            return result
        with patch.object(dispatcher,"run_compact_title_windows",side_effect=rebind),self.assertRaises(ValueError):
            worker.run(self.root,plan_sha,True)
        self.assertFalse((self.root/worker.OUT/"receipt.json").exists())
if __name__=="__main__":unittest.main()
