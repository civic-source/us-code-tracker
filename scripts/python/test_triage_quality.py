import contextlib
import hashlib
import io
import json
import os
import shutil
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import triage_quality as scorer


class ScoringTests(unittest.TestCase):
    def test_wrong_reason_counts_as_miss(self):
        truth = [{"id": "a", "kind": "seeded_structure", "label": "defect", "expectedSymptoms": ["ordering"]}]
        rows = [{"id": "a", "assessment": "defect", "flagged": True, "reasons": ["other"]}]
        metrics = scorer.measure(truth, rows)
        self.assertEqual(metrics["missed_seeded"]["numerator"], 1)
        self.assertEqual(metrics["precision"]["rate"], 0)
        self.assertIsNone(metrics["clean_false_positives"]["rate"])


    def run_cli(self, *args):
        return subprocess.check_output([sys.executable, str(scorer.HERE / "triage_quality.py"), *args])

    def test_frozen_partitions_and_offline_replay(self):
        raw = self.run_cli("--deterministic-only")
        self.assertEqual(raw, self.run_cli("--deterministic-only"))
        report = json.loads(raw)
        holdout = report["metrics"]["holdout"]
        self.assertEqual(holdout["confirmed_detections"], 4)
        self.assertEqual(holdout["clean_false_positives"], scorer.fraction(0, 4))
        self.assertEqual(holdout["missed_historical"], scorer.fraction(0, 2))
        self.assertEqual(holdout["missed_seeded"], scorer.fraction(0, 2))
        self.assertEqual(report["metrics"]["calibration"]["cases"], 2)
        rows = {r["id"]: r for r in report["cases"]}
        self.assertEqual(rows["hold-c"]["assessment"], "clean")
        self.assertEqual(rows["hold-d"]["assessment"], "clean")
        lanes = [{i["lane"] for i in rows[k]["witness"]["issues"] if i["reason"] == "text_mismatch"}
                 for k in ("hold-a", "hold-b")]
        self.assertEqual(lanes, [{"editorial_notes"}, {"operative", "editorial_notes"}])

    def test_live_oracle_import_cannot_change_frozen_cli(self):
        program = (
            "import runpy, sys\n"
            "sys.path.insert(0, sys.argv[1])\n"
            'sys.modules["uslm_fidelity"] = None\n'
            "script = sys.argv[2]\n"
            "sys.argv = sys.argv[2:]\n"
            'runpy.run_path(script, run_name="__main__")\n'
        )
        raw = subprocess.check_output([
            sys.executable, "-B", "-c", program, str(scorer.HERE),
            str(scorer.HERE / "triage_quality.py"), "--deterministic-only",
        ])
        self.assertEqual(raw, self.run_cli("--deterministic-only"))

    def test_modified_frozen_oracle_refuses_replay(self):
        with tempfile.TemporaryDirectory() as tmp:
            fixtures = Path(tmp) / "fixtures"
            shutil.copytree(scorer.FIXTURES, fixtures)
            path = fixtures / "uslm_fidelity_412.py"
            path.write_bytes(path.read_bytes() + b"\n")
            with patch.object(scorer, "FIXTURES", fixtures):
                with self.assertRaisesRegex(ValueError, "SHA-256 mismatch: uslm_fidelity_412.py"):
                    scorer.replay()

    def test_draft_absent_or_invalid_leaves_baseline_intact(self):
        expected = json.loads(self.run_cli("--deterministic-only"))
        absent = json.loads(self.run_cli())
        self.assertEqual(absent["deterministic"], expected)
        self.assertEqual(absent["draft_assisted"]["state"], "not_run")
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "draft.json"
            path.write_text("null")
            invalid = json.loads(self.run_cli("--draft-receipt", str(path)))
        self.assertEqual(invalid["deterministic"], expected)
        self.assertEqual(invalid["draft_assisted"]["state"], "invalid_receipt")

    def test_run_failure_omits_local_paths(self):
        with tempfile.TemporaryDirectory() as tmp:
            output = io.StringIO()
            with patch.object(scorer, "FIXTURES", Path(tmp)), patch.object(sys, "argv", ["triage_quality"]), contextlib.redirect_stdout(output):
                self.assertEqual(scorer.main(), 2)
            self.assertEqual(json.loads(output.getvalue()), {
                "state": "inconclusive", "error": "Could not verify the pinned baseline inputs."
            })

    def test_pinned_inputs_reject_changed_bytes_and_special_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "source"
            expected = hashlib.sha256(b"original").hexdigest()
            path.write_bytes(b"changed")
            with self.assertRaises(ValueError):
                scorer.pinned(path, expected)
            fifo = Path(tmp) / "pipe"
            os.mkfifo(fifo)
            with self.assertRaises(ValueError):
                scorer.pinned(fifo, expected)

    def test_duplicate_capture_identity_cannot_be_scored(self):
        entry = {"provision": "a", "sha256": "a" * 64}
        with self.assertRaises(ValueError):
            scorer.provision_map(json.dumps({"provisions": [entry, entry]}))



if __name__ == "__main__":
    unittest.main()
