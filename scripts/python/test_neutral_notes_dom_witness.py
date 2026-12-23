"""Source-free invented DOM controls; independent literal HTML, no candidate adapter."""
import copy
import re
import unittest
from neutral_notes_ast_fixture import WANT, uid, canon, sha
from neutral_notes_dom_witness import verify_neutral_notes_dom, BINDING

SHELL='<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><title>Private neutral Notes witness</title></head><body><main id="private-neutral-notes-root">'
END='</main></body></html>'
# Authored independent physical tree. Deliberate inter-block and strong-heading whitespace.
SECTION=(
 f'<section data-source-notes-id="{uid(4)}">\n'
 f'<div data-source-note-id="{uid(5)}"><h3> <strong>Invented cross heading</strong>\t</h3>\n</div>\n'
 f'<div data-source-note-id="{uid(6)}"><h4>Invented amendments</h4>\n'
 '<p>Before <span data-source-locator="/us/pl/120/1">PL</span>, '
 '<span data-source-locator="urn:invented:opaque">Opaque</span>.</p>\n</div>\n'
 f'<div data-source-note-id="{uid(7)}"><h3><strong>Invented category</strong></h3></div>\n'
 f'<div data-source-note-id="{uid(8)}">\n<h4>Invented multi paragraph</h4>\n'
 '<p>A <time datetime="2024-02-29">same day</time>, <time datetime="2025-02-28">same day</time>, '
 '<time datetime="2026-02-28">same day</time>.</p>\n'
 '<p><span data-source-locator="/us/usc/t99/s2">Same display</span> '
 '<time datetime="2024-02-29">same day</time>, <span data-source-locator="/us/stat/1/2">Stat</span> '
 '<span data-source-locator="/us/usc/t99/s3">Same display</span>.</p>\n'
 + ''.join(f'<p>Invented literal {i}.</p>\n' for i in range(1,6))+
 '</div>\n</section>\t')
HTML=(SHELL+SECTION+END).encode()
def verify(model=WANT, raw=HTML):
    body=canon(model);binding={k:model[k] for k in BINDING}
    return verify_neutral_notes_dom(body,len(body),sha(body),binding,raw)

def duplicate_heading_model():
    model=copy.deepcopy(WANT);notes=model["wrapper"]["notes"]
    notes[0]["heading"]["body"]["text"]="Invented Statutory Notes"
    notes[2]["heading"]["body"]["text"]="Invented Executive Documents"
    notes[1]["heading"]["body"]["text"]=notes[3]["heading"]["body"]["text"]="Transfer of Functions"
    return model

class TestNeutralNotesDom(unittest.TestCase):
    def test_literal_positive_full_notes(self):
        out=verify()
        self.assertTrue(out["notesDOMVerified"])
        self.assertFalse(out["fullBodyDOMVerified"])
        self.assertEqual(out["astSha256"],"a3e8dfcab06891829b0dd684b694a26c3d45682d29540106a767bb1412747f31")
        self.assertEqual(out["htmlSha256"],sha(HTML))
        for k in ("censusAuthority","roleAuthority","routeAuthority","searchAuthority","releaseAuthority"):
            self.assertIs(out[k],False)
    def test_same_visible_metadata_and_structure(self):
        for old,new in (
            (b'datetime="2024-02-29"',b'datetime="2024-02-28"'),
            (b'data-source-locator="/us/usc/t99/s2"',b'data-source-locator="/us/usc/t99/s8"'),
            (b'urn:invented:opaque',b'https://invented.invalid/opaque'),
            (b'Invented literal 1.</p>\n<p>Invented literal 2.',b'Invented literal 1.\nInvented literal 2.'),
            (b'Invented literal 1.</p>\n<p>Invented literal 2.',b'Invented literal 2.</p>\n<p>Invented literal 1.'),
            (b'</strong>\t',b'</strong> '),
            (b'<h4>Invented amendments</h4>',b'<h3>Invented amendments</h3>'),
            (b'</section>\t',b'</section> '),
            (b'<p>Before ',b'<p>Before  '),
        ):
            with self.subTest(old=old):
                changed=HTML.replace(old,new,1);self.assertNotEqual(changed,HTML)
                with self.assertRaises(ValueError):verify(raw=changed)
    def test_duplicate_heading_group_identity_and_attachment(self):
        model=duplicate_heading_model()
        raw=HTML.replace(b"Invented cross heading",b"Invented Statutory Notes").replace(
            b"Invented category",b"Invented Executive Documents").replace(
            b"Invented amendments",b"Transfer of Functions").replace(
            b"Invented multi paragraph",b"Transfer of Functions")
        self.assertEqual(raw.count(b">Transfer of Functions<"),2)
        self.assertTrue(verify(model,raw)["notesDOMVerified"])
        first=re.search(rb'<div data-source-note-id="'+uid(6).encode()+rb'">.*?</div>\n',raw, re.S).group()
        second=re.search(rb'<div data-source-note-id="'+uid(8).encode()+rb'">.*?</div>\n',raw,re.S).group()
        # Remove, swap, and attach a different source ID while preserving duplicate displayed headings.
        for changed in (raw.replace(first,b"",1),
                        raw.replace(first,b"PLACEHOLDER",1).replace(second,first,1).replace(b"PLACEHOLDER",second,1),
                        raw.replace(uid(6).encode(),uid(8).encode(),1)):
            with self.assertRaises(ValueError):verify(model,changed)
    def test_shell_or_active_content_held(self):
        for old,new in (
            (b'noindex,nofollow', b'index,follow'),
            (b'<span data-source-locator=',b'<a href='),
            (b'<p>Invented literal 1.</p>',b'<p>Invented literal 1.<script>alert(1)</script></p>'),
            (b'</main>',b'<img src="invented.png"></main>'),
            (b'</body>',b'<main id="private-neutral-notes-root"></main></body>'),
            (b'<h4>Invented amendments',b'<h4 id="invented">Invented amendments'),
            (b'<meta charset="utf-8">',b'<meta charset="utf-8" charset="utf-8">'),
            (b'</div>',b'</section>'),
        ):
            with self.subTest(old=old):
                changed=HTML.replace(old,new,1);self.assertNotEqual(changed,HTML)
                with self.assertRaises(ValueError):verify(raw=changed)
    def test_literal_escaping_and_no_locator_resolution(self):
        model=copy.deepcopy(WANT)
        p=model["wrapper"]["notes"][1]["paragraphs"][0]["atoms"]
        p[0]["text"]='<script>& "quoted" '
        p[3]["locator"]='javascript:invented?x="&y'
        raw=HTML.replace(b"Before ",b"&lt;script&gt;&amp; &quot;quoted&quot; ",1).replace(
            b'urn:invented:opaque',b'javascript:invented?x=&quot;&amp;y',1)
        self.assertTrue(verify(model,raw)["notesDOMVerified"])
        self.assertNotIn(b"<script>",raw)
        self.assertNotIn(b" href=",raw)
    def test_wrong_model_pin_identity_or_incompatible_ast_held(self):
        raw=canon(WANT);binding={k:WANT[k] for k in BINDING}
        for size,pin,bind in ((len(raw)+1,sha(raw),binding),(len(raw),"a"*64,binding),
                               (len(raw),sha(raw),binding|{"ownerOrdinal":1})):
            with self.assertRaises(ValueError):verify_neutral_notes_dom(raw,size,pin,bind,HTML)
        for mutate in (
            lambda x:x["wrapper"]["notes"][1]["paragraphs"][0]["atoms"][3].update(kind="link"),
            lambda x:x["wrapper"]["notes"][1]["paragraphs"][0].update(style="unreviewed"),
            lambda x:x["wrapper"]["notes"][1].update(id=uid(5)),
            lambda x:x["wrapper"]["notes"][1]["heading"].update(className="invented"),
        ):
            model=copy.deepcopy(WANT);mutate(model)
            with self.assertRaises(ValueError):verify(model)
if __name__=="__main__":unittest.main()
