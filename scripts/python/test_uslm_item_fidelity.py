import hashlib
from pathlib import Path
import tempfile
import unittest

from uslm_item_fidelity import verify

XML = """<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0" xmlns:x="urn:example">
<section identifier="/us/usc/t99/s819"><num>§ 819.</num><heading>Witness</heading>
<subsection><num>(a)</num><chapeau>Rule.</chapeau>
<item><num>(A)</num><content>Same words.</content></item>
{extra}
</subsection></section></uscDoc>"""
ARTICLE = ('<article id="current-statute-body"><h1>§ 819. Witness</h1>'
           '<ul><li><strong>(a)</strong> Rule.<ul>'
           '<li id="subsec-a-A"><strong>(A)</strong> Same words.</li>'
           '</ul></li></ul></article>')


class ItemQualificationTests(unittest.TestCase):
    def receipt(self, extra_source="", outside="", extra_inside="", content="Same words."):
        with tempfile.TemporaryDirectory() as directory:
            xml, html = Path(directory) / "source.xml", Path(directory) / "page.html"
            source = XML.format(extra=extra_source).replace("<content>Same words.</content>", f"<content>{content}</content>", 1).encode()
            xml.write_bytes(source)
            html.write_text(ARTICLE.replace("</article>", extra_inside + "</article>") + outside,
                            encoding="utf-8")
            return verify(xml, hashlib.sha256(source).hexdigest(), "/us/usc/t99/s819", html, False)

    def test_accepts_exact_item_but_rejects_duplicate_document_id_outside_article(self):
        self.assertTrue(self.receipt()["accepted"])
        result = self.receipt(outside='<aside id="subsec-a-A">Sidebar.</aside>')
        self.assertFalse(result["accepted"])
        self.assertEqual([issue["reason"] for issue in result["issues"]], ["item_anchor_identity"])

    def test_foreign_and_quoted_items_are_not_treated_as_operative(self):
        for extra in (
            '<x:item><num>(B)</num><content>Same words.</content></x:item>',
            '<quotedContent><item><num>(B)</num><content>Same words.</content></item></quotedContent>',
        ):
            with self.subTest(source=extra):
                result = self.receipt(extra_source=extra, extra_inside="<p>(B) Same words.</p>")
                self.assertFalse(result["accepted"])
                self.assertEqual([issue["reason"] for issue in result["issues"]], ["unqualified_item_source"])

    def test_unsupported_inline_child_cannot_qualify_on_matching_words(self):
        for content in ('Same <x:i>words.</x:i>', 'Same <p>words.</p>'):
            with self.subTest(source=content):
                result = self.receipt(content=content)
                self.assertFalse(result["accepted"])
                self.assertEqual([issue["reason"] for issue in result["issues"]], ["unqualified_item_source"])
