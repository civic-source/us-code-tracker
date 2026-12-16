"""Repository-native direct USLM prose contract tests (independent literal XML witness)."""
import hashlib
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from uslm_direct_prose import check, witness


SOURCE=b"""<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"><meta>
<docPublicationName>Online@119-154</docPublicationName></meta><main><title>
<section identifier="/us/usc/t77/s1" id="id-demo"><subsection><num value="a">(a)</num>
<chapeau>First <i>independent</i> statement.</chapeau><chapeau>Second independent statement.</chapeau>
<continuation>Retained lead.</continuation><paragraph><num value="1">(1)</num><content>Nested statement.</content></paragraph>
<continuation>After branch.</continuation></subsection></section></title></main></uscDoc>"""
HTML=b"""<ul><li id="subsec-a"><p>(a) First <em>independent</em> statement.</p>
<p>Second independent statement.</p><p>Retained lead.</p>
<ol><li id="subsec-a-1">Nested statement.</li></ol><p>After branch.</p></li></ul>"""
SHA=lambda raw:hashlib.sha256(raw).hexdigest()


class DirectProse(unittest.TestCase):
    def model(self, raw=SOURCE, pin=None, publisher="id-demo"):
        return witness(raw,pin or SHA(raw),"Online@119-154","/us/usc/t77/s1",publisher)

    def test_exact_independent_source_scope_and_nested_branch(self):
        p=self.model()
        self.assertEqual(p["subsec-a"],(("subsec-a",),"(a)",[("chapeau","First independent statement."),
            ("chapeau","Second independent statement."),("continuation","Retained lead."),
            ("child","subsec-a-1"),("continuation","After branch.")]))
        self.assertEqual(check(HTML,p),{"checkedScopes":1,"status":"scoped-pass","releaseEligible":False})

    def test_rejects_wrong_source_bytes_owner_and_edition(self):
        for test in (lambda: self.model(pin="0"*64), lambda: self.model(publisher="other"),
                     lambda: self.model(SOURCE.replace(b"119-154",b"119-142")),
                     lambda: self.model(SOURCE.replace(b"<main>",b"<quotedContent>").replace(b"</main>",b"</quotedContent>"))):
            with self.subTest(test=test),self.assertRaises(ValueError):
                test()

    def test_rejects_missing_incorrect_or_reordered_direct_prose(self):
        for changed in (
            HTML.replace(b"<p>Second independent statement.</p>",b""),
            HTML.replace(b"Second independent",b"One independent"),
            HTML.replace(b"<p>Retained lead.</p>",b"").replace(b"<p>After branch.</p>",b"<p>Retained lead.</p><p>After branch.</p>"),
            HTML.replace(b'id="subsec-a-1"',b'id="subsec-a-9"'),
            HTML.replace(b"Nested statement.",b"Second independent statement.").replace(b"<p>Second independent statement.</p>",b""),
        ):
            with self.subTest(changed=changed),self.assertRaises(ValueError):
                check(changed,self.model())

    def test_non_reading_or_forged_html_refuses(self):
        for changed in (
            HTML.replace(b"<p>Retained",b"<p hidden>Retained"),
            HTML.replace(b'id="subsec-a"',b'id="no" id="subsec-a"'),
            HTML.replace(b"<p>Retained lead.</p>",b"<p/><p>Retained lead.</p>"),
            HTML.replace(b'<ol>',b'<ol><li id="subsec-a-1">Forged</li>'),
            b'<div style="display:none">'+HTML+b"</div>",
            b'<div aria-hidden="TRUE">'+HTML+b"</div>",
            b"<select>"+HTML+b"</select>",
            b"<object>"+HTML+b"</object>",
            b"<noembed>"+HTML+b"</noembed>",
            b"<noframes>"+HTML+b"</noframes>",
            b"<svg>"+HTML+b"</svg>",
            b"<html><body>"+HTML+b"</body></html>",
            b"<aside>"+HTML+b"</aside>",
            HTML.replace(b"(a) First",b"(z) First"),
        ):
            with self.subTest(changed=changed),self.assertRaises(ValueError):
                check(changed,self.model())

    def test_exact_source_ancestor_lists_not_just_target_id(self):
        nested=SOURCE.replace(b"<subsection><num value=\"a\">(a)</num>", b"<subsection><num value=\"x\">(x)</num><paragraph><num value=\"a\">(a)</num>").replace(
            b"</subsection>", b"</paragraph></subsection>")
        expected=self.model(nested)
        body=HTML.replace(b"subsec-a",b"subsec-x-a")
        exact=b'<ul><li id="subsec-x"><p>(x)</p>'+body+b'</li></ul>'
        self.assertEqual(check(exact,expected)["checkedScopes"],1)
        for changed in (
            body,
            exact.replace(b'id="subsec-x"',b'id="subsec-y"'),
            exact.replace(body,b"<div>"+body+b"</div>"),
            exact.replace(b'<p>(x)</p>',b'<p>(x)</p><span id="subsec-x"></span>'),
        ):
            with self.subTest(changed=changed),self.assertRaises(ValueError):
                check(changed,expected)

    def test_direct_paragraph_refuses_fallback_and_unknown_inline_markup(self):
        for tag in (b"title",b"audio",b"video",b"canvas",b"custom-tag"):
            altered=HTML.replace(b"First ",b"First <"+tag+b">").replace(
                b"</em> statement.",b"</em></"+tag+b"> statement.",1)
            with self.subTest(tag=tag),self.assertRaises(ValueError):
                check(altered,self.model())

    def test_nonrepeated_source_never_attests_a_general_release(self):
        without=SOURCE.replace(b"<chapeau>Second independent statement.</chapeau>",b"")
        self.assertEqual(check(HTML,self.model(without)),{"checkedScopes":0,"status":"not-applicable","releaseEligible":False})

    def test_cli_refuses_mismatched_html_pin_and_never_emits_eligible(self):
        with tempfile.TemporaryDirectory() as tmp:
            xml=Path(tmp)/"witness.xml"; page=Path(tmp)/"reader.html"
            xml.write_bytes(SOURCE); page.write_bytes(HTML)
            cli=Path(__file__).with_name("uslm_direct_prose.py")
            command=[sys.executable,"-B",str(cli),"--xml",str(xml),"--html",str(page),"--edition","Online@119-154",
                     "--section","/us/usc/t77/s1","--publisher-id","id-demo","--source-sha256",SHA(SOURCE),"--html-sha256"]
            accepted=subprocess.run([*command,SHA(HTML)],capture_output=True,text=True)
            self.assertEqual(accepted.returncode,0,accepted.stderr)
            self.assertIn('"releaseEligible": false',accepted.stdout)
            refused=subprocess.run([*command,"0"*64],capture_output=True,text=True)
            self.assertNotEqual(refused.returncode,0)
            self.assertIn("wrong expected rendered artifact SHA",refused.stderr)


if __name__=="__main__":
    unittest.main()
