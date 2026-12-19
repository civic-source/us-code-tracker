"""Synthetic classifier/decoded-tree unit tests; no official source open."""
from hashlib import sha256
from zlib import crc32
import json
from unittest import TestCase
from unittest.mock import patch

from appendix_owner_inventory import _read_member, _read_title18a_edition_pair_member
from title18a_owner_pair_comparator import lattice, compare, check_xml, Hold


def fixture(*, text="Original", tail="tail", swapped=False):
    body = f'<content><p>{text}</p></content>'
    notes = '<notes><p>Own Notes</p></notes>'
    roles = notes + body if swapped else body + notes
    return (f'<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0" '
            'xmlns:dc="http://purl.org/dc/elements/1.1/">'
            '<meta><docNumber>18a</docNumber><docPublicationName>Online@119-154</docPublicationName>'
            '<dc:type>USCTitleAppendix</dc:type><dc:publisher>OLRC</dc:publisher></meta>'
            '<appendix><num value="18a">18A</num><heading>Fixture</heading>'
            '<section id="idsynthetic" identifier="/us/usc/t18a/s1"><num value="1">1</num>'
            f'<heading>Example</heading>{roles}</section>{tail}</appendix></uscDoc>').encode()


def synthetic(raw):
    # Explicit independent fixture expectation, never a production caller.
    pin = ("18a", len(raw), sha256(raw).hexdigest(), {"section": 1})
    root, pairs = _read_member("usc18a.xml", raw, pin, _pair=("PL 119-154", []))
    return lattice(root, pairs)


class OwnerPairTest(TestCase):
    def test_wrong_pin_before_adapter_and_before_classifier(self):
        with patch("title18a_owner_pair_comparator._read_title18a_edition_pair_member") as adapter:
            self.assertEqual(compare(b"wrong", b"wrong")["cause"], "member-pin")
            adapter.assert_not_called()
        with patch("appendix_owner_inventory._read_member") as classifier:
            with self.assertRaisesRegex(ValueError, "Wrong Title 18A pair member"):
                _read_title18a_edition_pair_member(b"wrong", edition="119-154")
            classifier.assert_not_called()

    def test_owner_issue_is_not_residual_and_role_order_is_significant(self):
        old, shell = synthetic(fixture())
        self.assertEqual(list(old), ["idsynthetic"])
        for mutated in (fixture(text="Changed legal text"), fixture(swapped=True)):
            new, shell_new = synthetic(mutated)
            self.assertEqual(list(old), list(new))
            self.assertEqual(shell, shell_new)
            self.assertEqual(old["idsynthetic"][0], new["idsynthetic"][0])
            self.assertNotEqual(old["idsynthetic"][1:], new["idsynthetic"][1:])
        new, shell_new = synthetic(fixture(tail="changed exterior tail"))
        self.assertEqual(old, new)
        self.assertNotEqual(shell, shell_new)

    def test_exact_fixture_token_policy_never_follows_stylesheet(self):
        value = 'type="text/xsl" href="fixture-only.xsl"'
        stub = ('<?xml-stylesheet ' + value + '?>').encode()
        payload = sha256(json.dumps(["xml-stylesheet", value], separators=(",", ":")).encode()).hexdigest()
        witness = sha256((json.dumps(["before-root/PI", True, payload], separators=(",", ":")) + "\n").encode()).hexdigest()
        module = "title18a_owner_pair_comparator"

        def check(raw):
            digest = sha256(raw).hexdigest()
            pins = (("fixture-only", len(raw), crc32(raw), digest),)
            with patch(module + ".PINS", pins), patch(module + "._STYLESHEET_TOKEN_SHA", witness):
                return check_xml(raw, len(raw), crc32(raw), digest)

        self.assertEqual(check(stub + fixture()), sha256(stub).hexdigest())
        self.assertNotEqual(check(stub + b"\n" + fixture()), check(stub + fixture()))
        for malformed in (fixture(), stub * 2 + fixture(), fixture() + stub,
                          b"<?other test?>" + fixture(), b"<!--unaccepted-->" + stub + fixture(),
                          stub.replace(b"fixture-only", b"different") + fixture()):
            with self.assertRaisesRegex(Hold, "unsupported-xml-token"):
                check(malformed)
