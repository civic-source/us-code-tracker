/** Private V3 retained-result consumer. Does not invoke a producer, renderer,
 * publisher archive, Git working tree or source parser. Source identity and
 * accepted path expectations arrive separately from the owned child capture.
 * The caller must establish true outer wait provenance and freeze all pins.
 */
import {constants,type BigIntStats} from 'node:fs';
import {open,lstat,realpath} from 'node:fs/promises';
import {join,resolve,isAbsolute} from 'node:path';
import {auditSha} from './source-audit-io.js';
import {verifyCompactShardedIndex,verifyShardedGitMetrics,type CompactShardedHeader} from './source-audit-sharded-report.js';
import {withCompactLogicalTransport,COMPACT_PROFILE,type CompactLogicalSpec} from './source-audit-compact-logical-transport.mjs';
import type {AuditSourceRecord} from './source-audit-oracle.js';
type Pin={byteLength:number;sha256:string};
type Raw={raw:Buffer;pin:Pin};
type Obj=Record<string,unknown>;
const HEX=/^[a-f0-9]{64}$/;
const REF=/^[a-f0-9]{40}$/;
const MAX=16*1024**3,INDEX_CAP=1024**2,LEAF_CAP=32*1024**2,ROWS=200000;
const integer=(v:unknown,max=Number.MAX_SAFE_INTEGER):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=max;
const hash=(v:unknown):v is string=>typeof v==='string'&&HEX.test(v);
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const keys=(v:unknown,k:string[]):v is Obj=>!!v&&typeof v==='object'&&!Array.isArray(v)&&same(Object.keys(v).sort(),k.slice().sort());
const pin=(v:unknown,cap=MAX):v is Pin=>keys(v,['byteLength','sha256'])&&integer(v.byteLength,cap)&&hash(v.sha256);
function need(v:unknown):asserts v{if(!v)throw new Error('Private compact outer postflight held');}
const stamp=(s:BigIntStats)=>[s.dev,s.ino,s.mode,s.uid,s.gid,s.nlink,s.size,s.blocks,s.mtimeNs,s.ctimeNs].map(String).join(':');
const ident=(s:BigIntStats)=>[s.dev,s.ino,s.mode,s.uid,s.gid].map(String).join(':');
const materializedStamp=(s:BigIntStats)=>[s.dev,s.ino,s.mode,s.uid,s.gid,s.nlink,s.size,s.mtimeNs,s.ctimeNs].map(String);
const decimalStamp=(v:unknown,n:number):v is string[]=>Array.isArray(v)&&v.length===n&&v.every(x=>typeof x==='string'&&/^(?:0|[1-9][0-9]*)$/.test(x)&&x.length<=24);
const rawPin=(b:Buffer)=>({byteLength:b.length,sha256:auditSha(b)});
function pathOK(v:unknown):v is string{return typeof v==='string'&&v.length>0&&v.length<=250&&/^[A-Za-z0-9_.\/-]+$/.test(v)&&!v.startsWith('/')&&v.split('/').every(x=>x&&x!=='.'&&x!=='..');}
function parse(b:Buffer,cap:number):any{need(b.length>0&&b.length<=cap);const value=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(b);need(!value.startsWith('\uFEFF'));return JSON.parse(value);}
/** Capture records use compact JSON; the existing Python owner emits a sorted\n * insertion order plus LF, while prior invented capture records omit LF.\n * Exact reserialization rejects recursively duplicated keys and alternate\n * encodings, without changing V3 semantic pretty-JSON file formats. */
function pinned(r:Raw,cap:number,lfRequired=false){need(pin(r.pin,cap)&&r.raw.length===r.pin.byteLength&&auditSha(r.raw)===r.pin.sha256);const v=parse(r.raw,cap),canonical=Buffer.from(JSON.stringify(v)),lf=Buffer.concat([canonical,Buffer.from('\n')]);need(r.raw.equals(lf)||!lfRequired&&r.raw.equals(canonical));return v;}
function matchRaw(r:Raw,cap:number){need(pin(r.pin,cap)&&same(rawPin(r.raw),r.pin));}
export interface CompactExternalCapture {
  scope:Raw; attempt:Raw; wait:Raw; terminal:Raw; outer:Raw; stdout:Raw; stderr:Raw;
}
/** Pure transport join. Raw hashes are separately supplied by the trusted
 * external custody caller; compatibility deliberately mirrors the existing
 * owned supervisor's fixed attempt, true direct wait and terminal fields.
 * This function does not attest to whoever supplied those pinned records.
 */
export function compactOuterCapture(c:CompactExternalCapture){
  const s=pinned(c.scope,32768),a=pinned(c.attempt,65536),w=pinned(c.wait,4096),t=pinned(c.terminal,4096),o=pinned(c.outer,4096),r=pinned(c.stdout,65536,true);
  matchRaw(c.stderr,0);
  need(keys(s,['schema','purpose','cohortSha256','scopeKey','reviewSha256','recipeSha256','sourceInventorySha256','archiveStamp','sourceSha256','memberBytes','title','edition','acceptedRef','acceptedPathsSha256','generatedAt','outputRoot','outputRootIdentity','argv','cwd','candidateOnly','releaseAuthority'])
    &&s.schema==='usct.private-compact-outer-scope/v1'&&s.purpose==='private-compact-report-only/v1'&&s.candidateOnly===true&&s.releaseAuthority===false
    &&['cohortSha256','scopeKey','reviewSha256','recipeSha256','sourceInventorySha256','sourceSha256','acceptedPathsSha256'].every(k=>hash(s[k]))
    &&decimalStamp(s.archiveStamp,9)&&integer(s.memberBytes,128*1024**2)&&s.memberBytes>0&&typeof s.title==='string'&&/^[1-9][0-9]?$/.test(s.title)&&typeof s.edition==='string'
    &&typeof s.acceptedRef==='string'&&REF.test(s.acceptedRef)&&typeof s.generatedAt==='string'&&typeof s.outputRoot==='string'&&isAbsolute(s.outputRoot)&&resolve(s.outputRoot)===s.outputRoot
    &&typeof s.outputRootIdentity==='string'&&/^[0-9]+(?::[0-9]+){4}$/.test(s.outputRootIdentity)
    &&Array.isArray(s.argv)&&s.argv.length>0&&s.argv.length<=64&&s.argv.every(x=>typeof x==='string'&&x.length<=8192)&&typeof s.cwd==='string'&&isAbsolute(s.cwd));
  need(keys(a,['schema','scopeKey','cohortSha256','title','argv','cwd','recipeSha256','reviewSha256','candidateOnly','releaseAuthority'])
    &&a.schema==='usct.private-compact-audit-attempt/v1'&&a.candidateOnly===true&&a.releaseAuthority===false
    &&['scopeKey','cohortSha256','title','argv','cwd','recipeSha256','reviewSha256'].every(k=>same(a[k],s[k])));
  need(keys(w,['schema','attemptSha256','returncode','elapsedMs','peakSampledGroupRssKiB','reason','observedGroupDrained','cleanup'])
    &&w.schema==='usct.private-compact-audit-direct-wait/v1'&&w.attemptSha256===c.attempt.pin.sha256&&w.returncode===1
    &&integer(w.elapsedMs,1200000)&&integer(w.peakSampledGroupRssKiB,2621440)&&w.reason===null&&w.observedGroupDrained===true&&w.cleanup==='not-required');
  need(keys(t,['schema','attemptSha256','waitSha256','manifestSha256','manifestBytes','stdoutSha256','stdoutBytes','stderrBytes','candidateOnly','independentPostflightRequired','releaseAuthority'])
    &&t.schema==='usct.private-compact-audit-supervisor-terminal/v1'&&t.attemptSha256===c.attempt.pin.sha256&&t.waitSha256===c.wait.pin.sha256
    &&hash(t.manifestSha256)&&integer(t.manifestBytes,INDEX_CAP)&&t.manifestBytes>0&&t.stdoutSha256===c.stdout.pin.sha256&&t.stdoutBytes===c.stdout.pin.byteLength&&t.stderrBytes===0
    &&t.candidateOnly===true&&t.independentPostflightRequired===true&&t.releaseAuthority===false);
  need(keys(o,['schema','cohortSha256','scopeKey','trueSupervisorExit','terminalSha256','directWaitSha256'])
    &&o.schema==='usct.private-compact-audit-outer-return/v1'&&o.cohortSha256===s.cohortSha256&&o.scopeKey===s.scopeKey&&o.trueSupervisorExit===0
    &&o.terminalSha256===c.terminal.pin.sha256&&o.directWaitSha256===c.wait.pin.sha256);
  need(keys(r,['schema','reportSchema','indexSha256','logicalTransportSha256','physicalRosterCommitmentSha256','logicalBytes','logicalFiles','physicalBytes','allocatedBytes','physicalFiles','directories','candidateOnly','releaseAuthority','independentOuterWaitRequired','finalReportHeld','operationalFailures','canonical','identityHeld','producerHeld','witnessPass','witnessHeld','operationSha256','receiptSha256','recipeSha256'])
    &&r.schema==='usct.private-compact-final-report-receipt/v1'&&r.reportSchema==='usct.private-sharded-source-audit/v3'&&r.indexSha256===t.manifestSha256
    &&r.recipeSha256===s.recipeSha256&&['logicalTransportSha256','physicalRosterCommitmentSha256','operationSha256','receiptSha256'].every(k=>hash(r[k]))
    &&['logicalBytes','physicalBytes','allocatedBytes'].every(k=>integer(r[k],MAX))&&['logicalFiles','physicalFiles','directories','canonical','identityHeld','producerHeld','witnessPass','witnessHeld'].every(k=>integer(r[k],ROWS))
    &&r.canonical===Number(r.producerHeld)+Number(r.witnessPass)+Number(r.witnessHeld)
    &&r.candidateOnly===true&&r.releaseAuthority===false&&r.independentOuterWaitRequired===true&&r.finalReportHeld===false&&r.operationalFailures===false);
  return {scope:s,terminal:t,summary:r};
}
// Held FD, bounded metadata only; raw HTML and retained input are streamed by
// the existing full physical/logical verifier, not decoded here.
async function read(root:string,p:string,cap:number,expected?:Pin):Promise<Buffer>{
  need(pathOK(p)&&await realpath(join(root,p))===join(root,p));
  const path=join(root,p),f=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{const a=await f.stat({bigint:true});need(a.isFile()&&a.nlink===1n&&a.uid===BigInt(process.getuid!())&&(a.mode&0o022n)===0n&&a.size>=0n&&a.size<=BigInt(cap)&&stamp(a)===stamp(await lstat(path,{bigint:true})));
    const data=Buffer.alloc(Number(a.size)+1);let total=0;while(total<data.length){const n=(await f.read(data,total,data.length-total,total)).bytesRead;if(!n)break;total+=n;}
    const b=data.subarray(0,total);need(total===Number(a.size)&&(!expected||same(rawPin(b),expected))&&stamp(a)===stamp(await f.stat({bigint:true}))&&stamp(a)===stamp(await lstat(path,{bigint:true})));return b;
  }finally{await f.close();}
}
export async function verifyCompactOuterResult(c:CompactExternalCapture){
  const {scope:s,terminal:t,summary:r}=compactOuterCapture(c);
  const root=s.outputRoot as string;
  need(await realpath(root)===root);
  const d=await lstat(root,{bigint:true});need(d.isDirectory()&&d.uid===BigInt(process.getuid!())&&(d.mode&0o777n)===0o700n&&ident(d)===s.outputRootIdentity);
  const indexPin={byteLength:t.manifestBytes as number,sha256:t.manifestSha256 as string};
  const raw=await read(root,'audit-report-v3-index.json',INDEX_CAP,indexPin),index=parse(raw,INDEX_CAP),h=index.header as CompactShardedHeader;
  need(index.schema==='usct.private-sharded-source-audit/v3'&&h&&h.reportProfile===COMPACT_PROFILE&&h.titleWitnessProfile==='prepared-source-compact-title/v1'&&h.sourceTransportProfile==='selected-stream-file/v1'&&h.acceptedGitReadProfile==='git-object-batch/v1'
    &&h.title===s.title&&h.edition===s.edition&&h.sourceSha256===s.sourceSha256&&h.memberBytes===s.memberBytes&&h.sourceInventorySha256===s.sourceInventorySha256&&h.recipeSha256===s.recipeSha256&&h.acceptedRef===s.acceptedRef&&h.generatedAt===s.generatedAt
    &&h.titleWitnessOperation?.sha256===r.operationSha256&&h.titleWitnessReceipt?.sha256===r.receiptSha256&&pin(h.compactTransportManifest,LEAF_CAP));
  need(['canonical','identityHeld','producerHeld','witnessPass','witnessHeld'].every(k=>index.counts?.[k]===r[k]));
  // Join original materialization metadata to the currently named retained
  // input. Archive custody is delegated to the independently reviewed outer
  // owner; we compare its exact expected archive stamp, never reopen it.
  need(pin(h.inputMaterializationReceipt,8192));
  const materializationRaw=await read(root,'input-materialization.json',8192,h.inputMaterializationReceipt);
  const materialization=parse(materializationRaw,8192);
  need(materialization.schema==='usct.private-audit-selected-materialization-transport/v1'
    &&same(materialization.archiveStamp,s.archiveStamp)&&same(materialization.outputIdentity,(s.outputRootIdentity as string).split(':'))
    &&materialization.retained?.name==='input.xml'&&decimalStamp(materialization.retained.stamp,9));
  const inputPath=join(root,'input.xml');
  const checkRetained=async()=>{
    const x=await lstat(inputPath,{bigint:true});
    need(await realpath(inputPath)===inputPath&&x.isFile()&&!x.isSymbolicLink()&&x.nlink===1n&&x.uid===d.uid&&(x.mode&0o777n)===0o400n
      &&same(materializedStamp(x),materialization.retained.stamp)&&x.size===BigInt(s.memberBytes as number)
      &&ident(await lstat(root,{bigint:true}))===s.outputRootIdentity&&await realpath(root)===root);
  };
  await checkRetained();
  const manifest=parse(await read(root,'audit-compact-transport.json',LEAF_CAP,h.compactTransportManifest),LEAF_CAP);
  need(keys(manifest,['schema','profile','logicalTransportSha256','packs','candidateOnly','releaseAuthority'])&&manifest.schema==='usct.private-compact-transport-manifest/v1'&&manifest.profile===COMPACT_PROFILE&&manifest.logicalTransportSha256===r.logicalTransportSha256&&manifest.candidateOnly===true&&manifest.releaseAuthority===false&&Array.isArray(manifest.packs));
  need(Array.isArray(index.shards)&&index.shards.length>0&&index.shards.length<=1024&&Array.isArray(index.operationalPaths)&&index.operationalPaths.length<=ROWS);
  const logical:CompactLogicalSpec['logical']=[],operational:CompactLogicalSpec['operational']=[],seen=new Set<string>();let metadata=0;
  async function meta(p:string,expected?:Pin){need(pathOK(p)&&!seen.has(p));seen.add(p);const b=await read(root,p,LEAF_CAP,expected);metadata+=b.length;need(metadata<=MAX);operational.push({path:p,...rawPin(b)});return b;}
  for(const shard of index.shards){need(pathOK(shard.path)&&integer(shard.byteLength,LEAF_CAP)&&hash(shard.sha256));
    const b=await meta(shard.path,{byteLength:shard.byteLength,sha256:shard.sha256});
    if(shard.kind==='transport'){const v=parse(b,LEAF_CAP);need(Array.isArray(v.rows)&&logical.length+v.rows.length<=ROWS);logical.push(...v.rows);}
  }
  for(const p of index.operationalPaths)await meta(p);
  need(!seen.has('audit-report-v3-index.json'));operational.push({path:'audit-report-v3-index.json',...indexPin});
  operational.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
  const spec:CompactLogicalSpec={profile:COMPACT_PROFILE,logical,operational,packs:manifest.packs as CompactLogicalSpec['packs']};
  need(auditSha(JSON.stringify(logical))===r.logicalTransportSha256&&auditSha(JSON.stringify(spec))===r.physicalRosterCommitmentSha256);
  const post=await withCompactLogicalTransport(root,spec,async v=>{
    const row=(path:string)=>{const p=logical.find(x=>x.path===path);need(p);return p;};
    const inventory=parse(await v.read('inventory.stdout.json',row('inventory.stdout.json')),LEAF_CAP);
    const accepted=parse(await v.read('accepted-audit-inventory.json',row('accepted-audit-inventory.json')),LEAF_CAP);
    need(Array.isArray(inventory.records)&&inventory.records.length<=ROWS&&Array.isArray(accepted.paths)&&auditSha(JSON.stringify(accepted.paths))===s.acceptedPathsSha256);
    const rows=inventory.records as AuditSourceRecord[];
    const canonical=rows.filter(x=>x.identityState==='canonical_single').length;
    need(canonical===r.canonical&&rows.length-canonical===r.identityHeld);
    await verifyCompactShardedIndex(raw,indexPin.sha256,h,rows,logical,p=>v.read(p.path,p),p=>v.read(p.path,p),{bytes:v.logicalBytes-raw.length,files:v.logicalFiles-1});
    await verifyShardedGitMetrics(root,rows,accepted.paths,h.acceptedGitReadProfile);
    need((await v.read('audit-report-v3-index.json',indexPin)).equals(raw));
    await checkRetained();
    return true;
  });
  await checkRetained();
  need((await read(root,'input-materialization.json',8192,h.inputMaterializationReceipt)).equals(materializationRaw));
  await checkRetained();
  need(post.value===true&&ident(await lstat(root,{bigint:true}))===s.outputRootIdentity&&await realpath(root)===root
    &&post.logicalBytes===r.logicalBytes&&post.logicalFiles===r.logicalFiles&&post.physicalBytes===r.physicalBytes&&post.allocatedBytes===r.allocatedBytes&&post.physicalFiles===r.physicalFiles&&post.directories===r.directories);
  return {schema:'usct.private-compact-outer-postflight/v1',scopeKey:s.scopeKey,indexSha256:indexPin.sha256,outerSha256:c.outer.pin.sha256,
    physicalRosterCommitmentSha256:r.physicalRosterCommitmentSha256,canonical:r.canonical,identityHeld:r.identityHeld,candidateOnly:true,releaseAuthority:false};
}
