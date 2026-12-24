import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import {expect,it,vi} from 'vitest';
import {diagnosePrivateRetainedNotesBatch,diagnosePrivateRetainedNotesBatchDetailed,joinPrivateRetainedNotesBatch} from './private-retained-notes-batch-join.mjs';
import * as contentAdapter from './private-neutral-notes-content.js';
import {fixture,H,W,canon,pinned,id} from './private-retained-notes-batch-join.fixture.mjs';

it('joins only independently supported owners and preserves absent/held/unexamined without public routes',()=>{
 const {inputs,models}=fixture(),out=joinPrivateRetainedNotesBatch(inputs);
 expect(out.matched.map(x=>x.modelRaw)).toEqual(models);
 expect(out.matched.map(x=>x.binding.wrapperSlot)).toEqual([1,2]);
 expect(out.survey.rows.map(x=>x.lanes.notes)).toEqual(['matched','matched','not-examined','not-examined','not-examined']);
 expect(out.independentRows.map(x=>x.phase)).toEqual(['neutral-ast-plan-row','neutral-ast-plan-row','neutral-ast-notes-absent','neutral-ast-source-shape-held']);
 expect(out.matched.every(x=>x.content.length>0)).toBe(true);
 const dto=W(out.matched.map(x=>x.content));
 expect(dto).toContain('"datetime":"2024-02-29"');
 expect(dto).toContain(id(200));expect(dto).toContain(id(201));
 expect(dto).not.toContain('"href"');
 expect(out.releaseAuthority).toBe(false);
});
it('refuses duplicate Notes wrapper boundary even with coherent independent frame repin',()=>{
 expect(()=>joinPrivateRetainedNotesBatch(fixture({duplicate:true}).inputs)).toThrow();
});
it('rejects missing/reordered/crossed frames and stale receipt pins',()=>{
 const {inputs}=fixture();
 for(const change of [{frames:inputs.frames.slice(0,1)},{frames:inputs.frames.slice().reverse()},
   {frames:[{...inputs.frames[0],raw:inputs.frames[1].raw},inputs.frames[1]]},
   {candidateReceipt:{...inputs.candidateReceipt,sha256:'f'.repeat(64)}}]){
  expect(()=>joinPrivateRetainedNotesBatch({...inputs,...change})).toThrow();
 }
});

it('refuses wrong independent model slot, digest, or width even with coherently repinned receipt envelopes',()=>{
 const {inputs,models}=fixture();
 for(const change of [{modelSha256:H(canon({...JSON.parse(models[0]),wrapperSlot:0}))},{modelSha256:'f'.repeat(64)},
                     {modelBytes:Buffer.byteLength(models[0])+1}]){
  const plan=JSON.parse(inputs.expected.raw);Object.assign(plan.owners[0],change);
  const expected=pinned(canon(plan)),et=JSON.parse(inputs.etReceipt.raw);
  et.outputs['expected.json']=[Buffer.byteLength(expected.raw),expected.sha256];
  const etReceipt=pinned(canon(et)+'\n'),candidate=JSON.parse(inputs.candidateReceipt.raw);
  candidate.reviewedEtReceiptSha256=etReceipt.sha256;candidate.expectedSha256=expected.sha256;
  const candidateReceipt=pinned(canon(candidate)+'\n');
  expect(()=>joinPrivateRetainedNotesBatch({...inputs,expected,etReceipt,candidateReceipt})).toThrow();
 }
});

it('refuses contradictory candidate authority, changed independent phase, and extra frame even with fresh transport pins',()=>{
 const {inputs}=fixture();
 for(const fault of ['authority','phase','extra','observed']){
  const candidate=JSON.parse(inputs.candidateReceipt.raw);
  if(fault==='authority')candidate.routeAuthority=true;
  if(fault==='phase')candidate.independentReport.rows[2].phase='neutral-ast-plan-row';
  if(fault==='extra')candidate.outputs['frame-0002.json']=[1,'a'.repeat(64)];
  if(fault==='observed')candidate.observedScopes.push(candidate.orderedScopes[2]);
  const candidateReceipt=pinned(canon(candidate)+'\n');
  expect(()=>joinPrivateRetainedNotesBatch({...inputs,candidateReceipt})).toThrow('private-retained-notes-batch-join-held');
 }
});

it('opt-in diagnostics preserve the exact legacy successful result and refuse bounded input/envelope/frame/AST failures',()=>{
 const {inputs}=fixture();
 expect(JSON.stringify(diagnosePrivateRetainedNotesBatch(inputs))).toBe(JSON.stringify({ok:true,result:joinPrivateRetainedNotesBatch(inputs)}));
 const held=(changed,phase)=>{
  expect(diagnosePrivateRetainedNotesBatch(changed)).toEqual({ok:false,phase});
  expect(()=>joinPrivateRetainedNotesBatch(changed)).toThrow('private-retained-notes-batch-join-held');
 };
 held({...inputs,selection:{...inputs.selection,sha256:'f'.repeat(64)}},'derived-input-held');
 held({...inputs,candidateReceipt:{...inputs.candidateReceipt,sha256:'f'.repeat(64)}},'derived-envelope-held');
 held({...inputs,frames:inputs.frames.slice(0,1)},'derived-envelope-held');
 held({...inputs,frames:inputs.frames.slice().reverse()},'derived-frame-held');
 held({...inputs,frames:[{...inputs.frames[0],raw:inputs.frames[1].raw},inputs.frames[1]]},'derived-frame-held');
 held(fixture({duplicate:true}).inputs,'derived-ast-preimage-held');
 const expectedObject=JSON.parse(inputs.expected.raw);expectedObject.owners[0].modelSha256='f'.repeat(64);
 const expected=pinned(canon(expectedObject)),et=JSON.parse(inputs.etReceipt.raw);
 et.outputs['expected.json']=[Buffer.byteLength(expected.raw),expected.sha256];
 const etReceipt=pinned(canon(et)+'\n'),candidate=JSON.parse(inputs.candidateReceipt.raw);
 candidate.reviewedEtReceiptSha256=etReceipt.sha256;candidate.expectedSha256=expected.sha256;
 const candidateReceipt=pinned(canon(candidate)+'\n');
 held({...inputs,expected,etReceipt,candidateReceipt},'derived-ast-preimage-held');
});

it('holds whole-survey witness mismatch outside the supported rows after exact typed preimage',()=>{
 const {inputs}=fixture(),witness=JSON.parse(inputs.witness.raw);
 witness.rows[4].identifier='/us/usc/t99/s999';
 const changed={...inputs,witness:pinned(canon(witness))};
 expect(diagnosePrivateRetainedNotesBatch(changed)).toEqual({ok:false,phase:'derived-survey-held'});
 expect(()=>joinPrivateRetainedNotesBatch(changed)).toThrow('private-retained-notes-batch-join-held');
});

it('DTO boundary returns only finite diagnostic on an injected unit-only adapter failure',()=>{
 const {inputs}=fixture();
 const spy=vi.spyOn(contentAdapter,'privateNeutralNotesContent').mockImplementationOnce(()=>{throw Error('invented private detail');});
 try {
  expect(diagnosePrivateRetainedNotesBatch(inputs)).toEqual({ok:false,phase:'derived-dto-held'});
  expect(spy).toHaveBeenCalledTimes(1);
 } finally {spy.mockRestore();}
 expect(diagnosePrivateRetainedNotesBatch(inputs).ok).toBe(true);
});

const target=3, phase='derived-ast-preimage-held';
function repin(input,{frameEdit,modelEdit}){
  const frames=input.frames.map(f=>({...f}));
  const scopes=JSON.parse(input.scopes.raw),plan=JSON.parse(input.expected.raw);
  const et=JSON.parse(input.etReceipt.raw),candidate=JSON.parse(input.candidateReceipt.raw);
  if(frameEdit){
    const raw=JSON.parse(frames[target].raw);
    frameEdit(raw);
    frames[target].raw=canon(raw);
    frames[target].sha256=H(frames[target].raw);
    const pair=scopes.scopes[target];
    pair[0].frameSha256=frames[target].sha256;
    pair[1]=H(canon(pair[0]));
    plan.owners[target].scopeSha256=pair[1];
    et.orderedScopes[target].scopeSha256=pair[1];
    candidate.orderedScopes[target].scopeSha256=pair[1];
    candidate.observedScopes[target].scopeSha256=pair[1];
    candidate.outputs[frames[target].name]=[Buffer.byteLength(frames[target].raw),frames[target].sha256];
  }
  const scopeFile=pinned(canon(scopes)+'\n');
  plan.scopeFileSha256=scopeFile.sha256;
  if(modelEdit)modelEdit(plan.owners[target]);
  const expected=pinned(canon(plan));
  et.outputs['expected.json']=[Buffer.byteLength(expected.raw),expected.sha256];
  const etReceipt=pinned(canon(et)+'\n');
  candidate.expectedSha256=expected.sha256;
  candidate.reviewedEtReceiptSha256=etReceipt.sha256;
  const candidateReceipt=pinned(canon(candidate)+'\n');
  return {...input,frames,scopes:scopeFile,expected,etReceipt,candidateReceipt};
}
const cases=[
  ['decoder-held',{frameEdit:f=>{f.outcome='invented-invalid';}}],
  ['direct-slot-held',{frameEdit:f=>{
    const a=f.events.findIndex(e=>e[0]==='open'&&e[1].endsWith('}notes'));
    const b=f.events.findIndex(e=>e[0]==='close'&&e[1].endsWith('}notes'));
    assert.ok(a>=0&&b>a);f.events.splice(a,b-a+1);
  }}],
  ['projector-held',{frameEdit:f=>{
    const n=f.events.find(e=>e[0]==='open'&&e[1].endsWith('}note'));
    assert.ok(n);n[2].find(a=>a[0]==='style')[1]='invented-unsupported-style';
  }}],
  ['model-width-held',{modelEdit:m=>{m.modelBytes++;}}],
  ['model-digest-held',{modelEdit:m=>{m.modelSha256='f'.repeat(64);}}],
];
it('six-owner detailed success exactly equals old APIs and literal models',()=>{
  const {inputs,models}=fixture({supported:6});
  const original=joinPrivateRetainedNotesBatch(inputs);
  assert.deepEqual(diagnosePrivateRetainedNotesBatch(inputs),{ok:true,result:original});
  assert.deepEqual(diagnosePrivateRetainedNotesBatchDetailed(inputs),{ok:true,result:original});
  assert.deepEqual(original.matched.map(m=>m.modelRaw),models);
});
for(const [category,edits] of cases)it('closed invented '+category,()=>{
  const {inputs}=fixture({supported:6});
  const bad=repin(inputs,edits);
  assert.deepEqual(diagnosePrivateRetainedNotesBatchDetailed(bad),{ok:false,phase,ownerOrdinal:target,category});
  assert.deepEqual(diagnosePrivateRetainedNotesBatch(bad),{ok:false,phase});
  assert.throws(()=>joinPrivateRetainedNotesBatch(bad),{message:'private-retained-notes-batch-join-held'});
});
it('no stale previous owner detail on next frame failure',()=>{
  const {inputs}=fixture({supported:6});
  const frames=inputs.frames.map(f=>({...f}));
  frames[target].sha256='f'.repeat(64);
  assert.deepEqual(diagnosePrivateRetainedNotesBatchDetailed({...inputs,frames}),{ok:false,phase:'derived-frame-held'});
});
