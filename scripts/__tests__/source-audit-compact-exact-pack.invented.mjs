import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,readdir,writeFile,chmod,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {spawnSync} from 'node:child_process';
import {createObservedCompactHtmlWindow} from '../lib/source-audit-compact-window.mjs';
import {createCompactEvidenceWriter,openCompactEvidence,planCompactEvidence} from '../lib/source-audit-compact-evidence.mjs';

const sha=b=>createHash('sha256').update(b).digest('hex');
const wire=v=>Buffer.from(JSON.stringify(v)+'\n');
const data=[
 [Buffer.from('<p>invented repeated source shape</p>'.repeat(4096)), Buffer.concat(Array.from({length:8192},(_,i)=>createHash('sha256').update('invented-'+i).digest()))],
 [Buffer.from('<p>invented second ordinary row</p>'.repeat(2048)),Buffer.from('<p>invented stored row</p>'.repeat(1024))]
];
const paths=['records/1-candidate.html','records/1-stored.html'];
const pins=rows=>rows.map((b,i)=>({path:paths[i],byteLength:b.length,sha256:sha(b)}));
const pythonDir=dirname(fileURLToPath(new URL('../python/private_audit_compact_evidence.py',import.meta.url)));
const decoder='import sys,json;sys.path.insert(0,sys.argv[1]);from private_audit_compact_evidence import verify_compact_evidence;print(json.dumps(verify_compact_evidence(sys.argv[2],json.loads(sys.argv[3]),sys.argv[4],{}),separators=(",",":"))+"\\n",end="")';
async function fixture(t){const root=await mkdtemp(join(tmpdir(),'invented-exact-pack-'));t.after(()=>rm(root,{recursive:true,force:true}));return root;}
async function seed(root,ordinal,rows){const w=await createObservedCompactHtmlWindow(root,ordinal,paths);for(const [i,b] of rows.entries())await w.write(paths[i],b);return w;}
function independent(root,roster,r){
 const py=spawnSync(process.env.COMPACT_TEST_PYTHON??'python3',['-ISBO','-c',decoder,pythonDir,root,JSON.stringify(roster),r.indexSha256],{encoding:'utf8',timeout:15000,maxBuffer:16384});
 assert.equal(py.status,0,py.stderr);return Buffer.from(py.stdout);
}
test('two windows exact legacy byte parity and independent decoder, true scratch retirement',async t=>{
 const root=await fixture(t);
 for(const [i,rows] of data.entries()){
  const legacy=await seed(root,i*2,rows),modern=await seed(root,i*2+1,rows),roster=pins(rows);
  try{
   const rawBytes=rows.reduce((n,b)=>n+b.length,0);
   const start=performance.now(),old=await legacy.pack(roster),oldMs=performance.now()-start;
   let plan,reserveCalls=0;
   const start2=performance.now(),next=await modern.pack(roster,async p=>{plan=p;reserveCalls++;}),nextMs=performance.now()-start2;
   assert.equal(reserveCalls,1);assert.deepEqual(next,old);assert.equal(plan.rawBytes,rawBytes);assert.equal(plan.archiveBytes,next.archiveBytes);assert.equal(plan.indexBytes,next.indexBytes);
   for(const name of ['evidence-index.json','evidence.gzframes'])assert.deepEqual(await readFile(join(legacy.packedRoot,name)),await readFile(join(modern.packedRoot,name)));
   const reader=await openCompactEvidence(modern.packedRoot,roster,next.indexSha256);
   try{for(const [j,b] of rows.entries())assert.deepEqual(await reader.read(paths[j]),b);}finally{await reader.close();}
   const verified=independent(modern.packedRoot,roster,next);
   assert.deepEqual(JSON.parse(verified),{entries:2,rawBytes,archiveBytes:next.archiveBytes,indexSha256:next.indexSha256,releaseAuthority:false});
   const a=await stat(join(modern.packedRoot,'evidence.gzframes')),b=await stat(join(modern.packedRoot,'evidence-index.json'));
   const rawAllocated=(await Promise.all((await readdir(modern.scratchRoot)).map(n=>stat(join(modern.scratchRoot,n))))).reduce((n,s)=>n+s.blocks*512,0);
   const block=4096,rounded=n=>Math.ceil(n/block)*block;
   const oldReserve=2*rawBytes+2*65536+1024**2+block*10;
   const newReserve=rounded(plan.archiveBytes)+rounded(plan.indexBytes)+1024**2+block*10;
   console.log(JSON.stringify({window:i,rawBytes,archiveBytes:next.archiveBytes,indexBytes:next.indexBytes,currentScratchAndPackAllocated:rawAllocated+(a.blocks+b.blocks)*512,oldReserve,newReserve,oldMs,nextMs}));
   const retired=await modern.retire(verified,sha(verified));assert.equal(retired.retiredScratchLeaves,2);assert.deepEqual(await readdir(modern.scratchRoot),[]);
  }finally{await legacy.close();await modern.close();}
 }
});
test('missing or reordered observed roster refuses before archive',async t=>{
 const root=await fixture(t);
 for(const [i,roster] of [pins(data[0]).slice(0,1),pins(data[0]).reverse()].entries()){
  const w=await seed(root,i,data[0]);let called=0;try{await assert.rejects(w.pack(roster,async()=>{called++;}));assert.equal(called,0);assert.deepEqual(await readdir(w.packedRoot),[]);}finally{await w.close();}
 }
});
test('projection hold and changed scratch after precompute refuse before archive',async t=>{
 const root=await fixture(t);
 for(const [i,mutate] of [false,true].entries()){
  const w=await seed(root,i,data[0]);try{
   await assert.rejects(w.pack(pins(data[0]),async()=>{
    if(!mutate)throw Error('2 GiB reserve held');
    const p=join(w.scratchRoot,'0000.leaf');await chmod(p,0o600);await writeFile(p,data[0][0]);await chmod(p,0o400);
   }));assert.deepEqual(await readdir(w.packedRoot),[]);
  }finally{await w.close();}
 }
});
test('coherently wrong compressed frame commitment fails before write',async t=>{
 const root=await fixture(t),roster=pins(data[0]),planned=await planCompactEvidence(roster,async p=>data[0][paths.indexOf(p)]);
 await assert.rejects(createCompactEvidenceWriter(root,roster,{manifest:planned.length-1},planned));
 assert.deepEqual(await readdir(root),[]);
 const wrong=JSON.parse(planned);wrong.entries[0].frameSha256='0'.repeat(64);
 const w=await createCompactEvidenceWriter(root,roster,{},wire(wrong));
 try{await assert.rejects(w.append(paths[0],data[0][0]));assert.equal((await stat(join(root,'evidence.gzframes'))).size,0);await assert.rejects(w.finish());}finally{await w.close();}
});
test('exact planned index width and incompressible frame boundary',async()=>{
 const roster=pins(data[0]),read=async p=>data[0][paths.indexOf(p)];
 const plan=await planCompactEvidence(roster,read),p=JSON.parse(plan);
 assert.ok(p.entries[1].frameBytes>=roster[1].byteLength);
 assert.deepEqual(await planCompactEvidence(roster,read,{manifest:plan.length,compressed:p.archiveBytes}),plan);
 await assert.rejects(planCompactEvidence(roster,read,{manifest:plan.length-1}));
 await assert.rejects(planCompactEvidence(roster,read,{compressed:p.archiveBytes-1}));
 await assert.rejects(planCompactEvidence(roster,async()=>Buffer.alloc(1)));
});
