"""Invented-only grouped explicit status profile; never a source or route grant."""
import hashlib
import unittest
import sys
from pathlib import Path
from xml.etree import ElementTree as ET
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from private_grouped_repeal import NS,J,group,grouped_status_notice,grouped_status_notice_candidates

def uid(n):return f'id{n:08x}-0000-0000-0000-000000000000'
def txt(text):return {'kind':'text','text':text}
def ref(locator,text):return {'kind':'inert-locator','locator':locator,'text':text}
def digest(model):return hashlib.sha256(J(model)).hexdigest()
class Owned:
 def __init__(self,e,p):self.e=e;self.p=p
 def __iter__(self):return iter(self.e)
 def __getattr__(self,k):return getattr(self.e,k)
 def iterancestors(self):return reversed(self.p)

def fixture(status,n,kind):
 title='/us/usc/t24';chapter=title+'/ch1'
 members=['2','7'] if kind=='range' else ['8','10','13']
 ident=title+'/s'+'...'.join(members) if kind=='range' else ' '.join(title+'/s'+x for x in members)
 label=' to '.join(members) if kind=='range' else ', '.join(members)
 owner,wrapper,note=(uid(n+k) for k in range(3))
 xml=f'<uscDoc xmlns="{NS}"><main><title id="{uid(1)}" identifier="{title}"><chapter id="{uid(2)}" identifier="{chapter}"><section id="{owner}" identifier="{ident}" status="{status}"><num value="{label}">{label}</num><heading>Invented {status}. <ref href="/us/pl/99/1">Law</ref>, <ref href="/us/stat/1/2">Stat</ref>.</heading><notes id="{wrapper}" type="uscNote"><note id="{note}" topic="removalDescription"><p>Invented removal <ref href="/us/pl/99/1">Law</ref>, <ref href="/us/stat/1/2">Stat</ref>.</p></note></notes></section></chapter></title></main></uscDoc>'
 root=ET.fromstring(xml);p=[root,root[0],root[0][0],root[0][0][0]]
 row=dict(publisherId=owner,identifier=ident,label=label,chapterIdentifier=chapter,
          sourceStatus=status,disposition=kind,path=None,members=members)
 expected=dict(owner=owner,identifier=ident,status=status,disposition=kind,members=members,
  ancestry=[['title',title,uid(1)],['chapter',chapter,uid(2)]],number=[txt(label)],
  heading=[txt(f'Invented {status}. '),ref('/us/pl/99/1','Law'),txt(', '),ref('/us/stat/1/2','Stat'),txt('.')],
  wrapper=wrapper,notes=[dict(id=note,topic='removalDescription',
   runs=[txt('Invented removal '),ref('/us/pl/99/1','Law'),txt(', '),ref('/us/stat/1/2','Stat'),txt('.')])],
  searchEligible=False)
 return Owned(p[-1][0],p),row,expected

class GroupedStatusTest(unittest.TestCase):
 def test_range_and_list_exact_private_model_and_old_repealed(self):
  a=fixture('repealed',10,'range');b=fixture('omitted',20,'list')
  rows=grouped_status_notice_candidates([(e,r,digest(m)) for e,r,m in (a,b)],'24',[a[1]['publisherId'],b[1]['publisherId']])
  self.assertEqual([x['model'] for x in rows],[a[2],b[2]])
  self.assertEqual(rows[0]['model']['members'],['2','7'])
  self.assertEqual(rows[1]['model']['members'],['8','10','13'])
  self.assertEqual([x['fragment'] for x in rows],['notice-'+a[1]['publisherId'],'notice-'+b[1]['publisherId']])
  self.assertTrue(all(x['candidateOnly'] is True and x['path'] is None and
    all(x[k] is False for k in ('roleAuthority','routeAuthority','searchEligible','releaseEligible')) for x in rows))
  self.assertEqual(group(a[0],a[1],'24')[0],a[2])
  with self.assertRaises(ValueError):group(b[0],b[1],'24')
 def test_missing_identity_status_expanded_range_and_locator_hold(self):
  for attr in ('id','status'):
   e,r,m=fixture('repealed',10,'range');del e.e.attrib[attr]
   with self.assertRaises(ValueError):grouped_status_notice(e,r,'24',digest(m))
  e,r,m=fixture('repealed',10,'range');r['members']=['2','3','4','5','6','7']
  with self.assertRaises(ValueError):grouped_status_notice(e,r,'24',digest(m))
  e,r,m=fixture('omitted',20,'list');e.e[1][0].set('href','/us/pl/99/2')
  with self.assertRaisesRegex(ValueError,'model differs'):grouped_status_notice(e,r,'24',digest(m))
  e,r,m=fixture('omitted',20,'list');e.e.set('status','active');r['sourceStatus']='active'
  with self.assertRaises(ValueError):grouped_status_notice(e,r,'24',digest(m))
 def test_coherent_ancestor_alias_hold(self):
  e,r,m=fixture('omitted',20,'list');e.e[2][0].set('id',uid(1));m['notes'][0]['id']=uid(1)
  with self.assertRaisesRegex(ValueError,'ancestor identity collision'):grouped_status_notice(e,r,'24',digest(m))
  e,r,m=fixture('omitted',20,'list');e.e[2].set('id',uid(2));m['wrapper']=uid(2)
  with self.assertRaisesRegex(ValueError,'ancestor identity collision'):grouped_status_notice(e,r,'24',digest(m))
  e,r,m=fixture('omitted',20,'list');e.p[-1].set('id',uid(1));m['ancestry'][-1][2]=uid(1)
  with self.assertRaisesRegex(ValueError,'ancestor identity collision'):grouped_status_notice(e,r,'24',digest(m))
 def test_duplicate_owner_locator_and_wrong_order_hold(self):
  a=fixture('repealed',10,'range');b=fixture('repealed',20,'range');c=fixture('omitted',30,'list')
  ea=(a[0],a[1],digest(a[2]));eb=(b[0],b[1],digest(b[2]));ec=(c[0],c[1],digest(c[2]))
  with self.assertRaises(ValueError):grouped_status_notice_candidates([ea,ea],'24',[a[1]['publisherId']]*2)
  with self.assertRaisesRegex(ValueError,'duplicate grouped identity'):grouped_status_notice_candidates([ea,eb],'24',[a[1]['publisherId'],b[1]['publisherId']])
  with self.assertRaises(ValueError):grouped_status_notice_candidates([ea,ec],'24',[c[1]['publisherId'],a[1]['publisherId']])
  c[0].p[-1].set('id',a[2]['notes'][0]['id']);c[2]['ancestry'][-1][2]=a[2]['notes'][0]['id']
  with self.assertRaisesRegex(ValueError,'duplicate grouped identity'):grouped_status_notice_candidates(
   [ea,(c[0],c[1],digest(c[2]))],'24',[a[1]['publisherId'],c[1]['publisherId']])

if __name__=='__main__':unittest.main()
