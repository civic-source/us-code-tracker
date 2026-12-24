/** Read-only independent hosted report verification. Not an actor or approval.
 * Called only after independently observed true owned direct exit and
 * exact publisher/accepted/runtime custody. No source parser or body output.
 */
import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {open,lstat,realpath} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {isDeepStrictEqual as eq} from 'node:util';
import {observeShardedRootQuota,readShardedReportLeaf,verifyShardedReportDirectory,type ShardedHeader} from './source-audit-sharded-report.js';
import type {AuditPayload} from './source-audit-transport.js';
import type {AuditSourceRecord} from './source-audit-oracle.js';
import {auditJson} from './source-audit-io.js';
type Pin={byteLength:number;sha256:string};
export interface HostedReadback {
  root:string;indexPin:Pin;source:{archive:{url:string;byteLength:number;sha256:string};member:{name:string;byteLength:number;sha256:string};listing:{url:string;byteLength:number;sha256:string};selection:{archiveEntries:number;memberCrc32:string};schemaVersion:string;title:string;releaseLabel:string};recipe:Record<string,unknown>;
  member:{sha256:string;byteLength:number;name:string;crc32:string};title:string;edition:string;acceptedRef:string;generatedAt:string;
  acceptedPathCount:number;acceptedPathsSha256:string;archiveStamp:string[];
  directExit:0|1;ownedGroupDrained:true;wallMs:number;sampledGroupRssKiB:number;
}
function need(ok:unknown):asserts ok {if(!ok)throw new Error('hosted report readback held');}
const H=(b:Buffer|string)=>createHash('sha256').update(b).digest('hex');
const pin=(b:Buffer):Pin=>({byteLength:b.length,sha256:H(b)});
const parse=(b:Buffer)=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b));
const safe=(p:string)=>p.length<=1024&&p.split('/').every(x=>x!=='.'&&x!=='..'&&/^[A-Za-z0-9_.-]+$/.test(x));
async function readMeta(root:string,path:string,p:Pin){return readShardedReportLeaf(root,path,p);}
export function isInventedHostedReadbackRoot(root:unknown):root is string{
  return typeof root==='string'&&/^\/tmp\/civic-hosted-title-invented-[A-Za-z0-9_-]{6,64}$/.test(root);
}
/** Closed byte/control gate before independent directory verification. */
export function parseHostedReadbackControl(raw:Buffer,root:string):HostedReadback {
  const c:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));
  need(!!c&&typeof c==='object'&&!Array.isArray(c));
  const value=c as Record<string,unknown>;
  need(auditJson(value)===raw.toString('utf8')&&Object.keys(value).sort().join(',')==='acceptedPathCount,acceptedPathsSha256,acceptedRef,archiveStamp,directExit,edition,generatedAt,indexPin,member,ownedGroupDrained,recipe,root,sampledGroupRssKiB,source,title,wallMs'&&value.root===join(root,'output'));
  need(typeof value.acceptedRef==='string'&&/^[a-f0-9]{40}$/.test(value.acceptedRef));
  return value as unknown as HostedReadback;
}
export type HostedReadbackPhase='directory-gate'|'directory-index'|'source-recipe'|'source-inventory'|'accepted-inventory'|'materialization'|'worker-receipt'|'header'|'transport-roster'|'transport-readback'|'signed-directory'|'final-join';
export class HostedReadbackHeld extends Error {
  constructor(readonly phase:HostedReadbackPhase){super('hosted report readback held');}
}
export async function verifyHostedTitleDirectory(expected:HostedReadback){
  let phase:HostedReadbackPhase='directory-gate';
  try {
  const {root,indexPin}=expected;
  need(isInventedHostedReadbackRoot(dirname(root))&&root===join(dirname(root),'output'));
  need([0,1].includes(expected.directExit)&&expected.ownedGroupDrained===true&&Number.isSafeInteger(expected.wallMs)&&expected.wallMs>=0&&expected.wallMs<=240000&&Number.isSafeInteger(expected.sampledGroupRssKiB)&&expected.sampledGroupRssKiB>=0&&expected.sampledGroupRssKiB<=1310720);
  phase='directory-index';const before=await observeShardedRootQuota(root);
  const index=parse(await readMeta(root,'audit-report-v2-index.json',indexPin));
  const readByHash=async(path:string,h:string,cap=32*1024**2)=>{
    const st=await lstat(join(root,path),{bigint:true});need(st.size>0n&&st.size<=BigInt(cap));return readMeta(root,path,{byteLength:Number(st.size),sha256:h});
  };
  phase='source-recipe';const claim=index.header;
  const src=await readByHash('audit-source-inventory.json',claim.sourceInventorySha256,8192);
  const rec=await readByHash('audit-recipe.json',claim.recipeFileSha256,1024**2);
  const recipe=parse(rec);need(eq(parse(src),expected.source)&&eq(recipe,expected.recipe));
  phase='source-inventory';const invRaw=await readMeta(root,'inventory.stdout.json',claim.inventory),inv=parse(invRaw);
  need(inv.schemaVersion==='usct.source-fidelity-inventory/v1'&&inv.source_xml_sha256===expected.member.sha256&&inv.title===expected.title&&inv.releaseLabel===expected.edition&&inv.pythonRuntimeVersion===recipe.pythonVersion&&inv.normalizationUnicodeVersion===recipe.unicodeVersion&&inv.topLevelSourceRecords===inv.records.length&&inv.rawSectionNodes===inv.records.length+inv.excludedNestedSections);
  const rows=inv.records as AuditSourceRecord[];need(Array.isArray(rows)&&rows.length>0&&rows.length<=25600&&rows.every((r,i)=>r.index===i));
  phase='accepted-inventory';const ar=await readByHash('accepted-audit-inventory.json',claim.acceptedInventorySha256),accepted=parse(ar);
  need(accepted.paths.length===expected.acceptedPathCount&&H(JSON.stringify(accepted.paths))===expected.acceptedPathsSha256&&eq(accepted.paths,[...new Set(accepted.paths)].sort()));
  const cp=rows.filter(r=>r.identityState==='canonical_single').map(r=>r.path);
  need(eq(accepted.extraPaths,accepted.paths.filter((p:string)=>!cp.includes(p)))&&eq(accepted.missingPaths,cp.filter(p=>!accepted.paths.includes(p)).sort()));
  phase='materialization';const mr=await readMeta(root,'input-materialization.json',claim.inputMaterializationReceipt),m=parse(mr);
  const opRaw=await readMeta(root,'title-witness-operation.json',claim.titleWitnessOperation),op=parse(opRaw);
  const wr=await readMeta(root,'title-witness-result/receipt.json',claim.titleWitnessReceipt),r=parse(wr);
  need(eq(m.archiveStamp,expected.archiveStamp)&&eq(m.archive,{bytes:expected.source.archive.byteLength,entries:expected.source.selection.archiveEntries,sha256:expected.source.archive.sha256})&&m.member.name===expected.member.name&&m.member.sha256===expected.member.sha256&&m.member.bytes===expected.member.byteLength&&m.member.crc32===expected.member.crc32&&m.originalMemberEofVerified===true&&m.outerCustodyVerified===true&&m.retainedReadbackVerified===true&&m.publisherAcquisitionVerified===false&&m.releaseAuthority===false);
  phase='worker-receipt';need(op.exitCode===r.exitCode&&[0,1].includes(op.exitCode)&&op.stdout.bytes===0&&op.stderr.bytes===0&&op.planSha256===r.planSha256&&r.sourceSha256===expected.member.sha256&&op.releaseAuthority===false&&r.releaseAuthority===false&&r.candidateOnly===true);
  // Exact signed parent insertion order; raw recipe preserves nested compiler ordering.
  phase='header';const h:ShardedHeader={sourceSha256:expected.member.sha256,memberBytes:expected.member.byteLength,title:expected.title,edition:expected.edition,inventory:pin(invRaw),recipeSha256:recipe.sha256,acceptedRef:expected.acceptedRef,generatedAt:expected.generatedAt,acceptedInventorySha256:H(ar),extraAcceptedPaths:accepted.extraPaths.length,dependencyLockSha256:recipe.files['pnpm-lock.yaml'],candidateProducerSha256:recipe.files['scripts/lib/source-correction-candidate.ts'],compilerDistributions:recipe.compilerDistributions,
  candidateTableTypography:recipe.candidateTableTypography,candidateOrdinaryTypography:recipe.candidateOrdinaryTypography,acceptedGitReadProfile:recipe.acceptedGitReadProfile,sourceTransportProfile:recipe.sourceTransportProfile,inputMaterializationReceipt:pin(mr),titleWitnessProfile:recipe.titleWitnessProfile,titleWitnessOperation:pin(opRaw),titleWitnessReceipt:pin(wr),sourceInventorySha256:H(src),recipeFileSha256:H(rec),reportProfile:recipe.reportProfile};
  need(JSON.stringify(h)===JSON.stringify(claim));
  phase='transport-roster';const advertised=new Map<string,AuditPayload>(),report=new Set<string>(['audit-report-v2-index.json']);
  for(const d of index.shards){
    need(safe(d.path)&&!report.has(d.path));report.add(d.path);
    const raw=await readMeta(root,d.path,{byteLength:d.byteLength,sha256:d.sha256});
    if(d.kind==='transport'){const shard=parse(raw);need(shard.schema==='usct.private-audit-report-transport/v2'&&shard.rows.length===d.count);
      for(const p of shard.rows){need(safe(p.path)&&!advertised.has(p.path));advertised.set(p.path,p);}}
  }
  const ops=new Set<string>(index.operationalPaths);need(ops.size===index.operationalPaths.length&&before.paths.length===report.size+ops.size+advertised.size&&before.paths.every(p=>Number(report.has(p))+Number(ops.has(p))+Number(advertised.has(p))===1));
  phase='transport-readback';const actual:AuditPayload[]=[],all:AuditPayload[]=[],operational:AuditPayload[]=[],buf=Buffer.alloc(65536);
  for(const p of before.paths){
    need(safe(p));const target=join(root,p),s=await lstat(target,{bigint:true});
    const stamp=(q:typeof s)=>[q.dev,q.ino,q.mode,q.uid,q.gid,q.nlink,q.size,q.mtimeNs,q.ctimeNs].map(String);
    need(s.isFile()&&s.nlink===1n&&s.uid===BigInt(process.getuid?.()??-1)&&(s.mode&0o022n)===0n&&await realpath(target)===target);
    const f=await open(target,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);let n=0;const hash=createHash('sha256');
    try{need(eq(stamp(s),stamp(await f.stat({bigint:true}))));while(true){const v=await f.read(buf,0,buf.length,n);if(!v.bytesRead)break;n+=v.bytesRead;need(n<=Number(s.size));hash.update(buf.subarray(0,v.bytesRead));}need(n===Number(s.size)&&eq(stamp(s),stamp(await f.stat({bigint:true})))&&eq(stamp(s),stamp(await lstat(target,{bigint:true}))));}finally{await f.close();}
    const value={path:p,byteLength:n,sha256:hash.digest('hex')};all.push(value);
    if(advertised.has(p)){const wire=p==='input.xml'?value:{path:p,sha256:value.sha256,byteLength:n};need(eq(wire,advertised.get(p))&&JSON.stringify(wire)===JSON.stringify(advertised.get(p)));actual.push(wire);}
    else if(ops.has(p))operational.push(value);
  }
  need(actual.length===advertised.size&&actual.every((p,i)=>!i||actual[i-1]!.path<p.path)&&eq(before,await observeShardedRootQuota(root)));
  phase='signed-directory';await verifyShardedReportDirectory(root,indexPin,h,rows,actual);
  phase='final-join';need(eq(before,await observeShardedRootQuota(root))&&index.selectedFragmentQualified===(expected.directExit===0)&&index.operationalFailures===false&&index.candidateOnly===true&&index.publisherAcquisitionVerified===false&&index.dataAccepted===false&&index.buildCompleted===false&&index.deploymentVerified===false&&index.releaseAuthority===false);
  return {schema:'usct.private-hosted-title-diagnostic-readback/v1',indexPin,counts:index.counts,directExit:expected.directExit,ownedGroupDrained:true,outerExitObserved:false,transportLeaves:actual.length,transportBytes:actual.reduce((n,p)=>n+p.byteLength,0),allLeaves:all.length,allBytes:all.reduce((n,p)=>n+p.byteLength,0),allSha256:H(JSON.stringify(all)),operationalSha256:H(JSON.stringify(operational)),snapshotSha256:before.snapshotSha256,selectedFragmentQualified:index.selectedFragmentQualified,candidateOnly:true,releaseAuthority:false};
  } catch { throw new HostedReadbackHeld(phase); }
}
