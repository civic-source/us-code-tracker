/** Derived-only bounded private driver; external independent stage/purpose and owned-process review required. */
import {Buffer} from 'node:buffer';
import {openSync,closeSync,readSync,fstatSync,lstatSync,constants} from 'node:fs';
import {createHash} from 'node:crypto';
import process from 'node:process';
import {fileURLToPath,URL} from 'node:url';

const root=fileURLToPath(new URL('.',import.meta.url));
const H=b=>createHash('sha256').update(b).digest('hex');
const canon=v=>JSON.stringify(v,(_k,x)=>x!==null&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
const exact=(x,ks)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const digest=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.exec(x)?.[0]===x;
const need=x=>{if(!x)throw Error('private derived held');};
const flags=['censusAuthority','roleAuthority','routeAuthority','searchAuthority','releaseAuthority'];
const PHASES=new Set(['derived-input-held','derived-envelope-held','derived-frame-held','derived-ast-preimage-held','derived-survey-held','derived-dto-held']);
const stamp=s=>[s.dev,s.ino,s.mode,s.uid,s.gid,s.nlink,s.size,s.mtimeNs,s.ctimeNs].map(String).join(':');
const files={selection:['selection.json',8192],roster:['roster.ndjson',1048576],census:['census.json',4096],
 witness:['coordinate-witness.json',2097152],scopes:['scopes.json',65536],inventory:['inventory.json',1048576],
 expected:['expected.json',16384],etReceipt:['et-receipt.json',16384],candidateReceipt:['candidate-receipt.json',16384]};
function leaf(name,cap,pin,width){
 need(digest(pin)); const path=root+name,fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const s=fstatSync(fd,{bigint:true});need(s.isFile()&&s.nlink===1n&&(s.mode&0o777n)===0o400n&&s.size>0n&&s.size<=BigInt(cap)&&
       (width===null||s.size===BigInt(width))&&stamp(s)===stamp(lstatSync(path,{bigint:true})));
  const data=Buffer.alloc(Number(s.size)+1);let n=0;
  while(n<data.length){const k=readSync(fd,data,n,data.length-n,null);if(!k)break;n+=k;}
  const bytes=data.subarray(0,n);need(n===Number(s.size)&&H(bytes)===pin&&stamp(s)===stamp(fstatSync(fd,{bigint:true}))&&stamp(s)===stamp(lstatSync(path,{bigint:true})));
  const raw=bytes.toString('utf8');need(Buffer.from(raw,'utf8').equals(bytes));return raw;
 }finally{closeSync(fd);}
}
function pin(p,cap){need(exact(p,['bytes','sha256'])&&Number.isSafeInteger(p.bytes)&&p.bytes>0&&p.bytes<=cap&&digest(p.sha256));}
const candidateFlags=Object.fromEntries(flags.map(k=>[k,false]));
let phase='derived-control-held',controlSha256=null;
try{
 need(process.argv.length===3&&digest(process.argv[2]));controlSha256=process.argv[2];
 const raw=leaf('control.json',16384,controlSha256,null),c=JSON.parse(raw);
 need(canon(c)===raw&&exact(c,['schema','inputs','frames','expectedOwners','nativeOwners','purposeReviewSha256','candidatePostflightSha256','candidateTerminalSha256'])&&
      c.schema==='usct.private-derived-batch-control/v1'&&exact(c.inputs,Object.keys(files))&&
      [c.purposeReviewSha256,c.candidatePostflightSha256,c.candidateTerminalSha256].every(digest)&&
      Number.isSafeInteger(c.nativeOwners)&&c.nativeOwners>=1&&c.nativeOwners<=4096&&
      Array.isArray(c.expectedOwners)&&c.expectedOwners.length>=1&&c.expectedOwners.length<=8&&Array.isArray(c.frames)&&c.frames.length===c.expectedOwners.length);
 let last=-1,total=0;
 for(const x of c.expectedOwners){
  need(exact(x,['owner','ownerOrdinal','scopeSha256','modelBytes','modelSha256'])&&typeof x.owner==='string'&&
    /^id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.exec(x.owner)?.[0]===x.owner&&
    Number.isSafeInteger(x.ownerOrdinal)&&x.ownerOrdinal>last&&x.ownerOrdinal<c.nativeOwners&&
    Number.isSafeInteger(x.modelBytes)&&x.modelBytes>0&&x.modelBytes<=32768&&digest(x.scopeSha256)&&digest(x.modelSha256));
  last=x.ownerOrdinal;total+=x.modelBytes;need(total<=65536);
 }
 phase='derived-stage-leaf-held';
 const input={};
 for(const [key,[name,cap]] of Object.entries(files)){
  const p=c.inputs[key];pin(p,cap);input[key]={raw:leaf(name,cap,p.sha256,p.bytes),sha256:p.sha256};
 }
 input.frames=c.frames.map((p,i)=>{
  const name='frame-'+String(i).padStart(4,'0')+'.json';
  need(exact(p,['name','bytes','sha256'])&&p.name===name);pin({bytes:p.bytes,sha256:p.sha256},65536);
  return {name,raw:leaf(name,65536,p.sha256,p.bytes),sha256:p.sha256};
 });
 phase='derived-runtime-start-held';
 const {diagnosePrivateRetainedNotesBatch:diagnose}=await import('./private-retained-notes-batch-join.mjs');
 need(typeof diagnose==='function');
 phase='derived-join-held';
 const outcome=diagnose(input);
 if(exact(outcome,['ok','phase'])&&outcome.ok===false&&PHASES.has(outcome.phase)){phase=outcome.phase;need(false);}
 need(exact(outcome,['ok','result'])&&outcome.ok===true);
 phase='derived-result-envelope-held';
 const result=outcome.result;
 need(result.candidateOnly===true&&flags.every(k=>result[k]===false)&&Array.isArray(result.matched)&&result.matched.length===c.expectedOwners.length&&
   result.survey.rows.length===c.nativeOwners&&result.survey.stageEligible===false&&result.survey.releaseEligible===false);
 const wanted=new Set(c.expectedOwners.map(x=>x.ownerOrdinal));
 need(result.survey.rows.every((r,i)=>r.ordinal===i&&r.lanes.notes===(wanted.has(i)?'matched':'not-examined')&&
   ['operative','credit','label'].every(k=>r.lanes[k]==='not-examined')));
 for(const [i,m] of result.matched.entries()){
  const x=c.expectedOwners[i],v=m.binding;
  need(Object.keys(x).every(k=>v[k]===x[k])&&Buffer.byteLength(m.modelRaw)===x.modelBytes&&H(m.modelRaw)===x.modelSha256&&Array.isArray(m.content));
 }
 phase='derived-packet-held';
 const packet=canon({schema:'usct.private-derived-batch-result/v1',controlSha256,result,candidateOnly:true,...candidateFlags});
 need(Buffer.byteLength(packet)<=65536);
 process.stdout.write(packet);
}catch{
 // Never print exception text, partial model or raw diagnostics. An outer
 // collector must bind the actual control hash, true exit31 and empty stderr.
 process.exitCode=31;
 if(controlSha256!==null)process.stdout.write(canon({schema:'usct.private-derived-batch-held/v1',controlSha256,phase,candidateOnly:true,...candidateFlags}));
}
