"""Exercise the opt-in prepared-owner ledger via its executable CLI."""
import copy
import hashlib
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest


SCRIPT = Path(__file__).resolve().parent.parent / "preflight-reader-prepared-owners.py"
EDITION = "PL 119-154"


def raw(value):
    return json.dumps(value, separators=(",", ":")).encode()


def sha(data):
    return hashlib.sha256(data).hexdigest()


def sample_owner(title, number):
    """Synthetic identifiers; nothing here is an assertion about publisher text."""
    return {
        "chapterIdentifier": f"/us/usc/t{title}/ch1", "disposition": "chapter",
        "identifier": f"/us/usc/t{title}/s{number}", "label": str(number),
        "members": None, "path": f"statutes/title-{title}/chapter-1/section-{number}.md",
        "publisherId": f"id00000000-0000-0000-0000-{int(title):04d}{number:08d}",
        "sourceStatus": None,
    }


class PreparedOwnerLedger(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.sample_members = {}
        for t in [str(n) for n in range(1, 55) if n != 53] + ["5a", "11a", "18a", "28a", "50a"]:
            self.sample_members[t] = sha(f"synthetic member {t}".encode())
        archive = sha(b"synthetic archive")
        census = {"documents": [{"title": t, "sha256": h} for t, h in self.sample_members.items()],
                  "publisherArchiveSha256": archive, "release": "Online@119-154"}
        census_pin = self.put("census.json", census)
        self.policy = {
            "schema": "usct.prepared-owner-policy/v1", "edition": EDITION,
            "censusSha256": census_pin, "sourceArchiveSha256": archive,
            "profile": "mixed-numbered-prose", "titles": {},
        }
        for t, count in [("9", 2), ("28", 129)]:
            rs = [sample_owner(t, i) for i in range(1, count + 1)]
            # The input order is deliberately different from the ledger's canonical owner-ID order.
            pin = self.put(f"title-{t}.json", {
                "schema": "usct.publisher-owner-inventory/v1", "release": EDITION, "title": t,
                "sourceSha256": self.sample_members[t], "records": list(reversed(rs)),
            })
            role = "numbered-mixed-prose" if t == "9" else "section-content"
            state = "matched" if t == "9" else "held"
            reason = "independent-typed-ordered-text" if t == "9" else "unsupported-parent-no-native-numbered-owner"
            self.policy["titles"][t] = {
                "memberSha256": self.sample_members[t], "inventorySha256": pin,
                "observations": [{
                    "publisherId": rs[0]["publisherId"], "identifier": rs[0]["identifier"],
                    "sourcePath": rs[0]["path"], "role": role, "state": state, "reason": reason,
                    "evidenceSha256": sha(b"synthetic observed role"),
                    "sourceExtentSha256": sha(b"synthetic selected source extent"),
                }],
            }
        self.pin = self.put("policy.json", self.policy)

    def put(self, name, value):
        data = raw(value)
        (self.root / name).write_bytes(data)
        return sha(data)

    def cli(self, *opts, code=0, policy_pin=None):
        opts = [str(x) for x in opts]
        result = subprocess.run([
            sys.executable, "-BO", str(SCRIPT), "--policy", str(self.root / "policy.json"),
            "--policy-sha256", policy_pin if policy_pin is not None else self.pin,
            "--census", str(self.root / "census.json"), "--inventories", str(self.root), *opts,
        ], check=False, capture_output=True, timeout=4)
        self.assertEqual(result.returncode, code, result.stderr.decode())
        if code:
            self.assertEqual(result.stdout, b"")
            return result.stderr.decode()
        return result.stdout

    def stage(self, title):
        filename = self.root / f"shard-{title}.json"
        data = self.cli("--title", title)
        filename.write_bytes(data)
        return filename, json.loads(data)

    def test_deterministic_real_entry_point_and_replayed_cursor(self):
        a, first = self.stage("9")
        b, second = self.stage("28")
        self.assertEqual(a.read_bytes(), self.cli("--title", "9"))
        self.assertEqual([row["source"]["publisherId"] for row in second["rows"]],
                         sorted(row["source"]["publisherId"] for row in second["rows"]))
        self.assertEqual([(p["start"], p["end"]) for p in second["pages"]], [(0, 128), (128, 129)])
        self.assertEqual(second["pages"][0]["cursor"], second["pages"][1]["previous"])
        self.assertEqual(second["cursor"], second["pages"][1]["cursor"])
        self.assertFalse(first["releaseEligible"])
        summary = self.cli("--check-shard", b, "--check-shard", a)
        self.assertEqual(summary, self.cli("--check-shard", a, "--check-shard", b))
        result = json.loads(summary)
        self.assertEqual(result["stats"], {"matched": 1, "held": 1, "unclaimed": 0, "not-examined": 129})
        self.assertEqual((result["sourceMembersInRetainedCensus"], result["unshardedSourceMembers"]), (58, 56))
        self.assertFalse(result["physicalArchiveVerified"])
        self.assertFalse(result["publicationAuthorized"])

    def test_merge_rejects_missing_duplicate_and_same_count_wrong_payloads(self):
        a, _ = self.stage("9")
        b, valid = self.stage("28")
        self.assertIn("wrong shard count", self.cli("--check-shard", a, code=2))
        self.assertIn("missing, duplicate or unexpected", self.cli("--check-shard", a, "--check-shard", a, code=2))
        def swap(m, key, subkey=None):
            left, right = m["rows"][:2]
            if subkey:
                left, right, key = left[key], right[key], subkey
            left[key], right[key] = right[key], left[key]

        mutations = {
            "same-count owner": lambda s: swap(s, "source", "publisherId"),
            "same-count path": lambda s: swap(s, "source", "path"),
            "same-count verdict moved to other owner": lambda s: swap(s, "outcome"),
            "same-count role": lambda s: s["rows"][0]["outcome"].update(role="numbered-mixed-prose"),
            "stale cursor": lambda s: s["pages"][0].update(cursor="0" * 64),
            "contradictory stats": lambda s: s["stats"].update(held=0, matched=1),
            "quarantine": lambda s: s.update(releaseEligible=True),
        }
        for name, mut in mutations.items():
            with self.subTest(name=name):
                changed = copy.deepcopy(valid)
                mut(changed)
                bad = self.root / "changed.json"
                self.put(bad.name, changed)
                self.assertIn("stale cursor, owner, path, verdict, counters or quarantine",
                              self.cli("--check-shard", a, "--check-shard", bad, code=2))
        self.assertTrue(self.cli("--check-shard", a, "--check-shard", b))

    def test_policy_pin_input_cap_and_re_pinned_unsupported_role(self):
        self.assertIn("bad pinned JSON bytes", self.cli("--title", "9", code=2, policy_pin="0" * 64))
        with (self.root / "title-9.json").open("wb") as file:
            file.truncate(2 * 1024 * 1024 + 1)
        self.assertIn("bad input descriptor or cap", self.cli("--title", "9", code=2))
        self.policy["titles"]["28"]["observations"][0]["role"] = "court-rule"
        pin = self.put("policy.json", self.policy)
        self.assertIn("contradictory role", self.cli("--title", "28", code=2, policy_pin=pin))

    def test_duplicate_json_key_refuses_even_with_exact_external_pin(self):
        encoded = raw(self.policy)
        bad = b'{"edition":"PL 119-154",' + encoded[1:]
        (self.root / "policy.json").write_bytes(bad)
        self.assertIn("duplicate JSON key", self.cli("--title", "9", code=2, policy_pin=sha(bad)))

    def test_verified_unclaimed_is_not_unexamined(self):
        observed = self.policy["titles"]["9"]["observations"][0]
        observed.update(state="unclaimed", reason="verified-other-structure")
        pin = self.put("policy.json", self.policy)
        self.assertEqual(json.loads(self.cli("--title", "9", policy_pin=pin))["stats"],
                         {"matched": 0, "held": 0, "unclaimed": 1, "not-examined": 1})


if __name__ == "__main__":
    unittest.main()
