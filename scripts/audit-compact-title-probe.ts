/** Explicit invented-only compact probe CLI; not the normal audit entry.
 * Final report and actual source authorization remain held.
 */
import { constants,type BigIntStats } from 'node:fs';
import { open,lstat,realpath } from 'node:fs/promises';
import { basename,dirname,isAbsolute,resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { auditSha } from './lib/source-audit-io.js';
import { auditCompactTitleProbe,type SourceAuditOptions } from './lib/source-audit.js';
import type { CompactTitleRuntime } from './lib/source-audit-title-witness.js';
const HEX=/^[a-f0-9]{64}$/;
function need(v:unknown):asserts v{if(!v)throw new Error('Private invented compact probe held');}
const keys=(v:unknown,k:string[]):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(' ')===k.slice().sort().join(' ');
const stamp=(s:BigIntStats)=>[s.dev,s.ino,s.mode,s.uid,s.gid,s.nlink,s.size,s.mtimeNs,s.ctimeNs].map(String).join(':');
async function control(path:string,pin:string){
  need(isAbsolute(path)&&await realpath(path)===path&&HEX.test(pin));
  const root=dirname(path);need(/^invented-compact-title-probe-[A-Za-z0-9_-]+$/.test(basename(root))&&await realpath(root)===root);
  const d=await lstat(root,{bigint:true});need(d.isDirectory()&&(d.mode&0o777n)===0o700n&&d.uid===BigInt(process.getuid!()));
  const f=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
    const a=await f.stat({bigint:true});need(a.isFile()&&a.uid===d.uid&&a.nlink===1n&&(a.mode&0o777n)===0o400n&&a.size>0n&&a.size<=65536n);
    const raw=Buffer.alloc(Number(a.size)+1);let total=0;
    while(total<raw.length){const n=(await f.read(raw,total,raw.length-total,total)).bytesRead;if(!n)break;total+=n;}
    const b=raw.subarray(0,total);need(total===Number(a.size)&&auditSha(b)===pin&&stamp(a)===stamp(await f.stat({bigint:true}))&&stamp(a)===stamp(await lstat(path,{bigint:true})));
    const v:unknown=JSON.parse(b.toString('utf8'));
    need(keys(v,['schema','purpose','options','runtime','candidateOnly','releaseAuthority','finalReportHeld'])&&v.candidateOnly===true&&v.releaseAuthority===false);
    const final=v.schema==='usct.private-compact-title-final-proof-control/v1'&&v.purpose==='invented-only-private-compact-final-proof/v1'&&v.finalReportHeld===false;
    need(final||v.schema==='usct.private-compact-title-probe-control/v1'&&v.purpose==='invented-only-private-compact-title-probe/v1'&&v.finalReportHeld===true);
    const o=v.options;need(keys(o,['inventory','archive','dataRepository','acceptedRef','generatedAt','outputDirectory','all','titleProducer','acceptedGitBatch','parseOnceTitleWitness','shardedReport','streamArchiveStamp']));
    for(const k of ['all','titleProducer','acceptedGitBatch','parseOnceTitleWitness','shardedReport'])need(o[k]===true);
    for(const k of ['inventory','archive','dataRepository','outputDirectory']){
      const x=o[k];need(typeof x==='string'&&isAbsolute(x)&&resolve(x)===x&&x.startsWith(root+'/')&&x!==path);
      if(k==='outputDirectory')need(await realpath(dirname(x))===dirname(x)&&dirname(x)===root);
      else need(await realpath(x)===x);
    }
    need(typeof o.acceptedRef==='string'&&/^[a-f0-9]{40}$/.test(o.acceptedRef)&&typeof o.generatedAt==='string'&&typeof o.streamArchiveStamp==='string');
    need(keys(v.runtime,['executable','executablePin','pythonFiles'])&&typeof v.runtime.executable==='string'&&isAbsolute(v.runtime.executable));
    return {options:o as unknown as SourceAuditOptions,runtime:v.runtime as unknown as CompactTitleRuntime,...(final?{finalProof:'invented-private-v3' as const}:{})};
  }finally{await f.close();}
}
export async function main(args=process.argv.slice(2)):Promise<number>{
  try{
    need(args.length===2);
    const c=await control(args[0]!,args[1]!);
    const result=await auditCompactTitleProbe(c.options,c.runtime,c.finalProof);
    console.log(JSON.stringify(result));return result.operationalFailures?2:1; // never final success
  }catch{console.error('Private invented compact probe held');return 2;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().then(code=>{process.exitCode=code;});
