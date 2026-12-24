"""Invented exact native pair and independent renderer association controls."""
import unittest
from unittest.mock import patch
import hashlib
from pathlib import Path
import xml.etree.ElementTree as ET

from uslm_fidelity import prepare_source
from uslm_fidelity_inventory import source_inventory
from uslm_fidelity_batch import inventory_footnotes
from uslm_fidelity_footnotes import derive_single_pair, verify_single_pair_html, pair_alias_counts

NS="http://xml.house.gov/schemas/uslm/1.0"
PAIR='<ref class="footnoteRef" idref="fn1">1</ref><note id="fn1" type="footnote"><num>1</num> See note below.</note>'
BASE=f'<uscDoc xmlns="{NS}"><section identifier="/us/usc/t13/s1" id="owner"><num>1</num><heading>Heading</heading>{{}}</section></uscDoc>'
LINK='<a id="civic-fnref-fn1" href="#civic-fn-fn1" role="doc-noteref">1</a>'
DEFINITION='<h2>Notes</h2><p id="civic-fn-fn1" role="doc-footnote"><a href="#civic-fnref-fn1" role="doc-backlink" aria-label="Back to reference 1">1</a> See note below.</p>'
P=BASE.format('<content>\n<p class="indent0" style="-uslm-lc:I11">Before '+PAIR+' on <date date="2000-01-01">January 1, 2000</date> (<ref href="/us/stat/1/2">1 Stat. 2</ref>) after.</p>\n</content>')
PH='<h1>1 Heading</h1><p>Before '+LINK+' on January 1, 2000 (1 Stat. 2) after.</p>'+DEFINITION
D=BASE.format('<subsection id="sub"><num>(a)</num><paragraph id="para"><num>(1)</num><content>Before '+PAIR+' after.</content></paragraph></subsection>')
DH='<h1>1 Heading</h1><ul><li><strong>(a)</strong><ul><li><strong>(1)</strong> Before '+LINK+' after.</li></ul></li></ul>'+DEFINITION


def verify(xml,html):
    doc=ET.fromstring(xml)
    return verify_single_pair_html(doc,doc[0],html,True)


class FootnoteTest(unittest.TestCase):
    def test_exact_direct_and_paragraph_pair(self):
        d=verify(D,DH);p=verify(P,PH)
        self.assertEqual((d.profile,d.content_path,d.parent_publisher_id),("direct-content",(2,1,1),"para"))
        self.assertEqual((p.profile,p.content_path,p.parent_publisher_id),("paragraph-date-stat",(2,0),"owner"))
        self.assertEqual(d.id,p.id);self.assertEqual(d.marker,p.marker)
        self.assertEqual(p.definition_text," See note below.")

    def test_pair_target_location_and_visible_text(self):
        for html in (PH.replace('href="#civic-fn-fn1"','href="#other"'),PH.replace('Before '+LINK,LINK+' Before'),
                     PH.replace('See note below.','Other note.'),PH.replace(DEFINITION,DEFINITION+DEFINITION),
                     PH.replace('aria-label="Back to reference 1"','aria-label="Back to wrong"'),
                     PH + '<a href="#civic%2Dfn-fn1"></a>'):
            with self.assertRaises(ValueError):verify(P,html)

    def test_raw_attribute_uniqueness_and_nonhidden_pair(self):
        for html in (
            PH.replace('href="#civic-fn-fn1"', 'href="#wrong" href="#civic-fn-fn1"'),
            PH.replace('id="civic-fn-fn1"', 'ID="wrong" id="civic-fn-fn1"'),
            PH.replace('role="doc-footnote"', 'role="doc-footnote" hidden'),
            PH.replace('aria-label="Back to reference 1"', 'aria-label="Back to reference 1" style="display:none"'),
            PH.replace('<p>Before ', '<p aria-hidden="true">Before '),
            PH.replace('<p>Before ', '<p style="display:none">Before '),
            PH.replace('<p id="civic-fn-fn1"', '<p inert id="civic-fn-fn1"'),
            PH.replace(DEFINITION, '<div hidden>'+DEFINITION+'</div>'),
            PH.replace(' See note below.</p>', ' <span hidden>See note below.</span></p>'),
            PH.replace('role="doc-noteref"', 'role="doc-noteref" title="extra"'),
        ):
            with self.subTest(html=html):
                with self.assertRaises(ValueError):verify(P,html)
        # No blanket restriction on unrelated original content attributes.
        self.assertEqual(verify(P,PH.replace('<h1>','<h1 class="ordinary-heading">')).id,"fn1")

    def test_full_document_reserves_pair_ids_and_links_globally(self):
        doc=ET.fromstring(P)
        def verify_page(before="",after=""):
            html="<html><body>"+before+'<article id="current-statute-body">'+PH+"</article>"+after+"</body></html>"
            return verify_single_pair_html(doc,doc[0],html,False)
        self.assertEqual(verify_page('<aside id="unrelated">Unrelated</aside>').id,"fn1")
        for before,after in (
            ('<aside id="civic-fn-fn1">Earlier duplicate target</aside>',""),
            ("",'<aside id="civic-fnref-fn1">Later duplicate target</aside>'),
            ("",'<a href="#civic%2Dfn-fn1">Extra reserved link</a>'),
            ('<span role="doc-noteref">Extra endpoint</span>',""),
        ):
            with self.subTest(before=before,after=after):
                with self.assertRaises(ValueError):verify_page(before,after)

    def test_native_identity_and_shape(self):
        for xml in (P.replace('id="owner"','id="owner" xmlns:q="urn:q" q:id="FN1"'),
                    P.replace('2000-01-01','2000-02-31'),P.replace('/us/stat/1/2','/us/stat/01/2'),
                    P.replace('class="footnoteRef"','class="other"'),P.replace('type="footnote"','type="other"'),
                    P.replace('style="-uslm-lc:I11"','style="other"')):
            with self.assertRaises(ValueError):verify(xml,PH)
        doc=ET.fromstring(P)
        self.assertEqual(derive_single_pair(doc,doc[0]).marker,"1")

    def test_bounded_alias_index_matches_global_counts(self):
        doc=ET.fromstring(P);section=doc[0]
        counts=pair_alias_counts(doc,[section])
        self.assertEqual(derive_single_pair(doc,section,counts).id,"fn1")
        doc=ET.fromstring(P.replace("</uscDoc>",'<opaque xmlns:q="urn:q" q:ID=" FN1 "/></uscDoc>'))
        section=doc[0];counts=pair_alias_counts(doc,[section])
        self.assertEqual(counts[("id","fn1")],2)
        with self.assertRaises(ValueError):derive_single_pair(doc,section,counts)

    def test_optional_inventory_keeps_hidden_duplicate_unresolved(self):
        xml=P.replace('><section identifier=', '><meta><docPublicationName>Online@119-142</docPublicationName></meta><main><title identifier="/us/usc/t13"><num>13</num><chapter identifier="/us/usc/t13/ch1"><num>1</num><section identifier=',1)
        xml=xml.replace('</section></uscDoc>','<notes><note><section identifier="/us/usc/t13/s1"/></note></notes></section></chapter></title></main></uscDoc>')
        raw=xml.encode()
        with patch("uslm_fidelity.read_bounded",return_value=raw):
            source=prepare_source(Path("invented.xml"),hashlib.sha256(raw).hexdigest())
        result=source_inventory(source,"13","PL 119-142")
        self.assertEqual(len(result["records"]),1)
        self.assertEqual(result["records"][0]["identityState"],"canonical_single")
        with self.assertRaises(ValueError):source.section("/us/usc/t13/s1")
        inventory_footnotes(source,result)
        self.assertNotIn("footnote",result["records"][0])


if __name__=="__main__":unittest.main()
