import copy
import importlib.util
from pathlib import Path
import tarfile
from tempfile import TemporaryDirectory
import unittest


spec = importlib.util.spec_from_file_location("partition_preflight", Path(__file__).resolve().parents[1] / "preflight-reader-partitions.py")
pre = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pre)
STAT = "statute/title-2/chapter-45/section-4575/index.html"
RULE = "appendix/pl-119-154/title-18a/criminal-procedure/rule-22/index.html"
ASSET = "_astro/reader.css"
FIXED = {"edition": "Online@119-154", "recipe": "a" * 64}
BYTES = {"sha256": "b" * 64, "bytes": 12}


class PartitionPreflight(unittest.TestCase):
    def setUp(self):
        self.plan = copy.deepcopy({**FIXED, "cap": 100_000, "partitions": {
            "regular": {"owners": {STAT: "title-2:s4575"}, "assets": [ASSET]},
            "appendix": {"owners": {RULE: "title-18a:rule-22"}, "assets": [ASSET]},
        }})
        self.rows = [
            {**FIXED, "id": key, "routes": {path: {"owner": owner, "file": dict(BYTES)}},
             "assets": {ASSET: dict(BYTES)}}
            for key, path, owner in (("regular", STAT, "title-2:s4575"), ("appendix", RULE, "title-18a:rule-22"))
        ]

    def test_accepts_expected_pairs_without_qualifying_bytes_or_release(self):
        expected = {"partitionCount": 2, "ownerCount": 2, "fileCount": 3,
                    "fileBytesVerified": False, "releaseEligible": False, "projectedUstarBytes": 10240}
        self.assertEqual(pre.preflight(self.plan, self.rows), expected)
        self.assertEqual(pre.preflight(self.plan, self.rows[::-1]), expected)

    def test_rejects_same_count_replacement_path_and_missing_partition(self):
        self.rows[0]["routes"][STAT.replace("4575", "4574")] = self.rows[0]["routes"].pop(STAT)
        with self.assertRaisesRegex(ValueError, "roster mismatch"):
            pre.preflight(self.plan, self.rows)
        self.setUp()
        with self.assertRaisesRegex(ValueError, "missing partition"):
            pre.preflight(self.plan, self.rows[1:])

    def test_rejects_same_count_swapped_owners(self):
        stat, rule = self.rows[0]["routes"][STAT], self.rows[1]["routes"][RULE]
        stat["owner"], rule["owner"] = rule["owner"], stat["owner"]
        with self.assertRaisesRegex(ValueError, "source owner mismatch"):
            pre.preflight(self.plan, self.rows)

    def test_rejects_wrong_edition_and_recipe(self):
        for field, v in (("edition", "Online@119-142"), ("recipe", "c" * 64)):
            with self.subTest(field=field):
                self.setUp()
                self.rows[0][field] = v
                with self.assertRaisesRegex(ValueError, "wrong edition or recipe"):
                    pre.preflight(self.plan, self.rows)

    def test_rejects_file_directory_collision_in_both_orders(self):
        child = STAT + "/shadow/index.html"
        self.plan["partitions"]["appendix"]["owners"][child] = self.plan["partitions"]["appendix"]["owners"].pop(RULE)
        self.rows[1]["routes"][child] = self.rows[1]["routes"].pop(RULE)
        for rows in (self.rows, self.rows[::-1]):
            with self.assertRaisesRegex(ValueError, "file-vs-directory collision"):
                pre.preflight(self.plan, rows)

    def test_rejects_conflicting_shared_asset(self):
        self.rows[1]["assets"][ASSET]["sha256"] = "c" * 64
        with self.assertRaisesRegex(ValueError, "conflicting shared asset"):
            pre.preflight(self.plan, self.rows)

    def test_rejects_exact_block_round_up(self):
        self.plan["cap"] = 10239
        with self.assertRaisesRegex(ValueError, "projection exceeds cap"):
            pre.preflight(self.plan, self.rows)


    def test_matches_one_exact_ustar_fixture_with_root_and_directory_entries(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp) / "root"
            for path in (STAT, RULE, ASSET):
                file = root / path
                file.parent.mkdir(parents=True, exist_ok=True)
                file.write_bytes(b"fixture12345")
            archive = Path(tmp) / "fixture.tar"
            with tarfile.open(archive, "w", format=tarfile.USTAR_FORMAT) as sealed:
                sealed.add(root, arcname=".")
            self.assertEqual(archive.stat().st_size, pre.preflight(self.plan, self.rows)["projectedUstarBytes"])

    def test_reserves_name_bytes_for_dot_slash_and_directory_slash(self):
        long_asset = "_astro/" + "x" * 93
        self.plan["partitions"]["regular"]["assets"] = [long_asset]
        self.rows[0]["assets"][long_asset] = self.rows[0]["assets"].pop(ASSET)
        with self.assertRaisesRegex(ValueError, "USTAR path scope"):
            pre.preflight(self.plan, self.rows)

    def test_caps_claim_count_before_processing(self):
        from unittest.mock import patch
        with patch.object(pre, "MAX_CLAIMS", 3, create=True):
            with self.assertRaisesRegex(ValueError, "claim limit"):
                pre.preflight(self.plan, self.rows)

    def test_caps_owner_coordinates_and_partition_identifiers(self):
        self.plan["partitions"]["regular"]["owners"][STAT] = "x" * 257
        self.rows[0]["routes"][STAT]["owner"] = "x" * 257
        with self.assertRaisesRegex(ValueError, "owner mismatch"):
            pre.preflight(self.plan, self.rows)
        self.setUp()
        name = "x" * 65
        self.plan["partitions"][name] = self.plan["partitions"].pop("regular")
        self.rows[0]["id"] = name
        with self.assertRaisesRegex(ValueError, "partition"):
            pre.preflight(self.plan, self.rows)

if __name__ == "__main__":
    unittest.main()
