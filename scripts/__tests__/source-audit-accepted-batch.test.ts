import { test, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { acceptedAuditBytes } from '../lib/source-audit-input.js';
import { acceptedAuditBatch, parseAcceptedBlobs } from '../lib/source-audit-accepted-batch.js';

function oid(b:Buffer){return createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex');}
function frame(b:Buffer){return Buffer.concat([Buffer.from(`${oid(b)} blob ${b.length}\n`),b,Buffer.from('\n')]);}
const path=(n:number)=>`statutes/title-18/chapter-1/section-${n}.md`;

test('actual invented Git batch preserves immutable accepted bytes, modes, order and absence',async()=>{
  const root=mkdtempSync(join(tmpdir(),'invented-accepted-git-'));
  const git=(...args:string[])=>execFileSync('git',['-C',root,...args],{encoding:'utf8'});
  try{
    git('init','--object-format=sha1','-q');git('config','user.name','Invented');git('config','user.email','invented@example.invalid');
    mkdirSync(dirname(join(root,path(1))),{recursive:true});
    const known=Array.from({length:18},(_,i)=>i===0?Buffer.alloc(0):i===1?Buffer.from([0,255,10,13,0]):Buffer.from(i%2?'invented\n\n':'same invented blob\n'));
    for(const [i,b] of known.entries())writeFileSync(join(root,path(i+1)),b);
    symlinkSync('section-1.md',join(root,path(20)));
    mkdirSync(join(root,path(21)));writeFileSync(join(root,path(21),'child'),'invented');
    writeFileSync(join(root,path(22)),Buffer.alloc(2*1024**2,65));
    writeFileSync(join(root,path(23)),Buffer.alloc(2*1024**2+1,66));
    git('add','--all');git('update-index','--chmod=+x','--',path(2));git('commit','-qm','invented fixture');
    const commit=git('rev-parse','HEAD').trim();
    git('update-index','--add','--cacheinfo',`160000,${commit},${path(24)}`);git('commit','-qm','invented gitlink');
    const ref=git('rev-parse','HEAD').trim();
    writeFileSync(join(root,path(1)),'uncommitted mutation');
    git('add','--',path(1));git('commit','-qm','new head not selected');
    const paths=[path(18),path(19),...known.slice(0,-1).map((_,i)=>path(i+1)),path(22)];
    const old:(Buffer|null)[]=[];
    for(const p of paths)old.push(await acceptedAuditBytes(root,ref,p));
    const actual=await acceptedAuditBatch(root,ref,paths);
    expect(actual.bytes).toEqual(old);
    expect(actual.bytes[0]).toEqual(known[17]);expect(actual.bytes[1]).toBeNull();
    expect(actual.bytes[2]).toEqual(known[0]);expect(actual.bytes[3]).toEqual(known[1]);
    expect(actual.observation.records).toBe(paths.length);
    expect(actual.observation.gitInvocations).toBe(2+Math.ceil((paths.length-1)/8));
    expect(actual.observation.blobBytes).toBe(old.reduce((n,b)=>n+(b?.length??0),0));
    expect(actual.observation.elapsedNs).toBeGreaterThan(0n);
    for(const bad of [path(20),path(21),path(23),path(24)]){
      await expect(acceptedAuditBytes(root,ref,bad)).rejects.toThrow();
      await expect(acceptedAuditBatch(root,ref,[path(1),bad])).rejects.toThrow();
    }
    await expect(acceptedAuditBatch(root,ref,[path(1),path(1)])).rejects.toThrow();
    await expect(acceptedAuditBatch(root,ref,[path(1)+'\nHEAD:secret'])).rejects.toThrow();
    await expect(acceptedAuditBatch(root,'HEAD',[path(1)])).rejects.toThrow();
    await expect(acceptedAuditBatch(root,ref+'\n',[path(1)])).rejects.toThrow();
    expect((await acceptedAuditBatch(root,ref,[path(99)])).bytes).toEqual([null]);
  }finally{rmSync(root,{recursive:true,force:true});}
},120000);

test('bounded binary batch framing rejects stale and malformed results',()=>{
  const a=Buffer.from([0,10,255]),b=Buffer.alloc(0),good=Buffer.concat([frame(a),frame(b),frame(a)]);
  expect(parseAcceptedBlobs(good,[oid(a),oid(b),oid(a)])).toEqual([a,b,a]);
  const malformed=[
    good.subarray(0,-1),Buffer.concat([good,Buffer.from('x')]),
    Buffer.concat([Buffer.from(`${oid(a)} blob 03\n`),a,Buffer.from('\n'),frame(b),frame(a)]),
    Buffer.concat([Buffer.from(`${oid(a)} tree 3\n`),a,Buffer.from('\n'),frame(b),frame(a)]),
    Buffer.concat([Buffer.from(`${oid(a)} blob 2097153\n`),a,Buffer.from('\n'),frame(b),frame(a)]),
    Buffer.concat([Buffer.from(`${oid(a)} missing\n`),frame(b),frame(a)]),
    Buffer.concat([Buffer.from(`${oid(a)} blob 3\n`),Buffer.from([0,10,254]),Buffer.from('\n'),frame(b),frame(a)]),
  ];
  for(const raw of malformed)expect(()=>parseAcceptedBlobs(raw,[oid(a),oid(b),oid(a)])).toThrow();
  expect(()=>parseAcceptedBlobs(good,[oid(b),oid(a),oid(a)])).toThrow();
  expect(()=>parseAcceptedBlobs(good,[oid(a)+'\n',oid(b),oid(a)])).toThrow();
  expect(()=>parseAcceptedBlobs(Buffer.alloc(0),[])).toThrow();
  expect(()=>parseAcceptedBlobs(good,Array(9).fill(oid(a)))).toThrow();
});
