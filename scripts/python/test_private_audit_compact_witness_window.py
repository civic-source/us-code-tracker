"""Invented two-window independent witness parity; no publisher or actual data."""
import gzip,hashlib,json,os,tempfile,unittest
from pathlib import Path
from uslm_fidelity import prepare_source
from uslm_fidelity_batch import batch_checks
from private_audit_compact_evidence import index_value,wire
from private_audit_compact_witness_window import CompactWitnessWindow,validate_controls

def sha(b):return hashlib.sha256(b).hexdigest()
def pin(b):return {"bytes":len(b),"sha256":sha(b)}
def result_bytes(v):return (json.dumps(v,ensure_ascii=False,sort_keys=True)+"\n").encode()
def save(p,b):
    with p.open("xb") as f:f.write(b)
    p.chmod(0o400)
    return p
def packed(parent,pages):
    p=parent/"packed";p.mkdir(mode=0o700);offset=0;raw_bytes=0;rows=[];expected=[]
    chunks=[]
    for path,b in pages:
        e={"path":path,"byteLength":len(b),"sha256":sha(b)}
        f=gzip.compress(b,compresslevel=6,mtime=0)
        rows.append({**e,"offset":offset,"frameBytes":len(f),"frameSha256":sha(f)})
        chunks.append(f);expected.append(e);offset+=len(f);raw_bytes+=len(b)
    save(p/"evidence.gzframes",b"".join(chunks));idx=wire(index_value(rows,offset,raw_bytes));save(p/"evidence-index.json",idx)
    return p,expected,sha(idx)
class TestCompactWitnessWindow(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory(prefix="invented-compact-witness-");self.root=Path(self.tmp.name).resolve()
        sections="".join(f'<section identifier="/us/usc/t18/s{i}"><num>{i}.</num><heading>Invented heading</heading><content>Invented body.</content></section>' for i in range(1,102))
        raw=('<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"><meta><docPublicationName>Online@120-1</docPublicationName></meta><main><title identifier="/us/usc/t18"><num>18</num><chapter identifier="/us/usc/t18/ch1"><num>1</num>'+sections+'</chapter></title></main></uscDoc>').encode()
        self.source=prepare_source(save(self.root/"input.xml",raw),sha(raw))
    def tearDown(self):self.tmp.cleanup()
    def fixture(self,ordinal,start,count):
        parent=self.root/f"case-{ordinal}";parent.mkdir(mode=0o700)
        loose=parent/"loose";loose.mkdir(mode=0o700);(loose/"records").mkdir(mode=0o700)
        scratch=parent/"scratch";scratch.mkdir(mode=0o700)
        checks=[];html=[];pages=[]
        for n in range(start,start+count):
            for lane in ("candidate","stored") if n==1 else ("candidate",):
                ident=f"{n}-{lane}";path=f"records/{ident}.html"
                page=f'<h1>{n}. Invented heading</h1><p>{"Incorrect body." if n==101 else "Invented body."}</p>'.encode()
                checks.append({"id":ident,"section":f"/us/usc/t18/s{n}","html":path,"fragment":True})
                html.append({"id":ident,"html":path,**pin(page)});pages.append((path,page));save(loose/path,page)
        manifest=(json.dumps({"schemaVersion":"usct.fidelity-batch/v1","checks":checks},indent=2)+"\n").encode()
        mp=save(loose/"checks.json",manifest)
        pp,expected,index_sha=packed(parent,pages)
        return parent,scratch,mp,pin(manifest),html,pp,expected,index_sha
    def bridge(self,f,ordinal):
        parent,scratch,mp,mpin,html,pp,expected,index_sha=f
        return CompactWitnessWindow(scratch,ordinal,self.source,mp,mpin,html,pp,expected,index_sha)
    def test_actual_two_windows_101_owners_same_prepared_source_and_old_bytes(self):
        codes=[];counts=0
        for ordinal,start,count in ((0,1,100),(1,101,1)):
            f=self.fixture(ordinal,start,count);parent,_,mp,*_=f
            old=batch_checks(self.source,mp,True,True,True)
            with self.bridge(f,ordinal) as w:
                raw=w.run();self.assertEqual(raw,result_bytes(old));v=json.loads(raw)
                counts+=len(v["checks"]);codes.append(max(x["exitCode"] for x in v["checks"]))
                self.assertTrue((w.records/"1-candidate.html").exists() if ordinal==0 else (w.records/"101-candidate.html").exists())
                output=save(parent/"witness-result.json",raw)
                outcome=w.retire(output,pin(raw));self.assertEqual(outcome["retiredScratchLeaves"],len(v["checks"])+1)
                self.assertFalse(outcome["releaseAuthority"]);self.assertEqual(list(w.records.iterdir()),[])
                self.assertEqual(output.read_bytes(),raw)
        self.assertEqual(counts,102);self.assertEqual(codes,[0,1])
    def test_wrong_result_and_late_rebind_hold_with_scratch(self):
        for ordinal,mutation in ((2,"wrong-result"),(3,"pack-rebind"),(4,"scratch-rebind")):
            f=self.fixture(ordinal,1,1);parent,*_=f
            with self.bridge(f,ordinal) as w:
                raw=w.run();out=save(parent/"result.json",b"wrong" if mutation=="wrong-result" else raw)
                if mutation!="wrong-result":
                    path=(f[5]/"evidence.gzframes") if mutation=="pack-rebind" else (w.records/"1-candidate.html")
                    b=path.read_bytes();path.rename(parent/"old");save(path,b)
                with self.assertRaises((ValueError,OSError)):w.retire(out,pin(out.read_bytes()))
                self.assertTrue((w.records/"1-candidate.html").exists())
    def test_bad_control_bounds_and_missing_frame_fail_before_materialization(self):
        f=self.fixture(5,1,1);parent,scratch,mp,mpin,html,pp,expected,index_sha=f
        bad=[{**html[0],"sha256":"0"*64},*html[1:]]
        with self.assertRaises(ValueError):CompactWitnessWindow(scratch,5,self.source,mp,mpin,bad,pp,expected,index_sha)
        self.assertEqual(list(scratch.iterdir()),[])
        bad=[{**html[0],"bytes":17*1024**2},*html[1:]]
        with self.assertRaises(ValueError):validate_controls(mp.read_bytes(),bad,expected,self.source)
        (pp/"evidence.gzframes").chmod(0o600);(pp/"evidence.gzframes").write_bytes(b"");(pp/"evidence.gzframes").chmod(0o400)
        with self.assertRaises(ValueError):self.bridge(f,5)
        self.assertEqual(list(scratch.iterdir()),[])
if __name__=="__main__":unittest.main()
