/** Explicit aggregate-only selected member streaming into the existing audit writer.
 * Exact externally reviewed archive stamp is carried as decimal strings.
 * No release or acquisition authority, no full XML stdout or transport buffer.
 */
import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BigIntStats } from 'node:fs';
import type { AuditInventory } from './source-audit-input.js';
import type { IssuedActualCompactAdmission } from './source-audit-compact-actual-admission.js';
import type { AuditWriter } from './source-audit-io.js';
import { auditCommand } from './source-audit-process.js';

export const STREAM_MEMBER_PROFILE = 'selected-stream-file/v1' as const;
const helper=fileURLToPath(new URL('../python/private_audit_member_materialize.py',import.meta.url));
function need(condition:unknown):asserts condition {if(!condition)throw new Error('Private selected member custody held');}
const stamp=(s:BigIntStats)=>[s.dev,s.ino,s.mode,s.uid,s.gid,s.nlink,s.size,s.mtimeNs,s.ctimeNs].map(String);
const directory=(s:BigIntStats)=>[s.dev,s.ino,s.mode,s.uid,s.gid].map(String);
const exact=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const decimal=(v:unknown,n:number):v is string[]=>Array.isArray(v)&&v.length===n&&v.every(x=>typeof x==='string'&&/^(?:0|[1-9][0-9]{0,24})$/.test(x));
export interface RetainedAuditMember {path:string;stamp:string[];outputIdentity:string[];receiptSha256:string;byteLength:number;sha256:string}
function dirOk(s:BigIntStats){return s.isDirectory()&&s.uid===BigInt(process.getuid!())&&(s.mode&0o777n)===0o700n;}
function leafOk(s:BigIntStats){return s.isFile()&&s.nlink===1n&&s.uid===BigInt(process.getuid!())&&(s.mode&0o777n)===0o400n;}

/** Metadata-only parent join. Python independently verifies retained EOF/CRC/SHA. */
export async function materializeAuditMember(writer:AuditWriter,archiveName:string,source:AuditInventory,archiveStampRaw:string,admission?:IssuedActualCompactAdmission):Promise<RetainedAuditMember> {
  if(admission){
    const {actualPythonForIssuedAdmission}=await import('./source-audit-compact-actual-admission.js');
    await actualPythonForIssuedAdmission(admission);
    need(admission.source===source&&admission.options.archive===archiveName&&admission.outputDirectory===writer.root&&admission.options.streamArchiveStamp===archiveStampRaw);
  }
  need(source.schemaVersion==='usct.retained-source-inventory/v2');
  const archiveStamp:unknown=JSON.parse(archiveStampRaw);
  need(decimal(archiveStamp,9)&&JSON.stringify(archiveStamp)===archiveStampRaw);
  const archive=resolve(archiveName),root=writer.root;
  need(await realpath(archive)===archive&&await realpath(root)===root);
  const a=await lstat(archive,{bigint:true}),d=await lstat(root,{bigint:true});
  need(a.isFile()&&a.nlink===1n&&exact(stamp(a),archiveStamp)&&a.size===BigInt(source.archive.byteLength)&&dirOk(d));
  const outputIdentity=directory(d);
  await writer.reserve(source.member.byteLength);
  const python=admission?await (await import('./source-audit-compact-actual-admission.js')).actualPythonForIssuedAdmission(admission):'python3';
  const result=await auditCommand(python,['-B',helper,'--archive',archive,'--output',root,
    '--archive-bytes',String(source.archive.byteLength),'--archive-sha256',source.archive.sha256,
    '--archive-stamp',archiveStampRaw,'--archive-entries',String(source.selection.archiveEntries),
    '--member',source.member.name,'--member-bytes',String(source.member.byteLength),'--member-sha256',source.member.sha256,
    '--member-crc32',source.selection.memberCrc32,'--output-identity',JSON.stringify(outputIdentity)],{maxBuffer:8192,timeout:30000});
  need(result.code===0&&result.stderr.length===0&&result.stdout.length>0&&result.stdout.length<=8192);
  const value:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(result.stdout));
  need(value!==null&&typeof value==='object'&&!Array.isArray(value));
  const retained=(value as {retained?:{stamp?:unknown}}).retained;
  need(retained!==null&&typeof retained==='object'&&decimal(retained.stamp,9));
  const expected={archive:{bytes:source.archive.byteLength,entries:source.selection.archiveEntries,sha256:source.archive.sha256},
    archiveStamp,candidateOnly:true,member:{bytes:source.member.byteLength,crc32:source.selection.memberCrc32,name:source.member.name,sha256:source.member.sha256},
    originalMemberEofVerified:true,outerCustodyVerified:true,outputIdentity,publisherAcquisitionVerified:false,releaseAuthority:false,
    retained:{name:'input.xml',stamp:retained.stamp},retainedReadbackVerified:true,schema:'usct.private-audit-selected-materialization-transport/v1'};
  need(result.stdout.equals(Buffer.from(JSON.stringify(expected)+'\n')));
  const path=join(root,'input.xml'),f=await lstat(path,{bigint:true}),afterDir=await lstat(root,{bigint:true});
  need(leafOk(f)&&f.size===BigInt(source.member.byteLength)&&exact(stamp(f),retained.stamp)&&
    dirOk(afterDir)&&exact(directory(afterDir),outputIdentity)&&exact(stamp(await lstat(archive,{bigint:true})),archiveStamp));
  need(await writer.adopt('input.xml')===source.member.byteLength);
  await writer.write('input-materialization.json',result.stdout);
  return {path,stamp:retained.stamp,outputIdentity,receiptSha256:createHash('sha256').update(result.stdout).digest('hex'),byteLength:source.member.byteLength,sha256:source.member.sha256};
}

/** Exact final transport pin with no 128 MiB input Buffer. */
export async function hashRetainedAuditMember(pin:RetainedAuditMember):Promise<{byteLength:number;sha256:string}> {
  need(await realpath(pin.path)===pin.path);
  const root=dirname(pin.path),d=await lstat(root,{bigint:true});
  need(dirOk(d)&&exact(directory(d),pin.outputIdentity));
  const file=await open(pin.path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
    const before=await file.stat({bigint:true});
    need(leafOk(before)&&before.size===BigInt(pin.byteLength)&&exact(stamp(before),pin.stamp)&&
      exact(stamp(await lstat(pin.path,{bigint:true})),pin.stamp));
    const hash=createHash('sha256'),buf=Buffer.alloc(65536);let count=0;
    for(;;){
      const n=(await file.read(buf,0,Math.min(buf.length,pin.byteLength-count+1),count)).bytesRead;
      if(!n)break;
      count+=n;need(count<=pin.byteLength);hash.update(buf.subarray(0,n));
    }
    const sha256=hash.digest('hex');
    need(count===pin.byteLength&&sha256===pin.sha256&&exact(stamp(await file.stat({bigint:true})),pin.stamp)&&
      exact(stamp(await lstat(pin.path,{bigint:true})),pin.stamp)&&exact(directory(await lstat(root,{bigint:true})),pin.outputIdentity));
    return {byteLength:count,sha256};
  }finally{await file.close();}
}
