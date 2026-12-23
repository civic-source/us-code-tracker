import { Buffer } from 'node:buffer';
import {expect,it} from 'vitest';
import {joinPrivateRetainedNotesBatch} from './private-retained-notes-batch-join.mjs';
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
