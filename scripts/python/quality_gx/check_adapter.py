import json
from pathlib import Path
import subprocess
import sys
import unittest

from quality_gx import validate


ROW = {
    "dataset": "us-code", "unit": "title-18", "provision": "section-1004",
    "version": "fixture-a", "rule": "opening-text", "rule_version": "1",
    "source_sha256": "a" * 64, "source_locator": "/s1004", "severity": "error",
    "expected": "Example opening", "observed": "",
    "numerator": 1, "denominator": 1, "disposition": "verified_missing",
}


class ReportExpectations(unittest.TestCase):
    def test_valid_evidence_of_a_defect_passes_report_checks(self):
        self.assertTrue(validate([ROW])["success"])

    def test_duplicate_evidence_identity_fails(self):
        self.assertFalse(validate([ROW, ROW])["success"])

    def test_missing_provenance_fails(self):
        for changed in ({"source_locator": None}, {"source_sha256": "bad"}):
            with self.subTest(changed=changed):
                self.assertFalse(validate([ROW | changed])["success"])

    def test_impossible_coverage_fails(self):
        for changed in ({"numerator": 2}, {"numerator": -1}, {"denominator": 1.5}):
            with self.subTest(changed=changed):
                self.assertFalse(validate([ROW | changed])["success"])

    def test_incomplete_schema_fails(self):
        self.assertFalse(validate([{k: v for k, v in ROW.items() if k != "provision"}])["success"])

    def test_same_provision_rule_cannot_repeat_with_different_source_digest(self):
        self.assertFalse(validate([ROW, ROW | {"source_sha256": "b" * 64}])["success"])

    def test_blank_locator_fails_completeness(self):
        self.assertFalse(validate([ROW | {"source_locator": "   "}])["success"])

    def test_cli_rejects_misreported_run_rollups(self):
        report = {
            "format": "quality-run/v1", "findings": [ROW],
            "coverage": {"numerator": 1, "denominator": 1},
            "dispositions": {"verified_missing": 1}, "state": "completed",
        }
        for change, check in (
            ({"coverage": {"numerator": 0, "denominator": 1}}, "run_coverage_totals"),
            ({"coverage": {"numerator": True, "denominator": True}}, "run_coverage_totals"),
            ({"dispositions": {"verified": 1}}, "run_dispositions"),
            ({"state": "inconclusive"}, "run_state"),
        ):
            with self.subTest(change=change):
                result = subprocess.run(
                    [sys.executable, "-m", "quality_gx"], cwd=Path(__file__).resolve().parents[1],
                    input=json.dumps(report | change), text=True, capture_output=True,
                )
                self.assertEqual(result.returncode, 1, result.stderr)
                self.assertIn(check, json.loads(result.stdout)["failed"])

    def test_one_unit_coverage_and_severity_depend_on_disposition(self):
        for changed in ({"numerator": 9, "denominator": 9}, {"disposition": "edition_mismatch"},
                        {"disposition": "out_of_scope", "numerator": 0}, {"severity": "info"}):
            with self.subTest(changed=changed):
                self.assertFalse(validate([ROW | changed])["success"])

    def test_unrecognized_severity_or_disposition_fails(self):
        for changed in ({"severity": "mistyped"}, {"disposition": "unconfirmed_missing"}):
            with self.subTest(changed=changed):
                self.assertFalse(validate([ROW | changed])["success"])

    def test_evidence_needs_text_on_at_least_one_side(self):
        for changed in ({"expected": []}, {"observed": 47}, {"expected": ""}):
            with self.subTest(changed=changed):
                self.assertFalse(validate([ROW | changed])["success"])
