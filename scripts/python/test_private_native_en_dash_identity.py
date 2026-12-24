"""Invented-only strict candidate identity; never writes source or a route."""
import hashlib
import unittest
from pathlib import Path
from unittest.mock import patch
from uslm_fidelity import prepare_source
from private_native_en_dash_identity import evidence, wire

U="http://xml.house.gov/schemas/uslm/1.0"
ID="id00000000-0000-0000-0000-000000000001"
OTHER="id00000000-0000-0000-0000-000000000002"
OWNER="/us/usc/t37/s302c–1"
TITLE="/us/usc/t37"
CHAPTER=TITLE+"/ch5"
EDITION="Online@120-1"
def sha(raw):return hashlib.sha256(raw).hexdigest()
def owner(num="§ 302c–1.",attrs="",tag="section"):
    return f'<{tag} identifier="{OWNER}" id="{ID}" {attrs}><num>{num}</num></{tag}>'
def peer(ident="/us/usc/t37/s302c-1",pid=OTHER,attrs="",tag="section"):
    return f'<{tag} identifier="{ident}" id="{pid}" {attrs}><num>§ 302c-1.</num></{tag}>'
def doc(contents=None, *, chapter=CHAPTER, rootattrs="", mainattrs="", titleattrs="", chapterattrs="", extra=""):
    if contents is None:contents=owner()
    return (f'<uscDoc xmlns="{U}" xmlns:f="urn:invented" {rootattrs}><meta><docPublicationName>{EDITION}</docPublicationName></meta>'
            f'<main {mainattrs}><title identifier="{TITLE}" {titleattrs}><chapter identifier="{chapter}" {chapterattrs}>'
            f'{contents}</chapter></title></main>{extra}</uscDoc>').encode()
def invoke(raw=None, *, control=None, accepted=None, position=1, pin_override=None):
    raw=doc() if raw is None else raw
    accepted=[] if accepted is None else accepted
    a=wire(accepted)
    c={"schema":"usct.private-native-en-dash-control/v1","sourceSha256":sha(raw),
       "edition":EDITION,"title":"37","ownerIdentifier":OWNER,"publisherId":ID,
       "physicalLocator":f"uscDoc/main[2]/title[1]/chapter[1]/section[{position}]",
       "chapterIdentifier":CHAPTER,"number":"302c–1","reviewedStatus":"active","acceptedSha256":sha(a)}
    c.update(control or {})
    b=wire(c)
    with patch("uslm_fidelity.read_bounded",return_value=raw):
        source=prepare_source(Path("/invented-only.xml"),sha(raw))
    return evidence(source,control_raw=b,control_sha256=pin_override or sha(b),accepted_raw=a,accepted_sha256=sha(a))

class NativeEnDashIdentityTest(unittest.TestCase):
    def test_exact_literal_positive_and_distinct_transport(self):
        v=invoke(accepted=["statutes/title-37/chapter-5/section-1.md"])
        self.assertEqual(v["nativeNumber"],"302c–1")
        self.assertEqual(v["transportKey"],"302c-1")
        self.assertEqual(v["ownerIdentifier"],OWNER)
        self.assertEqual(v["publisherId"],ID)
        self.assertEqual(v["physicalLocator"],"uscDoc/main[2]/title[1]/chapter[1]/section[1]")
        self.assertTrue(v["candidateOnly"]);self.assertTrue(v["statusAttributeAbsent"])
        for name in ("sourceRoleAuthority","routeAuthority","releaseAuthority"):self.assertFalse(v[name])
        self.assertNotIn("path",v)
        # An unrelated native canonical singleton does not conflict.
        self.assertEqual(invoke(doc(peer("/us/usc/t37/s1")+owner()),position=2)["nativeNumber"],"302c–1")
    def test_range_label_unknown_styles_and_status_held(self):
        for n in ("§§ 302c–1.","§ 302c-1.","§ 1.","302c–1.","§ 302c–1"):
            with self.subTest(n=n),self.assertRaises(ValueError):invoke(doc(owner(n)))
        for attr in ('status="repealed"','f:STATUS="active"','status="unknown"','STATUS="active"'):
            with self.subTest(attr=attr),self.assertRaises(ValueError):invoke(doc(owner(attrs=attr)))
        for raw in (doc().replace(b'<num>',b'<num style="x">'),doc().replace(b'<num>',b'<f:num>').replace(b'</num>',b'</f:num>'),
                    doc().replace(b'</num>',b'</num><num>Extra.</num>'),
                    doc(chapterattrs='status="repealed"'), doc(owner(tag="f:section"))):
            with self.assertRaises(ValueError):invoke(raw)
    def test_normalized_source_and_accepted_collisions_both_orders(self):
        for raw,pos in ((doc(owner()+peer()),1),(doc(peer()+owner()),2)):
            with self.assertRaises(ValueError):invoke(raw,position=pos)
        for path in ("statutes/title-37/chapter-5/section-302c-1.md",
                     "statutes/title-37/chapter-2/section-302c–1.md",
                     "statutes/title-37/chapter-2/section-302C-1.md"):
            with self.assertRaises(ValueError):invoke(accepted=[path])
    def test_duplicate_folded_trimmed_foreign_shadow_and_ancestry(self):
        for shadow in (peer(OWNER),peer(OWNER.upper()),peer(" "+OWNER+" "),peer("/us/usc/t37/s9",ID),
                       peer("/us/usc/t37/s9"," "+ID.upper()+" "),peer("/us/usc/t37/s9",OTHER,'f:identifier="'+OWNER+'"'),
                       peer("/us/usc/t37/s9",OTHER,'f:ID="'+ID+'"'),
                       f'<f:dummy identifier="{CHAPTER}"/>', f'<f:dummy f:IDENTIFIER=" {TITLE.upper()} "/>'):
            for raw,pos in ((doc(owner()+shadow),1),(doc(shadow+owner()),2)):
                with self.subTest(shadow=shadow,pos=pos),self.assertRaises(ValueError):invoke(raw,position=pos)
        for raw in (doc(titleattrs='f:identifier="'+TITLE+'"'),doc(chapterattrs='f:ID="'+ID+'"'),
                    doc().replace(b'<chapter ',b'<f:chapter ').replace(b'</chapter>',b'</f:chapter>'),
                    doc(chapter=TITLE+"/ch2B–1"),
                    doc(extra='<f:main/>')):
            with self.assertRaises(ValueError):invoke(raw)
        raw=doc(rootattrs='identifier="'+TITLE+'"')
        self.assertEqual(invoke(raw,control={"physicalLocator":TITLE+"/main[2]/title[1]/chapter[1]/section[1]"})["nativeNumber"],"302c–1")
    def test_scope_and_accepted_pin_hold(self):
        for c in ({"sourceSha256":"0"*64},{"edition":"Online@120-2"},{"title":"38"},{"number":"1"},
                  {"publisherId":OTHER},{"physicalLocator":"invented-only"},{"chapterIdentifier":TITLE+"/ch2"},
                  {"reviewedStatus":"unknown"},{"acceptedSha256":"0"*64}):
            with self.subTest(c=c),self.assertRaises(ValueError):invoke(control=c)
        with self.assertRaises(ValueError):invoke(pin_override="0"*64)
        with self.assertRaises(ValueError):invoke(accepted=["statutes/title-37/chapter-5/section-1.md"]*2)
        with self.assertRaises(ValueError):invoke(accepted=["../outside"])
if __name__=="__main__":unittest.main()
