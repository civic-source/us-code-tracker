"""Source-free local capture and teardown controls. No publisher access.
Run physical cases only in reviewed disposable PID namespace/owned executor.
"""
import os,pathlib,signal,subprocess,sys,unittest
from types import SimpleNamespace
from unittest.mock import Mock,patch
import private_hosted_title_audit_runner as m

LIMITS=dict(wallSeconds=240,sampledRssKiB=1310720,reserveBytes=2214592512,stdoutBytes=65536,stderrBytes=4096)
ENV=dict(PATH="/usr/bin:/bin",LC_ALL="C.UTF-8")
ROOT=pathlib.Path.cwd()
def command(case):
    # Closed invented only; no arbitrary command, shell, or source path.
    code={
      "success":"import sys;sys.stdout.write('invented\\n');sys.exit(1)",
      "overflow":"import os,time;os.write(1,b'x'*70000);time.sleep(10)",
      "low":"import time;time.sleep(10)",
    }[case]
    return [sys.executable,"-ISB","-c",code]

class TestPhysical(unittest.TestCase):
    def test_actual_tiny_success(self):
        with patch.object(m.shutil,"disk_usage",return_value=SimpleNamespace(free=3*1024**3)):
            rc,out,err,elapsed,peak=m.owned_capture(command("success"),ROOT,ENV,LIMITS)
        self.assertEqual((rc,out,err),(1,b"invented\n",b""))
        self.assertTrue(0<=elapsed<=240000 and 0<=peak<=1310720)
    def test_actual_stream_overflow_closed(self):
        with patch.object(m.shutil,"disk_usage",return_value=SimpleNamespace(free=3*1024**3)):
            with self.assertRaises(m.Held) as e:m.owned_capture(command("overflow"),ROOT,ENV,LIMITS)
        self.assertEqual(e.exception.reason,"stream-cap")
        self.assertEqual(e.exception.cleanup,"owned-group-drained")
        self.assertEqual(e.exception.rc,-signal.SIGKILL)
        self.assertLessEqual(e.exception.stdout_bytes,LIMITS["stdoutBytes"])
    def test_actual_early_sample_floor_hold(self):
        with patch.object(m.shutil,"disk_usage",return_value=SimpleNamespace(free=LIMITS["reserveBytes"]-1)):
            with self.assertRaises(m.Held) as e:m.owned_capture(command("low"),ROOT,ENV,LIMITS)
        self.assertEqual(e.exception.reason,"disk-reserve")
        self.assertEqual(e.exception.cleanup,"owned-group-drained")
        self.assertEqual(e.exception.rc,-signal.SIGKILL)

class TestCleanup(unittest.TestCase):
    def test_unreaped_observation_exact_group(self):
        p=SimpleNamespace(pid=12345)
        with patch.object(m.os,"getpgid",return_value=p.pid),patch.object(m.os,"getsid",return_value=p.pid),patch.object(m.os,"killpg") as kill,patch.object(m.os,"waitid",return_value=SimpleNamespace(si_pid=p.pid)) as wait,patch.object(m,"groups",return_value={p.pid:{p.pid:0}}):
            self.assertTrue(m.cleanup_owned_before_reap(p,ENV))
        kill.assert_called_once_with(p.pid,signal.SIGKILL)
        self.assertTrue(wait.call_args.args[2]&os.WNOWAIT)
    def test_residual_group_not_confused_with_direct_exit(self):
        p=SimpleNamespace(pid=12345)
        with patch.object(m.os,"getpgid",return_value=p.pid),patch.object(m.os,"getsid",return_value=p.pid),patch.object(m.os,"killpg"),patch.object(m.os,"waitid",return_value=SimpleNamespace(si_pid=p.pid)),patch.object(m,"groups",return_value={p.pid:{p.pid:0,12346:10}}),patch.object(m.time,"monotonic",side_effect=[0,0,5.1,5.1]),patch.object(m.time,"sleep"):
            self.assertFalse(m.cleanup_owned_before_reap(p,ENV))
    def test_unknown_session_only_direct_signal_and_hold(self):
        p=SimpleNamespace(pid=12345)
        with patch.object(m.os,"getpgid",return_value=p.pid),patch.object(m.os,"getsid",return_value=12344),patch.object(m.os,"killpg") as group,patch.object(m.os,"kill") as direct:
            self.assertFalse(m.cleanup_owned_before_reap(p,ENV))
        group.assert_not_called();direct.assert_called_once_with(p.pid,signal.SIGKILL)
    def test_sample_failure_never_claims_cleanup(self):
        p=SimpleNamespace(pid=12345)
        with patch.object(m.os,"getpgid",return_value=p.pid),patch.object(m.os,"getsid",return_value=p.pid),patch.object(m.os,"killpg"),patch.object(m.os,"waitid",return_value=SimpleNamespace(si_pid=p.pid)),patch.object(m,"groups",side_effect=m.Held("sampling-row-held")):
            self.assertFalse(m.cleanup_owned_before_reap(p,ENV))
class TestInterruption(unittest.TestCase):
    def test_sampling_cleanup_and_close_interruption_attempt_sole_wait(self):
        for where in ("sampling","cleanup","close"):
            with self.subTest(where=where):
                p=Mock(pid=12345);p.wait.return_value=-signal.SIGKILL
                sel=Mock()
                sample=KeyboardInterrupt() if where=="sampling" else m.Held("sampling-row-held")
                teardown=KeyboardInterrupt() if where=="cleanup" else None
                if where=="close":sel.close.side_effect=KeyboardInterrupt()
                with patch.object(m.subprocess,"Popen",return_value=p),patch.object(m.selectors,"DefaultSelector",return_value=sel),patch.object(m.os,"set_blocking"),patch.object(m.os,"getpgid",return_value=p.pid),patch.object(m.os,"getsid",return_value=p.pid),patch.object(m,"groups",side_effect=sample),patch.object(m,"cleanup_owned_before_reap",return_value=True,side_effect=teardown) as cleanup:
                    with self.assertRaises(m.Held) as e:m.owned_capture(command("success"),ROOT,ENV,LIMITS)
                self.assertEqual(e.exception.reason,"capture-interrupted-held")
                self.assertEqual(e.exception.rc,-signal.SIGKILL)
                cleanup.assert_called_once()
                p.wait.assert_called_once_with(timeout=5)
                self.assertEqual(e.exception.cleanup,"owned-group-drain-held" if where=="cleanup" else "owned-group-drained")
    def test_interruption_during_direct_wait_is_held_no_second_wait(self):
        p=Mock(pid=12345);p.wait.side_effect=KeyboardInterrupt()
        with patch.object(m.subprocess,"Popen",return_value=p),patch.object(m.selectors,"DefaultSelector",return_value=Mock()),patch.object(m.os,"set_blocking"),patch.object(m.os,"getpgid",return_value=p.pid),patch.object(m.os,"getsid",return_value=p.pid),patch.object(m,"groups",side_effect=m.Held("sampling-row-held")),patch.object(m,"cleanup_owned_before_reap",return_value=True) as cleanup:
            with self.assertRaises(m.Held) as e:m.owned_capture(command("success"),ROOT,ENV,LIMITS)
        self.assertEqual(e.exception.reason,"direct-wait-held")
        self.assertIsNone(e.exception.rc)
        cleanup.assert_called_once()
        p.wait.assert_called_once_with(timeout=5)

if __name__=="__main__":unittest.main()
