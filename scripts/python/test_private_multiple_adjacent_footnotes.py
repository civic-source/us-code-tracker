"""Invented-only multiple exact footnote pair attachment tests."""
import unittest
import xml.etree.ElementTree as ET
from private_multiple_adjacent_footnotes import derive_multiple_adjacent_pairs
from uslm_fidelity_footnotes import NS, derive_single_pair

def pair(i, marker=None):
    m = str(i) if marker is None else marker
    return f'<ref class="footnoteRef" idref="fn{i}">{m}</ref><note id="fn{i}" type="footnote"><num>{m}</num> Definition {i}.</note> Tail {i}.'

def fixture(children, *, paragraph=True, extra=""):
    attach = f'<p>Leading. {children}</p>' if paragraph else f'Leading. {children}'
    doc = ET.fromstring(f'<uscDoc xmlns="{NS[1:-1]}" xmlns:f="urn:invented"><main><title identifier="/us/usc/t15"><chapter identifier="/us/usc/t15/ch1"><section identifier="/us/usc/t15/s1" id="owner"><paragraph id="parent"><content>{attach}</content></paragraph></section>{extra}</chapter></title></main></uscDoc>')
    section = next(doc.iter(NS+"section"))
    parent = next(section.iter(NS+("p" if paragraph else "content")))
    return doc, section, parent

def project(document, section, attachment, scope=None):
    # Independently authored fixture coordinate, never derived from candidate.
    is_p = attachment.tag == NS+"p"
    expected = {"owner":"/us/usc/t15/s1","ownerId":"owner","parentId":"parent",
                "attachmentPath":[0,0,0] if is_p else [0,0],
                "attachmentKind":"p" if is_p else "content"}
    return derive_multiple_adjacent_pairs(document,section,attachment,
                                          expected_scope=expected if scope is None else scope)

class MultiplePairs(unittest.TestCase):
    def test_exact_ordered_paragraph(self):
        d,s,p=fixture(pair(1)+pair(2))
        before=ET.tostring(d)
        # Signed old single-pair method refuses this exact invented shape.
        with self.assertRaises(ValueError):derive_single_pair(d,s)
        got=project(d,s,p)
        self.assertEqual(got["attachmentKind"],"p")
        self.assertEqual(got["leadingText"],"Leading. ")
        self.assertEqual(got["pairs"],[
            {"ordinal":0,"refSlot":0,"noteSlot":1,"id":"fn1","marker":"1","definitionText":" Definition 1.","followingText":" Tail 1."},
            {"ordinal":1,"refSlot":2,"noteSlot":3,"id":"fn2","marker":"2","definitionText":" Definition 2.","followingText":" Tail 2."}])
        self.assertFalse(got["releaseAuthority"])
        self.assertEqual(ET.tostring(d),before)
    def test_exact_direct_content(self):
        got=project(*fixture(pair(1)+pair(2),paragraph=False))
        self.assertEqual(got["attachmentKind"],"content")
        self.assertEqual([p["id"] for p in got["pairs"]],["fn1","fn2"])
    def test_coherent_attachment_negatives(self):
        for raw in (
            pair(1),pair(1)+pair(1),pair(1)+pair(2,marker="1"),
            pair(1)+pair(2).replace('idref="fn2"','idref="fn1"'),
            pair(1)+pair(2).replace('<num>2</num>','<num>3</num>'),
            pair(1)+pair(2).replace('type="footnote"','type="editorial"'),
            pair(1)+"<b>Other sibling</b>"+pair(2),
            pair(1)+pair(2).replace('</ref><note','</ref> movement <note'),
            pair(1)+pair(2).replace(' Tail 2.',''),
        ):
            with self.subTest(raw=raw),self.assertRaises(ValueError):
                project(*fixture(raw))
    def test_foreign_folded_global_alias_hold(self):
        for item in ('<f:shadow f:ID=" FN2 "/>','<f:shadow f:IDREF="fn1"/>','<f:shadow identifier="/us/usc/t15/s1"/>'):
            with self.subTest(item=item),self.assertRaises(ValueError):
                project(*fixture(pair(1)+pair(2),extra=item))

    def test_unique_container_and_folded_role_shadows(self):
        for extra in (NS+"content", NS+"chapeau"):
            d,s,p=fixture(pair(1)+pair(2))
            owner=next(s.iter(NS+"paragraph"))
            ET.SubElement(owner,extra).text="Other container."
            with self.subTest(extra=extra),self.assertRaises(ValueError):
                project(d,s,p)
        d,s,p=fixture(pair(1)+pair(2))
        ET.SubElement(next(s.iter(NS+"paragraph")),"{urn:invented}content").text="Foreign"
        with self.assertRaises(ValueError):
            project(d,s,p)
        for attr in ('class=" FootnoteRef "', 'f:CLASS=" FootnoteRef "',
                     'type=" Footnote "', 'f:TYPE=" Footnote "'):
            d,s,p=fixture(pair(1)+pair(2))
            extra=ET.fromstring(f'<span xmlns="{NS[1:-1]}" xmlns:f="urn:invented" {attr}>Opaque</span>')
            s.append(extra)
            with self.subTest(attr=attr),self.assertRaises(ValueError):
                project(d,s,p)

    def test_external_scope_refuses_rebinding(self):
        args=fixture(pair(1)+pair(2))
        for scope in (
            {"owner":"/us/usc/t15/s2","ownerId":"owner","parentId":"parent","attachmentPath":[0,0,0],"attachmentKind":"p"},
            {"owner":"/us/usc/t15/s1","ownerId":"owner","parentId":"parent","attachmentPath":[0,0,1],"attachmentKind":"p"},
            {"owner":"/us/usc/t15/s1","ownerId":"owner","parentId":"parent","attachmentPath":[False,0,0],"attachmentKind":"p"},
        ):
            with self.subTest(scope=scope),self.assertRaises(ValueError):
                project(*args,scope=scope)

if __name__=="__main__":unittest.main()
