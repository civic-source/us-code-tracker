import hashlib,json,re,sys
from pathlib import Path
H=lambda b:hashlib.sha256(b).hexdigest()
import runpy
root=Path(__file__).resolve().parents[2]
g=runpy.run_path(str(root/'scripts/render-private-reader-capsule.py'))
mx=runpy.run_path(str(root/'scripts/private_single_owner_prepare.py'))
W=g['wire']; need=g['need']
from html.parser import HTMLParser
class OperativeTape(HTMLParser):
 def __init__(self, raw):
  super().__init__(convert_charrefs=True)
  self.reader=False; self.level=0; self.stack=[]; self.groups=[]; self.group=None; self.nav=0; self.hrefs=[]
  self.feed(raw.decode()); self.close()
  need(not self.reader and self.group is None,'unclosed operative tape')
 def handle_starttag(self, tag, attrs):
  fields=dict(attrs)
  need(len(fields)==len(attrs),'duplicate physical HTML attributes')
  if tag=='nav': self.nav+=1
  if tag=='a' and self.nav: self.hrefs.append(fields.get('href'))
  if fields.get('id')=='current-statute-body':
   need(tag=='div' and not self.reader,'wrong reader root');self.reader=True;self.level=1;return
  if not self.reader: return
  if self.level==1 and tag in ('h1','p'):
   self.group=[];self.groups.append(self.group);self.stack=[]
  self.level+=1
  if self.group is not None:
   self.stack.append(tag);self.group.append(('s',tag,sorted(fields.items())))
 def handle_endtag(self, tag):
  if tag=='nav': self.nav-=1
  if not self.reader: return
  if self.group is not None:
   need(self.stack and self.stack.pop()==tag,'wrong operative close')
   self.group.append(('e',tag))
   if not self.stack:self.group=None
  self.level-=1
  if self.level==0:self.reader=False
 def handle_data(self, s):
  if self.group is not None:
   if self.group and self.group[-1][0]=='t':
    self.group[-1]=('t',self.group[-1][1]+s)
   else:
    self.group.append(('t',s))
def expect_atoms(node):
 if 'text' in node: return [('t',node['text'])]
 tag=node['tag']
 return [('s',tag,sorted(node['attrs'].items()))]+[e for x in node['children'] for e in expect_atoms(x)]+[('e',tag)]

source=Path(__file__).with_name('fixtures')/'genuine-olrc'/'title9-chapter2-current-source.json'
raw=source.read_bytes()
assert len(raw)==27047 and H(raw)=='9e626fd1b95c36bbd1f273ed0214fe09b387fab02f6aaa93b945dde555aee825'
d=json.loads(raw)
assert d['sourceMemberSha256']=='3745b8ab3e76a6e7626c9000abd8c2471954fb62f75da80b06eaa231640e6b58'
rows=d['roster']; owners=d['owners']; auxiliary=d['chapter']; notes=auxiliary['notes']
T=lambda x:dict(text=x)
def N(t,a,*kids): return dict(tag=t,attrs=a,children=list(kids))
def atom(a):
 k=a['kind']; term=T(a['text'])
 if k=='text':return term
 if k=='date':return N('time',{'datetime':a['date']},term)
 assert k=='inert-locator'
 return N('span',{'data-source-locator':a['locator']},term)
edition='pl-119-162not155'
member=d['sourceMemberSha256']
route='browse/title-9/chapter-2/'
nav=dict(edition=edition,memberSha256=member,titleLabel='Title 9',chapterLabel='Chapter 2',routes={route:{'role':'browse-chapter','links':[r['route'] for r in rows]}})
scope=dict(schema=g['MIXED_AUTHORITY'],edition=edition,memberSha256=member,titleId=auxiliary['titleId'],chapterId=auxiliary['chapterId'],chapterIdentifier=auxiliary['chapterIdentifier'],
 heading=auxiliary['heading'],chapterNotes=dict(role='chapter-amendments',id=notes['id'],notesIds=[x['id'] for x in notes['notes']],contentSha256=H(W(notes))),owners=[])
records={};selected={}; browse_routes={}
for num,row,src,check in zip(range(201,209),rows,owners,d['checks'],strict=True):
 assert row['identifier']==f'/us/usc/t9/s{num}' and check['section']==num and src['model']['owner']==row['owner']
 # Keep the literal section-number NBSP in the H1; browse follows the separately admitted printed-label grammar.
 label=re.fullmatch(r'§\u202f'+str(num)+r'\. (.+)',src['label']).group(1)
 addr=row['route']; chosen={k:row[k] for k in ('owner','identifier')};chosen.update(role='statute',memberSha256=member,label=label)
 selected[addr]={**chosen,'externalHrefs':[]}
 note=(mx['mixed_notes_lane'] if num==208 else g['source_notes_lane'])(src['model'])
 assert H(json.dumps(note,ensure_ascii=False,separators=(',',':')).encode())==check['projectionSha256']
 if num==201: assert [a['kind'] for a in src['operative']]==['text','date','text']
 if 202<=num<=204: assert [a['kind'] for a in src['operative']]==['text','inert-locator','text']
 if num==208: assert len(src['credit']['atoms'])==13 and len(src['model']['notes'])==5
 credit=N('div',{'data-editorial-lane':'credit','data-pagefind-ignore':'all'},N('section',{'aria-label':'Source Credit'},N('p',{},*(atom(a) for a in src['credit']['atoms']))))
 body=[N('h1',{'id':'heading'},T(src['label'])),N('p',{},*(atom(a) for a in src['operative'])),credit,note]
 mapped={**row,'label':label,'browseLabel':f'§ {num}. {label}','bodySha256':H(W(body))}
 scope['owners'].append(mapped)
 browse_routes[addr]=dict(role='statute',label=mapped['browseLabel'])
 records[addr]=dict(base=g['BASE'],edition=edition,route=addr,selected=chosen,content=body,approvedRoutes=selected,navigation=nav)
browse_routes[route]=dict(role='browse-chapter',label='Chapter 2',heading=scope['heading'],links=list(records),notes='chapter-amendments',notesId=notes['id'])
browse=dict(base=g['BASE'],edition=edition,route=route,approved=dict(edition=edition,memberSha256=member,routes=browse_routes),content=notes)
capsule=dict(contextSha256=H(W(scope)),bodies=records,browse=browse)
assert g['chapter_browse'](capsule,scope)==list(records)
from copy import deepcopy
x=deepcopy(capsule);x['bodies'][list(records)[0]]['content'][1]['children'][1]['attrs']['datetime']='2000-01-01'
try:g['chapter_browse'](x,scope)
except ValueError as err: assert str(err)=='chapter owner or independently pinned whole typed body differs'
else: raise AssertionError('operative date mutation admitted')
y=deepcopy(capsule);y['browse']['approved']['routes'][route]['links'].reverse()
try:g['chapter_browse'](y,scope)
except ValueError as err: assert str(err)=='wrong ordered browse roster or publisher chapter role'
else: raise AssertionError('browse route reversal admitted')

model_wire=g['source_notes_model_wire']
model_entries=[(row['route'],model_wire(o['model'])) for row,o in zip(rows,owners,strict=True)]
receipt=model_wire(dict(schema='usct.owned-complete-ordered-notes/v1',memberSha256=member,
 inventorySha256='232ee88c9f231db8696cbbd2e8d764eaa39b79fb2d1ba4006c0db77f1e23a5bb',title='9',edition='PL 119-162not155',
 owners=[dict(owner=o['model']['owner'],projectionSha256=H(z)) for o,(_,z) in zip(owners,model_entries,strict=True)]))
roster=[]
for row,o,(addr,raw) in zip(scope['owners'],owners,model_entries,strict=True):
 model=o['model'];mode='mixed' if addr.endswith('/section-208/') else 'ordinary'
 roster.append(dict(mode=mode,route=addr,owner=row['owner'],identifier=row['identifier'],wrapper=model['wrapper'],
                    sourceWrapperSlot=model['wrapperSlot'],sourceModelSha256=H(raw),bodySha256=row['bodySha256']))
raw_roster=W(dict(schema='usct.private-chapter-paired-notes-roster/v1',rows=roster))
mixed=roster[-1]; addr=mixed['route']; lane=records[addr]['content'][3]
decl=dict(profile=g['MIXED_PROFILE'],route=addr,owner=mixed['owner'],wrapper=mixed['wrapper'],position=3,
          sourceWrapperSlot=mixed['sourceWrapperSlot'],sourceNotesModelSha256=mixed['sourceModelSha256'],expectedNotesLaneSha256=H(W(lane)))
scope['mixedOwnedNotes']={**decl,'sourceNotesReceiptSha256':H(receipt)}
capsule.update(schema=g['MIXED_CHAPTER_SCHEMA'],partition='title9chapter2',releaseEligible=False,contextSha256=H(W(scope)),mixedOwnedNotes=decl)
cr=W(capsule); scope_hash=H(W(scope)); assert g['parse_capsule'](cr,H(cr),scope_hash,source_chapter=scope)==capsule
def admit(roster_bytes=raw_roster, receipt_bytes=receipt, entries=model_entries):
 return g['_paired_notes_installation'](capsule,scope,receipt_bytes,H(receipt),roster_bytes,H(roster_bytes),entries)
out=admit(); assert out['schema']=='usct.private-chapter-paired-notes-grants/v1' and list(out['grants'])==list(records)
assert all(v['position']==3 for v in out['grants'].values())
assert sum(v.get('profile')==g['MIXED_PROFILE'] for v in out['grants'].values())==1
failures=[]
for key,val in [('mode','mixed'),('owner','id00000000-0000-0000-0000-000000000001'),('sourceWrapperSlot',3)]:
 bad=deepcopy(roster);bad[0][key]=val
 try:admit(W(dict(schema='usct.private-chapter-paired-notes-roster/v1',rows=bad)))
 except ValueError as e:failures.append((key,str(e)))
 else:raise AssertionError('mutated paired roster admitted')
assert failures==[('mode','wrong independent paired Notes mode'),('owner','wrong ordered independent paired Notes roster row'),('sourceWrapperSlot','wrong independent paired Notes row')]
paths={r+'index.html':'statute' for r in records};paths[browse['route']+'index.html']='browse-chapter'
assert len(paths)==9

assert len(cr)==51876 and H(cr)=='fae904042a90c80149b05e223cd2ff2cee1a9be30b5d1c1443f74962fc9a1837'
assert scope_hash=='5ae1be9cea71a86d81ba13ea1a2cdd9a92b52daa09c04c5a7daf3fb799477919'
if sys.argv[1:]==['--inputs']:
 payloads=g['prepare_payloads'](cr,out)
 print(json.dumps({k:v.decode() for k,v in payloads.items()},ensure_ascii=False))
elif len(sys.argv)==3 and sys.argv[1]=='--readback':
 stage=Path(sys.argv[2])
 files=g['read_dist'](stage,capsule,paired_installation=out)
 assert set(files)==set(paths) and len(files)==9
 observed_nav={}
 for leaf,row in files.items():
  raw=(stage/'dist'/leaf).read_bytes()
  route=leaf.removesuffix('index.html')
  assert H(raw)==row['sha256'] and b'data-pagefind-body' not in raw
  tape=OperativeTape(raw)
  observed_nav[route]=tape.hrefs
  if route in records:
   g['check_chapter_output'](raw,route,capsule,paired_grant=out['grants'][route],check_credit=True,require_no_search_body=True)
   assert tape.groups==[expect_atoms(x) for x in records[route]['content'][:2]], 'wrong exact physical operative AST'
   if route.endswith('/section-201/'):
    iso=records[route]['content'][1]['children'][1]['attrs']['datetime']
    field=('datetime="'+iso+'"').encode()
    assert field in raw and iso!='2000-01-01'
    changed=raw.replace(field,b'datetime="2000-01-01"',1)
    # Same visible HTML, only the independent native date changes.
    assert OperativeTape(changed).groups!=tape.groups, 'same-visible wrong operative datetime admitted'
    assert b'2000-01-01' in changed and len(changed)==len(raw)
 expect_nav={browse['route']:[g['BASE']+x for x in records],**{r:[g['BASE']+browse['route']] for r in records}}
 assert sum(map(len,observed_nav.values()))==16 and observed_nav==expect_nav
 print('nine private Astro output pages; exact V1 Notes and Credit; no search or release')
else:
 raise ValueError('unknown private fixture mode')
