import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


ROOT = Path(__file__).parent


class QualityReport(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.manifest = {
            "dataset": "usc", "unit": "title-18", "version": "fixture-1",
            "source": self.artifact("title.xml", '<section identifier="s"><content>Opening. End.</content></section>'),
            "provisions": [{"id": "s", "aliases": [], "page": {
                **self.artifact("page.html", '<div id="current-statute-body"><p>End.</p></div>'),
                "version": "fixture-1"}}],
        }

    def artifact(self, name, body):
        data = body.encode()
        (self.root / name).write_bytes(data)
        return {"path": name, "sha256": hashlib.sha256(data).hexdigest()}

    def scan(self):
        path = self.root / "manifest.json"
        path.write_text(json.dumps(self.manifest))
        return subprocess.run([sys.executable, ROOT / "quality_report.py", path],
                              capture_output=True, text=True)

    def test_missing_opening_replays(self):
        result = self.scan()
        self.assertEqual(result.returncode, 1, result.stderr)
        report = json.loads(result.stdout)
        self.assertEqual(report["state"], "completed")
        row, = report["findings"]
        self.assertEqual(row["disposition"], "verified_missing")
        self.assertIn("Opening.", row["expected"])
        self.assertEqual(row["observed"], "End.")
        self.assertEqual(result.stdout, self.scan().stdout)

    def test_identical_100_character_prefix_of_remainder_cannot_hide_ending_change(self):
        common = "same word " * 25
        self.manifest["source"] = self.artifact("title.xml", f'<section identifier="s"><content>Opening. {common}yes</content></section>')
        self.manifest["provisions"][0]["page"].update(self.artifact(
            "page.html", f'<div id="current-statute-body">{common}no</div>'))
        self.assertEqual(json.loads(self.scan().stdout)["findings"][0]["disposition"], "mismatch")

    def test_long_remainder_after_deleted_opening(self):
        common = "same word " * 25
        self.manifest["source"] = self.artifact("title.xml", f'<section identifier="s"><content>Opening. {common}</content></section>')
        self.manifest["provisions"][0]["page"].update(self.artifact(
            "page.html", f'<div id="current-statute-body">{common}</div>'))
        self.assertEqual(json.loads(self.scan().stdout)["findings"][0]["disposition"], "verified_missing")

    def test_retained_scope_decisions_have_evidence_and_explicit_denominators(self):
        for status in ("intentional_absence", "out_of_scope", "unsupported", "stale", "acquisition_gap"):
            with self.subTest(status=status):
                receipt = {"dataset": "usc", "unit": "title-18",
                           "source_sha256": self.manifest["source"]["sha256"], "provision": "s", "version": "fixture-1", "disposition": status,
                           "locator": "register/12", "reason": "bounded fixture decision"}
                self.manifest["provisions"] = [{"id": "s", "scope_receipt": self.artifact(
                    "receipt.json", json.dumps(receipt))}]
                report = json.loads(self.scan().stdout)
                row, = report["findings"]
                self.assertEqual(row["disposition"], status)
                self.assertEqual(row["denominator"], int(status not in ("out_of_scope", "intentional_absence")))
                self.assertEqual(row["numerator"], 0)

    def test_forged_group_refused(self):
        self.manifest["provisions"][0]["aliases"] = ["invented"]
        self.assertEqual(self.scan().returncode, 3)

    def test_pinned_cohort(self):
        run = subprocess.run([sys.executable, ROOT / "quality_report.py", ROOT / "quality_fixtures/manifest.json"],
                             capture_output=True, text=True)
        self.assertEqual(run.returncode, 1)
        report = json.loads(run.stdout)
        self.assertEqual(report["coverage"], {"numerator": 3, "denominator": 3})
        a, b, group = report["findings"]
        self.assertEqual((a["disposition"], b["disposition"]), ("verified", "verified_missing"))
        self.assertIn("Whoever, being an officer", b["expected"])
        self.assertEqual(group["aliases"], ["/us/usc/t18/s1008", "/us/usc/t18/s1009"])
        self.assertEqual(group["disposition"], "verified")
        self.assertEqual(group["publisher_status"], "repealed")

    def test_mismatch_is_inconclusive_and_corrupt_page_fails_scan(self):
        page = self.manifest["provisions"][0]["page"]
        page["version"] = "another edition"
        result = self.scan()
        self.assertEqual(result.returncode, 2)
        self.assertEqual(json.loads(result.stdout)["findings"][0]["disposition"], "edition_mismatch")
        page["version"] = self.manifest["version"]
        page["sha256"] = "0" * 64
        result = self.scan()
        self.assertEqual(result.returncode, 3)
        self.assertEqual(json.loads(result.stdout)["state"], "failed")

    def test_unavailable_pinned_source_preserves_unexamined_denominator(self):
        (self.root / "title.xml").unlink()
        result = self.scan()
        self.assertEqual(result.returncode, 2)
        report = json.loads(result.stdout)
        self.assertEqual(report["coverage"], {"numerator": 0, "denominator": 1})
        self.assertEqual(report["findings"][0]["disposition"], "acquisition_gap")

    def test_nested_section_and_conflicting_publisher_alias_refuse(self):
        for content in ('<section identifier="other"><section identifier="s"><content>End.</content></section></section>',
                        '<title><section identifier="s"><content>End.</content></section><section identifier="s t"/></title>'):
            self.manifest["source"] = self.artifact("title.xml", content)
            self.assertEqual(self.scan().returncode, 3)

    def test_scope_decision_cannot_cross_dataset(self):
        receipt = {"dataset": "another dataset", "unit": "title-18", "provision": "s",
                   "version": "fixture-1", "source_sha256": self.manifest["source"]["sha256"],
                   "disposition": "out_of_scope", "locator": "register/12", "reason": "fixture"}
        self.manifest["provisions"] = [{"id": "s", "scope_receipt": self.artifact("receipt", json.dumps(receipt))}]
        self.assertEqual(self.scan().returncode, 3)

    def test_relabelled_cohort_refuses_original_provenance(self):
        import shutil
        for file in (ROOT / "quality_fixtures").iterdir():
            if file.is_file():
                shutil.copyfile(file, self.root / file.name)
        self.manifest = json.loads((self.root / "manifest.json").read_text())
        self.manifest["version"] = "PL 119-1"
        for entry in self.manifest["provisions"]:
            entry["page"]["version"] = self.manifest["version"]
        self.assertEqual(self.scan().returncode, 3)

    def test_pinned_stored_sections_preserve_lane_evidence(self):
        run = subprocess.run([sys.executable, ROOT / "quality_report.py", ROOT / "quality_fixtures/stored.json"],
                             capture_output=True, text=True)
        self.assertEqual(run.returncode, 1)
        control, missing = json.loads(run.stdout)["findings"]
        self.assertEqual([i["lane"] for i in control["evidence"]["issues"]], ["editorial_notes"])
        self.assertEqual(missing["evidence"]["issues"][0]["lane"], "operative")
        self.assertIn("Whoever, being an officer", missing["expected"])
        self.assertEqual(missing["evidence"]["html_kind"], "renderer_fragment")

    def test_manifest_must_be_a_regular_file(self):
        run = subprocess.run([sys.executable, ROOT / "quality_report.py", self.root],
                             capture_output=True, text=True)
        self.assertEqual(run.returncode, 3)
        self.assertEqual(json.loads(run.stdout)["error"], "Expected regular manifest file")

    def test_source_encoding_must_be_unambiguously_utf8(self):
        xml = '<section identifier="s"><content>End.</content></section>'.encode("utf-16-le")
        (self.root / "title.xml").write_bytes(xml)
        self.manifest["source"]["sha256"] = hashlib.sha256(xml).hexdigest()
        run = self.scan()
        self.assertEqual(run.returncode, 3)
        self.assertEqual(json.loads(run.stdout)["error"], "Source XML contains NUL")
