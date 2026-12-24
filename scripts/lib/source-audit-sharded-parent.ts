/** Explicit large-title sharded writer. Only a completed independent title witness
 * may call this seam. The existing v1 report writer and default path are unchanged.
 */
import { constants,type BigIntStats } from 'node:fs';
import { open,lstat,realpath,unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { auditJson,auditSha,readAuditInput,type AuditWriter } from './source-audit-io.js';
import type { AuditSourceRecord,AuditSourceInventory } from './source-audit-oracle.js';
import type { AuditRecipe } from './source-audit-recipe.js';
import type { AuditInventory } from './source-audit-input.js';
import type { RetainedAuditMember } from './source-audit-stream-member.js';
import { auditTransport } from './source-audit-transport.js';
import { canonicalReportShard,identityReportShard,transportReportShards,composeShardedIndex,observeShardedRootQuota,readShardedReportLeaf,verifyShardedReportDirectory,shardedOperationalRoster,verifyShardedGitMetrics,type Shard,type ShardedHeader } from './source-audit-sharded-report.js';

export const SHARDED_REPORT_PROFILE='sharded-title-report/v2' as const;
type Row=Record<string,unknown>;
type AcceptedInventory={paths:string[];extraPaths:string[];missingPaths:string[]};
type TitleWitnessPins={operationSha256:string;receiptSha256:string};
type IndexResult={selectedFragmentQualified:boolean;operationalFailures:false;indexSha256:string;reportSchema:'usct.private-sharded-source-audit/v2'};
const INDEX='audit-report-v2-index.json';
const pin=(raw:Buffer)=>({byteLength:raw.length,sha256:auditSha(raw)});
const id=(s:BigIntStats)=>[s.dev,s.ino,s.mode,s.uid,s.gid].map(String);
const stamp=(s:BigIntStats)=>[...id(s),s.nlink,s.size,s.mtimeNs,s.ctimeNs].map(String);
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
function need(v:unknown):asserts v{if(!v)throw new Error('Private sharded title report held');}
type ReportConfig={source:AuditInventory;sourceInventory:AuditSourceInventory;recipe:AuditRecipe;acceptedInventory:AcceptedInventory;acceptedRef:string;generatedAt:string;retained:RetainedAuditMember};

export function privateShardedTitleWriter(writer:AuditWriter,config:ReportConfig){
  const descriptors:Shard['descriptor'][]=[];
  const known:Record<string,{byteLength:number;sha256:string}>=Object.create(null);
  const canon=config.sourceInventory.records.filter(r=>r.identityState==='canonical_single');
  const held=config.sourceInventory.records.filter(r=>r.identityState!=='canonical_single');
  let canonicalOrdinal=0,identityOrdinal=0;
  const emittedWindows:number[]=[];
  let ended=false;
  const writeShard=async(shard:Shard)=>{
    const {descriptor,raw}=shard;need(!Object.hasOwn(known,descriptor.path)&&raw.length===descriptor.byteLength&&auditSha(raw)===descriptor.sha256);
    await writer.write(descriptor.path,raw);
    known[descriptor.path]={byteLength:descriptor.byteLength,sha256:descriptor.sha256};descriptors.push(descriptor);
  };
  const readEvidence=(p:{path:string;byteLength:number;sha256:string})=>readShardedReportLeaf(writer.root,p.path,{byteLength:p.byteLength,sha256:p.sha256});
  return {
    async addCanonical(expected:AuditSourceRecord[],batch:Row,records:Row[]){
      need(!ended&&identityOrdinal===0&&same(expected,canon.slice(canonicalOrdinal*100,(canonicalOrdinal+1)*100)));
      await writeShard(canonicalReportShard(canonicalOrdinal,expected,batch,records));
      if(records.some(r=>r.classification!=='producer_held'))emittedWindows.push(canonicalOrdinal);
      canonicalOrdinal++;
    },
    async addIdentity(expected:AuditSourceRecord[],records:Row[]){
      need(!ended&&canonicalOrdinal===Math.ceil(canon.length/100)&&same(expected,held.slice(identityOrdinal*100,(identityOrdinal+1)*100)));
      await writeShard(identityReportShard(identityOrdinal,expected,records));identityOrdinal++;
    },
    async finish(witness:TitleWitnessPins):Promise<IndexResult>{
      need(!ended&&canonicalOrdinal===Math.ceil(canon.length/100)&&identityOrdinal===Math.ceil(held.length/100)&&config.source.schemaVersion==='usct.retained-source-inventory/v2');
      ended=true;
      const {source,sourceInventory,recipe,acceptedInventory,acceptedRef,generatedAt,retained}=config;
      // Exact source and accepted/recipe metadata are retained before the final
      // index, not silently replaced with the header digest.
      const sourceRaw=Buffer.from(auditJson(source)),recipeRaw=Buffer.from(auditJson(recipe)),acceptedRaw=Buffer.from(auditJson(acceptedInventory));
      await writer.write('audit-source-inventory.json',sourceRaw);await writer.write('audit-recipe.json',recipeRaw);await writer.write('accepted-audit-inventory.json',acceptedRaw);
      const inventory=pin(await readAuditInput(join(writer.root,'inventory.stdout.json'),32*1024**2));
      const receipt=pin(await readAuditInput(join(writer.root,'input-materialization.json'),8192));
      const operation=pin(await readAuditInput(join(writer.root,'title-witness-operation.json'),1024**2));
      const terminal=pin(await readAuditInput(join(writer.root,'title-witness-result/receipt.json'),1024**2));
      need(receipt.sha256===retained.receiptSha256&&operation.sha256===witness.operationSha256&&terminal.sha256===witness.receiptSha256);
      const header:ShardedHeader={sourceSha256:source.member.sha256,memberBytes:source.member.byteLength,title:source.title,edition:source.releaseLabel,
        inventory,recipeSha256:recipe.sha256,acceptedRef,generatedAt,acceptedInventorySha256:auditSha(acceptedRaw),extraAcceptedPaths:acceptedInventory.extraPaths.length,
        dependencyLockSha256:recipe.files['pnpm-lock.yaml']!,candidateProducerSha256:recipe.files['scripts/lib/source-correction-candidate.ts']!,compilerDistributions:recipe.compilerDistributions,
        ...(recipe.candidateTableTypography?{candidateTableTypography:recipe.candidateTableTypography}:{}),
        ...(recipe.candidateOrdinaryTypography?{candidateOrdinaryTypography:recipe.candidateOrdinaryTypography}:{}),
        ...(recipe.acceptedGitReadProfile?{acceptedGitReadProfile:recipe.acceptedGitReadProfile}:{}),
        sourceTransportProfile:'selected-stream-file/v1',inputMaterializationReceipt:receipt,titleWitnessProfile:'prepared-source-title/v1',titleWitnessOperation:operation,titleWitnessReceipt:terminal,
        sourceInventorySha256:auditSha(sourceRaw),recipeFileSha256:auditSha(recipeRaw),reportProfile:SHARDED_REPORT_PROFILE};
      const operational=new Set(shardedOperationalRoster(sourceInventory.records,emittedWindows));
      const transport=await auditTransport(writer.root,'',undefined,retained,witness,known,operational);
      for(const shard of transportReportShards(transport))await writeShard(shard);
      // Preserve canonical physical closure while writing report descriptors.
      need(same(transport,await auditTransport(writer.root,'',undefined,retained,witness,known,operational)));
      await verifyShardedGitMetrics(writer.root,sourceInventory.records,acceptedInventory.paths,recipe.acceptedGitReadProfile);
      const budget=await observeShardedRootQuota(writer.root);
      const raw=await composeShardedIndex(header,sourceInventory.records,descriptors,transport,readEvidence,readEvidence,{bytes:budget.bytes,files:budget.files});
      const index=JSON.parse(raw.toString('utf8')) as {selectedFragmentQualified?:unknown;operationalFailures?:unknown};
      need(typeof index.selectedFragmentQualified==='boolean'&&index.operationalFailures===false);
      need(same(budget,await observeShardedRootQuota(writer.root)));
      await publishIndex(writer,raw,()=>verifyShardedReportDirectory(writer.root,pin(raw),header,sourceInventory.records,transport));
      return {selectedFragmentQualified:index.selectedFragmentQualified,operationalFailures:false,indexSha256:auditSha(raw),reportSchema:'usct.private-sharded-source-audit/v2'};
    }
  };
}

/** No accepted terminal on a failed private write/readback. Cleanup only the
 * exact inode positively created by this invocation; no arbitrary removal. */
async function publishIndex(writer:AuditWriter,raw:Buffer,verify:()=>Promise<void>){
  const root=writer.root,path=join(root,INDEX);
  need(raw.length>0&&raw.length<=1024**2&&await realpath(root)===root);
  await writer.reserve(raw.length);
  const dir=await open(root,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
  let file:Awaited<ReturnType<typeof open>>|undefined,own:BigIntStats|undefined,complete=false;
  const checkDir=async()=>{const d=await dir.stat({bigint:true});need(d.isDirectory()&&(d.mode&0o777n)===0o700n&&d.uid===BigInt(process.getuid!())&&same(id(d),id(await lstat(root,{bigint:true})))&&await realpath(root)===root);};
  try{
    await checkDir();
    file=await open(path,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o400);
    own=await file.stat({bigint:true});need(own.isFile()&&own.nlink===1n&&own.uid===BigInt(process.getuid!()));
    await file.writeFile(raw);await file.sync();await dir.sync();
    const final=await file.stat({bigint:true});
    need(final.isFile()&&final.nlink===1n&&final.size===BigInt(raw.length)&&(final.mode&0o777n)===0o400n&&same(id(final),id(own))&&same(stamp(final),stamp(await lstat(path,{bigint:true}))));
    await checkDir();await verify();
    need(same(stamp(final),stamp(await file.stat({bigint:true})))&&same(stamp(final),stamp(await lstat(path,{bigint:true}))));
    await checkDir();await file.close();file=undefined;complete=true;
  } finally{
    try{
      if(!complete&&own){
        await checkDir();
        const named=await lstat(path,{bigint:true});
        if(named.isFile()&&!named.isSymbolicLink()&&same(id(named),id(own))) {await unlink(path);await dir.sync();}
      }
    }finally{try{await file?.close();}finally{await dir.close();}}
  }
}
