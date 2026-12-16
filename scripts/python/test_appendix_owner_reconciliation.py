"""Source-bound appendix outcome reconciliation and negative controls."""
from copy import deepcopy
import unittest

from appendix_owner_reconciliation import OWNER, OUTCOMES, SCHEMA, reconcile, sha

EDITION = "PL 119-154"
ARCHIVE = "c86f7ded723834e42a5daad41b7f1d30d93435d83587e8dbdf309b33b00c2b4e"


def fixture():
    witnesses = [
        ("usc05A.xml", "5a", "8b229015ce070bacbbeb10bbc11f015474ab1e905f9d6bf23f32968fd5af95cb",
         dict(publisherId="id60d858d0-f339-11ed-984b-a59ba06d886c", role="reorganizationPlan", locator="/*/*[2]/*[8]/*[4]",
              identifier="/us/usc/t5a/reorgPlan/1939/II", declaredStatus=None)),
        ("usc18a.xml", "18a", "fcc5809f248e3b1cea51546bf65c2d961b2c5bf4ca567a76012f64aa38e6eda1",
         dict(publisherId="id99fd6f4d-f24e-11f1-841c-9e54cabf3cf6", role="courtRule", locator="/*/*[2]/*[8]/*[9]/*[7]",
              identifier="/us/usc/t18a/courtRules/Crim/rule22", declaredStatus="transferred")),
    ]
    expected = dict(schema=SCHEMA, edition=EDITION, sourceArchiveSha256=ARCHIVE, candidateOnly=True,
                    releaseEligible=False, expectedOwnerCount=2, documents=[])
    outcomes = dict(schema=OUTCOMES, edition=EDITION, sourceArchiveSha256=ARCHIVE, owners=[], notices=[])
    for member, title, digest, owner in witnesses:
        expected["documents"].append(dict(member=member, title=title, memberSha256=digest, owners=[owner]))
        outcomes["owners"].append(dict(member=member, memberSha256=digest, edition=EDITION,
                                         **{key: owner[key] for key in OWNER}))
    outcomes["owners"][0].update(state="staged", body="Modeled Stage Body\n", bodySha256=sha(b"Modeled Stage Body\n"))
    outcomes["owners"][1].update(state="held", reason="Modeled unsupported source grammar; not an observed hold")
    notice = dict(role="document-notice", locator="/*/*[2]", displayLabel="Title 50—APPENDIX",
                  heading="WAR AND NATIONAL DEFENSE [ELIMINATED] (modeled)", paragraphs=["Modeled notice only"])
    for name, title, member_sha in (
        ("usc11a.xml", "11a", "795676ac094f3519541a3b669fe7082528bf2f739eb75e3ee80de3ef4d9a98c2"),
        ("usc28a.xml", "28a", "b53a496849bb81beb50d02a7052907a2b9858284c2fe26f68547f1424553dd16"),
    ):
        expected["documents"].append(dict(member=name, title=title, memberSha256=member_sha, owners=[]))
    digest = "bd9b68af0fcc8d90752ab1c7a7792fdccb3fddaec4e89f3e9672e36c5624c62b"
    expected["documents"].append(dict(member="usc50A.xml", memberSha256=digest, title="50a", owners=[], notice=notice))
    outcomes["notices"].append(dict(edition=EDITION, member="usc50A.xml", memberSha256=digest, notice=deepcopy(notice)))
    return expected, outcomes


class AppendixOwnerReconciliationTests(unittest.TestCase):
    def test_reports_one_staged_one_held_and_separate_notice(self):
        expected, outcomes = fixture()
        result = reconcile(expected, outcomes)
        self.assertEqual(result["ownerCounts"], {"staged": 1, "held": 1})
        self.assertEqual(result["documentNoticeCount"], 1)
        self.assertFalse(result["releaseEligible"])
        self.assertNotIn("body", result["owners"][0])
        self.assertNotIn("publisherId", result["notices"][0])
        outcomes["owners"].reverse()
        self.assertEqual(result, reconcile(expected, outcomes))

    def test_rejects_missing_extra_duplicate_and_same_count_swaps(self):
        expected, original = fixture()
        missing = deepcopy(original)
        missing["owners"].pop()
        extra = deepcopy(original)
        extra["owners"].append(extra["owners"][1] | {"publisherId": "extra"})
        duplicate = deepcopy(original)
        duplicate["owners"][1] = duplicate["owners"][0]
        swap = deepcopy(original)
        for i, owner in enumerate(swap["owners"]):
            owner["locator"] = original["owners"][1-i]["locator"]
        for fix, message in ((missing, "Missing producer owner"), (extra, "Extra or duplicate"),
                             (duplicate, "Extra or duplicate"), (swap, "identity mismatch")):
            with self.subTest(message=message), self.assertRaisesRegex(ValueError, message):
                reconcile(expected, fix)

    def test_rejects_held_body_forged_digest_and_identity_mismatches(self):
        expected, original = fixture()
        for idx, change, message in (
            (1, {"body": "must not be staged"}, "only an explicit reason"),
            (0, {"body": "substituted"}, "digest mismatch"),
            (0, {"declaredStatus": "transferred"}, "identity mismatch"),
            (0, {"memberSha256": "c" * 64}, "identity mismatch"),
            (0, {"edition": "PL 119-142"}, "identity mismatch"),
        ):
            outcome = deepcopy(original)
            outcome["owners"][idx].update(change)
            with self.subTest(change=change), self.assertRaisesRegex(ValueError, message):
                reconcile(expected, outcome)

    def test_rejects_missing_tampered_or_duplicate_notice(self):
        expected, outcomes = fixture()
        modified = deepcopy(outcomes)
        modified["notices"][0]["notice"]["paragraphs"][0] = "Substituted notice"
        for values in ([], modified["notices"], outcomes["notices"] * 2):
            with self.subTest(values=values), self.assertRaisesRegex(ValueError, "notice"):
                reconcile(expected, outcomes | {"notices": values})

    def test_50a_is_mandatory_even_when_producer_matches_tampered_expectation(self):
        expected, outcomes = fixture()
        absent, no_notice, pretending, pair, foreign_notice = [deepcopy(expected) for _ in range(5)]
        absent["documents"].pop()
        no_notice["documents"][-1].pop("notice")
        pretending["documents"][-1]["owners"] = [deepcopy(pretending["documents"][0]["owners"][0])]
        pretending["expectedOwnerCount"] += 1
        pair["documents"][-1]["title"] = "50"
        foreign_notice["documents"][1]["notice"] = deepcopy(expected["documents"][-1]["notice"])
        asks = [deepcopy(outcomes) for _ in range(5)]
        asks[0]["notices"].clear()
        asks[1]["notices"].clear()
        asks[2]["owners"].append(deepcopy(outcomes["owners"][0]) | {
            "member": "usc50A.xml", "memberSha256": expected["documents"][-1]["memberSha256"],
        })
        for manifest, product, message in zip(
            [absent, no_notice, pretending, pair, foreign_notice], asks,
            ["Missing official", "requires one separate", "requires one separate", "member/title pair", "outside Title 50A"],
        ):
            with self.subTest(message=message), self.assertRaisesRegex(ValueError, message):
                reconcile(manifest, product)


if __name__ == "__main__":
    unittest.main()
