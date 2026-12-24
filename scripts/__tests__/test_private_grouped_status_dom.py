"""Invented source/model and separate literal HTML witness; no genuine input."""
import hashlib,json,sys,unittest
from pathlib import Path
from xml.etree import ElementTree as ET
SCRIPTS=Path(__file__).resolve().parents[1]
sys.path[:0]=[str(SCRIPTS),str(SCRIPTS/'python')]
from test_private_grouped_status_notice import fixture,uid,txt
from private_grouped_repeal import NS,grouped_status_notice_candidates
from private_grouped_status_content import grouped_status_content
from grouped_status_dom_witness import verify_grouped_status_dom

def inputs():
 a=fixture('repealed',10,'range');b=fixture('omitted',20,'list')
 heading=b[0].e[1]; d=ET.Element('{'+NS+'}date',{'date':'2024-02-29'});d.text='Printed date';d.tail=', '
 heading.insert(1,d)
 b[2]['heading'][3:3]=[{'kind':'date','date':'2024-02-29','text':'Printed date'},txt(', ')]
 expected=[{'model':m,'label':r['label'],'chapterIdentifier':r['chapterIdentifier']} for _,r,m in (a,b)]
 raw=json.dumps(expected,ensure_ascii=False,separators=(',',':')).encode()
 pins=[hashlib.sha256(json.dumps(m,ensure_ascii=False,separators=(',',':')).encode()).hexdigest() for _,_,m in (a,b)]
 return (a,b),raw,pins

def bundle():
 (a,b),raw,pins=inputs()
 rows=grouped_status_notice_candidates([(e,r,pin) for (e,r,_),pin in zip((a,b),pins,strict=True)],
  '24',[a[1]['publisherId'],b[1]['publisherId']])
 return raw,grouped_status_content(rows,raw,hashlib.sha256(raw).hexdigest())

def expected_html():
 # Literal source display and geometry, separately written, not a renderer or ContentNodes output.
 head='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><title>Private grouped status witness</title></head><body><main id="private-grouped-status-root" data-pagefind-ignore="all"><h1>Private grouped status witness</h1>'
 def part(n,status,ident,label,has_date):
  dates='<time datetime="2024-02-29">Printed date</time>, ' if has_date else ''
  return (f'<section id="notice-{uid(n)}" data-publisher-id="{uid(n)}" data-source-identifier="{ident}" data-status="{status}">'
   f'<h2 id="notice-heading-{uid(n)}"><span data-source-num="{label}">{label}</span><span data-source-heading="true">Invented {status}. '
   '<span data-source-locator="/us/pl/99/1">Law</span>, '+dates+'<span data-source-locator="/us/stat/1/2">Stat</span>.</span></h2>'
   f'<div id="{uid(n+1)}" data-editorial-notes="true"><div id="{uid(n+2)}" data-editorial-note="true" data-source-role="removalDescription">'
   '<p>Invented removal <span data-source-locator="/us/pl/99/1">Law</span>, <span data-source-locator="/us/stat/1/2">Stat</span>.</p></div></div></section>')
 return (head+part(10,'repealed','/us/usc/t24/s2...7','2 to 7',False)+
  part(20,'omitted','/us/usc/t24/s8 /us/usc/t24/s10 /us/usc/t24/s13','8, 10, 13',True)+'</main></body></html>').encode()

class GroupedDOMTest(unittest.TestCase):
 def test_independently_literal_exact_document_and_mutations(self):
  raw,content=bundle();pin=hashlib.sha256(raw).hexdigest();html=expected_html()
  self.assertEqual(verify_grouped_status_dom(raw,pin,html)['ownerCount'],2)
  self.assertEqual([x['tag'] for x in content],['h1','section','section'])
  first=html.index(b'<section ');second=html.index(b'<section ',first+1);end=html.index(b'</main>');swapped=html[:first]+html[second:end]+html[first:second]+html[end:]
  for altered in (
   swapped,html[:first]+html[second:],
   html.replace(b'2024-02-29',b'2024-02-28'),
   html.replace(b'/us/pl/99/1',b'/us/pl/99/2',1),
   html.replace(b'data-source-role="removalDescription"',b'data-source-role="other"',1),
   html.replace(b'data-status="omitted"',b'data-status="repealed"'),
   html.replace(b'<span data-source-locator=',b'<a href=',1).replace(b'Law</span>',b'Law</a>',1),
   html.replace(b'noindex,nofollow',b'index,follow'),
   html.replace(b'data-pagefind-ignore="all"',b''),
   html.replace(b'Invented removal ',b'',1),
  ):
   self.assertNotEqual(altered,html)
   with self.assertRaises(ValueError):verify_grouped_status_dom(raw,pin,altered)

 def test_coherent_repin_range_expansion_list_and_ancestor_alias_hold(self):
  raw,_=bundle();html=expected_html()
  for mutate in (
   lambda rows:rows[0]['model'].update(members=['2','3','4','5','6','7']),
   lambda rows:rows[1]['model'].update(members=['8','13','10']),
   lambda rows:rows[1].update(label='10, 8, 13'),
   lambda rows:rows[1].update(chapterIdentifier='/us/usc/t24/ch2'),
   lambda rows:rows[1]['model']['notes'][0].update(id=uid(1)),
   lambda rows:rows[1]['model']['ancestry'][1].__setitem__(2,uid(1)),
  ):
   expected=json.loads(raw);mutate(expected);repin=json.dumps(expected,ensure_ascii=False,separators=(',',':')).encode()
   with self.assertRaises(ValueError):verify_grouped_status_dom(repin,hashlib.sha256(repin).hexdigest(),html)
 def test_exact_external_outer_label_and_chapter_join(self):
  (a,b),raw,pins=inputs()
  rows=grouped_status_notice_candidates([(e,r,pin) for (e,r,_),pin in zip((a,b),pins,strict=True)],
   '24',[a[1]['publisherId'],b[1]['publisherId']])
  for k,v in (('label','2 to 8'),('chapterIdentifier','/us/usc/t24/ch2')):
   copy=json.loads(json.dumps(rows));copy[0][k]=v
   with self.assertRaisesRegex(ValueError,'independent grouped model mismatch'):
    grouped_status_content(copy,raw,hashlib.sha256(raw).hexdigest())

if __name__=='__main__':unittest.main()
