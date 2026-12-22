import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { replayReviewedSelectedOrdinaryCohort } from '../owned-title.js';

const fixtures = new URL('../../../../scripts/__tests__/fixtures/genuine-olrc/',import.meta.url);
const read=(n:string)=>readFileSync(new URL(n,fixtures),'utf8');
const sha=(x:string)=>createHash('sha256').update(x).digest('hex');
it('replays one actual above-cap selected owner, accounting for all other native cohort rows',()=>{
  const input={
    quotaRaw:read('title42-historical-recovered-quota.json'),
    rosterRaw:read('title42-historical-recovered-roster.json'),
    frameRaw:read('title42-section1983-detached-frame.json'),
    operativeOracleRaw:read('title42-section1983-independent-roles.json'),
  };
  const expected={
    quotaSha256:'b3fcff272a8b24a6474d64eeeeca55097621797d9cc2b2af89c9e3dd74fd0050',
    rosterSha256:'426a97f3bf4a3949a2a921d5d6d18ee6b1d21b72c23bfd05b842c6647f89b7ae',
    frameSha256:'e007ca2263805dc35c3313bb9a845c16395367287d78672bc2d10dbef107f767',
    operativeOracleSha256:'636b4acaa2138dd2882d829a70acad06a64e66892a1e2f5a8437706ea3f0eac8',
    ordinal:3,physicalSlot:5,
  };
  const out=replayReviewedSelectedOrdinaryCohort(input,expected);
  if(!out.ok) throw out.error;
  expect(out.value).toMatchObject({candidateOnly:true,stageEligible:false,releaseEligible:false,
    edition:'PL 119-162not155', rosterSha256:expected.rosterSha256});
  const roster=JSON.parse(input.rosterRaw);
  expect(out.value.records.map(x=>[x.publisherId,x.identifier,x.slot,x.sourceStatus]))
    .toEqual(roster.records.map((x:{publisherId:string;identifier:string;slot:number;sourceStatus:string|null})=>
      [x.publisherId,x.identifier,x.slot,x.sourceStatus]));
  expect(out.value.records).toHaveLength(19);
  expect(out.value.records.filter(x=>x.state==='held')).toHaveLength(18);
  const oracle=JSON.parse(input.operativeOracleRaw);
  const selected=out.value.records[3]!;
  expect(selected).toEqual({publisherId:oracle.owner,identifier:oracle.identifier,slot:5,
    sourceStatus:null,state:'operative-only',operative:oracle.operative});
  expect(out.value.records.filter(x=>x.state==='held'&&x.reason==='publisher-source-status')
    .map(x=>x.sourceStatus).sort()).toEqual(['omitted','repealed']);
  const wrong=JSON.parse(input.frameRaw); wrong.context[2][2]=wrong.context[1][2];
  const moved=JSON.stringify(wrong);
  const swapped=JSON.parse(input.rosterRaw);
  [swapped.records[2],swapped.records[3]]=[swapped.records[3],swapped.records[2]];
  const altered = input.frameRaw.replace('Every person', 'Other person');
  expect(altered).not.toBe(input.frameRaw);
  expect(Buffer.byteLength(altered)).toBe(Buffer.byteLength(input.frameRaw));
  const reordered=JSON.stringify(swapped);
  for(const refused of [
    replayReviewedSelectedOrdinaryCohort({...input,frameRaw:altered},{...expected,frameSha256:sha(altered)}),
    replayReviewedSelectedOrdinaryCohort({...input,rosterRaw:reordered},{...expected,rosterSha256:sha(reordered)}),
    replayReviewedSelectedOrdinaryCohort(input,{...expected,operativeOracleSha256:'0'.repeat(64)}),
    replayReviewedSelectedOrdinaryCohort({...input,frameRaw:''},expected),
    replayReviewedSelectedOrdinaryCohort({...input,frameRaw:moved},{...expected,frameSha256:sha(moved)}),
    replayReviewedSelectedOrdinaryCohort({...input,rosterRaw:JSON.stringify(swapped)},expected),
    replayReviewedSelectedOrdinaryCohort(input,{...expected,ordinal:5}),
    replayReviewedSelectedOrdinaryCohort(input,{...expected,physicalSlot:3}),
  ]) expect(refused.ok).toBe(false);
});
