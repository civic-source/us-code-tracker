"""Linux-only private process diagnostic seam, used by source-free tests.

Not a publisher, release gate, retry policy, or memory-capacity measurement.
"""
import json
import os
import signal
import subprocess
import sys
import time

SCHEMA = "usct.private-worker-observation/v1"
STAGES = frozenset({"source-transport", "private-build", "private-readback"})
SIGNALS = {getattr(signal, f"SIG{name}"): name.lower() for name in
           ("KILL", "SEGV", "BUS", "ABRT", "XCPU", "XFSZ", "ILL", "FPE", "TERM", "INT")}


def _child_status(event):
    if event.si_code == os.CLD_EXITED:
        return "exit", event.si_status, None
    if event.si_code in (os.CLD_KILLED, os.CLD_DUMPED):
        return "signal", None, SIGNALS.get(event.si_status, "other")
    raise RuntimeError("private worker wait status unavailable")


def observe_owned_child(argv, *, stage, timeout, postflight, diagnostics=None, stdout=None):
    """Own a bounded session; return its status, never the diagnostic.

    postflight runs only after normal exit 0 and must raise on late custody
    failure. Opt-in diagnostics get one finite line; reporter failure is ignored.
    The caller must supervise this child on one thread, with no competing
    process reaper or SIGCHLD policy change. The postflight and diagnostic
    callbacks are trusted and must not reap children or change that policy.
    A pipe is prohibited: this helper does not drain child output. Use an
    already bounded file or DEVNULL. Timing ends at owned-child cleanup
    (before postflight), and RSS is the Linux wait4 direct-child measurement.
    No statement about cause, bytes, ancestor resources or pipeline-wide memory.
    """
    if (sys.platform != "linux" or signal.getsignal(signal.SIGCHLD) != signal.SIG_DFL
        or type(stage) is not str or stage not in STAGES or type(timeout) not in (int, float)
        or not 0 < timeout <= 60 or stdout == subprocess.PIPE):
        raise ValueError("invalid private child observation scope")
    start = time.monotonic_ns()
    deadline = start + int(timeout * 1_000_000_000)
    child = subprocess.Popen(argv, stdin=subprocess.DEVNULL, stdout=stdout,
                             stderr=subprocess.DEVNULL, start_new_session=True)
    event = None
    timed_out = False
    try:
        while True:
            event = os.waitid(os.P_PID, child.pid, os.WEXITED | os.WNOHANG | os.WNOWAIT)
            if event is not None:
                break
            remaining = deadline - time.monotonic_ns()
            if remaining <= 0:
                timed_out = True
                break
            time.sleep(min(0.01, remaining / 1_000_000_000))
    finally:
        # Keep the leader unreaped through process group cleanup. If wait
        # ownership is lost, this waitid throws before any signal can be sent.
        os.waitid(os.P_PID, child.pid, os.WEXITED | os.WNOHANG | os.WNOWAIT)
        try:
            os.killpg(child.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        finally:
            pid, status, usage = os.wait4(child.pid, 0)
            child.returncode = os.waitstatus_to_exitcode(status)
    if pid != child.pid:
        raise RuntimeError("private worker wait ownership unavailable")
    elapsed_ms = (time.monotonic_ns() - start) // 1_000_000
    if timed_out:
        outcome, exit_code, signal_name = "timeout", None, None
    else:
        outcome, exit_code, signal_name = _child_status(event)
    custody = "not-run"
    try:
        if outcome == "exit" and exit_code == 0:
            custody = "held"
            postflight()
            custody = "passed"
    finally:
        if diagnostics is not None:
            record = dict(schema=SCHEMA, stage=stage, outcome=outcome, exitCode=exit_code,
                          signal=signal_name, postflight=custody, elapsedMs=elapsed_ms,
                          wait4_maxrss_kib=usage.ru_maxrss)
            line = json.dumps(record, sort_keys=True, separators=(",", ":"), allow_nan=False) + "\n"
            try:
                diagnostics(line)
            except Exception:  # A broken or disconnected diagnostic sink does not affect result.
                pass
    if timed_out:
        raise subprocess.TimeoutExpired(cmd="private-worker", timeout=timeout)
    return child.returncode
