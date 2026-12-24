"""Physical invented Node -> pinned Python marker-gate entry. No publisher
source, actual registry, renderer, or actual capability. Run in exact source-
only layout with reviewed managed Node/tsx and Python executable.
"""
import hashlib,pathlib,sys,unittest
from types import SimpleNamespace
from private_hosted_title_audit_runner import owned_capture
from private_hosted_title_audit_seed import clean_env,REPO
import private_compact_owner_child_gate as gate
import test_private_compact_owner_child_gate as fixture
class TestNodeGate(fixture.TestGate):
    def command(self,stage,pin,wrong_python=False):
        root=pathlib.Path(gate.__file__).resolve().parents[2]
        python=pathlib.Path(sys.executable).resolve()
        node=python.parents[2]/"node/bin/node"
        # Fixed managed sibling only; Node independently holds and reads its
        # exact expected Python pin before invoking fixed helper.
        data=python.read_bytes();sha=hashlib.sha256(data).hexdigest()
        if wrong_python:sha="0"*64
        argv=[str(node),"--import","tsx",str(root/"scripts/audit-compact-title-actual.ts")]
        return root,argv+[ "--invented-owner-gate",str(stage),pin,str(len(data)),sha]
    def owned(self,stage,root,argv):
        self.assertEqual(root,REPO)
        rc,out,err,elapsed,peak=owned_capture(argv,stage,clean_env(),dict(wallSeconds=240,sampledRssKiB=1310720,reserveBytes=2214592512,stdoutBytes=65536,stderrBytes=4096))
        self.assertTrue(0<=elapsed<=240000 and 0<=peak<=1310720)
        return SimpleNamespace(returncode=rc,stdout=out,stderr=err)
    def child(self,stage,pin):
        root,argv=self.command(stage,pin)
        return self.owned(stage,root,argv)
    def held(self,x,stage):
        self.assertEqual(x.returncode,31,x.stdout+x.stderr);self.assertEqual(x.stdout,b"")
        self.assertEqual(x.stderr,b"Private compact owner gate held\n")
        self.assertFalse((stage/gate.MARK).exists())
    def test_wrong_python_pin_before_child_marker(self):
        root,stage,reg,lock,cid,ap=self.fixture()
        cwd,argv=self.command(stage,ap,wrong_python=True)
        self.held(self.owned(stage,cwd,argv),stage)
    def test_actual_main_still_unissued(self):
        root,stage,reg,lock,cid,ap=self.fixture()
        cwd,argv=self.command(stage,ap)
        result=self.owned(stage,cwd,argv[:4])
        self.assertEqual(result.returncode,2);self.assertEqual(result.stdout,b"")
        self.assertEqual(result.stderr,b"Private actual compact admission unissued\n")
        self.assertFalse((stage/gate.MARK).exists())
if __name__=="__main__":unittest.main()
