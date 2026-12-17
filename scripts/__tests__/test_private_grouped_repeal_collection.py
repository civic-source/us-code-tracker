"""Development synthetic transport injection; the real production CLI pins are never relaxed."""
from contextlib import redirect_stdout
import errno
import hashlib
import io
import json
from pathlib import Path
import runpy
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

SCRIPTS=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(SCRIPTS))
import private_grouped_repeal_stage as stage
ISSUER=SCRIPTS/'issue-private-grouped-repeal-collection.py'
OLD=SCRIPTS/'issue-private-grouped-repeal.py'
NS='http://xml.house.gov/schemas/uslm/1.0'
def sha(raw):return hashlib.sha256(raw).hexdigest()
def encode(obj):return json.dumps(obj,ensure_ascii=False,separators=(',',':')).encode()
def uid(n):return 'id%08x-0000-0000-0000-000000000000'%n
def txt(s):return {'kind':'text','text':s}
def loc(link,words):return {'kind':'inert-locator','locator':link,'text':words}
def date(iso,words):return {'kind':'date','date':iso,'text':words}
def fixture(title,n):
 # Input XML and separately authored expected native atom layout.
 root=f'/us/usc/t{title}'; ch=root+'/ch1'; xml=[]; records=[]; models=[]
 for i in range(n):
  x=2*i+1; origin=title*100+i*3+3
  label=f'{x} to {x+1}';name=f'{root}/s{x}...{x+1}';owner,wrap,note=(uid(origin+k) for k in range(3))
  prose=(' generic filler '*118)+'.' if title==20 else '.'
  if title==20:
   note_xml='<ref href="/us/pl/89/10">Origin</ref>, as added <ref href="/us/pl/103/382">Amendment</ref>, <date date="1994-10-20">Printed date</date>, <ref href="/us/stat/108/3820">Printed statute</ref>'+prose
   atoms=[loc('/us/pl/89/10','Origin'),txt(', as added '),loc('/us/pl/103/382','Amendment'),txt(', '),
          date('1994-10-20','Printed date'),txt(', '),loc('/us/stat/108/3820','Printed statute'),txt(prose)]
   note_shape='origin-ref-as-added-amendment-ref-date-stat-ref'
  else:
   note_xml='<ref href="/us/pl/89/673">Origin</ref>, <date date="1966-10-15">Printed date</date>, <ref href="/us/stat/80/952">Printed statute</ref>, printed text. See <ref href="/us/usc/t5/s7342/b">Title 5 label</ref>.'
   atoms=[loc('/us/pl/89/673','Origin'),txt(', '),date('1966-10-15','Printed date'),txt(', '),loc('/us/stat/80/952','Printed statute'),
          txt(', printed text. See '),loc('/us/usc/t5/s7342/b','Title 5 label'),txt('.')]
   note_shape='public-law-ref-date-stat-ref-see-usc-ref'
  heading='<heading> Repealed. <ref href="/us/pl/90/83">PL heading</ref>, <date date="1967-09-11">Heading date</date>, <ref href="/us/stat/81/224">Stat heading</ref></heading>'
  xml.append(f'<section identifier="{name}" id="{owner}" status="repealed"><num value="{label}">{label}</num>{heading}<notes id="{wrap}" type="uscNote"><note id="{note}" topic="removalDescription"><p>{note_xml}</p></note></notes></section>')
  records.append(dict(publisherId=owner,identifier=name,chapterIdentifier=ch,label=label,sourceStatus='repealed',
                      disposition='range',path=None,members=[str(x),str(x+1)]))
  model=dict(owner=owner,identifier=name,status='repealed',disposition='range',members=[str(x),str(x+1)],
     ancestry=[['title',root,uid(title*100)],['chapter',ch,uid(title*100+1)]],
     number=[txt(label)],heading=[txt(' Repealed. '),loc('/us/pl/90/83','PL heading'),txt(', '),
       date('1967-09-11','Heading date'),txt(', '),loc('/us/stat/81/224','Stat heading')],
     wrapper=wrap,notes=[dict(id=note,topic='removalDescription',runs=atoms)],searchEligible=False)
  models.append(dict(owner=owner,identifier=name,chapter=ch,ownerC14N=sha(owner.encode()),modelSha256=sha(encode(model)),
    bytes=len(encode(model)),headingShape='ref-date-ref',noteShapes=[note_shape],model=model))
 raw=(f'<uscDoc xmlns="{NS}" identifier="{root}"><main><title identifier="{root}" id="{uid(title*100)}"><chapter identifier="{ch}" id="{uid(title*100+1)}">'
      +''.join(xml)+'</chapter></title></main>\n</uscDoc>').encode()
 inv=encode(dict(schema='usct.publisher-owner-inventory/v1',title=str(title),release='PL 119-154',sourceSha256=sha(raw),records=records))
 return raw,inv,models

class TestCollection(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
  self.d=Path(self.tmp.name)
  self.a,self.ai,self.a_rows=fixture(20,18);self.b,self.bi,self.b_rows=fixture(22,1)
  self.assertEqual((sha(self.a),sha(self.ai),sha(self.b),sha(self.bi)),(
   '0eda68b74074ea95e2ce33bd07d52abfb94fbd384874931a9918ac44c5f38e72',
   '2fae6d25d3ae391b81dba39da33191a8c82d896ec35068770cbe9a146836431e',
   '7455a665f7f2921dab551ecb9144daf0b63bb582831d1e2b4afe2be12f1b3a2f',
   '04a5b4faf7096d2dab1baa8ad2566afae9173c237bd18344c11d3a555f04deee'))
  (self.d/'title-20.json').write_bytes(self.ai);(self.d/'title-22.json').write_bytes(self.bi)
  self.zip=self.make_zip('source.zip',self.a)
  self.m=runpy.run_path(str(ISSUER));self.g=self.m['main'].__globals__
  self.parts=self.g['_common']
  self.pin=self.make_projection(self.zip)
  # No parameter changes in shipping CLI. Inject exact synthetic scope pins into the
  # loaded function/module globals only after binding the literal code under test.
  self.g['PROFILE_PIN']=self.pin
  self.set_transport(self.zip)
  self.scope=patch.object(stage,'PROFILE_PIN',self.pin);self.scope.start();self.addCleanup(self.scope.stop)
 def make_zip(self,name,a):
  p=self.d/name
  with zipfile.ZipFile(p,'w',compression=zipfile.ZIP_DEFLATED) as z:
   for n,b in [('usc20.xml',a),('usc22.xml',self.b)]:
    i=zipfile.ZipInfo(n,date_time=(1980,1,1,0,0,0));i.compress_type=zipfile.ZIP_DEFLATED;z.writestr(i,b)
  return p
 def make_projection(self,z):
  # Synthetic recipe only. Transport fixture is repinned by test; XML/model source expectations are independent.
  proj=encode(dict(schema='usct.grouped-title20-reviewed-projection/v1',edition='PL 119-154',title=20,
   archive=dict(bytes=z.stat().st_size,sha256=sha(z.read_bytes())),member=dict(name='usc20.xml',bytes=len(self.a),sha256=sha(self.a)),
   inventory=dict(name='title-20.json',count=18,sha256=sha(self.ai)),independentReviewReportSha256='d'*64,
   owners=[{k:v for k,v in a.items() if k!='model'} for a in self.a_rows]))
  (self.d/'projection.json').write_bytes(proj)
  return sha(proj)
 def set_transport(self,z):
  self.parts['ZIP_BYTES']=z.stat().st_size; self.parts['ZIP_SHA']=sha(z.read_bytes())
 def run_cli(self,root,z=None,pin=None):
  self.g['main'](['--proof-only','--projection-sha256',pin or self.pin,str(z or self.zip),str(self.d),
                   str(self.d/'projection.json'),str(root)])
 def fresh(self,name):
  p=self.d/name;p.mkdir(mode=0o700);return p
 def test_actual_entry_commits_part_bundle_and_no_stdout(self):
  d=self.fresh('output');out=io.StringIO()
  with redirect_stdout(out):self.run_cli(d)
  self.assertEqual(out.getvalue(),'')
  self.assertEqual([p.name for p in d.iterdir()],['committed'])
  manifest=json.loads((d/'committed/manifest.json').read_bytes())
  self.assertEqual(len(manifest['receipts']),2)
  self.assertEqual(manifest['selectedOwnerOrder'],[w['owner'] for w in self.a_rows])
  actual=[]
  for row in manifest['receipts']:
   b=(d/'committed'/row['name']).read_bytes()
   self.assertEqual((len(b),sha(b)),(row['bytes'],row['sha256']))
   self.assertLessEqual(len(b),32768)
   actual.extend(x['model'] for x in json.loads(b)['rows'])
  self.assertEqual(actual,[w['model'] for w in self.a_rows])
 def test_wrong_pin_and_valid_late_eof_no_commit(self):
  empty=self.fresh('no-output');out=io.StringIO()
  with redirect_stdout(out):
   with self.assertRaisesRegex(ValueError,'expected independent private scope pin'):self.run_cli(empty,pin='0'*64)
  self.assertEqual(list(empty.iterdir()),[])
  bad=self.a.replace(b'\n</uscDoc>',b' </uscDoc>')
  self.assertEqual(len(self.a),len(bad))
  changed=self.make_zip('changed.zip',bad)
  self.pin=self.make_projection(changed);self.g['PROFILE_PIN']=self.pin
  stage.PROFILE_PIN=self.pin
  self.set_transport(changed)
  scope=self.parts['collect_reviewed'].__globals__;seen=[]
  original=scope['group']
  def tracked(*args):
   x=original(*args);seen.append(x[0]['owner']);return x
  with patch.dict(scope,group=tracked), redirect_stdout(out):
   with self.assertRaisesRegex(ValueError,'exact original full member SHA after single source stream'):
    self.run_cli(empty,z=changed)
  self.assertEqual(seen,[w['owner'] for w in self.a_rows])
  self.assertEqual(list(empty.iterdir()),[])
  self.assertEqual(out.getvalue(),'')
 def test_stage_actual_open_fault_does_not_poison_retry(self):
  d=self.fresh('emfile');out=io.StringIO();seen=[]
  original=stage.os.open
  def fail_open(path,flags,*args,**kwargs):
   if type(path) is str and path.startswith('.grouped-staged-') and flags & stage.os.O_DIRECTORY:
    seen.append(path);raise OSError(errno.EMFILE,'injected local stage open')
   return original(path,flags,*args,**kwargs)
  with patch.object(stage.os,'open',side_effect=fail_open), redirect_stdout(out):
   with self.assertRaises(OSError) as raised:self.run_cli(d)
   self.assertEqual(raised.exception.errno,errno.EMFILE)
  self.assertEqual((len(seen),list(d.iterdir()),out.getvalue()),(1,[],''))
  self.run_cli(d)
  self.assertTrue((d/'committed/manifest.json').is_file())
 def test_existing_two_owner_entry_exact_receipt(self):
  rows=[]
  for t,raw,inv,w in [(20,self.a,self.ai,self.a_rows[0]),(22,self.b,self.bi,self.b_rows[0])]:
   rows.append(dict(title=t,member=f'usc{t}.xml',memberBytes=len(raw),memberSha256=sha(raw),
     publisherInventorySha256=sha(inv),ownerC14N=w['ownerC14N'],modelSha256=w['modelSha256'],
     headingShape=w['headingShape'],noteShapes=w['noteShapes'],model=w['model']))
  prior=encode(dict(schema='usct.grouped-removal-dry/v1',edition='PL 119-154',candidateOnly=True,
       releaseEligible=False,searchEligible=False,independentExpectedReportSha256='d'*64,owners=rows))
  # Fixed two-role template bytes derive from separate fixture expected bodies.
  self.assertEqual(sha(prior),'8977f58a742ddc48d9bf9d3c2b430a6674192c22c807a9cb8dca67997eb3cd9b')
  old=runpy.run_path(str(OLD))
  with zipfile.ZipFile(self.zip) as z:res=old['verify'](z,self.d,prior)
  self.assertEqual(res,prior)

if __name__=='__main__':unittest.main()
