import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const check = String.raw`import copy,hashlib,io,json,runpy,sys,tarfile,tempfile
from pathlib import Path,PurePosixPath
sys.path.insert(0,str(Path(sys.argv[1]).parent))
from mixed_native_tar_coordinator import compose_scoped_candidate_tar as compose
sys.path.pop(0)
def H(b):return hashlib.sha256(b).hexdigest()
def wire(x):return json.dumps(x,separators=(',',':'),ensure_ascii=False).encode()
def pin(b):return dict(bytes=len(b),sha256=H(b))
def neg(f,why):
 try:f()
 except ValueError as e:
  if str(e)==why:return
  raise
 raise AssertionError('expected refusal: '+why)
pages={};scopes=[];urls=[]
for chapter,section in ((1,7),(2,8)):
 title=98;member='a'*64
 ch=f'title-{title}/chapter-{chapter}'
 browse=f'browse/{ch}/index.html'
 route=f'statute/{ch}/section-{section}/'
 pages[browse]=b'<p>synthetic browse</p>'
 pages[route+'index.html']=f'<p>synthetic chapter {chapter}</p>'.encode()
 scopes.append(dict(chapter=ch,memberSha256=member,sourceOracleSha256=str(chapter)*64,browse=pin(pages[browse]),owners=[
  dict(owner=f'id00000000-0000-0000-0000-{section:012d}',identifier=f'/us/usc/t{title}/s{section}',
   section=str(section),page=pin(pages[route+'index.html']))]))
 urls.append('/us-code-tracker/'+route)
assets={k:k.encode() for k in sorted([
 'pagefind-entry.json','pagefind.js','wasm.en.pagefind','wasm.unknown.pagefind',
 'pagefind.en_a.pf_meta','fragment/en_a.pf_fragment','fragment/en_b.pf_fragment','index/en_a.pf_index',
])}
manifest={k:pin(b) for k,b in assets.items()}
header=wire([dict(name=k,**v) for k,v in manifest.items()])
packet=len(header).to_bytes(4,'big')+header+b''.join(assets.values())
plan=dict(schema='usct.private-ordinary-chapter-search-plan/v1',edition='pl-119-162not155',scopes=scopes,
 queries={'first':[urls[0]],'editorial':[]})
obs=dict(scope='usct.private-scoped-native-baseline/v1',baselineNativeBuild=True,archiveAssetQueryOnly=False,
 edition=plan['edition'],candidateOnly=True,releaseEligible=False,version='1.5.2',sourceOracleSha256=['1'*64,'2'*64],
 checkedMarkedPages={k:pin(v) for k,v in pages.items()},expectedNativeUrls=urls,nativeUrls=urls,
 queries=plan['queries'],sourceMemberSha256='a'*64,assetManifest=manifest,
 assetManifestSha256=H(wire(manifest)),loaded=sorted(k for k in assets if k!='pagefind.js' and k!='wasm.unknown.pagefind'),requests=10)
try:
 tmp=tempfile.TemporaryDirectory(prefix='planned-composed-native-')
except OSError:
 raise
with tmp as dir:
 parent=Path(dir); path=parent/'synthetic.tar'
 def call(pl=plan,n=obs,native_pin=None,asset=packet,asset_pin=None,html=pages):
  d,b=wire(pl),wire(n)
  return compose(path,html=html,plan_raw=d,expected_plan_sha256=H(d),native_raw=b,
   expected_native_sha256=H(b) if native_pin is None else native_pin,asset_packet=asset,
   expected_asset_packet_sha256=H(asset) if asset_pin is None else asset_pin)
 def no_write(work,why):
  neg(work,why)
  assert not list(parent.iterdir())
 two=copy.deepcopy(plan);two['scopes'][1]=copy.deepcopy(two['scopes'][0])
 no_write(lambda:call(pl=two),'unknown or duplicate private chapter scope')
 shared=copy.deepcopy(plan);shared['scopes'][1]['owners'][0]['owner']=scopes[0]['owners'][0]['owner']
 no_write(lambda:call(pl=shared),'duplicate private owner or path')
 split=copy.deepcopy(plan);split['scopes'][1]['memberSha256']='b'*64
 no_write(lambda:call(pl=split),'private title member changed between scopes')
 omitted={**obs,'checkedMarkedPages':dict(obs['checkedMarkedPages'])}
 omitted['checkedMarkedPages'].pop(next(iter(pages)))
 no_write(lambda:call(n=omitted),'native report does not bind approved scoped generation')
 other={**obs,'checkedMarkedPages':{**obs['checkedMarkedPages'],next(iter(pages)):pin(b'<p>wrong same-route generation</p>')}}
 no_write(lambda:call(n=other,native_pin=H(wire(obs))),'unbound scoped native observation')
 no_write(lambda:call(n=other),'native report does not bind approved scoped generation')
 no_write(lambda:call(n={**obs,'archiveAssetQueryOnly':True}),'expected witnessed baseline native observation')
 no_write(lambda:call(n={**obs,'sourceOracleSha256':['1'*64,'f'*64]}),'scoped native source query witness differs')
 changed=packet[:-1]+b'!'
 no_write(lambda:call(asset=changed,asset_pin=H(packet)),'unbound scoped native asset packet')
 no_write(lambda:call(asset=changed),'native asset packet payload digest mismatch')
 no_write(lambda:call(html={**pages,next(iter(pages)):b'<p>changed snapshot</p>'}),'scoped HTML changed after physical checks')
 got=call()
 original=path.read_bytes()
 assert got['scopeCount']==2 and got['regularFiles']==12 and got['statuteFiles']==2
 assert got['archiveSha256']==H(original) and got['nativeRuntimeReexecuted'] is False
 try:call()
 except FileExistsError:pass
 else:raise AssertionError('existing final should not be clobbered')
 assert sorted(p.name for p in parent.iterdir())==['synthetic.tar'] and path.read_bytes()==original
print('composed two same-member chapters; eleven prewrite refusals and no-clobber')
`;

it('composes an independently pinned private chapter plan through the maintained held writer', () => {
  const entry = fileURLToPath(new URL('./mixed_native_tar_coordinator.py', import.meta.url));
  const actual = spawnSync('python3', ['-I', '-B', '-c', check, entry], {
    encoding: 'utf8', timeout: 5000, maxBuffer: 8192,
    env: { PATH: process.env.PATH ?? '/usr/bin:/bin', LANG: 'C.UTF-8' },
  });
  if (actual.error) throw actual.error;
  expect(actual.status, actual.stderr).toBe(0);
  expect(actual.stderr).toBe('');
  expect(actual.stdout).toBe('composed two same-member chapters; eleven prewrite refusals and no-clobber\n');
});
