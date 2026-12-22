"""Exact appendix source witness controls; the Rule 22 envelope is a derived fragment."""
import base64
import hashlib
import json
import os
from pathlib import Path
from io import BytesIO
import unittest
from unittest.mock import patch
from zipfile import ZipFile

from appendix_owner_inventory import (
    PINS, _current_pair_batch, _native_wire, appendix_members,
    prepare_pinned_current_criminal_rule_pair, read_member,
)

NOTICE = base64.b64decode("PD94bWwtc3R5bGVzaGVldCB0eXBlPSJ0ZXh0L2NzcyIgaHJlZj0idXNjdGl0bGUuY3NzIj8+DQo8dXNjRG9jIHhzaTpzY2hlbWFMb2NhdGlvbj0iaHR0cDovL3htbC5ob3VzZS5nb3Yvc2NoZW1hcy91c2xtLzEuMCBVU0xNLTEuMC4xNS54c2QiIHhtbG5zPSJodHRwOi8veG1sLmhvdXNlLmdvdi9zY2hlbWFzL3VzbG0vMS4wIiAgeG1sbnM6eHNpPSJodHRwOi8vd3d3LnczLm9yZy8yMDAxL1hNTFNjaGVtYS1pbnN0YW5jZSIgIHhtbG5zOmRjPSJodHRwOi8vcHVybC5vcmcvZGMvZWxlbWVudHMvMS4xLyIgeG1sbnM6ZGN0ZXJtcz0iaHR0cDovL3B1cmwub3JnL2RjL3Rlcm1zLyIgeG1sOmxhbmc9ImVuIiA+DQo8bWV0YT4NCiAgPGRjOnRpdGxlPlRpdGxlIDUwIEFwcGVuZGl4PC9kYzp0aXRsZT4NCiAgPGRjOnR5cGU+VVNDVGl0bGVBcHBlbmRpeDwvZGM6dHlwZT4NCiAgPGRvY051bWJlcj41MGE8L2RvY051bWJlcj4NCiAgPGRvY1B1YmxpY2F0aW9uTmFtZT5PbmxpbmVAMTE5LTE1NDwvZG9jUHVibGljYXRpb25OYW1lPgogIDxwcm9wZXJ0eSByb2xlPSJpcy1wb3NpdGl2ZS1sYXciPm5vPC9wcm9wZXJ0eT4NCiAgPGRjOnB1Ymxpc2hlcj5PTFJDPC9kYzpwdWJsaXNoZXI+DQogIDxkY3Rlcm1zOmNyZWF0ZWQ+MjAxNS0xMS0zMFQxMTozMjo0ODwvZGN0ZXJtczpjcmVhdGVkPg0KICA8ZGM6Y3JlYXRvcj5VU0NDb252ZXJ0ZXIgMS4xPC9kYzpjcmVhdG9yPg0KPC9tZXRhPg0KPGFwcGVuZGl4PjxudW0gdmFsdWU9IjUwYSI+VGl0bGUgNTDigJRBUFBFTkRJWDwvbnVtPjxoZWFkaW5nPldBUiBBTkQgTkFUSU9OQUwgREVGRU5TRSBbRUxJTUlOQVRFRF0gQ3VycmVudOKAgHRocm91Z2jigIAxMTTigJM4NnUxPC9oZWFkaW5nPg0KPG5vdGUgdG9waWM9Im1pc2NlbGxhbmVvdXMiPjxwPkN1cnJlbnTigIB0aHJvdWdo4oCAMTE14oCTNDQyPC9wPjwvbm90ZT4NCjxub3RlcyB0eXBlPSJ1c2NOb3RlIj4NCjxub3RlIHRvcGljPSJtaXNjZWxsYW5lb3VzIg0KIGNsYXNzPSIiPjxwIHN0eWxlPSItdXNsbS1sYzpJMjEiIGNsYXNzPSJpbmRlbnQwIj5UaXRsZSA1MCwgQXBwZW5kaXgsIFdhciBhbmQgTmF0aW9uYWwgRGVmZW5zZSwgaGFzIGJlZW4gZWxpbWluYXRlZC4gRm9yIGRpc3Bvc2l0aW9uIG9mIHByb3Zpc2lvbnMgb2YgZm9ybWVyIFRpdGxlIDUwLCBBcHBlbmRpeCwgaW4gVGl0bGUgNTAsIFdhciBhbmQgTmF0aW9uYWwgRGVmZW5zZSwgYW5kIG90aGVyIHRpdGxlcywgc2VlIFRhYmxlIElJIGFuZCBlZGl0b3JpYWwgbm90ZXMgc2V0IG91dCBwcmVjZWRpbmcgc2VjdGlvbiAxIG9mIFRpdGxlIDUwLiBQcm92aXNpb25zIHRoYXQgYXBwZWFyZWQgdW5kZXIgdGhlIGhlYWRpbmcg4oCcUHJvY2xhbWF0aW9ucywgRXhlY3V0aXZlIE9yZGVycywgSm9pbnQgUmVzb2x1dGlvbnMgYW5kIFRyZWF0aWVzIFJlc3BlY3RpbmcgV2FyLCBOZXV0cmFsaXR5IGFuZCBQZWFjZeKAnSBpbiBtYXRlcmlhbCBwcmVjZWRpbmcgc2VjdGlvbiAxIG9mIFRpdGxlIDUwLCBBcHBlbmRpeCwgY2FuIGJlIGZvdW5kIHVuZGVyIHRoZSBzYW1lIGhlYWRpbmcgaW4gbWF0ZXJpYWwgcHJlY2VkaW5nIHNlY3Rpb24gMSBvZiBUaXRsZSA1MC48L3A+DQo8L25vdGU+DQo8L25vdGVzPg0KPC9hcHBlbmRpeD4NCjwvdXNjRG9jPg==")
RULE = base64.b64decode("PGNvdXJ0UnVsZSB4bWxucz0iaHR0cDovL3htbC5ob3VzZS5nb3Yvc2NoZW1hcy91c2xtLzEuMCIgeG1sbnM6eHNpPSJodHRwOi8vd3d3LnczLm9yZy8yMDAxL1hNTFNjaGVtYS1pbnN0YW5jZSIgeG1sbnM6ZGM9Imh0dHA6Ly9wdXJsLm9yZy9kYy9lbGVtZW50cy8xLjEvIiB4bWxuczpkY3Rlcm1zPSJodHRwOi8vcHVybC5vcmcvZGMvdGVybXMvIiBzdGF0dXM9InRyYW5zZmVycmVkIiBzdHlsZT0iLXVzbG0tbGM6STgwIiBpZD0iaWQ5OWZkNmY0ZC1mMjRlLTExZjEtODQxYy05ZTU0Y2FiZjNjZjYiIGlkZW50aWZpZXI9Ii91cy91c2MvdDE4YS9jb3VydFJ1bGVzL0NyaW0vcnVsZTIyIj48bnVtIHZhbHVlPSIyMiI+UnVsZSAyMi48L251bT48aGVhZGluZz4gW1RyYW5zZmVycmVkXTwvaGVhZGluZz48bm90ZXMgdHlwZT0idXNjTm90ZSIgaWQ9ImlkOTlmZDZmNGUtZjI0ZS0xMWYxLTg0MWMtOWU1NGNhYmYzY2Y2Ij4KPG5vdGUgc3R5bGU9Ii11c2xtLWxjOkk3NCIgdG9waWM9Im1pc2NlbGxhbmVvdXMiIGlkPSJpZDk5ZmQ2ZjRmLWYyNGUtMTFmMS04NDFjLTllNTRjYWJmM2NmNiI+PGhlYWRpbmcgY2xhc3M9ImNlbnRlcmVkIHNtYWxsQ2FwcyI+Q29tbWl0dGVlIE5vdGVzIG9uIFJ1bGVz4oCUMjAwMiBBbWVuZG1lbnQ8L2hlYWRpbmc+PHAgc3R5bGU9Ii11c2xtLWxjOkkyMSIgY2xhc3M9ImluZGVudDAiPlJ1bGUgMjIgaGFzIGJlZW4gYWJyb2dhdGVkLiBUaGUgc3Vic3RhbmNlIG9mIHRoZSBydWxlIGlzIG5vdyBsb2NhdGVkIGluIFJ1bGUgMjEoZCkuPC9wPgo8L25vdGU+Cjwvbm90ZXM+CjwvY291cnRSdWxlPg==")
PREFIX = b'''<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"
 xmlns:dc="http://purl.org/dc/elements/1.1/"><meta>
<docNumber>18a</docNumber><docPublicationName>Online@119-154</docPublicationName>
<dc:type>USCTitleAppendix</dc:type><dc:publisher>OLRC</dc:publisher>
</meta><appendix><num value="18a">18A</num><heading>Appendix</heading><courtRules><title>'''
SUFFIX = b"</title></courtRules></appendix></uscDoc>"


def rule_member(*rules):
    raw = PREFIX + b"".join(rules) + SUFFIX
    return read_member("usc18a.xml", raw, ("18a", len(raw), hashlib.sha256(raw).hexdigest(), {"courtRule": 1}))


class AppendixOwnerInventoryTests(unittest.TestCase):
    def test_original_50a_notice_has_no_owner_identifier(self):
        doc = read_member("usc50A.xml", NOTICE, PINS["usc50A.xml"])
        self.assertEqual([], doc["owners"])
        self.assertEqual("document-notice", doc["notice"]["role"])
        self.assertNotIn("publisherId", doc["notice"])
        self.assertEqual(2, len(doc["notice"]["paragraphs"]))
        self.assertIn("has been eliminated", doc["notice"]["paragraphs"][1])

    def test_actual_rule22_with_quoted_lookalike_is_one_owner(self):
        doc = rule_member(RULE, b"<notes><quotedContent>" + RULE + b"</quotedContent></notes>")
        owner, = doc["owners"]
        self.assertEqual("id99fd6f4d-f24e-11f1-841c-9e54cabf3cf6", owner["publisherId"])
        self.assertEqual("/us/usc/t18a/courtRules/Crim/rule22", owner["identifier"])
        self.assertEqual("transferred", owner["declaredStatus"])
        self.assertEqual("/*/*[2]/*[3]/*[1]/*[1]", owner["locator"])

    def test_resealed_missing_and_extra_owners_do_not_pass(self):
        with self.assertRaisesRegex(ValueError, "Source owner census differs"):
            rule_member()
        extra = RULE.replace(b"id99fd6f4d-f24e-11f1-841c-9e54cabf3cf6", b"other-source-owner").replace(b"/rule22", b"/rule23")
        with self.assertRaisesRegex(ValueError, "Source owner census differs"):
            rule_member(RULE, extra)

    def test_missing_wrong_case_extra_app_members_rejected_before_read(self):
        expected = list(PINS)
        for names in (expected[:-1], [*expected[:-1], "usc50a.xml"], [*expected, "etc/usc09a.xml"]):
            stream = BytesIO()
            with ZipFile(stream, "w") as archive:
                for name in names:
                    archive.writestr(name, b"not read")
            with ZipFile(stream) as archive, self.assertRaisesRegex(ValueError, "official appendix ZIP member"):
                list(appendix_members(archive))


PAIR_PIN = "faae7cbb02a65d9aebdcbce93e678390e7f2db407b66b4b435a0576f1f569736"
PAIR_FIXTURE = Path(__file__).resolve().parents[1] / "__tests__/fixtures/genuine-olrc/appendix-current-native-pair.json"


class CurrentAppendixPairTests(unittest.TestCase):
    def setUp(self):
        self.raw = PAIR_FIXTURE.read_bytes()
        self.assertEqual(hashlib.sha256(self.raw).hexdigest(), PAIR_PIN)

    def test_detached_current_pair_shape(self):
        parsed = _current_pair_batch(self.raw, PAIR_PIN)
        self.assertEqual(parsed["edition"], "Online@119-162not155")
        self.assertEqual([r["ordinal"] for r in parsed["rows"]], [[2, 8, 5, 4], [2, 8, 7, 5]])
        self.assertEqual(parsed["criminalRuleCount"] - len(parsed["rows"]), 75)
        self.assertFalse(parsed["typedAdmission"])
        self.assertFalse(parsed["releaseEligible"])

    def test_cannot_repin_omitted_swapped_duplicate_wrong_frame_or_old_edition(self):
        attacks = {
            "missing": lambda p: p["rows"].pop(),
            "swapped": lambda p: p["rows"].reverse(),
            "duplicate": lambda p: p["rows"].__setitem__(1, p["rows"][0]),
            "ordinal": lambda p: p["rows"][1].update(ordinal=[2, 8, 5, 4]),
            "borrowed observation": lambda p: p["rows"][1].update(
                observationSha256=p["rows"][0]["observationSha256"]),
            "old edition": lambda p: p.update(edition="Online@119-154"),
        }
        for name, change in attacks.items():
            with self.subTest(name=name):
                candidate = json.loads(self.raw)
                change(candidate)
                raw = _native_wire(candidate)
                with self.assertRaisesRegex(ValueError, "wrong detached current appendix pair"):
                    prepare_pinned_current_criminal_rule_pair(raw_member=b"",
                        independent_batch_raw=raw, expected_batch_sha256=hashlib.sha256(raw).hexdigest())

    def test_wrong_member_with_good_detached_pair_refused(self):
        with self.assertRaisesRegex(ValueError, "Wrong Title 18A pair member"):
            prepare_pinned_current_criminal_rule_pair(PREFIX + RULE + SUFFIX, self.raw,
                                                      expected_batch_sha256=PAIR_PIN)

    @unittest.skipUnless(os.environ.get("USCT_TEST_TITLE18A_CURRENT_XML"),
                         "requires privately retained exact current publisher XML")
    def test_locally_held_authentic_current_pair(self):
        with Path(os.environ["USCT_TEST_TITLE18A_CURRENT_XML"]).open("rb") as held:
            source = held.read(2034713)
        result = prepare_pinned_current_criminal_rule_pair(source, self.raw, expected_batch_sha256=PAIR_PIN)
        self.assertTrue(result["candidateOnly"])
        self.assertFalse(result["releaseEligible"])
        self.assertFalse(result["typedAdmission"])
        selected = result["selected"]
        expected = json.loads(self.raw)["rows"]
        self.assertEqual([(owner, route, hashlib.sha256(wire).hexdigest()) for owner, route, wire in selected],
                         [(r["owner"], r["route"], r["observationSha256"]) for r in expected])
        self.assertEqual(len(result["heldCriminalRules"]), 75)
        self.assertEqual(len({owner for owner, _, _ in result["heldCriminalRules"]}), 75)
        self.assertTrue(all(reason == "not-qualified-by-current-pair"
                            for _, _, reason in result["heldCriminalRules"]))
        self.assertEqual(result["outsideCriminalRuleScope"], 27)
        with patch("appendix_owner_inventory._native_observation", return_value=selected[0][2]):
            with self.assertRaisesRegex(ValueError, "current pair observation differs"):
                prepare_pinned_current_criminal_rule_pair(source, self.raw, expected_batch_sha256=PAIR_PIN)
        with self.assertRaisesRegex(ValueError, "Wrong Title 18A pair member"):
            prepare_pinned_current_criminal_rule_pair(source[:-1], self.raw, expected_batch_sha256=PAIR_PIN)


if __name__ == "__main__":
    unittest.main()
