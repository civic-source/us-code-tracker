import json
import os
from pathlib import Path
import runpy
import signal
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

module = runpy.run_path(str(Path(__file__).with_name("private_worker_observation.py")))
observe = module["observe_owned_child"]


def child(code):
    return [sys.executable, "-I", "-S", "-B", "-c", code]


@unittest.skipUnless(sys.platform == "linux", "Linux child receipt")
class Observation(unittest.TestCase):
    def test_ordinary_high_exit_distinguished_from_real_signal(self):
        for cmd, status, outcome, reason in (
            ("raise SystemExit(137)", 137, "exit", None),
            ("import os,signal; os.kill(os.getpid(),signal.SIGTERM)", -signal.SIGTERM, "signal", "term"),
        ):
            lines = []
            result = observe(child(cmd), stage="private-build", timeout=2,
                             postflight=lambda: self.fail("unexpected postflight"), diagnostics=lines.append)
            self.assertEqual(result, status)
            self.assertEqual(len(lines), 1)
            row = json.loads(lines[0])
            self.assertEqual((row["outcome"], row["signal"], row["postflight"]), (outcome,reason,"not-run"))
            self.assertEqual(row["exitCode"], status if outcome == "exit" else None)
            self.assertIs(type(row["elapsedMs"]), int)
            self.assertGreater(row["wait4_maxrss_kib"], 0)
            self.assertNotRegex(lines[0], "oom|out.of.memory")

    def test_timeout_uses_parent_deadline_not_signal_inference(self):
        lines = []
        with self.assertRaises(subprocess.TimeoutExpired):
            observe(child("import time; time.sleep(10)"), stage="private-readback", timeout=.04,
                    postflight=lambda: self.fail("unexpected postflight"), diagnostics=lines.append)
        row = json.loads(lines[0])
        self.assertEqual((row["outcome"], row["exitCode"], row["signal"]), ("timeout", None, None))
        self.assertGreaterEqual(row["elapsedMs"], 40)

    def test_opt_in_never_changes_child_bytes_or_late_refusal(self):
        with tempfile.TemporaryDirectory() as tmp:
            f = Path(tmp) / "invented-output"
            def custody():
                self.assertEqual(f.read_bytes(), b"invented output\n")
            for with_diagnostics in (False, True):
                lines = []
                with f.open("wb") as fd:
                    result = observe(child("print('invented output')"), stage="source-transport",
                                     timeout=2, postflight=custody, stdout=fd,
                                     diagnostics=lines.append if with_diagnostics else None)
                self.assertEqual(result, 0)
                custody()
                if with_diagnostics:
                    self.assertEqual(json.loads(lines[0])["postflight"],"passed")
                else:
                    self.assertEqual(lines, [])

            def hold():
                raise ValueError("private source or path must never appear")
            lines = []
            with self.assertRaisesRegex(ValueError, "private source or path"):
                observe(child("pass"), stage="source-transport", timeout=2, postflight=hold,
                        diagnostics=lines.append)
            self.assertEqual(json.loads(lines[0])["postflight"],"held")
            self.assertNotIn("private source or path",lines[0])

    def test_still_running_same_group_descendant_is_killed_before_return(self):
        fork = """import os,signal,sys,time
pid=os.fork()
if pid==0:
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
    while True: time.sleep(1)
with open(sys.argv[1], 'x') as f:
    f.write(str(pid))
"""
        with tempfile.TemporaryDirectory() as tmp:
            marker = Path(tmp) / "invented-descendant.pid"
            outcome = observe([*child(fork), str(marker)], stage="private-build", timeout=2,
                              postflight=lambda: None, stdout=subprocess.DEVNULL)
            self.assertEqual(outcome, 0)
            pid = int(marker.read_text())
            # A killed orphan may briefly remain a zombie; it must not run.
            stat = Path(f"/proc/{pid}/stat")
            import time
            until=time.monotonic()+2
            while True:
                try:
                    state=stat.read_text().rpartition(") ")[2].split()[0]
                except FileNotFoundError:
                    break
                if state in ("Z","X"):break
                self.assertLess(time.monotonic(),until,"same-group descendant still active")
                time.sleep(.01)

    def test_no_signal_or_reap_after_owned_child_is_lost(self):
        # Simulate external reap only at cleanup, after the first WNOWAIT
        # observed the child. An unsafe fallback must not signal a reused PID.
        from types import SimpleNamespace
        event = SimpleNamespace(si_code=os.CLD_EXITED,si_status=0)
        with (patch.object(subprocess,"Popen",return_value=SimpleNamespace(pid=23456)),
              patch.object(os,"waitid",side_effect=(event,ChildProcessError("fixture ECHILD"))),
              patch.object(os,"killpg") as kill,
              patch.object(os,"wait4") as reap):
            with self.assertRaises(ChildProcessError):
                observe(child("pass"),stage="private-build",timeout=2,postflight=self.fail)
            kill.assert_not_called()
            reap.assert_not_called()

    def test_broken_sink_and_untrusted_stage(self):
        def broken(_line):
            raise BrokenPipeError
        self.assertEqual(observe(child("pass"), stage="private-readback", timeout=2,
                                 postflight=lambda: None, diagnostics=broken),0)
        with patch.object(subprocess,"Popen") as spawn:
            with self.assertRaises(ValueError):
                observe(child("raise SystemExit(19)"), stage="/private/path", timeout=2,
                        postflight=lambda: None, diagnostics=self.fail)
            with self.assertRaises(ValueError):
                observe(child("raise SystemExit(19)"), stage="private-build", timeout=2,
                        postflight=lambda: None, stdout=subprocess.PIPE)
            spawn.assert_not_called()


if __name__=="__main__":
    unittest.main()
