/** Invented-only 8-route test draft. Exactly one Astro build. No source authority. */
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import { expect, it } from 'vitest';
import { privateNeutralNotesContent } from '../../packages/transformer/src/private-neutral-notes-content.js';
import { withPrivateStaticRoutes } from './private-static-fixture-host.js';

const python=fileURLToPath(new URL('../python/',import.meta.url));
const component=readFileSync(new URL('../../apps/web/src/components/candidate/ContentNodes.astro',import.meta.url),'utf8');
const H=x=>createHash('sha256').update(x).digest('hex');
const canonical=x=>JSON.stringify(x,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?
  Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const id=n=>'id00000000-0000-0000-0000-'+String(n).padStart(12,'0');
// Independently authored literal invented fixture. Python canonical digest calculation only,
// not the candidate projector. Real fixture witness/build not executed when drafted.
const pins=[
 '7e32b1483906de43852bfa4433a5d22b96d2ea4e433fb08c8bc36c286f2d0625',
 '43584e55c36678f5d25352c77d37dbe38c4f1539629dd861c2c1dce392a316e1',
 '3a8dbbab0bfa02967d92a9d97d085a8f378fad1dcb8d6ee3201d365ba1e3fc41',
 '8f1630b50481ed764004fd11be1fb6667a7a29df896157caf799ecd7bca4499f',
 'db9abca64bbbb9b6fb3199906b13cfa1e0ff6dd9e70b7eff9447e0886de6cd6f',
 'fd9ef2d1eeab15493c2a960a551bf4d01925dbe079b6de3b168c7c69248895ff',
 '1150ac7243b3d4895f7c0416b10479f45b3a005b0d25ed51c88f1367d1d84091',
 '8c8f628bd52985e8b8726f1d4690ac84224f3310380f349d24e90a17e257a7d0'];
function invented(i){
 const binding={member:'usc99.xml',edition:'Online@120-1',memberSha256:'a'.repeat(64),
   owner:id(100+i),identifier:'/us/usc/t99/s'+(i+1),ownerOrdinal:i,
   frameSha256:H('invented frame '+i),scopeSha256:H('invented scope '+i),wrapperSlot:1+i%2};
 const model={schema:'usct.private-neutral-notes-ast/v1',...binding,
  wrapper:{id:id(200+i),type:'uscNote',leadingWhitespace:'',followingWhitespace:'',
   notes:[{id:id(300+i),topic:'editorialNotes',style:'-uslm-lc:I74',role:null,leadingWhitespace:'',followingWhitespace:'',
    heading:{class:'centered smallCaps',body:{kind:'text',text:'Same visible heading'},leadingWhitespace:'',innerTrailingWhitespace:'',followingWhitespace:''},
    paragraphs:[{class:'indent0',style:'-uslm-lc:I21',followingWhitespace:'',atoms:[
      {kind:'text',text:'Same visible.'},{kind:'date',iso:'2024-02-'+(21+i),text:'same day'},
      {kind:'ref',locator:'/us/usc/t99/s'+(100+i),text:'Same link'}]}]}]}};
 const raw=canonical(model),expected={...binding,modelBytes:1156,modelSha256:pins[i]};
 expect(Buffer.byteLength(raw)).toBe(1156);expect(H(raw)).toBe(pins[i]);
 return {raw,expected,content:privateNeutralNotesContent(raw,expected),
  row:{owner:binding.owner,scopeSha256:binding.scopeSha256,frameSha256:binding.frameSha256,
   state:'matched',route:'title-99/chapter-1/section-'+(i+1)+'/'}};
}
const bridge=String.raw`
import json,sys
sys.path.insert(0,sys.argv[1])
from neutral_notes_dom_witness import BINDING, HTML_CAP, canon, digest, verify_neutral_notes_dom
try:
    n=int.from_bytes(sys.stdin.buffer.read(4),'big')
    if not 0<n<=32768:raise ValueError()
    raw=sys.stdin.buffer.read(n)
    if len(raw)!=n or digest(raw)!=sys.argv[2]:raise ValueError()
    model=json.loads(raw)
    html=sys.stdin.buffer.read(HTML_CAP+1)
    receipt=verify_neutral_notes_dom(raw,n,sys.argv[2],{k:model[k] for k in BINDING},html)
except (ValueError,TypeError,KeyError,IndexError,UnicodeError):raise SystemExit(1) from None
sys.stdout.buffer.write(canon(receipt))
`;
const captureBridge=String.raw`
import json,os,sys
sys.path.insert(0,sys.argv[1])
from private_eight_route_output_adapter import capture_output, postflight
from private_restored_batch_runner import ident, wire
try:
    root=sys.argv[2]; rows=json.loads(sys.stdin.buffer.read(16385))
    pin=ident(os.lstat(root))  # invented test only; real external root pin independently issued
    snapshot=capture_output(root,pin,rows)
    postflight(root,pin,rows,snapshot)
    sys.stdout.buffer.write(wire(snapshot[0]))
except (ValueError,OSError):raise SystemExit(1) from None
`;
function verify(model,html){
 const raw=Buffer.from(model.raw),size=Buffer.alloc(4);size.writeUInt32BE(raw.length);
 return spawnSync('python3',['-ISBO','-c',bridge,python,model.expected.modelSha256],
   {input:Buffer.concat([size,raw,html]),timeout:4000,killSignal:'SIGKILL',maxBuffer:64*1024,encoding:'utf8'});
}
it('builds exactly eight distinct invented private Notes pages once, then checks capture and DOM',()=>{
 const batch=Array.from({length:8},(_,i)=>invented(i));
 const rows=batch.map(x=>x.row),seen=[];
 let captured;
 withPrivateStaticRoutes(rows,(_root,put)=>{
   put('package.json','{"private":true,"type":"module"}');
   put('astro.config.mjs',"export default {output:'static',compressHTML:false,build:{format:'directory'}};");
   put('src/components/candidate/ContentNodes.astro',component);
   for(const [i,m] of batch.entries()){
    put('src/inputs/item-'+i+'.json',JSON.stringify(m.content));
    put('src/pages/'+m.row.route+'index.astro',
      "---\nimport ContentNodes from '../../../../components/candidate/ContentNodes.astro';\nimport content from '../../../../inputs/item-"+i+".json';\n---\n"+
      '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><title>Private neutral Notes witness</title></head><body><main id="private-neutral-notes-root"><ContentNodes content={content}/></main></body></html>');
   }
 },(row,html,root)=>{
    if(captured===undefined){
      const out=spawnSync('python3',['-ISBO','-c',captureBridge,python,root],
        {input:JSON.stringify(rows),timeout:4000,killSignal:'SIGKILL',maxBuffer:65536,encoding:'utf8'});
      expect(out.error).toBeUndefined();expect(out.status).toBe(0);expect(out.stderr).toBe('');
      captured=JSON.parse(out.stdout);
      expect(captured.map(x=>x.path)).toEqual(rows.map(x=>x.route+'index.html').sort());
    }
    const i=rows.findIndex(x=>x.owner===row.owner);expect(i>=0).toBe(true);
    expect(captured.find(x=>x.path===row.route+'index.html')).toEqual({path:row.route+'index.html',bytes:html.length,sha256:H(html)});
    const ok=verify(batch[i],html);
    expect(ok.error).toBeUndefined();expect(ok.status).toBe(0);expect(ok.stderr).toBe('');
    expect(JSON.parse(ok.stdout)).toEqual({schema:'usct.private-neutral-notes-dom-receipt/v1',
      astSha256:pins[i],astBytes:1156,htmlSha256:H(html),htmlBytes:html.length,ownerOrdinal:i,
      scopeSha256:row.scopeSha256,notesDOMVerified:true,fullBodyDOMVerified:false,
      censusAuthority:false,roleAuthority:false,routeAuthority:false,searchAuthority:false,releaseAuthority:false});
    if(i===0){const no=verify(batch[1],html);expect(no.status).toBe(1);expect(no.stdout).toBe('');expect(no.stderr).toBe('');}
    seen.push(row.owner);
 });
 expect(seen).toEqual(rows.map(x=>x.owner));
},30_000);
