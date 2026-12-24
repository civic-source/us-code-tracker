"""Physical invented-only child marker fixture. Requires writable /tmp and
current hard start floor; uses no genuine source, real claim, or actor.
"""
import fcntl,json,os,pathlib,stat,subprocess,sys,tempfile,unittest
from types import SimpleNamespace
from unittest.mock import patch
import private_compact_owner_child_gate as g
from private_restored_batch_runner import ident,stamp
from test_private_compact_owner_handoff import fixture,raw,H,p,join

class TestGate(unittest.TestCase):
    def fixture(self):
        td=tempfile.TemporaryDirectory(prefix="invented-compact-owner-",dir="/tmp");self.addCleanup(td.cleanup)
        root=pathlib.Path(td.name);stage=root/"stage";reg=root/g.REGISTRY
        stage.mkdir(mode=0o700);reg.mkdir(mode=0o700)
        lock=os.open(reg/"registry.lock",os.O_CREAT|os.O_EXCL|os.O_RDWR,0o600);self.addCleanup(os.close,lock)
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        def emit(path,b):
            with path.open("xb") as fd:fd.write(b);fd.flush();os.fsync(fd.fileno())
            path.chmod(0o400)
        genesis=raw(dict(schema="invented-fixture-genesis"));emit(reg/"genesis.json",genesis)
        f=list(fixture());a,c,inv,rt,rr,cu,ac,paths=f
        fields=dict(stagePath=str(stage),stageIdentity=ident(stage.stat()),registryPath=str(reg),registryIdentity=ident(reg.stat()),
                    genesisSha256=H(genesis),lockStamp=stamp(os.fstat(lock)))
        c["approval"].update(fields);c["approvalSha256"]=H(c["approval"]);claim=raw(c);cid=H(claim)
        emit(reg/("claim-"+cid+".json"),claim)
        a.update(fields,claimSha256=cid,runtimePath=str(root/"invented-runtime"),nodePath=str(root/"invented-node"),
                 archivePath=str(root/"never-read-invented-archive"),acceptedRepository=str(root/"invented-data"),
                 argvPrefix=[str(root/"invented-node"),"--import","tsx","scripts/audit-compact-title-actual.ts",str(stage/"owner-approval.json"),H(rt)])
        bound=join(f);approval=raw(a);ap=H(approval)
        attempt=raw(dict(schema="usct.private-compact-audit-attempt/v1",scopeKey=bound["jobKey"],cohortSha256=cid,
                    title=bound["normalized"]["title"],argv=bound["argv"],cwd=bound["cwd"],recipeSha256=bound["recipeSha256"],
                    reviewSha256=ap,candidateOnly=True,releaseAuthority=False))
        for name,b in zip(g.FILES,(approval,inv,rt,rr,cu,ac,paths,attempt)):emit(stage/name,b)
        return root,stage,reg,lock,cid,ap
    def child(self,stage,pin):
        py=pathlib.Path(g.__file__).resolve()
        bootstrap="import sys,runpy;sys.path.insert(0,sys.argv[1]);sys.argv=sys.argv[2:];runpy.run_path(sys.argv[0],run_name='__main__')"
        return subprocess.run([sys.executable,"-ISB","-c",bootstrap,str(py.parent),str(py),"--invented",str(stage),pin],
             capture_output=True,timeout=10,check=False)
    def held(self,x,stage):
        self.assertEqual(x.returncode,31,x.stdout+x.stderr)
        self.assertEqual(x.stdout,b"");self.assertEqual(x.stderr,b"private compact child held\n")
        self.assertFalse((stage/g.MARK).exists())
    def test_real_invented_child_marker_and_duplicate(self):
        root,stage,reg,lock,cid,ap=self.fixture()
        x=self.child(stage,ap);self.assertEqual(x.returncode,0,x.stderr)
        v=json.loads(x.stdout);marker=stage/g.MARK;st=marker.lstat();b=marker.read_bytes()
        self.assertEqual(v["markerSha256"],H(b));self.assertEqual(v["claimSha256"],cid);self.assertFalse(v["actualReadAuthorized"])
        self.assertEqual(stat.S_IMODE(st.st_mode),0o400);self.assertEqual(st.st_nlink,1)
        x=self.child(stage,ap);self.assertEqual(x.returncode,31);self.assertEqual(x.stdout,b"")
        self.assertEqual(marker.read_bytes(),b);self.assertEqual(stamp(marker.lstat()),stamp(st))
    def test_same_bytes_changed_stage_inode(self):
        root,stage,reg,lock,cid,ap=self.fixture()
        old=root/"old-stage";stage.rename(old);stage.mkdir(mode=0o700)
        for n in g.FILES:
            p=stage/n;p.write_bytes((old/n).read_bytes());p.chmod(0o400)
        self.held(self.child(stage,ap),stage)
    def test_external_approval_and_registry_missing_or_changed(self):
        for k in ("owner-approval.json","runtime-review.json","claim","unlocked","approval-pin"):
            with self.subTest(k=k):
                root,stage,reg,lock,cid,ap=self.fixture()
                if k in g.FILES:
                    p=stage/k;p.chmod(0o600);p.write_bytes(b"changed");p.chmod(0o400)
                    if k=="owner-approval.json":p.unlink()
                elif k=="claim":
                    p=reg/("claim-"+cid+".json");p.chmod(0o600);p.write_bytes(b"changed");p.chmod(0o400)
                elif k=="unlocked":fcntl.flock(lock,fcntl.LOCK_UN)
                else:ap="0"*64
                self.held(self.child(stage,ap),stage)
    def test_controlled_low_start_space_before_marker(self):
        root,stage,reg,lock,cid,ap=self.fixture()
        with patch.object(g.os,"fstatvfs",return_value=SimpleNamespace(f_bavail=1,f_frsize=4096)):
            with self.assertRaises(ValueError):g.invented_child_gate(str(stage),ap)
        self.assertFalse((stage/g.MARK).exists())
        with self.assertRaises(ValueError):g.actual_child_gate(str(stage),ap,"0"*64)
    def test_fixed_owner_compatible_actual_python_metadata(self):
        td=tempfile.TemporaryDirectory(prefix="invented-owner-python-");self.addCleanup(td.cleanup)
        root=pathlib.Path(td.name);exe=root/"python/bin/python3";exe.parent.mkdir(parents=True)
        body=b"invented executable bytes, never launched";exe.write_bytes(body);exe.chmod(0o500)
        expected=stamp(exe.stat());expected_wire=":".join(map(str,expected))
        self.assertEqual(g.actual_python_leaf(str(root),str(exe),p(body),expected_wire),expected)
        with self.assertRaises(ValueError):g.actual_python_leaf(str(root),str(exe),p(b"wrong"),expected_wire)
        with self.assertRaises(ValueError):g.actual_python_leaf(str(root),str(exe),p(body),expected_wire+"0")
        with self.assertRaises(ValueError):g.actual_python_leaf(".",str(exe),p(body),expected_wire)
        other=root/"other";other.write_bytes(body);other.chmod(0o500)
        with self.assertRaises(ValueError):g.actual_python_leaf(str(root),str(other),p(body),":".join(map(str,stamp(other.stat()))))
        wrong_owner=list(expected);wrong_owner[3]=os.geteuid()+1
        with patch.object(g,"executable_or_module_pin",return_value=wrong_owner):
            with self.assertRaises(ValueError):g.actual_python_leaf(str(root),str(exe),p(body),":".join(map(str,wrong_owner)))
        old=root/"old-python";exe.rename(old);exe.symlink_to(old)
        with self.assertRaises(ValueError):g.actual_python_leaf(str(root),str(exe),p(body),expected_wire)
if __name__=="__main__":unittest.main()
