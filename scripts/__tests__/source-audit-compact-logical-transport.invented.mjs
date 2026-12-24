import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm,readFile,writeFile,chmod,unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {createCompactEvidenceWriter} from '../lib/source-audit-compact-evidence.mjs';
import {compactRoster,withCompactLogicalTransport,COMPACT_PROFILE} from '../lib/source-audit-compact-logical-transport.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const wire=v=>Buffer.from(JSON.stringify(v)+'\n');
const pretty=v=>Buffer.from(JSON.stringify(v,null,2)+'\n');
const pin=(path,b)=>({path,byteLength:b.length,sha256:sha(b)});
async function save(root,path,b){await mkdir(dirname(join(root,path)),{recursive:true,mode:0o700});await writeFile(join(root,path),b,{flag:'wx',mode:0o400});return pin(path,b);}
async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'invented-logical-compact-'));t.after(async()=>rm(root,{recursive:true,force:true}));
 const logical=[],operational=[],packs=[],old=new Map();
 for(const [path,b] of [['input.xml',Buffer.from('<invented/>')],['inventory.stdout.json',Buffer.from('{"invented":true}')],['records/1-candidate-witness.json',Buffer.from('{"pass":true}')]]){
  logical.push(await save(root,path,b));old.set(path,b);
 }
 operational.push(await save(root,'audit-report-v3-index.json',Buffer.from('invented final control')));
 await mkdir(join(root,'compact-evidence'),{mode:0o700});await mkdir(join(root,'compact-witness-scratch'),{mode:0o700});
 for(const [ordinal,sections] of [[0,[1,2]],[1,[101]]]){
  const suffix=String(ordinal).padStart(4,'0'),batch='batch-'+suffix,packedRelative='compact-evidence/packed-'+suffix;
  const packed=join(root,packedRelative);await mkdir(packed,{mode:0o700});await mkdir(join(root,'compact-evidence/scratch-'+suffix),{mode:0o700});
  await mkdir(join(root,'compact-witness-scratch/witness-window-'+suffix+'/records'),{recursive:true,mode:0o700});
  const expected=[],raws=[];
  for(const n of sections){
   const p='records/'+n+'-candidate.html',b=Buffer.from('<p>invented '+n+'</p>'.repeat(300));expected.push(pin(p,b));raws.push(b);old.set(p,b);logical.push(pin(p,b));
  }
  const w=await createCompactEvidenceWriter(packed,expected);
  try{for(let i=0;i<expected.length;i++)await w.append(expected[i].path,raws[i]);await w.finish();}finally{await w.close();}
  const index=pin(packedRelative+'/evidence-index.json',await readFile(join(packed,'evidence-index.json')));
  const archive=pin(packedRelative+'/evidence.gzframes',await readFile(join(packed,'evidence.gzframes')));
  const rawBytes=expected.reduce((n,x)=>n+x.byteLength,0);
  const plan={schema:'usct.private-compact-html-verify-plan/v1',batch,packedRelative,indexSha256:index.sha256,expected,archiveBytes:archive.byteLength,rawBytes,candidateOnly:true,releaseAuthority:false};
  const vp=await save(root,batch+'-compact-html-verify-plan.json',pretty(plan));operational.push(vp);
  const actual={entries:expected.length,rawBytes,archiveBytes:archive.byteLength,indexSha256:index.sha256,releaseAuthority:false};
  // Invented canonical packet fixture only. No claim of independent process
  // ownership; the real caller must bind observed Python receipt.
  const vr=await save(root,batch+'-compact-html-verify-receipt.json',wire(actual));operational.push(vr);
  const retirement={schema:'usct.private-compact-html-retirement/v1',batch,planSha256:vp.sha256,verificationSha256:vr.sha256,indexSha256:index.sha256,retiredScratchLeaves:expected.length,candidateOnly:true,releaseAuthority:false};
  const rt=await save(root,batch+'-compact-html-retirement.json',pretty(retirement));operational.push(rt);
  packs.push({batch,packedRelative,index,archive,expected,planSha256:vp.sha256,verificationSha256:vr.sha256,retirementSha256:rt.sha256});
 }
 return {root,spec:{profile:COMPACT_PROFILE,logical,operational,packs},old};
}
test('invented complete logical raw parity with old representations and separate physical quota',async t=>{
 const {root,spec,old}=await fixture(t);
 const result=await withCompactLogicalTransport(root,spec,async ({logicalRows,read})=>{
  for(const r of logicalRows)assert.deepEqual(await read(r.path,r),old.get(r.path));
  return 'invented-byte-parity';
 });
 assert.equal(result.value,'invented-byte-parity');assert.equal(result.releaseAuthority,false);
 assert.equal(result.logicalBytes,[...spec.logical,...spec.operational,...spec.packs.map(p=>p.index)].reduce((n,r)=>n+r.byteLength,0));
 assert.equal(result.logicalFiles,spec.logical.length+spec.operational.length+spec.packs.length);
 assert.ok(result.physicalFiles>0);assert.ok(result.allocatedBytes>0);assert.ok(result.directories>0);
 console.log(JSON.stringify(result));
});
test('logical missing/duplicate/overlap/receipt and quota negatives',async t=>{
 const {root,spec}=await fixture(t);
 for(const bad of [
  {...spec,logical:spec.logical.slice(0,-1)},
  {...spec,logical:[...spec.logical,spec.logical[0]]},
  {...spec,operational:[...spec.operational,spec.logical[0]]},
  {...spec,packs:[spec.packs[0],spec.packs[0]]},
  {...spec,packs:[{...spec.packs[0],verificationSha256:'0'.repeat(64)},spec.packs[1]]},
  {...spec,packs:[{...spec.packs[0],expected:spec.packs[0].expected.slice().reverse()},spec.packs[1]]},
  {...spec,logical:[...spec.logical,{...spec.logical[0],path:'compact-evidence/scratch-0000'}]}
 ])assert.throws(()=>compactRoster(bad));
 assert.throws(()=>compactRoster(spec,{logicalBytes:1}));assert.throws(()=>compactRoster(spec,{logicalFiles:1}));
 for(const cap of ['physicalBytes','allocatedBytes','physicalFiles','directories'])await assert.rejects(withCompactLogicalTransport(root,spec,async()=>null,{[cap]:1}));
});
test('actual physical extra/missing/changed leaf or nonempty retired scratch refuses',async t=>{
 for(const mode of ['extra','missing','archive-hash','scratch','loose-html']){
  const {root,spec}=await fixture(t);
  if(mode==='extra')await save(root,'unexpected.json',Buffer.from('invented'));
  if(mode==='missing')await unlink(join(root,'input.xml'));
  if(mode==='archive-hash'){
   const p=join(root,spec.packs[0].archive.path);const b=await readFile(p);b[10]^=1;await chmod(p,0o600);await writeFile(p,b);await chmod(p,0o400);
  }
  if(mode==='scratch')await save(root,'compact-evidence/scratch-0000/leftover',Buffer.from('invented'));
  if(mode==='loose-html')await save(root,spec.packs[0].expected[0].path,Buffer.from('invented duplicate'));
  let called=false;await assert.rejects(withCompactLogicalTransport(root,spec,async()=>{called=true;return null;}),undefined,mode);assert.equal(called,false,mode);
 }
});

test('coherently pinned orphan or fourth compact companion refused before callback',async t=>{
 for(const path of ['batch-0002-compact-html-verify-plan.json','batch-0000-compact-html-extra.json','batch-0000-compact-html-retirement-copy.json']){
  const {root,spec}=await fixture(t);
  const added=await save(root,path,pretty({candidateOnly:true,releaseAuthority:false}));
  const bad={...spec,operational:[...spec.operational,added]};
  // The physical leaf and its external expected pin agree; the reserved
  // companion namespace must still be the exact three-per-pack bijection.
  assert.throws(()=>compactRoster(bad));
  let called=false;await assert.rejects(withCompactLogicalTransport(root,bad,async()=>{called=true;return null;}));
  assert.equal(called,false);
 }
});
