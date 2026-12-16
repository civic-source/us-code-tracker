"""Rendered private mount validation, before native indexing. No deploy actions."""
from collections import Counter
from hashlib import sha256
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit,unquote
from posixpath import normpath
import html, json, os, re, stat, sys, xml.etree.ElementTree as ET
from stage import read_regular

# Invoked explicitly inside a staged private root. No writes or runtime index generation.
P='/private-reader/pl-119-154/'
WORLD='https://candidate.invalid'
# Exact Vite/Astro 7.4.13 island startup bytes, witnessed on all five private pages.
BOOTSTRAP = (
 'd41bc35562ebdd0082db4b878540e2dbb783155269935b8c40918858a524b362',
 'c4a060819d9cb03e4ba78b50afd8b338b51309973535fe2081e77fad41d0dbe6',
)
# Exact executable files already qualified in the prior independently captured mount
# roster (pre-index report c22254ed3458005881392b832daf3df5f4ff1eaea2d550e982a830093a7644ee).
MODULES = {
 '_astro/BackToTop.Dqc93q7L.js':'5d3c21f1b7a709e222124b2e5c3a901f921e1dfa43cd68df165bdfd25330caa4',
 '_astro/ThemeToggle.C3Evo7x4.js':'2669ede0e3c7145291a484d284fdb373e12a42bbc439e0422e4e16ee266c0884',
 '_astro/client.Csvr1LbL.js':'c01ab3a3a50dce2fdcba5f8b37f5a7555226a219e7428497b0ccb78cdbcaa0df',
 '_astro/client.svelte.3oZybGgX.js':'e80c6117ffbf6de87507cf1181cee3e94dc587cf9a6ea3f9405b56a6c69f33f3',
 '_astro/disclose-version.xihTtKlq.js':'0214edcff77242079f540507a53803aa22d857b6ad673e60e39748b6c7aa08c1',
}
ISLANDS = (
 ('ThemeToggle','_astro/ThemeToggle.C3Evo7x4.js'),
 ('BackToTop','_astro/BackToTop.Dqc93q7L.js'),
)
VOID = {'area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr'}

def require(ok,why):
 if not ok:raise ValueError(why)
def h(b):return sha256(b).hexdigest()
class Markup(HTMLParser):
 def __init__(self,text):
  self.tags=[]; self.elements=[]; self.stack=[]; self.raw=text
  self.line_offsets=[0]+[m.end() for m in re.finditer('\n',text)]
  super().__init__(convert_charrefs=True); self.feed(text); self.close()
  require(not self.stack,'unclosed private markup')
 def absolute_position(self):
  row,col=self.getpos(); return self.line_offsets[row-1]+col
 def start(self,t,a,singleton):
  vals=dict(a);require(len(vals)==len(a),'duplicate HTML attribute')
  require(':' not in t and not any(':' in key for key in vals),'unsupported foreign HTML tag or attribute')
  # The verified fixture emits no non-void singleton, even in SVG. Do not
  # guess browser namespace integration or silently ignore a slash in HTML.
  require(not singleton or t in VOID,'non-void self-close is unsupported')
  self.tags.append((t,vals))
  if t not in VOID:
   hidden=bool({'hidden','inert','aria-hidden','style'}&vals.keys()
    or {'hidden','invisible','sr-only'}&set((vals.get('class') or '').split()) or t in {'template','noscript'})
   item={'tag':t,'attrs':vals,'parents':tuple(self.stack),'inner_start':self.absolute_position()+len(self.get_starttag_text()),
         'hidden':hidden or any(p['hidden'] for p in self.stack)}
   self.stack.append(item); self.elements.append(item)
 def handle_starttag(self,t,a): self.start(t,a,False)
 def handle_startendtag(self,t,a): self.start(t,a,True)
 def handle_endtag(self,t):
  require(self.stack and self.stack[-1]['tag']==t,'unexpected HTML termination')
  self.stack.pop()['inner_end']=self.absolute_position()
 def inner(self, item): return self.raw[item['inner_start']:item['inner_end']]
 def one(self, predicate, why):
  out=[e for e in self.elements if predicate(e)]
  require(len(out)==1 and not out[0]['hidden'],why)
  return out[0]

def verify_page(route,row,data):
 text=data.decode('utf8')
 require(not re.search(r'publication-receipt|publication-history|/route-index/|accepted-release',text),'trusted metadata in candidate HTML')
 doc=Markup(text); dom=doc.tags
 meta=[a.get('content') for t,a in dom if t=='meta' and a.get('name')=='candidate-edition']
 robots=[a.get('content') for t,a in dom if t=='meta' and a.get('name')=='robots']
 header=doc.one(lambda n:n['tag']=='header','missing visible private candidate masthead')
 require(meta==['pl-119-154'] and robots==['noindex,nofollow'] and
   all(len([n for n in doc.elements if n['tag']=='p' and not n['hidden'] and n['parents']
       and n['parents'][-1] is header and doc.inner(n)==label])==1 for label in
       ('Private proposed edition PL119-154','Verification sample only. Not a published or accepted edition.')),
       'wrong private edition or missing masthead')
 title=doc.one(lambda n:n['tag']=='title','missing title')
 require(html.unescape(doc.inner(title))==row['title']+' | Private proposed PL119-154','wrong private rendered label')
 canonical=[a.get('href') for t,a in dom if t=='link' and a.get('rel')=='canonical']
 require(canonical==[WORLD+P+route.removesuffix('index.html')],'outside private canonical namespace')
 verify_islands(dom)
 main=doc.one(lambda n:n['tag']=='main' and n['attrs'].get('id')=='main-content','missing visible main')
 if row['kind']=='statute':
  body=doc.one(lambda n:n['attrs'].get('id')=='current-statute-body','wrong or hidden statute owner wrapper')
  a=body['attrs']; parents=body['parents']
  require(body['tag']=='div' and len(parents)>=2 and parents[-2] is main and parents[-1]['tag']=='article' and
   'data-pagefind-body' in parents[-1]['attrs'],'wrong statute body lane')
  exact={'data-publisher-id':row['id'],'data-publisher-identifier':row['owner'],
   'data-source-sha256':row['sourceSha'],'data-statute-edition':'PL 119-154','data-statute-status':'active',
   'data-statute-route':row['route'].removeprefix('statute/'),'data-candidate-route-state':row['state']}
  require(all(a.get(k)==value for k,value in exact.items()),'changed private statute metadata')
  require((a.get('data-publisher-chapter')==row['chapter'] if row['chapter'] is not None
      else 'data-publisher-chapter' not in a and 'chapter-0' not in text),'false chapter metadata')
  require(doc.inner(body)==row['html'],'source-owned statute fragment bytes differ')
 elif row['kind']=='appendix':
  article=doc.one(lambda n:n['tag']=='article' and 'data-appendix-edition' in n['attrs'],'wrong or hidden E owner')
  require(article['parents'] and article['parents'][-1] is main,'wrong E article lane')
  exact={'data-appendix-edition':'PL 119-154','data-appendix-route':row['route'].removeprefix('appendix/'),
   'data-publisher-id':row['id'],'data-publisher-identifier':row['owner'],'data-source-sha256':row['sourceSha'],
   'data-appendix-context-owner':row['contextOwner'],'data-appendix-owner':row['appendixOwner']}
  require(all(article['attrs'].get(k)==value for k,value in exact.items()) and
   'data-pagefind-body' in article['attrs'],'changed private E metadata')
  heading=doc.one(lambda n:n['tag']=='h1','wrong E heading')
  require(heading['parents'][-1] is article and html.unescape(doc.inner(heading))==row['title'],'wrong E rendered label')
  for attr,key in [('operative','html'),('credit','creditHtml'),('editorial','editorialHtml')]:
   lane=doc.one(lambda n:'data-appendix-'+attr in n['attrs'],'wrong or hidden E '+attr+' lane')
   require(lane['tag']=='section' and lane['parents'][-1] is article and
    ('data-pagefind-ignore' in lane['attrs'])==(attr!='operative') and doc.inner(lane)==row[key],
    'source-owned E '+attr+' lane changed')
 else:
  require(any(t=='a' and x.get('href')==P+'statute/title-26/section-9500/' for t,x in dom),
   'missing owner-backed browse/citation destination')
 return doc
def verify_islands(tags):
 observed=[{k:v for k,v in attrs.items() if k!='uid'} for tag,attrs in tags if tag=='astro-island']
 exact=[{
   'component-url':P+path,'component-export':'default','renderer-url':P+'_astro/client.svelte.3oZybGgX.js',
   'props':'{}','ssr':None,'client':'load','opts':json.dumps({'name':name,'value':True},separators=(',',':')),
   'await-children':None,
 } for name,path in ISLANDS]
 require(observed==exact,'unexpected executable island URL or attributes')

def verify_modules(files):
 found={name:h(raw) for name,raw in files.items() if name.endswith(('.js','.mjs','.cjs','.wasm'))}
 require(found==MODULES,'unreviewed executable module roster or bytes')

def bootstraps(dom):
 found=[]
 for element in dom.elements:
  if element['tag']=='script' and 'src' not in element['attrs']:
   require(not element['attrs'],'unexpected inline bootstrap attributes')
   digest=h(dom.inner(element).encode())
   require(digest in BOOTSTRAP,'unreviewed inline Astro script')
   found.append(digest)
 return tuple(found)

def asset_refs(files):
 all_referenced=set()
 def check_url(url,from_path,resource):
  require(isinstance(url,str) and url and not re.search(r"[\\\s<>]",url),'unsupported private dependency URL')
  if url.startswith('#'):
   require(not resource,'asset cannot be a fragment'); return
  u=urlsplit(url)
  if u.scheme or u.netloc:
   require(not resource and u.scheme=='https' and bool(u.netloc),'external or unsafe candidate resource URL')
   return
  raw=unquote(u.path)
  if raw.startswith('/'):
   require(raw.startswith(P),'local path outside private namespace')
   key=raw.removeprefix(P)
  else:
   key=normpath(str(Path(from_path).parent/raw))
   require(not key.startswith('../'),'asset traversal')
  if key.endswith('/'):key+='index.html'
  require(key in files,'missing private local dependency: '+key)
  if resource:all_referenced.add(key)
 for key in files:
  if key.endswith('.html'):
   dom=Markup(files[key].decode())
   bootstraps(dom)
   for element in dom.elements:
    if element['tag']=='style':
     require(not re.search(r'url\s*\(|@import\b|image-set\s*\(',dom.inner(element),re.I),'unsupported inline CSS resource')
   for tag,a in dom.tags:
    require(tag!='script' or 'src' not in a,'script src is unsupported in this mount')
    require(not re.search(r'url\s*\(|@import\b|image-set\s*\(',a.get('style') or '',re.I),'unsupported style attribute resource')
    require(not ({'srcset','imagesrcset','poster','srcdoc','action','formaction','ping','background'} & a.keys()) and
       not any(name.startswith('on') for name in a) and tag not in {'iframe','object','embed','base','source','video','audio'},
       'unsupported HTML resource grammar')
    if tag=='meta':require((a.get('http-equiv') or '').lower()!='refresh','unsupported meta refresh')
    if 'src' in a:check_url(a['src'],key,True)
    for attr in ('component-url','renderer-url'):
     if attr in a:
      require(tag=='astro-island','unsupported component resource grammar')
      check_url(a[attr],key,True)
    if 'href' in a:
     if tag=='link':
      require(a.get('rel') in {'canonical','icon','stylesheet','alternate'},'unsupported link relationship')
      if a.get('rel')!='canonical':check_url(a['href'],key,True)
     elif tag=='a':check_url(a['href'],key,False)
     else:raise ValueError('unsupported HTML href owner')
  elif key.endswith('.css'):
   require(not re.search(rb'@import\b|image-set\s*\(',files[key],re.I),'unsupported CSS resource grammar')
   for m in re.finditer(rb"url\(\s*([^)]+)\)",files[key],re.I):
    check_url(m[1].decode().strip().strip("'\""),key,True)
  elif key.endswith('.js'):
   # Only static relative literal ESM dependencies in the pinned Vite output.
   for match in re.finditer(rb"(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)['\"]([^'\"]+)['\"]",files[key]):
    val=match[1].decode()
    require(val.startswith(('./','../')) and val.endswith('.js'),'unsupported JS import')
    check_url(val,key,True)
   require(not re.search(rb"\bimport\s*\(\s*[^'\"\s]",files[key]),'unsupported dynamic JS import')
 return all_referenced
def check(files,paths,source,allow_native=False):
 require(not any('publication-receipt' in f or 'publication-history' in f or f.startswith(('route-index/','history/','diffs/')) for f in files),
  'trusted output in candidate artifact')
 extra={p for p in files if p not in (set(paths)|{'feed.xml','favicon.svg'}) and not p.startswith('_astro/')
    and not (allow_native and p.startswith('pagefind/'))}
 require(set(paths)<=files.keys() and not extra,'unexpected route roster')
 require(len([p for p in files if p.endswith('.html')])==5,'unexpected HTML count')
 require(files['favicon.svg']==read_regular(source/'public/favicon.svg'),'favicon differs from exact imported asset')
 for route,row in paths.items():
  dom=verify_page(route,row,files[route])
  require(bootstraps(dom)==BOOTSTRAP,'missing or duplicated locked Astro inline runtime')
 links=[e.text for e in ET.fromstring(files['feed.xml']).findall('./channel/item/link')]
 require(sorted(links)==sorted(WORLD+P+p['route']+'/' for p in paths.values() if p['kind']!='navigation'),
   'RSS candidate owner roster changed')
 reached=asset_refs(files)
 verify_modules({p:v for p,v in files.items() if not (allow_native and p.startswith('pagefind/'))})
 built={p for p in files if p.startswith('_astro/')}
 require(built and built<=reached,'unreferenced built candidate asset')
 return len(built)
def directory(root):
 require(not root.is_symlink() and root.is_dir(),'expected a real private artifact directory')
 found={}; pending=[root]; total=0
 while pending:
  current=pending.pop()
  with os.scandir(current) as entries:
   for entry in entries:
    mode=entry.stat(follow_symlinks=False).st_mode
    path=Path(entry.path)
    if stat.S_ISDIR(mode):pending.append(path)
    else:
     require(stat.S_ISREG(mode),'special file or symlink in private artifact')
     data=read_regular(path,1_000_000);total+=len(data)
     require(total<=2_000_000 and len(found)<128,'private artifact cap exceeded')
     found[path.relative_to(root).as_posix()]=data
 return found
if __name__=='__main__':
 D=Path(sys.argv[1]); source=Path(sys.argv[2])
 require(not source.is_symlink() and source.is_dir(),'expected a real private staged root')
 raw=read_regular(source/'frozen.json')
 require(h(raw)=='150de4606bcde2fd491c87033ecf2c3f36f1d08631774021889e3db8b3541d14','frozen owner manifest mismatch')
 frozen=json.loads(raw); paths={p['route']+'/index.html':p for p in frozen['pages']}
 files=directory(D); assets=check(files,paths,source)
 sample='statute/title-2/chapter-45/section-4575/index.html'
 appendix='appendix/pl-119-154/title-28a/supplemental-admiralty/rule-e/index.html'
 original_body=paths[sample]['html'].encode()
 e_credit=paths[appendix]['creditHtml'].encode()
 built=next(p for p in files if p.startswith('_astro/') and p.endswith('.woff2'))
 def edit(path,old,new): 
  require(old in files[path],'mutant witness missing')
  return {**files,path:files[path].replace(old,new,1)}
 mutants=[
  ('publication receipt',{**files,'publication-receipt.json':b'{}'},'trusted output'),
  ('official route index',{**files,'route-index/pl-119-154/title-2.json':b'{}'},'trusted output'),
  ('production history',{**files,'history/index.html':b'{}'},'trusted output'),
  ('accepted HTML claim',edit(sample,b'name="candidate-edition"',b'name="accepted-release"'),'trusted metadata'),
  ('incorrect edition',edit(sample,b'content="pl-119-154"',b'content="pl-119-142"'),'wrong private edition'),
  ('missing emitted font',{p:v for p,v in files.items() if p!=built},'missing private local dependency'),
  ('altered source fragment',edit(sample,b'$1,518,333',b'$1,518,334'),'source-owned statute fragment bytes differ'),
  ('body only in comment',edit(sample,original_body,b'<!--'+original_body+b'-->'),'source-owned statute fragment bytes differ'),
  ('hidden owned wrapper',edit(sample,b'<div id="current-statute-body"',b'<div hidden id="current-statute-body"'),'hidden statute owner wrapper'),
  ('same body wrong statute status',edit(sample,b'data-statute-status="active"',b'data-statute-status="repealed"'),'changed private statute metadata'),
  ('same body wrong E source',edit(appendix,paths[appendix]['sourceSha'].encode(),b'0'*64),'changed private E metadata'),
  ('E credit outside lane',edit(appendix,e_credit,b'<!--'+e_credit+b'-->'),'source-owned E credit lane changed'),
  ('unsupported srcset',edit(sample,b'</header>',b'<img srcset="missing.jpg 2x"></header>'),'unsupported HTML resource grammar'),
  ('unsupported poster',edit(sample,b'</header>',b'<video poster="missing.jpg"></video></header>'),'unsupported HTML resource grammar'),
  ('data script',edit(sample,b'</head>',b'<script src="data:text/javascript,alert(0)"></script></head>'),'script src'),
  ('new local script with tracked asset',edit(sample,b'</head>',b'<script src="/private-reader/pl-119-154/_astro/client.Csvr1LbL.js"></script></head>'),'script src'),
  ('HTML template singleton hides main',edit(sample,b'<main id="main-content"',b'<template/><main id="main-content"'),'non-void self-close'),
  ('SVG xlink URL',edit(sample,b'</header>',b'<svg><use xlink:href="/private-reader/pl-119-154/missing.svg"></use></svg></header>'),'foreign HTML'),
  ('changed executable bytes', {**files,'_astro/client.Csvr1LbL.js':files['_astro/client.Csvr1LbL.js']+b'\n'}, 'executable module roster'),
  ('island swaps known component',edit(sample,b'component-url="/private-reader/pl-119-154/_astro/ThemeToggle.C3Evo7x4.js"',b'component-url="/private-reader/pl-119-154/_astro/BackToTop.Dqc93q7L.js"'),'executable island URL'),
  ('unreviewed inline script',edit(sample,b'</head>',b'<script>window.testOnly=1</script></head>'),'unreviewed inline Astro script'),
  ('changed bootstrap execution mode',edit(sample,b'<script>',b'<script type="module">'),'inline bootstrap attributes'),
  ('CSS @import',{**files,'_astro/test-import.css':b'@import "missing.css";'},'unsupported CSS resource grammar'),
  ('bare JS import',{**files,'_astro/test-import.js':b'import "missing-bare-package";'},'unsupported JS import'),
 ]
 for name,mutant,why in mutants:
  try:check(mutant,paths,source)
  except ValueError as e:require(why in str(e),name+' failed for unrelated reason: '+str(e))
  else:raise ValueError('unexpected pass: '+name)
 print(json.dumps({'html':5,'assetClosure':assets,'manifest':{p:h(v) for p,v in sorted(files.items())},
 'mutants':[x[0] for x in mutants],'releaseEligible':False,'privateProposed':True},sort_keys=True))
