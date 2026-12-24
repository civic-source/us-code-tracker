import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readdir,readFile,writeFile,rename,lstat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {createCompactWindow,openCompactWindow} from '../lib/source-audit-compact-window.mjs';

const sha=b=>createHash('sha256').update(b).digest('hex');
const pythonDir=dirname(fileURLToPath(new URL('../python/private_audit_compact_evidence.py',import.meta.url)));
async function inventedRoot(t){
  const p=await mkdtemp(join(tmpdir(),'invented-compact-window-'));t.after(async()=>rm(p,{recursive:true,force:true}));return p;
}
function items(start,count){
  const out=[];
  for(let n=start;n<start+count;n++){
    out.push([String(n)+'/candidate.html',Buffer.from('<p>invented '+n+'</p>'.repeat(20))]);
    out.push([String(n)+'/stored.html',Buffer.from('<p>invented accepted '+n+'</p>'.repeat(20))]);
  }
  return out;
}
const rows=xs=>xs.map(([path,b])=>({path,byteLength:b.length,sha256:sha(b)}));
function independent(p,roster,indexSha){
  const script='import sys,json;sys.path.insert(0,sys.argv[1]);from private_audit_compact_evidence import verify_compact_evidence; v=verify_compact_evidence(sys.argv[2],json.loads(sys.argv[3]),sys.argv[4]); print(json.dumps(v,separators=(",",":")))';
  const r=spawnSync(process.env.COMPACT_TEST_PYTHON??'python3',['-ISBO','-c',script,pythonDir,p,JSON.stringify(roster),indexSha],{encoding:'buffer',timeout:15000,maxBuffer:16384,killSignal:'SIGKILL'});
  assert.equal(r.error,undefined);assert.equal(r.status,0,r.stderr?.toString());assert.equal(r.signal,null);assert.deepEqual(r.stderr,Buffer.alloc(0));
  return {raw:r.stdout,sha:sha(r.stdout)};
}
async function allocated(p){
  const s=await lstat(p);assert.equal(s.isSymbolicLink(),false);let total=s.blocks*512;
  if(s.isDirectory())for(const n of await readdir(p))total+=await allocated(join(p,n));
  else assert.ok(s.isFile());
  return total;
}
function selectivePython(p,roster,indexSha,row){
  const script='import sys,json,hashlib;sys.path.insert(0,sys.argv[1]);from private_audit_compact_window_reader import CompactWindowReader; r=json.loads(sys.argv[5]);\nwith CompactWindowReader(sys.argv[2],json.loads(sys.argv[3]),sys.argv[4]) as s:\n b=s.read(r["path"],{"bytes":r["byteLength"],"sha256":r["sha256"]}); s.verify_all(); print(hashlib.sha256(b).hexdigest())\n try:s.read(r["path"],{"bytes":r["byteLength"],"sha256":"0"*64})\n except ValueError:pass\n else:raise SystemExit(31)';
  const q=spawnSync(process.env.COMPACT_TEST_PYTHON??'python3',['-ISBO','-c',script,pythonDir,p,JSON.stringify(roster),indexSha,JSON.stringify(row)],{encoding:'utf8',timeout:15000,maxBuffer:16384,killSignal:'SIGKILL'});
  assert.equal(q.error,undefined);assert.equal(q.status,0,q.stderr);assert.equal(q.stdout.trim(),row.sha256);assert.equal(q.stderr,'');
}
async function pack(t,parent,i,xs){
  const expected=rows(xs),w=await createCompactWindow(parent,i,expected);
  try{
    for(const [path,raw] of xs)await w.write(path,raw);
    const scratchAllocated=await allocated(w.scratchRoot),parentBefore=await allocated(parent);
    const receipt=await w.pack();const peakAllocated=await allocated(w.scratchRoot)+await allocated(w.packedRoot);
    return {w,receipt,expected,scratchAllocated,peakAllocated,parentBefore,parentPacked:await allocated(parent)};
  }catch(e){await w.close();throw e;}
}
test('invented two-window 101-owner exact loose/compact and selective parity',async t=>{
  const parent=await inventedRoot(t);let observed=0,loose=0,packed=0,scratchBlocks=0,peakBlocks=0,retainedBlocks=0,titlePeakObserved=0;
  for(const [ordinal,xs] of [[0,items(1,100)],[1,items(101,1)]]){
    const {w,receipt,expected,scratchAllocated,peakAllocated,parentBefore,parentPacked}=await pack(t,parent,ordinal,xs);
    try{
      assert.equal(receipt.entries,xs.length);assert.equal(receipt.retirementAuthorized,false);
      assert.equal((await readdir(w.scratchRoot)).length,xs.length);
      const r=await openCompactWindow(w.packedRoot,expected,receipt.indexSha256);
      try{for(let i=0;i<xs.length;i++){
        const raw=await readFile(join(w.scratchRoot,String(i).padStart(4,'0')+'.leaf'));
        assert.deepEqual(raw,xs[i][1]);assert.deepEqual(await r.read(xs[i][0]),raw);
      }}finally{await r.close();}
      const external=independent(w.packedRoot,expected,receipt.indexSha256);
      const result=await w.retire(external.raw,external.sha);
      assert.equal(result.retiredScratchLeaves,xs.length);assert.equal(result.releaseAuthority,false);
      assert.deepEqual(await readdir(w.scratchRoot),[]);
      selectivePython(w.packedRoot,expected,receipt.indexSha256,expected.at(-1));
      const checked=await openCompactWindow(w.packedRoot,expected,receipt.indexSha256);
      try{assert.deepEqual(await checked.read(xs.at(-1)[0]),xs.at(-1)[1]);}finally{await checked.close();}
      const after=await allocated(w.scratchRoot)+await allocated(w.packedRoot);
      assert.ok(after<=peakAllocated);assert.equal((await readdir(w.scratchRoot)).length,0);
      scratchBlocks+=scratchAllocated;peakBlocks+=peakAllocated;retainedBlocks+=after;
      titlePeakObserved=Math.max(titlePeakObserved,parentBefore,parentPacked,await allocated(parent));
      observed+=xs.length/2;loose+=receipt.rawBytes;packed+=receipt.archiveBytes+receipt.indexBytes;
    }finally{await w.close();}
  }
  assert.equal(observed,101);console.log(JSON.stringify({inventedOwners:observed,looseBytes:loose,packedBytes:packed,scratchAllocatedBytes:scratchBlocks,sumPerWindowPeakAllocatedBytes:peakBlocks,retainedAllocatedBytes:retainedBlocks,titlePeakObservedAllocatedBytes:titlePeakObserved}));
});
test('wrong detached receipt refuses retirement and leaves owned scratch intact',async t=>{
  const parent=await inventedRoot(t),xs=items(1,1),{w,receipt,expected}=await pack(t,parent,0,xs);
  try{
    const e=independent(w.packedRoot,expected,receipt.indexSha256);
    await assert.rejects(w.retire(e.raw,'0'.repeat(64)));
    assert.equal((await readdir(w.scratchRoot)).length,xs.length);
    await assert.rejects(w.retire(e.raw,e.sha)); // same failed handle cannot retry
  }finally{await w.close();}
});
test('scratch same-byte replacement, extra leaf, and packed same-byte replacement refuse',async t=>{
  for(const mutation of ['scratch-rebind','scratch-extra','packed-rebind']){
    const parent=await inventedRoot(t),xs=items(1,1),{w,receipt,expected}=await pack(t,parent,0,xs);
    try{
      const e=independent(w.packedRoot,expected,receipt.indexSha256);
      if(mutation==='scratch-extra')await writeFile(join(w.scratchRoot,'extra'),'invented',{mode:0o400});
      else {
        const p=mutation==='scratch-rebind'?join(w.scratchRoot,'0000.leaf'):join(w.packedRoot,'evidence.gzframes');
        const raw=await readFile(p);await rename(p,join(parent,'orig'));await writeFile(p,raw,{mode:0o400});
      }
      await assert.rejects(w.retire(e.raw,e.sha),undefined,mutation);
      assert.ok((await readdir(w.scratchRoot)).length>=xs.length);
    }finally{await w.close();}
  }
});
test('preexisting scratch refused; failed raw and incomplete packing never retire',async t=>{
  const parent=await inventedRoot(t),xs=items(1,1),expected=rows(xs);
  const w=await createCompactWindow(parent,0,expected);
  try{
    await assert.rejects(createCompactWindow(parent,0,expected));
    await assert.rejects(w.write(xs[0][0],Buffer.from('wrong')));
    await assert.rejects(w.pack());
  }finally{await w.close();}
  const x=await createCompactWindow(parent,1,expected);
  try{
    await x.write(xs[0][0],xs[0][1]);await assert.rejects(x.pack());
    assert.equal((await readdir(x.scratchRoot)).length,1);
    assert.deepEqual(await readdir(x.packedRoot),[]);
  }finally{await x.close();}
});
