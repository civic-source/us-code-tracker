"""Invented-only ET-to-nested-Notes DTO and reference parity."""
import hashlib
import json
import unittest
from pathlib import Path
from unittest.mock import patch
from uslm_fidelity import prepare_source
from private_nested_notes_reference import private_nested_notes_reference, wire
from private_native_nested_notes_extractor import extract_native_nested_notes

U = "http://xml.house.gov/schemas/uslm/1.0"
SCOPE = "1"*64
def ident(n):
    return "id00000000-0000-0000-0000-" + str(n).zfill(12)
OWNER = "/us/usc/t50/s123"
def fixture(body=None, extra="", ownerattrs="", chapterattrs="", title_namespace=""):
    if body is None:
        body = (f'<notes id="{ident(1)}">\n<note id="{ident(2)}">'
                '<heading>Invented heading</heading><quotedContent>'
                f'<section id="{ident(3)}" identifier="/us/example/nested">'
                '<num>1.</num><heading>Nested heading</heading><p>[literal] '
                '<ref href="/us/example/one">[ref]</ref> tail ]</p>'
                '</section></quotedContent></note>\n</notes>')
    return (f'<uscDoc xmlns="{U}" xmlns:f="urn:invented"><main>'
            f'<title {title_namespace} identifier="/us/usc/t50"><chapter {chapterattrs} identifier="/us/usc/t50/ch1">'
            f'<section id="{ident(4)}" identifier="{OWNER}" {ownerattrs}>'
            f'{body}</section>{extra}</chapter></title></main></uscDoc>').encode()

def expected():
    def t(s):return {"kind":"text","text":s}
    def k(kind,*children,**attrs):return {"kind":kind,"children":list(children),**attrs}
    return {"schema":"usct.private-nested-notes-invented/v1","scopeSha256":SCOPE,
            "root":k("notes",t("\n"),k("note",k("heading",t("Invented heading")),
                     k("quoted-block",k("nested-section",k("num",t("1.")),k("heading",t("Nested heading")),
                       k("p",t("[literal] "),{"kind":"ref","locator":"/us/example/one","text":"[ref]"},t(" tail ]")),
                       id=ident(3),identifier="/us/example/nested")),id=ident(2)),t("\n"),id=ident(1))}
def project(raw, **changes):
    sha = hashlib.sha256(raw).hexdigest()
    with patch("uslm_fidelity.read_bounded", return_value=raw):
        source = prepare_source(Path("/invented-only.xml"), sha)
    control = dict(source_sha256=sha, owner_identifier=OWNER, owner_id=ident(4),
                   notes_id=ident(1), scope_sha256=SCOPE)
    control.update(changes)
    return extract_native_nested_notes(source, **control)

class NativeNestedNotesExtractorTest(unittest.TestCase):
    def test_exact_reference_fixture(self):
        raw = project(fixture())
        want = wire(expected())
        self.assertEqual(raw,want)
        actual = private_nested_notes_reference(raw, hashlib.sha256(want).hexdigest(), SCOPE)
        p = actual["content"][0]["children"][1]["children"][1]["children"][0]["children"][2]
        self.assertEqual(p["children"], [{"text":"[literal] "},
            {"tag":"span","attrs":{"data-source-locator":"/us/example/one"},"children":[{"text":"[ref]"}]},
            {"text":" tail ]"}])
        self.assertFalse(actual["releaseAuthority"])

    def test_exact_source_and_owner_scope(self):
        for changes in ({"source_sha256":"0"*64},{"owner_id":ident(5)},{"notes_id":ident(5)},
                        {"owner_identifier":"/us/usc/t50/s124"},{"scope_sha256":"bad"}):
            with self.subTest(changes=changes),self.assertRaises(ValueError):project(fixture(),**changes)
        for raw in (fixture(title_namespace='xmlns="urn:foreign"'),
                    fixture(ownerattrs='f:identifier="/us/usc/t50/s123"'),
                    fixture(chapterattrs='IDENTIFIER="/us/usc/t50/ch1"')):
            with self.subTest(raw=raw),self.assertRaises(ValueError):project(raw)

    def test_role_and_lane_shape_holds(self):
        for old,new in ((b'<notes ',b'<f:notes '),(b'</notes>',b'</f:notes>'),
                        (b'<quotedContent>', b'<quotedContent role="unknown">'),
                        (b'<p>',b'<p style="invented">'),
                        (b'<ref href=',b'<ref class="footnoteRef" href='),
                        (b'href="/us/example/one"',b'href="https://example.invalid"'),
                        (b'<num>1.</num>',b'<heading>1.</heading>'),
                        (b'<note ',b'<note topic="unknown" ')):
            raw=fixture().replace(old,new)
            if old==b'<notes ':raw=raw.replace(b'</notes>',b'</f:notes>')
            if old==b'</notes>':raw=raw.replace(b'<notes ',b'<f:notes ')
            with self.subTest(old=old),self.assertRaises(ValueError):project(raw)
        with self.assertRaises(ValueError):
            project(fixture(body=f'<notes id="{ident(1)}"><note id="{ident(2)}">not a typed lane</note></notes>'))

    def test_global_folded_aliases_and_duplicate_identity(self):
        for extra in (f'<f:section f:identifier="/US/EXAMPLE/NESTED"/>',
                      f'<f:note ID="{ident(2).upper()}"/>',
                      f'<f:dummy id="{ident(3)}"/>',
                      f'<f:section identifier="{OWNER}"/>'):
            with self.subTest(extra=extra),self.assertRaises(ValueError):project(fixture(extra=extra))
        with self.assertRaises(ValueError):
            project(fixture().replace(ident(3).encode(),ident(2).encode()))

    def test_global_native_chain_and_whitespace_shadows(self):
        raw=fixture()
        canonical="/us/usc/t50"
        chapter=canonical+"/ch1"
        self.assertEqual(project(raw, chapter_identifier=chapter),wire(expected()))
        with self.assertRaises(ValueError):project(raw,chapter_identifier=canonical+"/ch2")
        # Actual publisher root/title may repeat exactly the canonical title.
        root=raw.replace(b'<uscDoc ',b'<uscDoc identifier="/us/usc/t50" ',1)
        self.assertEqual(project(root),wire(expected()))
        for extra in (
            f'<f:shadow f:IDENTIFIER="  /US/EXAMPLE/NESTED  "/>',
            f'<f:shadow id="  {ident(2)}  "/>',
            f'<f:shadow identifier="  {OWNER}  "/>',
            f'<f:shadow identifier="{canonical}"/>',
            f'<f:shadow identifier="  {canonical.upper()}  "/>',
            f'<f:shadow f:identifier=" {chapter} "/>',
        ):
            with self.subTest(extra=extra),self.assertRaises(ValueError):
                project(fixture(extra=extra))
        third=root.replace(b'</chapter>',b'<f:shadow identifier="/us/usc/t50"/></chapter>')
        with self.assertRaises(ValueError):project(third)
        for changed in (
            raw.replace(b'<title ',b'<title f:identifier="/us/usc/t50" ',1),
            raw.replace(b'<chapter ',b'<chapter id="chain" ',1).replace(b'</chapter>',b'<f:shadow ID=" CHAIN "/></chapter>'),
            raw.replace(b'/us/usc/t50/ch1',b'/us/usc/t49/ch1'),
            raw.replace(b'<chapter ',b'<chapter f:ID="invalid" ',1),
        ):
            with self.subTest(changed=changed),self.assertRaises(ValueError):project(changed)

    def test_literal_tails_and_reordered_or_hidden(self):
        raw=fixture().replace(b' tail ]',b' \n tail ]')
        model=json.loads(project(raw))
        self.assertEqual(model["root"]["children"][1]["children"][1]["children"][0]["children"][2]["children"][2],
                         {"kind":"text","text":" \n tail ]"})
        with self.assertRaises(ValueError):
            project(fixture().replace(b'</notes>',b'</notes>not in lane'))
        with self.assertRaises(ValueError):
            project(fixture().replace(b'<num>1.</num><heading>Nested heading</heading>',
                                      b'<heading>Nested heading</heading><num>1.</num>'))

    def test_finite_caps(self):
        with self.assertRaises(ValueError):
            project(fixture().replace(b'[literal]', b'x'*32769))
        with self.assertRaises(ValueError):
            project(fixture().replace(b'<p>[literal]',b'<p>' + b'<ref href="/us/x">x</ref>'*1100+b'[literal]'))
        with self.assertRaises(ValueError):
            project(fixture().replace(b'<quotedContent>',b'<quotedContent>'+b'<section id="id11111111-1111-1111-1111-111111111111" identifier="/invented"><num>1</num>'*18).replace(b'</quotedContent>',b'</section>'*18+b'</quotedContent>'))

if __name__=="__main__":
    unittest.main()
