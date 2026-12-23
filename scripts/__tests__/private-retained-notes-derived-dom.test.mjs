import { Buffer } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import { expect, it } from 'vitest';
import { fixture, H } from '../../packages/transformer/src/private-retained-notes-batch-join.fixture.mjs';
import { joinPrivateRetainedNotesBatch } from '../../packages/transformer/src/private-retained-notes-batch-join.mjs';
import { withPrivateStaticRoutes } from './private-static-fixture-host.js';

const python=fileURLToPath(new URL('../python/',import.meta.url));
const component=readFileSync(new URL('../../apps/web/src/components/candidate/ContentNodes.astro',import.meta.url),'utf8');
// Literal fixture models, issued independently of candidate projection.
const expectedPins=['456f52078be312a26d2c98d3e6bb7eb18ccf98d82bd77973db3b6673389bfe3e',
  '0933fef1e3be56f6df42e3aea1841f44ca2bc71bfa1093024862e6053dcf8696'];
const bridge=String.raw`
import json,sys
sys.path.insert(0,sys.argv[1])
from neutral_notes_dom_witness import BINDING, HTML_CAP, canon, digest, verify_neutral_notes_dom
try:
    size=int.from_bytes(sys.stdin.buffer.read(4),'big')
    if not 0<size<=32768:raise ValueError()
    raw=sys.stdin.buffer.read(size)
    if len(raw)!=size or digest(raw)!=sys.argv[2]:raise ValueError()
    model=json.loads(raw)
    html=sys.stdin.buffer.read(HTML_CAP+1)
    receipt=verify_neutral_notes_dom(raw,size,sys.argv[2],{k:model[k] for k in BINDING},html)
except (ValueError,TypeError,KeyError,IndexError,UnicodeError):raise SystemExit(1) from None
sys.stdout.buffer.write(canon(receipt))
`;
function verify(html,model,pin){
  const raw=Buffer.from(model),size=Buffer.alloc(4);size.writeUInt32BE(raw.length);
  const run=spawnSync('python3',['-ISBO','-c',bridge,python,pin],{input:Buffer.concat([size,raw,html]),
    timeout:4000,killSignal:'SIGKILL',maxBuffer:64*1024,encoding:'utf8'});
  if(run.error)throw run.error;
  return run;
}

it('renders the derived-only joined two-owner DTO once and independently verifies both Notes DOMs',()=>{
  const {inputs,models}=fixture();
  const result=joinPrivateRetainedNotesBatch(inputs);
  expect(models.map(m=>[Buffer.byteLength(m),H(m)])).toEqual(expectedPins.map(p=>[1093,p]));
  expect(result.matched.map(m=>H(m.modelRaw))).toEqual(expectedPins);
  const scopes=JSON.parse(inputs.scopes.raw).scopes;
  const rows=scopes.map(([scope,scopeSha256],i)=>({
    owner:scope.owner,scopeSha256,frameSha256:scope.frameSha256,
    state:i<2?'matched':result.independentRows[i].phase==='neutral-ast-notes-absent'?'absent':'held',
    route:i<2?'title-99/section-'+(i+1)+'/':null,
  }));
  expect(rows.map(r=>r.state)).toEqual(['matched','matched','absent','held']);
  expect(result.survey.rows.map(r=>r.lanes.notes)).toEqual(['matched','matched','not-examined','not-examined','not-examined']);
  const verified=[];
  withPrivateStaticRoutes(rows,(_root,put)=>{
    put('package.json','{"private":true,"type":"module"}');
    put('astro.config.mjs',"export default {output:'static',compressHTML:false,build:{format:'directory'}};");
    put('src/components/candidate/ContentNodes.astro',component);
    for(const [i,m] of result.matched.entries()){
      put('src/inputs/item-'+i+'.json',JSON.stringify(m.content));
      put('src/pages/'+rows[i].route+'index.astro',
        "---\nimport ContentNodes from '../../../components/candidate/ContentNodes.astro';\nimport content from '../../../inputs/item-"+i+".json';\n---\n"+
        '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><title>Private neutral Notes witness</title></head><body><main id="private-neutral-notes-root"><ContentNodes content={content}/></main></body></html>');
    }
  },(row,html)=>{
    const i=rows.findIndex(r=>r.owner===row.owner);
    expect(i>=0&&i<2).toBe(true);
    const passed=verify(html,models[i],expectedPins[i]);
    expect(passed.status).toBe(0);expect(passed.stderr).toBe('');
    expect(JSON.parse(passed.stdout)).toEqual({schema:'usct.private-neutral-notes-dom-receipt/v1',
      astSha256:expectedPins[i],astBytes:1093,htmlSha256:H(html),htmlBytes:html.length,ownerOrdinal:i,
      scopeSha256:row.scopeSha256,notesDOMVerified:true,fullBodyDOMVerified:false,
      censusAuthority:false,roleAuthority:false,routeAuthority:false,searchAuthority:false,releaseAuthority:false});
    // Same visible heading and paragraph cannot substitute the other owner.
    const swapped=verify(html,models[1-i],expectedPins[1-i]);
    expect(swapped.status).toBe(1);expect(swapped.stdout).toBe('');expect(swapped.stderr).toBe('');
    verified.push(row.owner);
  });
  expect(verified).toEqual(rows.slice(0,2).map(r=>r.owner));
},30_000);
