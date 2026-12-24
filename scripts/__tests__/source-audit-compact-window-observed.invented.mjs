import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {plannedCompactHtmlPaths,createObservedCompactHtmlWindow,openCompactWindow} from '../lib/source-audit-compact-window.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const independentRows=[
  {section:'1',candidateEmitted:true,acceptedPresent:true},
  {section:'2',candidateEmitted:false,acceptedPresent:true},
  {section:'3A',candidateEmitted:true,acceptedPresent:false}
];
const paths=['records/1-candidate.html','records/1-stored.html','records/3A-candidate.html'];
async function root(t){
  const p=await mkdtemp(join(tmpdir(),'invented-observed-compact-'));t.after(async()=>rm(p,{recursive:true,force:true}));return p;
}
test('observed HTML capture uses independent path intent and one rendering per lane',async t=>{
  const parent=await root(t),intent=plannedCompactHtmlPaths(independentRows);
  assert.deepEqual(intent,paths);
  const w=await createObservedCompactHtmlWindow(parent,0,intent);
  let calls=0;const outputs=new Map(),pins=[];
  // Invented renderer: actual auditRendered must continue to use its
  // existing renderer; this fixture proves capture doesn't call it twice.
  async function renderOnce(path){calls++;return Buffer.from('<p>invented '+path+'</p>');}
  try{
    for(const path of paths){
      const raw=await renderOnce(path);outputs.set(path,raw);
      const observed=await w.write(path,raw);
      // Independent of writer return: the existing render/check lane hashes
      // its actual emitted HTML once; no claim of independently expected text.
      const check={path,byteLength:Buffer.byteLength(raw),sha256:sha(raw)};
      assert.deepEqual(observed,check);pins.push(check);
    }
    const result=await w.pack(pins);assert.equal(calls,paths.length);
    assert.equal(result.retirementAuthorized,false);
    const r=await openCompactWindow(w.packedRoot,pins,result.indexSha256);
    try{for(const [path,raw] of outputs)assert.deepEqual(await r.read(path),raw);await r.verifyAll();}
    finally{await r.close();}
    assert.equal(calls,paths.length);assert.equal((await readdir(w.scratchRoot)).length,paths.length);
  }finally{await w.close();}
});
test('rejects path intent mismatches, malformed booleans, missing/duplicate lanes',async t=>{
  const parent=await root(t);
  for(const rows of [[...independentRows,independentRows[0]],[{...independentRows[0],candidateEmitted:1}],[{...independentRows[0],acceptedPresent:null}]])assert.throws(()=>plannedCompactHtmlPaths(rows));
  for(const intent of [[paths[1],paths[0]],[paths[0],paths[0]],[paths[0],'records/2-stored.html'],['records/../x.html']])await assert.rejects(createObservedCompactHtmlWindow(parent,0,intent));
  const w=await createObservedCompactHtmlWindow(parent,1,paths);
  try{await assert.rejects(w.write(paths[1],Buffer.from('invented')));assert.deepEqual(await readdir(w.scratchRoot),[]);}
  finally{await w.close();}
});
test('requires exact detached actual render pins, refuses coherent wrong bytes and incomplete scope',async t=>{
  for(const mode of ['missing','hash','width','order','missing-pin']){
    const parent=await root(t),w=await createObservedCompactHtmlWindow(parent,0,paths);
    try{
      const pins=[];
      for(const p of (mode==='missing'?paths.slice(0,-1):paths)){
        const b=Buffer.from('invented '+p);await w.write(p,b);pins.push({path:p,byteLength:b.length,sha256:sha(b)});
      }
      if(mode==='hash')pins[0].sha256='f'.repeat(64);
      if(mode==='width')pins[0].byteLength++;
      if(mode==='order')pins.reverse();
      await assert.rejects(w.pack(mode==='missing-pin'?undefined:pins));
      assert.deepEqual(await readdir(w.packedRoot),[]);
    }finally{await w.close();}
  }
});
