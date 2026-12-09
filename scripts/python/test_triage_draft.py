"""Offline review controls use a separate synthetic case, independent of the frozen evaluation."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from triage_draft import evidence_id, summarize_draft


class DraftReviewTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name) / "draft.json"
        self.case = {"id": "stub", "group": "stub", "split": "holdout", "kind": "seed",
                     "label": "clean", "evidence": ["source"]}
        self.baseline = {"cases": [{**self.case, "flagged": False, "assessment": "clean",
                                     "reasons": [], "witness": {"issues": [{"reason": "text_mismatch", "expected": "blue", "actual": "cyan"}]}}]}
        self.args = ("1" * 64, "2" * 64, [self.case], self.baseline, {"source": {"sha256": "3" * 64}})
        self.payload = {"schema_version": "usct.synthetic-quality-draft/v1", "model_id": "synthetic-quality-triage-v1",
                        "corpus_sha256": self.args[0], "rubric_sha256": self.args[1],
                        "cases": [{"id": "stub", "output": {"draftSummary": "Review the label.",
                            "claims": [{"statement": "The label is red.", "citedEvidenceIds": [evidence_id(self.args[0], "stub")],
                                        "supportStatus": "supported"}], "unresolvedQuestions": []}}]}

    def evaluate(self):
        self.path.write_text(json.dumps(self.payload))
        return summarize_draft(self.path, *self.args)

    def test_reviewer_rejects_unsupported_claim_despite_valid_evidence_id(self):
        canonical = json.dumps(self.baseline, sort_keys=True)
        self.assertEqual(summarize_draft(None, *self.args)["state"], "not_run")
        first = self.evaluate()["receipts"][0]
        self.assertTrue(first["adapter"]["validationPassed"])
        review = {"disposition": "reject_unsupported", "reason": "The observed value is cyan, while the claim says red.",
                  "output_sha256": first["adapter"]["outputHash"]}
        self.payload["cases"][0]["review"] = review
        result = self.evaluate()
        self.assertEqual(result["receipts"][0]["review"]["disposition"], "reject_unsupported")
        self.assertEqual(result["synthetic_counts"]["unsupported_claims"], 1)
        self.assertIsNone(result["measured"]["reviewer_seconds"])
        self.assertEqual(json.dumps(self.baseline, sort_keys=True), canonical)
        self.payload["cases"][0]["output"]["claims"][0]["statement"] = "A different diagnosis."
        self.assertEqual(self.evaluate()["receipts"][0]["review"]["disposition"], "unreviewed")

    def test_rejects_unknown_id_and_mismatched_freeze(self):
        self.payload["cases"][0]["output"]["claims"][0]["citedEvidenceIds"] = ["another::result"]
        receipt = self.evaluate()["receipts"][0]
        self.assertFalse(receipt["adapter"]["validationPassed"])
        self.assertEqual(receipt["review"]["disposition"], "reject_invalid_evidence")
        self.payload["rubric_sha256"] = "a" * 64
        self.assertEqual(self.evaluate()["state"], "invalid_receipt")

    def test_multiple_claims_cannot_receive_one_support_disposition(self):
        claims = self.payload["cases"][0]["output"]["claims"]
        claims.append(dict(claims[0], statement="A second assertion."))
        self.assertEqual(self.evaluate()["state"], "invalid_receipt")

    def test_prompt_contains_only_pinned_observations(self):
        row = self.baseline["cases"][0]
        row["witness"]["label"] = "secret-gold-label"
        row["witness"]["issues"][0]["fixture"] = "detached.html"
        row["witness"]["accepted"] = False
        row["assessment"] = "scored-assessment"
        receipt = self.evaluate()["receipts"][0]
        prompt = json.dumps(receipt["prompt"])
        for forbidden in ["secret-gold-label", "detached.html", "accepted", "scored-assessment", "holdout"]:
            self.assertNotIn(forbidden, prompt)
        self.assertIn("cyan", prompt)
        self.assertEqual(receipt["source_inputs"][0]["sha256"], "3" * 64)

    def test_private_input_path_is_absent_from_any_error(self):
        secret = "private-team-name-and-layout"
        missing = Path(self.temp.name) / secret / "not-present.json"
        result = summarize_draft(missing, *self.args)
        self.assertEqual(result["state"], "invalid_receipt")
        self.assertNotIn(secret, json.dumps(result))


class FrozenDraftReplayTests(unittest.TestCase):
    def test_cli_keeps_deterministic_output_identical_with_absent_changed_and_rejected_fixture(self):
        runner = Path(__file__).with_name("triage_quality.py")
        fixture = runner.parent / "triage_quality_fixtures/synthetic-draft.json"

        def cli(*args):
            completed = subprocess.run([sys.executable, "-B", str(runner), *args],
                                       check=True, text=True, capture_output=True, timeout=20)
            return json.loads(completed.stdout)

        baseline = cli("--deterministic-only")
        absent = cli()
        reviewed = cli("--draft-receipt", fixture)
        self.assertEqual(absent["draft_assisted"]["state"], "not_run")
        scripted = reviewed["draft_assisted"]
        self.assertEqual(scripted["state"], "synthetic_replay")
        self.assertEqual([r["review"]["disposition"] for r in scripted["receipts"]],
                         ["retain_for_review", "reject_unsupported"])
        self.assertTrue(all(value is None for value in scripted["measured"].values()))
        with tempfile.TemporaryDirectory() as tmp:
            changed_path = Path(tmp) / "changed.json"
            candidate = json.loads(fixture.read_bytes())
            candidate["cases"][1]["output"]["claims"][0]["statement"] = "A different diagnosis."
            changed_path.write_text(json.dumps(candidate))
            changed = cli("--draft-receipt", changed_path)
            self.assertEqual(changed["draft_assisted"]["receipts"][1]["review"]["disposition"], "unreviewed")
            candidate["cases"][1]["output"]["claims"][0]["citedEvidenceIds"] = ["invented-evidence"]
            changed_path.write_text(json.dumps(candidate))
            rejected = cli("--draft-receipt", changed_path)
            self.assertEqual(rejected["draft_assisted"]["receipts"][1]["review"]["disposition"], "reject_invalid_evidence")
        for result in (absent, reviewed, changed, rejected):
            self.assertEqual(json.dumps(result["deterministic"], sort_keys=True), json.dumps(baseline, sort_keys=True))
