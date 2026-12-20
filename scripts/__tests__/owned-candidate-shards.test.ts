import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { planOwnedCandidateShards, verifyOwnedCandidateShards } from '../lib/owned-candidate-shards.js';

const sha = (raw:string|Uint8Array) => createHash('sha256').update(raw).digest('hex');
const scope = {edition:'PL 119-162not155',memberSha256:'a'.repeat(64),inventorySha256:'b'.repeat(64)};
const row = (chapter:number,n:number,bodyMarkdown:string) => ({
  publisherId:'id00000000-0000-0000-0000-'+String(n).padStart(12,'0'),
  identifier:'/us/usc/t52/s'+n, chapterIdentifier:'/us/usc/t52/stI/ch'+chapter,
  path:'statutes/title-52/chapter-'+chapter+'/section-'+n+'.md',
  sourceStatus:null,bodyMarkdown,
});

it('plans stable bounded physical shards and rejects independent reread changes', () => {
  const rows=[row(1,1,'one\n'+'x'.repeat(60_000)),row(1,2,'two\n'+'y'.repeat(40_000)),row(2,3,'βeta')];
  const pins=rows.map(({bodyMarkdown:_,...identity})=>identity);
  const planned=planOwnedCandidateShards(rows,pins,scope);
  const expectedNames=['t52-stI-ch1-01.ndjson','t52-stI-ch1-02.ndjson','t52-stI-ch2-01.ndjson'];
  expect([...planned.files.keys()]).toEqual(expectedNames);
  expect(planOwnedCandidateShards(rows,pins,scope).receiptRaw).toBe(planned.receiptRaw);
  const copy=()=>new Map([...planned.files].map(([k,v])=>[k,Buffer.from(v)]));
  const pin=sha(planned.receiptRaw);
  expect(verifyOwnedCandidateShards(planned.receiptRaw,pin,copy())).toMatchObject({
    candidateOnly:true,releaseEligible:false,owners:3,shards:3,
  });
  expect(() => verifyOwnedCandidateShards(planned.receiptRaw,'a'.repeat(64),copy())).toThrow('unbound detached');
  const cut=copy();cut.delete(expectedNames[2]!);
  expect(() => verifyOwnedCandidateShards(planned.receiptRaw,pin,cut)).toThrow('receipt or roster');
  const changed=copy(), first=expectedNames[0]!;
  changed.set(first,Buffer.from(changed.get(first)!.toString('utf8').replace('one','owe')));
  expect(() => verifyOwnedCandidateShards(planned.receiptRaw,pin,changed)).toThrow('physical owner shard bytes');
  const receipt=JSON.parse(planned.receiptRaw); receipt.shards[0].sha256=sha(changed.get(first)!);
  const altered=JSON.stringify(receipt);
  expect(() => verifyOwnedCandidateShards(altered,sha(altered),changed)).toThrow('row/body evidence');
  const noLF=copy();noLF.set(first,noLF.get(first)!.subarray(0,-1));
  receipt.shards[0].sha256=sha(noLF.get(first)!); receipt.shards[0].wireBytes=noLF.get(first)!.length;
  const truncated=JSON.stringify(receipt);
  expect(() => verifyOwnedCandidateShards(truncated,sha(truncated),noLF)).toThrow('lacks final LF');
  expect(() => planOwnedCandidateShards([rows[1]!,rows[0]!,rows[2]!],pins,scope)).toThrow('roster differs');
  const oversize=row(1,4,'\t'.repeat(75_000)); // under body cap but JSON-escaped >128 KiB
  expect(() => planOwnedCandidateShards([oversize],[oversize],scope)).toThrow('single serialized owner');
});

it('preserves full chapter scope, caps input, and rejects malformed UTF-8 or shared backing', () => {
  const a=row(1,1,'a');
  const b={...row(1,2,'b'),chapterIdentifier:'/us/usc/t52/stII/ch1',
    path:'statutes/title-52/chapter-1/section-2.md'};
  const sameLabel=planOwnedCandidateShards([a,b],[a,b],scope);
  expect([...sameLabel.files.keys()]).toEqual(['t52-stI-ch1-01.ndjson','t52-stII-ch1-01.ndjson']);
  for(const edition of ['PL 119-123456','PL 119-162not0155','PL 119-162not155'+'and1'.repeat(40)]) {
    expect(() => planOwnedCandidateShards([a],[a],{...scope,edition})).toThrow('unbound');
  }
  const constrained=' '.repeat(16*1024+1);
  expect(() => verifyOwnedCandidateShards(constrained,sha(constrained),new Map())).toThrow('unbound');
  const blank=Buffer.byteLength(JSON.stringify({id:a.publisherId,path:a.path,markdown:''})+'\n');
  const room=128*1024-blank;
  const edge={...a,bodyMarkdown:'\t'.repeat(Math.floor(room/2))+(room%2?'x':'')};
  const plan=planOwnedCandidateShards([edge],[edge],scope);
  const [name,leaf]=[...plan.files][0]!;
  expect(leaf.length).toBe(128*1024);
  expect(verifyOwnedCandidateShards(plan.receiptRaw,sha(plan.receiptRaw),plan.files).maxWireBytes).toBe(128*1024);
  const beyond={...edge,bodyMarkdown:edge.bodyMarkdown+'x'};
  expect(() => planOwnedCandidateShards([beyond],[beyond],scope)).toThrow('single serialized owner');
  const malformed=Buffer.from(leaf); malformed[0]=0xc0;
  const receipt=JSON.parse(plan.receiptRaw);receipt.shards[0].sha256=sha(malformed);
  const repinned=JSON.stringify(receipt);
  expect(() => verifyOwnedCandidateShards(repinned,sha(repinned),new Map([[name,malformed]]))).toThrow(TypeError);
  const shared=new Uint8Array(new SharedArrayBuffer(leaf.length));shared.set(leaf);
  expect(() => verifyOwnedCandidateShards(plan.receiptRaw,sha(plan.receiptRaw),new Map([[name,shared]])))
    .toThrow('unsupported shared');
});
