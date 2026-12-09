"""Public CLI checks for the bounded opinion occurrence cohort."""
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import sys
import unittest


ROOT = Path(__file__).resolve().parent
FIXTURES = ROOT / "opinion_quality_fixtures"


def replay(directory=FIXTURES, *options):
    run = subprocess.run(
        [sys.executable, "-B", str(ROOT / "opinion_quality.py"), str(directory), *options],
        capture_output=True, text=True, timeout=15,
    )
    return run.returncode, json.loads(run.stdout) if run.stdout else run.stderr


class OpinionQuality(unittest.TestCase):
    def test_two_primary_spans_have_separate_observation_resolution_and_review_counts(self):
        status, report = replay()
        self.assertEqual(status, 0, report)
        self.assertEqual(report["coverage"], {"numerator": 2, "denominator": 2})
        self.assertEqual(report["target_resolution"], {"numerator": 1, "denominator": 2})
        self.assertEqual(report["editorial_review"], {"numerator": 0, "denominator": 2})

    def test_pinned_recheck_preserves_prior_attempts_and_only_resolves_an_exact_path(self):
        baseline = replay(FIXTURES, "--target-inventory", "baseline")[1]
        final = replay()[1]
        self.assertEqual(baseline["target_resolution"]["numerator"], 0)
        self.assertEqual(final["target_source"]["edition"], "PL 119-142")
        self.assertEqual([i["declared_sections"] for i in final["target_inventories"]],
                         [["841"], ["841", "3553"]])
        control, match = final["findings"]
        for old, new in zip(baseline["findings"], final["findings"], strict=True):
            first, second = new["resolution_attempts"]
            self.assertEqual(first, old["resolution_attempts"][0])
            self.assertNotEqual(first["target_inventory_sha256"], second["target_inventory_sha256"])
            self.assertEqual(second["rechecks"], first["attempt_id"])
        self.assertEqual(control["observed"], "18 U.S.C. 841(b)(1)(A)")
        self.assertEqual(control["resolution_attempts"][-1]["reason"], "exact_path_absent_or_ambiguous")
        self.assertEqual(match["resolution_attempts"][0]["reason"], "section_outside_inventory")
        self.assertEqual(match["resolution_attempts"][-1]["identifier"], "/us/usc/t18/s3553/c/2")
        self.assertEqual(final, replay()[1])

    def test_graph_preserves_representation_roles_and_alternate_span_outside_denominator(self):
        report = replay()[1]
        nodes = {n["id"]: n for n in report["nodes"]}
        self.assertEqual(len(nodes), len(report["nodes"]))
        for edge in report["edges"]:
            self.assertIn(edge["from"], nodes)
            self.assertIn(edge["to"], nodes)
        self.assertEqual({n["role"] for n in nodes.values() if n["type"] == "opinion_representation"},
                         {"020lead", "010combined"})
        occurrences = [n for n in nodes.values() if n["type"] == "citation_occurrence"]
        self.assertEqual([(n["start"], n["end"], n["counted"]) for n in occurrences],
                         [(2348, 2370, True), (12323, 12345, True), (3068, 3090, False)])
        edges = [e for e in report["edges"] if e["relation"] == "matches_identifier_in_edition"]
        self.assertEqual(len(edges), 1)
        self.assertEqual(nodes[edges[0]["to"]]["identifier"], "/us/usc/t18/s3553/c/2")

    def test_missing_changed_and_unreviewed_inputs_never_resolve(self):
        with tempfile.TemporaryDirectory() as tmp:
            local = Path(tmp)
            for name in ("primary.json", "alternate.json", "usc18-baseline.xml"):
                shutil.copyfile(FIXTURES / name, local / name)
            status, missing_target = replay(local)
            self.assertEqual(status, 0)
            self.assertEqual(missing_target["target_resolution"]["numerator"], 0)
            for row in missing_target["findings"]:
                self.assertEqual(row["resolution_attempts"][-1]["reason"], "inventory_unavailable")
            shutil.copyfile(FIXTURES / "usc18-baseline.xml", local / "usc18-expanded.xml")
            status, corrupt = replay(local)
            self.assertEqual((status, corrupt["state"], corrupt["coverage"]), (3, "failed", None))
            shutil.copyfile(FIXTURES / "usc18-expanded.xml", local / "usc18-expanded.xml")
            (local / "primary.json").unlink()
            status, missing_span = replay(local)
            self.assertEqual((status, missing_span["coverage"]["numerator"]), (2, 0))
            self.assertEqual(missing_span["target_resolution"]["numerator"], 0)
            ids = {node["id"] for node in missing_span["nodes"]}
            self.assertTrue(all(e["from"] in ids and e["to"] in ids for e in missing_span["edges"]))
            self.assertFalse(any(n.get("counted") for n in missing_span["nodes"]))
            (local / "primary.json").write_text('[{"start":0,"end":1,"text":"X"}]')
            self.assertEqual(replay(local)[0], 3)

    def test_bundled_inventory_must_be_a_regular_unlinked_transport(self):
        with tempfile.TemporaryDirectory() as tmp:
            scratch = Path(tmp)
            for name in ("opinion_quality.py", "uslm_fidelity.py", "uslm_fidelity_inventory.py"):
                shutil.copyfile(ROOT / name, scratch / name)
            bundle = scratch / "opinion_quality_fixtures"
            bundle.mkdir()
            (bundle / "inventory.json").symlink_to(FIXTURES / "inventory.json")
            run = subprocess.run([sys.executable, "-B", scratch / "opinion_quality.py", FIXTURES],
                                 capture_output=True, text=True, timeout=5)
            self.assertEqual(run.returncode, 3)
            self.assertIsNone(json.loads(run.stdout)["coverage"])
