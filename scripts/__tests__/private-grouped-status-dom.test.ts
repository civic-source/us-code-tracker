import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { withOnePrivateStaticRoute } from './private-static-fixture-host.js';

const scripts = fileURLToPath(new URL('./', import.meta.url));
const component = readFileSync(new URL('../../apps/web/src/components/candidate/ContentNodes.astro', import.meta.url), 'utf8');
const pin = '4f41eae4c57bb72631fd4629395708bb2940b30203748639021fc37e41bf026e';
const bridge = String.raw`
import sys,json,hashlib
sys.path.insert(0,sys.argv[1])
from test_private_grouped_status_dom import inputs,bundle
from grouped_status_dom_witness import verify_grouped_status_dom
_,expected,_=inputs()
if len(expected)!=2196 or hashlib.sha256(expected).hexdigest()!=sys.argv[3]:sys.exit(2)
if sys.argv[2]=='emit':
 raw,content=bundle()
 if raw!=expected:sys.exit(2)
 sys.stdout.write(json.dumps(content,ensure_ascii=False,separators=(',',':')))
elif sys.argv[2]=='verify':
 try:
  receipt=verify_grouped_status_dom(expected,sys.argv[3],sys.stdin.buffer.read(256*1024+1))
 except (ValueError,TypeError,KeyError,IndexError,UnicodeError):sys.exit(1)
 sys.stdout.write(json.dumps(receipt,separators=(',',':')))
else:sys.exit(2)
`;
const sha = (raw: string | Buffer) => createHash('sha256').update(raw).digest('hex');
function invoke(mode: 'emit' | 'verify', input?: Buffer) {
  const run = spawnSync('python3',['-ISBO','-c',bridge,scripts,mode,pin],
    { input, timeout:4_000,killSignal:'SIGKILL',maxBuffer:256*1024,encoding:'utf8' });
  if (run.error) throw run.error;
  return run;
}
it('checks independently authored grouped status DOM fixture controls in both modes',()=>{
  for(const flag of ['-B','-BO']){
    const run=spawnSync('python3',[flag,fileURLToPath(new URL('./test_private_grouped_status_dom.py',import.meta.url))],
      {encoding:'utf8',timeout:10_000,maxBuffer:64*1024,killSignal:'SIGKILL'});
    expect(run.error).toBeUndefined();expect(run.status).toBe(0);expect(run.stdout).toBe('');
    expect(run.stderr).toContain('Ran 3 tests');
  }
},25_000);

it('renders one invented private grouped status page with existing ContentNodes and independently checks exact two-owner DOM',()=>{
  const issued=invoke('emit');expect(issued.status).toBe(0);expect(issued.stderr).toBe('');
  withOnePrivateStaticRoute('',(_root,put)=>{
    put('package.json','{"private":true,"type":"module"}');
    put('astro.config.mjs',"export default {output:'static',compressHTML:false,build:{format:'directory'}};");
    put('src/components/candidate/ContentNodes.astro',component);
    put('src/inputs/content.json',issued.stdout);
    put('src/pages/index.astro',`---
import ContentNodes from '../components/candidate/ContentNodes.astro';
import content from '../inputs/content.json';
---
<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><title>Private grouped status witness</title></head><body><main id="private-grouped-status-root" data-pagefind-ignore="all"><ContentNodes content={content}/></main></body></html>
`);
  },raw=>{
    const checked=invoke('verify',raw);expect(checked.status).toBe(0);expect(checked.stderr).toBe('');
    expect(JSON.parse(checked.stdout)).toEqual({schema:'usct.private-grouped-status-dom-receipt/v1',
      expectedBundleSha256:pin,ownerCount:2,htmlSha256:sha(raw),htmlBytes:raw.length,groupedNoticeDOMVerified:true,
      censusAuthority:false,roleAuthority:false,routeAuthority:false,searchAuthority:false,releaseAuthority:false});
    const html=raw.toString('utf8');
    const first=html.indexOf('<section '),second=html.indexOf('<section ',first+1),end=html.indexOf('</main>');
    expect(first).toBeGreaterThan(0);expect(second).toBeGreaterThan(first);expect(end).toBeGreaterThan(second);
    const mutations=[
      html.replace(/(datetime=["']?)2024-02-29/,(_all,prefix:string)=>prefix+'2024-02-28'),
      html.replace(/(data-source-locator=["']?)\/us\/pl\/99\/1/,(_all,prefix:string)=>prefix+'/us/pl/99/2'),
      html.replace('noindex,nofollow','index,follow'),
      html.replace(/data-pagefind-ignore=["']?all["']?/,''),
      html.replace(/data-status=(["']?)omitted\1/,'data-status="repealed"'),
      html.replace('<span data-source-locator=','<a href=').replace('Law</span>','Law</a>'),
      html.slice(0,first)+html.slice(second,end)+html.slice(first,second)+html.slice(end),
      html.slice(0,first)+html.slice(second),
    ];
    for(const altered of mutations){
      expect(sha(altered)).not.toBe(sha(html));
      const rejected=invoke('verify',Buffer.from(altered));
      expect(rejected.status).toBe(1);expect(rejected.stdout).toBe('');expect(rejected.stderr).toBe('');
    }
  },['index.html']);
},30_000);
