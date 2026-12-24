/** Cold aggregate-only title witness, using one bounded existing PreparedSource.
 * All independent results still pass the legacy witness consumer. No source
 * acquisition, publication, arbitrary commands or fallback.
 */
import { lstat, open, realpath, readdir, statfs } from 'node:fs/promises';
import { constants, type BigIntStats } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditClock, auditJson, auditSha, type AuditWriter } from './source-audit-io.js';
import { auditCommand } from './source-audit-process.js';
import { consumeAuditBatchWitnesses, writeAuditBatchChecks, type AuditBatchWitnessOptions, type AuditWitness } from './source-audit-oracle.js';
import type { PreparedAuditBatch } from './source-audit-batch.js';
import type { AuditInventory } from './source-audit-input.js';
import type { RetainedAuditMember } from './source-audit-stream-member.js';

export const TITLE_WITNESS_PROFILE='prepared-source-title/v1' as const;
const helper=fileURLToPath(new URL('../python/private_audit_title_witness.py',import.meta.url));
const MAX_BATCH=32*1024**2,MAX_PLAN=1024**2,MAX_HTML=16*1024**2,RESERVE=2n*1024n**3n;
const stamp=(i:BigIntStats)=>[i.dev,i.ino,i.mode,i.uid,i.gid,i.nlink,i.size,i.mtimeNs,i.ctimeNs].map(String);
const identity=(i:BigIntStats)=>[i.dev,i.ino,i.mode,i.uid,i.gid].map(String);
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
function need(ok:unknown):asserts ok{if(!ok)throw new Error('Private title witness held');}
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const keys=(v:unknown,k:string[]):v is Record<string,unknown>=>object(v)&&Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
const pin=(raw:Buffer)=>({bytes:raw.length,sha256:auditSha(raw)});
function sortedJson(v:unknown):unknown{
  if(Array.isArray(v))return v.map(sortedJson);
  if(object(v))return Object.fromEntries(Object.keys(v).sort().map(k=>[k,sortedJson(v[k])]));
  return v;
}

async function stableRead(path:string,cap:number,immutable=false){
  need(await realpath(path)===path);
  const f=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try {
    const s=await f.stat({bigint:true});
    need(s.isFile()&&s.nlink===1n&&s.uid===BigInt(process.getuid!())&&(s.mode&0o022n)===0n&&
      (!immutable||(s.mode&0o777n)===0o400n)&&s.size>0n&&s.size<=BigInt(cap)&&equal(stamp(s),stamp(await lstat(path,{bigint:true}))));
    const raw=Buffer.alloc(Number(s.size)+1);let total=0;
    while(total<raw.length){const n=(await f.read(raw,total,raw.length-total,total)).bytesRead;if(!n)break;total+=n;}
    need(total===Number(s.size)&&equal(stamp(s),stamp(await f.stat({bigint:true})))&&equal(stamp(s),stamp(await lstat(path,{bigint:true}))));
    return {raw:raw.subarray(0,total),stamp:stamp(s)};
  }finally{await f.close();}
}
async function readPin(path:string,cap:number,immutable=false){const {raw}=await stableRead(path,cap,immutable);return pin(raw);}

type Window={name:string;candidateManifest:{bytes:number;sha256:string};checks:{bytes:number;sha256:string}|null;htmlPins:{bytes:number;sha256:string}|null};
type WindowResult={name:string;checks:number;exitCode:0|1|2|null;bytes:number;sha256:string|null};
const witnessOptions=(p:PreparedAuditBatch):AuditBatchWitnessOptions=>({batch:p.context.name,sourceSha:p.context.source.member.sha256,checks:p.checks,aggregateEditorial:true});
function exactPrepared(p:PreparedAuditBatch){
  const all=p.context.records.map(r=>r.section);
  const emitted=p.rendered.map(x=>x.record.section),held=p.producerHeld.map(x=>x.section);
  need(emitted.length+held.length===all.length&&new Set([...emitted,...held]).size===all.length&&
    [...emitted,...held].every(s=>all.includes(s)));
  const checks=p.rendered.flatMap(({record,checks})=>{
    need(typeof record.section==='string'&&record.identifier===`/us/usc/t${p.context.source.title}/s${record.section}`&&
      (record.storedSha256===null||digest(record.storedSha256)));
    const lanes=record.storedSha256===null?['candidate']:['candidate','stored'];
    need(checks.length===lanes.length);
    checks.forEach((check,i)=>{
      const id=`${record.section}-${lanes[i]}`;
      need(check.id===id&&check.identity===record.identifier&&check.html===`records/${id}.html`&&digest(check.htmlSha256));
    });
    return checks;
  });
  need(equal(checks,p.checks));
}

interface TitleWitnessWindowResult {prepared:PreparedAuditBatch;witnesses:Map<string,AuditWitness>;operationSha256:string;receiptSha256:string}

/** Prepared windows are supplied only by the same live render/accepted-Git pass. */
export async function* auditTitleWitness(writer:AuditWriter,source:AuditInventory,retained:RetainedAuditMember,prepared:PreparedAuditBatch[]):AsyncGenerator<TitleWitnessWindowResult,void,unknown>{
  need(source.schemaVersion==='usct.retained-source-inventory/v2'&&prepared.length>=1&&prepared.length<=256);
  const root=writer.root;
  const checkRoot=async()=>{const d=await lstat(root,{bigint:true});need(d.isDirectory()&&(d.mode&0o777n)===0o700n&&await realpath(root)===root&&equal(identity(d),retained.outputIdentity));};
  const checkInput=async()=>{need(retained.path===join(root,'input.xml')&&retained.sha256===source.member.sha256&&retained.byteLength===source.member.byteLength&&
    equal(stamp(await lstat(retained.path,{bigint:true})),retained.stamp));};
  await checkRoot();await checkInput();
  const inventory=await readPin(join(root,'inventory.stdout.json'),MAX_BATCH);
  const windows:Window[]=[];
  for(const [i,p] of prepared.entries()){
    const name=`batch-${String(i).padStart(4,'0')}`;need(p.context.name===name);
    exactPrepared(p);
    const candidateManifest=await readPin(join(root,name+'-candidate-manifest.json'),2*1024**2);
    if(!p.checks.length){windows.push({name,candidateManifest,checks:null,htmlPins:null});continue;}
    const manifest=await writeAuditBatchChecks(writer,witnessOptions(p));
    const rows=[];
    for(const check of p.checks){
      const s=await lstat(join(root,check.html),{bigint:true});
      need(s.isFile()&&s.nlink===1n&&s.size>0n&&s.size<=BigInt(MAX_HTML));
      rows.push({id:check.id,html:check.html,bytes:Number(s.size),sha256:check.htmlSha256});
    }
    const href=name+'-witness-pins.json';await writer.write(href,auditJson({schema:'usct.private-title-witness-html-pins/v1',rows}));
    windows.push({name,candidateManifest,checks:await readPin(join(root,manifest),MAX_PLAN),htmlPins:await readPin(join(root,href),MAX_PLAN)});
  }
  const fs=await statfs(root,{bigint:true});const free=fs.bavail*fs.bsize-RESERVE;
  const remaining=writer.remaining?.();
  // Retain worker and old-compatible canonical copies. Later per-record writes
  // still use the ordinary quota; no guarantee a large report fits this budget.
  need(typeof remaining==='number'&&Number.isSafeInteger(remaining)&&remaining>0&&free>0n);
  const maxOutputBytes=Math.min(MAX_PLAN+MAX_BATCH*windows.filter(w=>w.checks!==null).length,Math.floor(remaining/2),Number(free/2n));
  need(Number.isSafeInteger(maxOutputBytes)&&maxOutputBytes>0);
  await writer.reserve(maxOutputBytes*2);
  const plan={schema:'usct.private-audit-title-witness-plan/v2',source:{bytes:source.member.byteLength,sha256:source.member.sha256,stamp:retained.stamp,title:source.title,edition:source.releaseLabel},
    rootIdentity:retained.outputIdentity,inventory,windows,maxOutputBytes};
  const raw=Buffer.from(auditJson(plan));need(raw.length<=MAX_PLAN);
  const planSha=auditSha(raw);await writer.write('title-witness-plan.json',raw);
  const started=auditClock();
  const run=await auditCommand('python3',['-B',helper,root,planSha],{maxBuffer:4096,timeout:120000});
  const operationRaw=Buffer.from(auditJson({schema:'usct.private-title-witness-operation/v1',planSha256:planSha,
    elapsedMs:Math.round(auditClock()-started),exitCode:run.code,stdout:{bytes:run.stdout.length,sha256:auditSha(run.stdout)},stderr:{bytes:run.stderr.length,sha256:auditSha(run.stderr)},releaseAuthority:false}));
  const operationSha256=auditSha(operationRaw);
  await writer.write('title-witness-operation.json',operationRaw);
  const operationInitial=await stableRead(join(root,'title-witness-operation.json'),MAX_PLAN);
  need(operationInitial.raw.equals(operationRaw));
  need(run.code!==null&&[0,1,2].includes(run.code)&&run.stdout.length===0&&run.stderr.length===0);
  await checkRoot();await checkInput();
  const out=join(root,'title-witness-result'),d=await lstat(out,{bigint:true});
  need(d.isDirectory()&&d.uid===BigInt(process.getuid!())&&(d.mode&0o777n)===0o700n&&await realpath(out)===out);
  const outId=identity(d),receiptPath=join(out,'receipt.json');
  const receipt=await stableRead(receiptPath,MAX_PLAN,true);
  const v:unknown=JSON.parse(receipt.raw.toString('utf8'));
  need(receipt.raw.equals(Buffer.from(JSON.stringify(sortedJson(v))+'\n')));
  need(keys(v,['schema','planSha256','sourceSha256','windows','exitCode','candidateOnly','releaseAuthority'])&&v.schema==='usct.private-audit-title-witness-result/v1'&&
    v.planSha256===planSha&&v.sourceSha256===source.member.sha256&&v.exitCode===run.code&&v.candidateOnly===true&&v.releaseAuthority===false&&
    Array.isArray(v.windows)&&v.windows.length===prepared.length);
  const receiptSha256=auditSha(receipt.raw);
  const observed:WindowResult[]=[];let total=receipt.raw.length;
  for(const [i,row] of v.windows.entries()){
    const expected=prepared[i]!,name=expected.context.name,count=expected.checks.length;
    need(keys(row,['name','checks','exitCode','bytes','sha256'])&&row.name===name&&row.checks===count);
    if(count===0)need(row.exitCode===null&&row.bytes===0&&row.sha256===null);
    else {
      need(typeof row.exitCode==='number'&&[0,1,2].includes(row.exitCode)&&typeof row.bytes==='number'&&Number.isSafeInteger(row.bytes)&&row.bytes>0&&row.bytes<=MAX_BATCH&&digest(row.sha256));
      total+=row.bytes;
    }
    observed.push(row as unknown as WindowResult);
  }
  need(Math.max(0,...observed.flatMap(w=>w.exitCode===null?[]:[w.exitCode]))===run.code&&total<=maxOutputBytes);
  const expectedNames=['receipt.json',...observed.filter(w=>w.checks>0).map(w=>w.name+'.stdout.json')].sort();
  need(equal((await readdir(out)).sort(),expectedNames));need(await writer.adopt('title-witness-result')===total);
  const resultStamps:Map<string,string[]>=new Map();
  for(const [i,row] of observed.entries()){
    const p=prepared[i]!;exactPrepared(p);
    if(row.checks===0){yield {prepared:p,witnesses:new Map<string,AuditWitness>(),operationSha256,receiptSha256};continue;}
    const name=row.name+'.stdout.json',result=await stableRead(join(out,name),MAX_BATCH,true);
    need(result.raw.length===row.bytes&&auditSha(result.raw)===row.sha256);resultStamps.set(name,result.stamp);
    const witnesses=await consumeAuditBatchWitnesses(writer,witnessOptions(p),{stdout:result.raw,stderr:Buffer.alloc(0),code:row.exitCode});
    yield {prepared:p,witnesses,operationSha256,receiptSha256};
  }
  need(equal(outId,identity(await lstat(out,{bigint:true})))&&equal((await readdir(out)).sort(),expectedNames)&&
    equal(receipt.stamp,stamp(await lstat(receiptPath,{bigint:true})))&&equal(stamp(await lstat(receiptPath,{bigint:true})),receipt.stamp));
  for(const [name,original] of resultStamps)need(equal(stamp(await lstat(join(out,name),{bigint:true})),original));
  const after=await stableRead(receiptPath,MAX_PLAN,true);need(after.raw.equals(receipt.raw)&&equal(after.stamp,receipt.stamp));
  const operationAfter=await stableRead(join(root,'title-witness-operation.json'),MAX_PLAN);
  need(operationAfter.raw.equals(operationRaw)&&equal(operationAfter.stamp,operationInitial.stamp));
  await checkRoot();await checkInput();
}
