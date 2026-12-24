/** Explicit private compact final semantic/physical parent, invented fixture
 * only until independently reviewed deployment and actual owned postflight.
 * No existing loose V2 caller or release authority.
 */
import {constants,type BigIntStats} from 'node:fs';
import {open,lstat,realpath,unlink,statfs} from 'node:fs/promises';
import {join,dirname,basename,isAbsolute,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {auditJson,auditSha,type AuditWriter} from './source-audit-io.js';
import {assertIssuedActualCompactAdmission,verifyActualCompactPreOwner,type IssuedActualCompactAdmission} from './source-audit-compact-actual-admission.js';
import type {AuditInventory} from './source-audit-input.js';
import type {AuditSourceInventory} from './source-audit-oracle.js';
import type {AuditRecipe} from './source-audit-recipe.js';
import type {AuditPayload} from './source-audit-transport.js';
import type {RetainedAuditMember} from './source-audit-stream-member.js';
import {hashRetainedAuditMember} from './source-audit-stream-member.js';
import type {CompactVerifiedWindow} from './source-audit-title-witness.js';
import {composeCompactShardedIndex,verifyCompactShardedIndex,observeShardedRootQuota,shardedOperationalRoster,transportReportShards,verifyShardedGitMetrics,type CompactShardedHeader,type Shard} from './source-audit-sharded-report.js';
import {COMPACT_PROFILE,withCompactLogicalTransport,type CompactPackDescriptor,type CompactLogicalSpec} from './source-audit-compact-logical-transport.mjs';

const INDEX='audit-report-v3-index.json',MANIFEST='audit-compact-transport.json';
const MAX=16*1024**3,MAX_INDEX=1024**2;
const H=/^[a-f0-9]{64}$/;
const stamp=(s:BigIntStats)=>[s.dev,s.ino,s.mode,s.uid,s.gid,s.nlink,s.size,s.blocks,s.mtimeNs,s.ctimeNs].map(String).join(':');
const id=(s:BigIntStats)=>[s.dev,s.ino,s.mode,s.uid,s.gid].map(String).join(':');
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
function need(v:unknown):asserts v{if(!v)throw new Error('Private compact final parent held');}
const byPath=(a:AuditPayload,b:AuditPayload)=>a.path<b.path?-1:a.path>b.path?1:0;
const rawPin=(raw:Buffer)=>({byteLength:raw.length,sha256:auditSha(raw)});
const leaf=(path:string,raw:Buffer)=>({path,...rawPin(raw)});
interface Config{
  source:AuditInventory;sourceInventory:AuditSourceInventory;recipe:AuditRecipe;acceptedInventory:{paths:string[];extraPaths:string[];missingPaths:string[]};
  acceptedRef:string;generatedAt:string;retained:RetainedAuditMember;verified:(CompactVerifiedWindow|null)[];
  witness:{operationSha256:string;receiptSha256:string};shards:Shard['descriptor'][];
}
async function physicalPin(root:string,relative:string):Promise<AuditPayload>{
  need(/^[A-Za-z0-9_.\/-]+$/.test(relative)&&!relative.startsWith('/')&&relative.split('/').every(x=>x&&x!=='.'&&x!=='..'));
  const path=join(root,relative);need(await realpath(path)===path);
  const f=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
    const a=await f.stat({bigint:true});need(a.isFile()&&a.nlink===1n&&a.uid===BigInt(process.getuid!())&&(a.mode&0o022n)===0n&&a.size>=0n&&a.size<=BigInt(MAX)&&stamp(a)===stamp(await lstat(path,{bigint:true})));
    const h=createHash('sha256');const b=Buffer.alloc(65536);let n=0;
    while(n<Number(a.size)){const read=(await f.read(b,0,Math.min(b.length,Number(a.size)-n),n)).bytesRead;need(read>0);n+=read;h.update(b.subarray(0,read));}
    need((await f.read(b,0,1,n)).bytesRead===0&&stamp(a)===stamp(await f.stat({bigint:true}))&&stamp(a)===stamp(await lstat(path,{bigint:true})));
    return {path:relative,byteLength:n,sha256:h.digest('hex')};
  }finally{await f.close();}
}
async function writePinned(writer:AuditWriter,path:string,raw:Buffer){
  await writer.write(path,raw);const expected=leaf(path,raw);need(same(await physicalPin(writer.root,path),expected));return expected;
}
/** Exact no-clobber final private index publication. A failed postflight
 * removes only an index inode positively created by this invocation.
 * No other artifact retirement or mutation.
 */
async function publishIndex<T>(writer:AuditWriter,raw:Buffer,verify:()=>Promise<T>):Promise<T>{
  const root=writer.root,path=join(root,INDEX);
  need(raw.length>0&&raw.length<=MAX_INDEX&&await realpath(root)===root);await writer.reserve(raw.length);
  const dir=await open(root,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
  const initial=await dir.stat({bigint:true});let fd:Awaited<ReturnType<typeof open>>|undefined,owned:BigIntStats|undefined,complete=false;
  const stableRoot=async()=>{const d=await dir.stat({bigint:true});need(d.isDirectory()&&d.uid===BigInt(process.getuid!())&&(d.mode&0o777n)===0o700n&&id(d)===id(initial)&&id(d)===id(await lstat(root,{bigint:true}))&&await realpath(root)===root);};
  try{
    await stableRoot();fd=await open(path,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o400);
    owned=await fd.stat({bigint:true});need(owned.isFile()&&owned.nlink===1n&&owned.uid===BigInt(process.getuid!()));
    await fd.writeFile(raw);await fd.sync();await dir.sync();
    const final=await fd.stat({bigint:true});need(final.size===BigInt(raw.length)&&(final.mode&0o777n)===0o400n&&id(final)===id(owned)&&stamp(final)===stamp(await lstat(path,{bigint:true})));
    await stableRoot();const result=await verify();
    need(stamp(final)===stamp(await fd.stat({bigint:true}))&&stamp(final)===stamp(await lstat(path,{bigint:true})));await stableRoot();
    await fd.close();fd=undefined;complete=true;return result;
  }finally{
    try{if(!complete&&owned){await stableRoot();const named=await lstat(path,{bigint:true});if(named.isFile()&&!named.isSymbolicLink()&&id(named)===id(owned)){await unlink(path);await dir.sync();}}}
    finally{try{await fd?.close();}finally{await dir.close();}}
  }
}

/** Compose complete logical transport from independently selected emitted
 * paths + exact physical evidence. Never manufacture V2 loose HTML paths.
 * The live compact verified window descriptors come from actual independent
 * Python readback/retirement and external parent process ownership.
 */
export async function finishCompactTitleReport(writer:AuditWriter,c:Config){
  // Preserve the existing independent invented root boundary.
  const root=writer.root;need(isAbsolute(root)&&resolve(root)===root&&/^invented-compact-title-probe-[A-Za-z0-9_-]+$/.test(basename(dirname(root)))&&await realpath(root)===root&&c.retained.path===join(root,'input.xml'));
  return finishValidatedCompactTitleReport(writer,c);
}
export async function finishActualCompactTitleReport(writer:AuditWriter,c:Config,admission:IssuedActualCompactAdmission){
  // Independent actual final gate, not a boolean or arbitrary path switch.
  assertIssuedActualCompactAdmission(admission);
  const root=writer.root;
  need(root===admission.outputDirectory&&dirname(root)===admission.stageRoot&&isAbsolute(root)&&resolve(root)===root&&await realpath(root)===root&&c.retained.path===join(root,'input.xml'));
  verifyActualCompactPreOwner(admission,c.source,c.recipe,c.acceptedInventory.paths,admission.options);
  return finishValidatedCompactTitleReport(writer,c);
}
async function finishValidatedCompactTitleReport(writer:AuditWriter,c:Config){
  need(c.recipe.reportProfile===COMPACT_PROFILE&&c.recipe.titleWitnessProfile==='prepared-source-compact-title/v1'&&c.recipe.acceptedGitReadProfile==='git-object-batch/v1'&&c.source.schemaVersion==='usct.retained-source-inventory/v2');
  const root=writer.root;
  const canonical=c.sourceInventory.records.filter(r=>r.identityState==='canonical_single');
  need(c.verified.length===Math.ceil(canonical.length/100)&&c.verified.length>0&&c.verified.length<=256);
  const sourceRaw=Buffer.from(auditJson(c.source)),recipeRaw=Buffer.from(auditJson(c.recipe)),acceptedRaw=Buffer.from(auditJson(c.acceptedInventory));
  await writePinned(writer,'audit-source-inventory.json',sourceRaw);await writePinned(writer,'audit-recipe.json',recipeRaw);await writePinned(writer,'accepted-audit-inventory.json',acceptedRaw);
  const inventory=await physicalPin(root,'inventory.stdout.json'),materialization=await physicalPin(root,'input-materialization.json'),operation=await physicalPin(root,'title-witness-operation.json'),receipt=await physicalPin(root,'title-witness-result/receipt.json');
  need(materialization.sha256===c.retained.receiptSha256&&operation.sha256===c.witness.operationSha256&&receipt.sha256===c.witness.receiptSha256);
  const packs:CompactPackDescriptor[]=[],emitted:number[]=[],packedPaths=new Set<string>(),archived:AuditPayload[]=[];
  for(const [i,v] of c.verified.entries()){
    if(v===null)continue;
    const name='batch-'+String(i).padStart(4,'0'),packedRelative='compact-evidence/packed-'+name.slice(6);
    need(v.batch===name&&v.packedRelative===packedRelative&&v.observedPins.length>0&&v.observedPins.length<=200&&H.test(v.indexSha256));
    const index=await physicalPin(root,packedRelative+'/evidence-index.json'),archive=await physicalPin(root,packedRelative+'/evidence.gzframes');
    need(index.byteLength===v.indexBytes&&index.sha256===v.indexSha256&&archive.byteLength===v.archiveBytes);
    const expected=v.observedPins.map(p=>({path:p.path,byteLength:p.byteLength,sha256:p.sha256}));
    need(expected.reduce((n,r)=>n+r.byteLength,0)===v.rawBytes);
    packs.push({batch:name,packedRelative,index,archive,expected,planSha256:v.planSha256,verificationSha256:v.verificationSha256,retirementSha256:v.retirementSha256});
    emitted.push(i);packedPaths.add(index.path);packedPaths.add(archive.path);archived.push(...expected);
  }
  const oldOperational=shardedOperationalRoster(c.sourceInventory.records,emitted);
  const companionNames=packs.flatMap(p=>['verify-plan','verify-receipt','retirement'].map(s=>p.batch+'-compact-html-'+s+'.json'));
  const operationPaths=new Set([...oldOperational,...companionNames]);
  const knownShards=new Map(c.shards.map(x=>[x.path,x]));
  need(knownShards.size===c.shards.length&&c.shards.every(x=>x.kind!=='transport'));
  const roster=await observeShardedRootQuota(root),logical:AuditPayload[]=[...archived],operational:AuditPayload[]=[];
  const observedOps=new Set<string>(),observedShards=new Set<string>();
  for(const path of roster.paths){
    if(packedPaths.has(path))continue;
    need(!path.startsWith('compact-')&&!/^records\/[0-9]+[A-Za-z]*-(?:candidate|stored)\.html$/.test(path)&&path!==INDEX&&path!==MANIFEST);
    let p:AuditPayload;
    if(path==='input.xml'){const r=await hashRetainedAuditMember(c.retained);p={path,byteLength:r.byteLength,sha256:r.sha256};}
    else p=await physicalPin(root,path);
    if(operationPaths.has(path)){operational.push(p);observedOps.add(path);}
    else if(knownShards.has(path)){const expected=knownShards.get(path)!;need(p.sha256===expected.sha256&&p.byteLength===expected.byteLength);operational.push(p);observedShards.add(path);}
    else{need(!path.startsWith('audit-report-v2-'));logical.push(p);}
  }
  need(observedOps.size===operationPaths.size&&observedShards.size===knownShards.size);
  logical.sort(byPath);need(new Set(logical.map(p=>p.path)).size===logical.length);
  const manifestRaw=Buffer.from(auditJson({schema:'usct.private-compact-transport-manifest/v1',profile:COMPACT_PROFILE,logicalTransportSha256:auditSha(JSON.stringify(logical)),packs,candidateOnly:true,releaseAuthority:false}));
  const manifest=await writePinned(writer,MANIFEST,manifestRaw);operational.push(manifest);
  const transportShards=transportReportShards(logical);
  for(const s of transportShards){const p=await writePinned(writer,s.descriptor.path,s.raw);need(p.sha256===s.descriptor.sha256&&p.byteLength===s.descriptor.byteLength);operational.push(p);}
  operational.sort(byPath);
  const descriptors=[...c.shards,...transportShards.map(x=>x.descriptor)];
  const header:CompactShardedHeader={sourceSha256:c.source.member.sha256,memberBytes:c.source.member.byteLength,title:c.source.title,edition:c.source.releaseLabel,
    inventory:{byteLength:inventory.byteLength,sha256:inventory.sha256},recipeSha256:c.recipe.sha256,acceptedRef:c.acceptedRef,generatedAt:c.generatedAt,
    acceptedInventorySha256:auditSha(acceptedRaw),extraAcceptedPaths:c.acceptedInventory.extraPaths.length,dependencyLockSha256:c.recipe.files['pnpm-lock.yaml']!,candidateProducerSha256:c.recipe.files['scripts/lib/source-correction-candidate.ts']!,compilerDistributions:c.recipe.compilerDistributions,
    ...(c.recipe.candidateTableTypography?{candidateTableTypography:c.recipe.candidateTableTypography}:{}),...(c.recipe.candidateOrdinaryTypography?{candidateOrdinaryTypography:c.recipe.candidateOrdinaryTypography}:{}),
    acceptedGitReadProfile:'git-object-batch/v1',sourceTransportProfile:'selected-stream-file/v1',inputMaterializationReceipt:{byteLength:materialization.byteLength,sha256:materialization.sha256},titleWitnessProfile:'prepared-source-compact-title/v1',titleWitnessOperation:{byteLength:operation.byteLength,sha256:operation.sha256},titleWitnessReceipt:{byteLength:receipt.byteLength,sha256:receipt.sha256},
    sourceInventorySha256:auditSha(sourceRaw),recipeFileSha256:auditSha(recipeRaw),reportProfile:COMPACT_PROFILE,compactProfile:'compact-html-window/v1',compactTransportManifest:rawPin(manifestRaw)};
  const spec:CompactLogicalSpec={profile:COMPACT_PROFILE,logical,operational,packs};
  await verifyShardedGitMetrics(root,c.sourceInventory.records,c.acceptedInventory.paths,c.recipe.acceptedGitReadProfile);
  const composed=await withCompactLogicalTransport(root,spec,async v=>{
    need(same(v.logicalRows,logical));
    return composeCompactShardedIndex(header,c.sourceInventory.records,descriptors,logical,d=>v.read(d.path,d),p=>v.read(p.path,p),{bytes:v.logicalBytes,files:v.logicalFiles});
  });
  const raw=composed.value,indexPin=leaf(INDEX,raw);
  // Final index is additional physical content. Before even creating it,
  // conservatively reserve its allocated blocks plus root directory slack.
  const fs=await statfs(root,{bigint:true}),block=fs.bsize;
  need(block>0n&&block<=1048576n);
  const extra=((BigInt(raw.length)+block-1n)/block+1n)*block;
  need(composed.physicalBytes+raw.length<=MAX&&BigInt(composed.allocatedBytes)+extra<=BigInt(MAX)&&composed.physicalFiles+1<=200000
    &&fs.bavail*block>=2n*1024n**3n+extra);
  const finalSpec:CompactLogicalSpec={...spec,operational:[...operational,indexPin].sort(byPath)};
  const postflight=await publishIndex(writer,raw,async()=>{
    const result=await withCompactLogicalTransport(root,finalSpec,async v=>{
      need(same(v.logicalRows,logical)&&(await v.read(INDEX,indexPin)).equals(raw));
      await verifyCompactShardedIndex(raw,indexPin.sha256,header,c.sourceInventory.records,logical,d=>v.read(d.path,d),p=>v.read(p.path,p),
        {bytes:v.logicalBytes-indexPin.byteLength,files:v.logicalFiles-1});
    });
    await verifyShardedGitMetrics(root,c.sourceInventory.records,c.acceptedInventory.paths,c.recipe.acceptedGitReadProfile);
    return result;
  });
  return {schema:'usct.private-compact-final-report-receipt/v1' as const,reportSchema:'usct.private-sharded-source-audit/v3' as const,indexSha256:indexPin.sha256,
    logicalTransportSha256:auditSha(JSON.stringify(logical)),physicalRosterCommitmentSha256:auditSha(JSON.stringify(finalSpec)),logicalBytes:postflight.logicalBytes,logicalFiles:postflight.logicalFiles,physicalBytes:postflight.physicalBytes,allocatedBytes:postflight.allocatedBytes,physicalFiles:postflight.physicalFiles,directories:postflight.directories,
    candidateOnly:true as const,releaseAuthority:false as const,independentOuterWaitRequired:true as const};
}
