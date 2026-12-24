"""Source-free actual owner supervisor controls; never invoke actual source."""
import unittest,json,os,pathlib,tempfile
from unittest.mock import patch
from types import SimpleNamespace
import private_compact_actual_owner_supervisor as m
from test_private_compact_owner_handoff import fixture,join
from test_private_compact_owned_supervisor_adapter import fixture as receipt_fixture
class Test(unittest.TestCase):
    def test_fixed_attempt_and_scope_are_bound(self):
        import json
        b=join(fixture());a=json.loads(m.attempt_bytes(b));s=json.loads(m.output_scope(b,[1,2,16832,1000,1000]))
        self.assertEqual(a["scopeKey"],b["jobKey"]);self.assertEqual(a["cohortSha256"],b["claimSha256"])
        self.assertEqual(a["argv"],b["argv"]);self.assertEqual(a["reviewSha256"],b["ownerApprovalSha256"])
        self.assertEqual(s["outputRootIdentity"],"1:2:16832:1000:1000")
        self.assertEqual(s["sourceInventorySha256"],b["sourceInventorySha256"]);self.assertFalse(s["releaseAuthority"])
    def test_metadata_never_written_below_continuous_reserve(self):
        with patch.object(m.os,"fstatvfs",return_value=SimpleNamespace(f_bavail=1,f_frsize=4096)),patch.object(m,"exclusive") as emit:
            with self.assertRaises(ValueError):m.emit_control(0,"invented",b"x")
            emit.assert_not_called()
    def test_actual_missing_or_invented_scope_refused_before_archive(self):
        with patch.object(m,"actual_custody") as custody,patch.object(m,"owned_capture") as capture:
            with self.assertRaises(ValueError):m.actual_owner("/tmp/invented-compact-owner-test/stage","0"*64)
            custody.assert_not_called();capture.assert_not_called()
    def test_fixed_actual_python_first_no_inherited_path(self):
        b=join(fixture());runtime={"nodePath":"/invented/node/bin/node","compactRuntime":{"executable":"/invented/runtime/python/bin/python3"}}
        env=m.fixed_env(b,runtime)
        self.assertEqual(env["PATH"],"/invented/runtime/python/bin:/invented/node/bin:/usr/bin:/bin")
        self.assertNotIn("PYTHONPATH",env);self.assertNotIn("PYTHONHOME",env)
    def collector_fixture(self):
        td=tempfile.TemporaryDirectory(prefix="invented-compact-collector-");self.addCleanup(td.cleanup)
        root=pathlib.Path(td.name);stage=root/"stage";stage.mkdir(mode=0o700)
        output=stage/"output";output.mkdir(mode=0o700)
        sid=m.ident(stage.stat());fd=m.exact_dir(str(stage),sid);self.addCleanup(os.close,fd)
        b=join(fixture());b["outputDirectory"]=str(output)
        ar=m.attempt_bytes(b);attempt=(ar,m.exclusive(fd,"attempt.json",ar))
        # Only an invented completed capture shape, never spawn actual actor.
        w=m.wire(dict(schema="usct.private-compact-audit-direct-wait/v1",attemptSha256=m.digest(ar),returncode=1,
          elapsedMs=10,peakSampledGroupRssKiB=1,reason=None,observedGroupDrained=True,cleanup="not-required"))
        _,_,_,r,index=receipt_fixture()
        scope=json.loads(m.output_scope(b,m.ident(output.stat())))
        for k in ("sourceInventorySha256","sourceSha256","memberBytes","title","edition","acceptedRef","generatedAt","recipeSha256"):
            index["header"][k]=scope[k]
        ir=m.wire(index);r["indexSha256"]=m.digest(ir);r["recipeSha256"]=scope["recipeSha256"]
        p=output/"audit-report-v3-index.json";p.write_bytes(ir);p.chmod(0o400)
        return stage,sid,fd,b,attempt,w,m.wire(r),p
    def space(self):
        return patch.object(m.os,"fstatvfs",return_value=SimpleNamespace(f_bavail=1048576,f_frsize=4096))
    def test_actual_collector_tail_on_invented_0400_index(self):
        stage,sid,fd,b,attempt,w,out,p=self.collector_fixture()
        with self.space():
            wait=m.record_observed(fd,sid,attempt,"wait.json",w,1)
            def validate(extra):
                for n,v in extra.items():self.assertEqual(m.leaf(fd,n,65536),v)
                self.assertEqual(m.leaf(fd,"wait.json",65536),wait)
            self.assertEqual(m.finish_collector(fd,b,{"soleWriterAttested":True},attempt,wait,out,b"",validate),0)
        t=json.loads((stage/"terminal.json").read_bytes())
        self.assertEqual(t["manifestSha256"],m.digest(p.read_bytes()));self.assertTrue(t["independentPostflightRequired"]);self.assertFalse(t["releaseAuthority"])
    def test_late_state_hold_retains_wait_without_terminal(self):
        stage,sid,fd,b,attempt,w,out,p=self.collector_fixture()
        with self.space():
            wait=m.record_observed(fd,sid,attempt,"wait.json",w,1)
            def changed(extra):raise ValueError("invented late registry change")
            with self.assertRaises(ValueError):m.finish_collector(fd,b,{"soleWriterAttested":True},attempt,wait,out,b"",changed)
        self.assertEqual((stage/"wait.json").read_bytes(),w);self.assertFalse((stage/"terminal.json").exists())
    def test_late_index_inode_change_holds_before_terminal(self):
        stage,sid,fd,b,attempt,w,out,p=self.collector_fixture()
        with self.space():
            wait=m.record_observed(fd,sid,attempt,"wait.json",w,1)
            def changed(extra):
                if not extra:
                    raw=p.read_bytes();p.rename(p.with_name("old-index"));p.write_bytes(raw);p.chmod(0o400)
            with self.assertRaises(ValueError):m.finish_collector(fd,b,{"soleWriterAttested":True},attempt,wait,out,b"",changed)
        self.assertEqual((stage/"wait.json").read_bytes(),w);self.assertFalse((stage/"terminal.json").exists())
    def test_held_observation_and_unretained_status(self):
        stage,sid,fd,b,attempt,w,out,p=self.collector_fixture()
        with self.space():
            raw=m.wire({"directExit":-9})
            m.record_observed(fd,sid,attempt,"held.json",raw,-9)
            self.assertEqual((stage/"held.json").read_bytes(),raw)
            with self.assertRaises(m.ObservedWaitUnretained) as failure:
                m.record_observed(fd,sid,attempt,"held.json",raw,-9)
            self.assertEqual(failure.exception.direct_exit,-9)
if __name__=="__main__":unittest.main()
