import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest


HERE = Path(__file__).parent
FIXTURE = HERE / "maryland_fixtures"


class MarylandCollectionCoverage(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        for sample in FIXTURE.glob("*.txt"):
            shutil.copyfile(sample, self.root / sample.name)

    def scan(self):
        result = subprocess.run([sys.executable, HERE / "maryland_quality.py", self.root],
                                text=True, capture_output=True)
        return result.returncode, result.stdout

    def test_qualified_units_replay_with_only_official_evidence(self):
        (self.root / "vendor.txt").write_text("PRIVATE_SAMPLE_SENTINEL")
        code, output = self.scan()
        self.assertEqual(code, 0)
        self.assertEqual(output, self.scan()[1])
        self.assertNotIn("PRIVATE_SAMPLE_SENTINEL", output)
        run = json.loads(output)
        self.assertEqual(run["coverage"], {"numerator": 2, "denominator": 2})
        self.assertEqual(run["vendor_comparison"], "unavailable")
        self.assertEqual([row["provision"] for row in run["findings"]], ["1-101", "1-102"])
        self.assertTrue(all(row["disposition"] == "verified" for row in run["findings"]))

    def test_removed_unit_is_only_a_local_gap(self):
        (self.root / "1-102.txt").unlink()
        code, output = self.scan()
        self.assertEqual(code, 2)
        report = json.loads(output)
        self.assertEqual(report["state"], "inconclusive")
        self.assertEqual(report["coverage"], {"numerator": 1, "denominator": 2})
        self.assertEqual(report["dispositions"], {"verified": 1, "acquisition_gap": 1})
        self.assertEqual(report["findings"][1]["disposition"], "acquisition_gap")

    def test_changed_or_substituted_evidence_fails_closed(self):
        shutil.copyfile(self.root / "1-102.txt", self.root / "1-101.txt")
        code, output = self.scan()
        self.assertEqual(code, 3)
        report = json.loads(output)
        self.assertEqual(report["state"], "failed")
        self.assertIsNone(report["coverage"])

    def test_linked_local_sample_is_refused(self):
        sample = self.root / "1-101.txt"
        sample.unlink()
        sample.symlink_to(FIXTURE / sample.name)
        self.assertEqual(self.scan()[0], 3)

    def test_changed_inventory_cannot_change_the_declared_scope(self):
        local = self.root / "tool"
        (local / "maryland_fixtures").mkdir(parents=True)
        shutil.copyfile(HERE / "maryland_quality.py", local / "maryland_quality.py")
        shutil.copyfile(HERE / "uslm_fidelity.py", local / "uslm_fidelity.py")
        inventory = json.loads((FIXTURE / "inventory.json").read_text())
        inventory["provisions"] = []
        (local / "maryland_fixtures" / "inventory.json").write_text(json.dumps(inventory))
        result = subprocess.run([sys.executable, local / "maryland_quality.py", self.root],
                                text=True, capture_output=True)
        self.assertEqual(result.returncode, 3)
        self.assertIsNone(json.loads(result.stdout)["coverage"])
