import { createHash } from 'node:crypto';
import { chmodSync, closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, mkdtempSync,
  openSync, readFileSync, readlinkSync, readdirSync, realpathSync, renameSync, rmSync, symlinkSync,
  writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { planOwnedCandidateShards, verifyOwnedCandidateShards } from '../lib/owned-candidate-shards.js';
import { materializeOwnedCandidateShards } from '../lib/owned-candidate-shard-materializer.js';

const fault=vi.hoisted(()=>({beforeLink:undefined as undefined|((src:string,dst:string)=>void)}));
vi.mock('node:fs',async importOriginal=>{
  const real=await importOriginal<typeof import('node:fs')>();
  return {...real,linkSync(src:string,dst:string) {
    fault.beforeLink?.(src,dst);
    return real.linkSync(src,dst);
  }};
});
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
function readHeldMarker(path:string) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const identity = fstatSync(fd);
    expect(identity.isFile()).toBe(true);
    expect(identity.size).toBeGreaterThan(0);
    expect(identity.size).toBeLessThanOrEqual(32 * 1024);
    const raw = readFileSync(fd);
    expect(raw.length).toBe(identity.size);
    return {raw, dev:identity.dev, ino:identity.ino};
  } finally {
    closeSync(fd);
  }
}
const choose=()=> {
  const row={publisherId:'id00000000-0000-0000-0000-000000000001',identifier:'/us/usc/t52/s1',
    chapterIdentifier:'/us/usc/t52/stI/ch1',path:'statutes/title-52/chapter-1/section-1.md',
    sourceStatus:null,bodyMarkdown:'private synthetic prose\n'};
  const p=planOwnedCandidateShards([row],[row],
    {edition:'PL 119-162not155',memberSha256:'a'.repeat(64),inventorySha256:'b'.repeat(64)});
  return {...p,pin:sha(p.receiptRaw)};
};
const enclosing=(f:(parent:string)=>void)=>{
  const root=mkdtempSync(join(realpathSync(tmpdir()),'owned-shard-materializer-vitest-'));
  try{f(root);} finally {rmSync(root,{recursive:true,force:true});}
};

it.skipIf(process.platform!=='linux')('exposes only independently verified shard materialization; never clobbers completed data',()=>enclosing(root=>{
  const p=choose();
  const run=()=>materializeOwnedCandidateShards(root,p.receiptRaw,p.pin,p.files);
  const result=run();
  expect(result).toMatchObject({candidateOnly:true,releaseEligible:false,owners:1,shards:1,receiptSha256:p.pin});
  expect(readdirSync(root).sort()).toEqual(['complete.json',result.directory].sort());
  const marker=join(root,'complete.json'), stage=join(root,result.directory);
  const before=readHeldMarker(marker);
  const content=JSON.parse(before.raw.toString('utf8'));
  expect(content).toEqual({schema:'usct.private-owned-body-shards-completion/v1',candidateOnly:true,
    releaseEligible:false,directory:result.directory,receiptSha256:p.pin,receiptRaw:p.receiptRaw});
  expect(readHeldMarker(join(stage,'complete.json'))).toEqual(before);
  const name=[...p.files.keys()][0]!;
  expect(readdirSync(stage).sort()).toEqual(['complete.json',name].sort());
  const witness=verifyOwnedCandidateShards(content.receiptRaw,p.pin,new Map([[name,readFileSync(join(stage,name))]]));
  expect(witness.owners).toBe(1);
  expect(run).toThrow(/EEXIST/);
  expect(readHeldMarker(marker)).toEqual(before);
  expect(readdirSync(root).sort()).toEqual(['complete.json',result.directory].sort());
}));

it.skipIf(process.platform!=='linux')('refuses bad proof, redirected roots, cancellation and occupied symlink/directory without adoption',()=>enclosing(root=>{
  const p=choose();
  const invoke=(place:string, pin=p.pin, signal?:AbortSignal)=>
    materializeOwnedCandidateShards(place,p.receiptRaw,pin,p.files,signal);
  const owned=join(root,'owned'), redirect=join(root,'redirect');
  mkdirSync(owned,{mode:0o700});
  symlinkSync(owned,redirect);
  expect(()=>invoke(redirect)).toThrow('canonical Linux private scratch');
  expect(()=>invoke(owned,'0'.repeat(64))).toThrow('unbound detached shard receipt');
  const cancel=new AbortController();cancel.abort();
  expect(()=>invoke(owned,p.pin,cancel.signal)).toThrow();
  expect(readdirSync(owned)).toEqual([]);
  const outside=join(root,'outside'), marker=join(owned,'complete.json');
  writeFileSync(outside,'existing');
  symlinkSync(outside,marker);
  expect(()=>invoke(owned)).toThrow(/EEXIST/);
  expect(readlinkSync(marker)).toBe(outside);
  expect(readFileSync(outside,'utf8')).toBe('existing');
  expect(readdirSync(owned)).toEqual(['complete.json']);
  const another=join(root,'another');mkdirSync(another,{mode:0o700});
  mkdirSync(join(another,'complete.json'));
  expect(()=>invoke(another)).toThrow(/EEXIST/);
  expect(lstatSync(join(another,'complete.json')).isDirectory()).toBe(true);
  expect(readdirSync(another)).toEqual(['complete.json']);
}));

it.skipIf(process.platform!=='linux')('rejects special root mode and detects an ancestor moved during the atomic link',()=>enclosing(root=>{
  const p=choose(), a=join(root,'ancestor'), owned=join(a,'owned');
  mkdirSync(a);mkdirSync(owned,{mode:0o700});
  chmodSync(owned,0o1700);
  expect(()=>materializeOwnedCandidateShards(owned,p.receiptRaw,p.pin,p.files)).toThrow('owned mode 0700');
  chmodSync(owned,0o700);
  const moved=join(root,'moved');
  fault.beforeLink=()=>renameSync(a,moved);
  try {
    expect(()=>materializeOwnedCandidateShards(owned,p.receiptRaw,p.pin,p.files)).toThrow('custody changed after link');
  } finally {fault.beforeLink=undefined;}
  expect(readdirSync(join(moved,'owned'))).toEqual([]);
  expect(existsSync(owned)).toBe(false);
}));

it.skipIf(process.platform!=='linux')('does not clean up an unexpected replacement leaf',()=>enclosing(root=>{
  const p=choose(), name=[...p.files.keys()][0]!, moved=join(root,'detached-original');
  fault.beforeLink=(src)=>{
    const leaf=join(src,'..',name);
    renameSync(leaf,moved);
    writeFileSync(leaf,'not owned by materializer',{flag:'wx',mode:0o600});
    throw Error('deterministic late fault');
  };
  try {
    expect(()=>materializeOwnedCandidateShards(root,p.receiptRaw,p.pin,p.files)).toThrow('deterministic late fault');
  } finally {fault.beforeLink=undefined;}
  expect(existsSync(join(root,'complete.json'))).toBe(false);
  const stage=readdirSync(root).find(n=>n.startsWith('owner-shards-'))!;
  expect(readdirSync(join(root,stage))).toEqual([name]);
  expect(readFileSync(join(root,stage,name),'utf8')).toBe('not owned by materializer');
  expect(readFileSync(moved)).toEqual(p.files.get(name));
}));
