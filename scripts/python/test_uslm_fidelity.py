"""Public gate controls; synthetic examples are test data, never statutory sources."""

import argparse
import hashlib
import json
from pathlib import Path
import tempfile
import unittest

from uslm_fidelity import prepare_source, verify, verify_prepared


XML = '<uscDoc><section identifier="/test/section"><num>1.</num><heading>Example</heading><subsection><num>(a)</num><heading>General.—</heading><chapeau>Start—</chapeau><paragraph><num>(1)</num><content>First.</content></paragraph><continuation>shall not stop.</continuation></subsection><sourceCredit>(Source.)</sourceCredit><notes><note><heading>Editorial</heading><p>Note.</p></note></notes></section></uscDoc>'
HTML = '<h1>1. Example</h1><ul><li><p><strong>(a)</strong> General.— Start—</p><ul><li><strong>(1)</strong> First.</li></ul><p>shall not stop.</p></li></ul><h2>Source Credit</h2><p>(Source.)</p><h2>Notes</h2><p>Editorial Note.</p>'

# One-owner USLM reduction retaining only genuine subsection (b), not a full section.
# OLRC release 119-162not155, selected usc15.xml: 30,947,616 bytes,
# SHA-256 dd5666580068bbafc6aa037f8936fd2f62c71bad625de9bd447f9feebba9d154.
# https://uscode.house.gov/download/releasepoints/us/pl/119/162not155/xml_usc15%40119-162not155.zip
# The retained decoded (b) tree is pinned separately from this reduced XML.
TITLE15_NOTICE_SOURCE = (
    "<uscDoc xmlns=\"http://xml.house.gov/schemas/uslm/1.0\" identifier=\"/us/usc/t15\">"
    "<meta>"
    "<docPublicationName>Online@119-162not155</docPublicationName>"
    "</meta>"
    "<main>"
    "<title id=\"id9c1dfba0-fa34-11f1-bdec-ca0c7877b61c\" identifier=\"/us/usc/t15\">"
    "<chapter id=\"id9db34293-fa34-11f1-bdec-ca0c7877b61c\" identifier=\"/us/usc/t15/ch15B\" style=\"-uslm-lc:I81\">"
    "<section id=\"id9db823a1-fa34-11f1-bdec-ca0c7877b61c\" identifier=\"/us/usc/t15/s717t–1\" style=\"-uslm-lc:I80\">"
    "<num value=\"717t–1\">§ 717t–1.</num>"
    "<heading> Civil penalty authority</heading>"
    "<subsection id=\"id9db823a3-fa34-11f1-bdec-ca0c7877b61c\" identifier=\"/us/usc/t15/s717t–1/b\" class=\"indent2 firstIndent-2\" style=\"-uslm-lc:I19\">"
    "<num value=\"b\" class=\"bold\">(b)</num>"
    "<heading class=\"bold\"> Notice</heading>"
    "<content>"
    "<p style=\"-uslm-lc:I11\" class=\"indent0\">The penalty shall be assessed by the Commission after notice and opportunity for public hearing.</p>\n</content>\n</subsection>\n</section>"
    "</chapter>"
    "</title>"
    "</main>"
    "</uscDoc>"
)
TITLE15_NOTICE_REDUCTION_SHA = "0d99183a87c36895ef708686c6fa1f593797b465d0819ed39656c2af60ea2b25"
TITLE15_NOTICE_NATIVE_TREE_SHA = "ddead704862afb50c3fa92fe074fdac05f03d8bf41b8fbc8e5e64946c8fcdc51"


class SourceFidelityControls(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="civic-fidelity-control-")
        self.directory = Path(self.temporary.name)

    def tearDown(self):
        self.temporary.cleanup()

    def check(self, xml=XML, html=HTML, fragment=True, expected_hash=None):
        source = self.directory / "source.xml"
        page = self.directory / "page.html"
        source.write_bytes(xml if isinstance(xml, bytes) else xml.encode("utf-8"))
        page.write_text(html)
        digest = expected_hash or hashlib.sha256(source.read_bytes()).hexdigest()
        return verify(argparse.Namespace(xml=source, html=page, section="/test/section",
                                         expected_source_sha256=digest, fragment=fragment))

    def test_valid_lanes_and_parent_paths(self):
        self.assertTrue(self.check()["accepted"])


    def test_title15_notice_refuses_other_edition_paragraph_under_same_metadata(self):
        identifier = "/us/usc/t15/s717t–1"  # U+2013 is part of the native identifier.
        owner = "id9db823a1-fa34-11f1-bdec-ca0c7877b61c"
        member = "dd5666580068bbafc6aa037f8936fd2f62c71bad625de9bd447f9feebba9d154"
        source = self.directory / "title15-reduction.xml"
        page = self.directory / "title15-fixture.html"
        source.write_text(TITLE15_NOTICE_SOURCE, encoding="utf-8")
        prepared = prepare_source(source, TITLE15_NOTICE_REDUCTION_SHA)
        section = prepared.section(identifier, publisher_id=owner)
        ns = "{http://xml.house.gov/schemas/uslm/1.0}"
        self.assertEqual(prepared.document.findtext(f"{ns}meta/{ns}docPublicationName"), "Online@119-162not155")
        notice, = section.findall(ns + "subsection")
        self.assertEqual(notice.get("identifier"), identifier + "/b")

        def native(node):
            return [node.tag, node.attrib, node.text, [native(child) for child in node], node.tail]

        decoded = json.dumps(native(notice), ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()
        self.assertEqual(hashlib.sha256(decoded).hexdigest(), TITLE15_NOTICE_NATIVE_TREE_SHA)
        latest = "The penalty shall be assessed by the Commission after notice and opportunity for public hearing."
        # GovInfo Natural Gas Act compilation, p. 23, §22(b), separately read:
        # https://www.govinfo.gov/content/pkg/COMPS-868/pdf/COMPS-868.pdf#page=23
        substituted = (
            "The penalty shall be assessed by the Commission after notice and opportunity for public hearing, "
            "in accordance with the same procedures as are applicable under section 31(d) of the Federal Power Act "
            "(16 U.S.C. 823b(d)) in the case of civil penalties assessed under section 31 of that Act (16 U.S.C. 823b)."
        )

        def check(paragraph):
            page.write_text(
                '<!doctype html><html><head><meta name="candidate-edition" content="pl-119-162not155"></head>'
                f'<body><article data-publisher-identifier="{identifier}" data-publisher-id="{owner}" '
                f'data-source-sha256="{member}"><div id="current-statute-body">'
                '<h1>§ 717t–1. Civil penalty authority</h1><ul><li><strong>(b)</strong> Notice'
                f'<p>{paragraph}</p></li></ul></div></article></body></html>', encoding="utf-8",
            )
            return verify_prepared(prepared, identifier, page, fragment=False)

        positive, negative = check(latest), check(substituted)
        self.assertTrue(positive["accepted"], positive["issues"])
        self.assertEqual(positive["html_kind"], "statute_page")
        self.assertFalse(negative["accepted"])
        self.assertEqual([(i["lane"], i["reason"]) for i in negative["issues"]],
                         [("operative", "text_mismatch")])

    def test_whole_page_requires_exact_statute_root(self):
        self.assertTrue(self.check(html=f'<html><body><div id="current-statute-body">{HTML}</div></body></html>',
                                   fragment=False)["accepted"])
        with self.assertRaisesRegex(ValueError, "root is missing"):
            self.check(fragment=False)

    def test_nonunique_roots_fail_closed(self):
        with self.assertRaisesRegex(ValueError, "nonunique"):
            self.check(html=f'<div id="current-statute-body">{HTML}</div><div id="current-statute-body"></div>',
                       fragment=False)

    def test_source_digest_is_mandatory(self):
        with self.assertRaisesRegex(ValueError, "digest mismatch"):
            self.check(expected_hash="0" * 64)

    def test_dtd_entities_are_rejected_before_parsing(self):
        with self.assertRaisesRegex(ValueError, "DTD and entity"):
            self.check(xml='<!DOCTYPE uscDoc [<!ENTITY x "injected">]>' + XML)

    def test_alternate_encoding_cannot_bypass_entity_rejection(self):
        with self.assertRaisesRegex(ValueError, "encoding must be UTF-8"):
            self.check(xml=('<!DOCTYPE uscDoc [<!ENTITY x "injected">]>' + XML).encode("utf-16"))

    def test_excessive_html_nesting_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "nesting or element count"):
            self.check(html="<div>" * 140 + HTML + "</div>" * 140)

    def test_unknown_text_is_located_and_rejected(self):
        xml = XML.replace("First.", "First.<unknown>Extra.</unknown>")
        report = self.check(xml=xml, html=HTML.replace("First.", "First.Extra."))
        self.assertFalse(report["accepted"])
        self.assertIn("/test/section/subsection[3]/paragraph[4]/content[2]/unknown[1]",
                      [row["locator"] for row in report["unknown_elements"]])

    def test_repeated_surface_text_retains_exact_source_multiplicity(self):
        continuation = "<continuation>shall not stop.</continuation>"
        paragraph = "<p>shall not stop.</p>"
        xml = XML.replace(continuation, continuation * 2)
        html = HTML.replace(paragraph, paragraph * 2)
        self.assertTrue(self.check(xml=xml, html=html)["accepted"])
        self.assertFalse(self.check(xml=xml, html=HTML)["accepted"])

    def test_duplicate_and_moved_continuations_fail(self):
        paragraph = "<p>shall not stop.</p>"
        self.assertFalse(self.check(html=HTML.replace(paragraph, paragraph * 2))["accepted"])
        moved = HTML.replace(paragraph, "").replace("<h2>Source Credit</h2>", paragraph + "<h2>Source Credit</h2>")
        report = self.check(html=moved)
        self.assertFalse(report["accepted"])
        self.assertIn("continuation_parent_or_count", [row["reason"] for row in report["issues"]])

    def test_numbered_clause_cannot_change_parent_with_identical_visible_text(self):
        xml = XML.replace("</paragraph>", "</paragraph><paragraph><num>(2)</num><content>Second.</content></paragraph>")
        html = HTML.replace("First.</li>", "First.<ul><li><strong>(2)</strong> Second.</li></ul></li>")
        self.assertFalse(self.check(xml=xml, html=html)["accepted"])

    def test_negation_case_punctuation_and_source_credit_are_significant(self):
        for old, new in [("not ", ""), ("shall", "Shall"), ("stop.", "stop!"), ("(Source.)", "")]:
            with self.subTest(old=old):
                self.assertFalse(self.check(html=HTML.replace(old, new))["accepted"])

    def test_nfc_and_presentation_whitespace_only(self):
        xml = XML.replace("First.", "Cafe\u0301.")
        html = HTML.replace("First.", "Café.\n\t")
        self.assertTrue(self.check(xml=xml, html=html)["accepted"])

    def test_editorial_content_cannot_be_substituted_for_operative(self):
        moved = HTML.replace("<p>shall not stop.</p>", "") + "<p>shall not stop.</p>"
        self.assertFalse(self.check(html=moved)["accepted"])

    def test_unqualified_table_and_footnote_structure_fail_closed(self):
        for addition in ['<table><tr><td>Extra.</td></tr></table>', '<note role="footnote">Extra.</note>']:
            with self.subTest(addition=addition):
                report = self.check(xml=XML.replace("</section>", addition + "</section>"))
                self.assertFalse(report["accepted"])
                self.assertIn("table_or_footnote_structure_not_qualified", [row["reason"] for row in report["issues"]])

    def test_nonunique_section_identity_and_malformed_html_fail_closed(self):
        with self.assertRaisesRegex(ValueError, "nonunique"):
            self.check(xml=XML.replace("</uscDoc>", '<section identifier="/test/section" /></uscDoc>'))
        with self.assertRaisesRegex(ValueError, "Unbalanced"):
            self.check(html="<p>text</li>")


if __name__ == "__main__":
    unittest.main()
