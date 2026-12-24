import { resolve,join,dirname,basename,isAbsolute } from 'node:path';
import { mkdir,statfs,readFile,realpath,lstat } from 'node:fs/promises';
import { err, ok, type Result } from '@civic-source/types';
import { auditInventory, auditSource, requireAuditCommit, acceptedAuditInventory } from './source-audit-input.js';
import { auditJson, auditSha, freshAuditWriter } from './source-audit-io.js';
import { auditSourceInventory, type AuditSourceInventory, type AuditSourceRecord } from './source-audit-oracle.js';
import { auditBatch,prepareTitleAuditBatch,prepareCompactTitleAuditBatch,finishTitleAuditBatch,type PreparedAuditBatch } from './source-audit-batch.js';
import { auditTitleWitness,auditCompactTitleWitness,TITLE_WITNESS_PROFILE,COMPACT_TITLE_WITNESS_PROFILE,type CompactTitleRuntime,type CompactVerifiedWindow } from './source-audit-title-witness.js';
import { privateShardedTitleWriter,SHARDED_REPORT_PROFILE } from './source-audit-sharded-parent.js';
import { sourceAuditRecipe,COMPACT_REPORT_PROFILE } from './source-audit-recipe.js';
import { loadAuditResume } from './source-audit-resume.js';
import { auditTransport } from './source-audit-transport.js';
import { auditTitleProducer } from './source-audit-title-producer.js';
import { createCompactTitleBudget } from './source-audit-compact-budget.js';
import { plannedCompactHtmlPaths,createObservedCompactHtmlWindow } from './source-audit-compact-window.mjs';
import { verifyCompactHtmlCapture } from './source-audit-compact-verify.js';
import { finishCompactTitleReport,finishActualCompactTitleReport } from './source-audit-compact-final-parent.js';
import {requireIssuedActualCompactAdmission,assertIssuedActualCompactAdmission,verifyActualCompactPreOwner,readIssuedActualInventory,type IssuedActualCompactAdmission} from './source-audit-compact-actual-admission.js';
import { canonicalReportShard,identityReportShard,type Shard } from './source-audit-sharded-report.js';
import { materializeAuditMember, STREAM_MEMBER_PROFILE, type RetainedAuditMember } from './source-audit-stream-member.js';

export interface SourceAuditOptions {
  inventory: string; archive: string; dataRepository: string; acceptedRef: string;
  generatedAt: string; outputDirectory: string; sections?: string[]; all?: boolean; resumeFrom?: string; resumeSha256?: string;
  titleProducer?: boolean;
  acceptedGitBatch?: true;
  literalCandidateTables?: true;
  literalCandidateOrdinary?: true;
  streamArchiveStamp?: string;
  parseOnceTitleWitness?: true;
  shardedReport?: true;
  literalSourceBrackets?:true;
  unqualifiedNotesFallback?:true;
}
type AuditRow = Record<string, unknown> & { candidatePass: boolean; index: number };
type AuditSummary = {selectedFragmentQualified:boolean;operationalFailures:boolean}&({manifestSha256:string}|{indexSha256:string;reportSchema:'usct.private-sharded-source-audit/v2'});

function selectedRecords(options: SourceAuditOptions, source: AuditSourceInventory): AuditSourceRecord[] {
  if (options.all) return source.records;
  return options.sections!.map(section => {
    const matches = source.records.filter(record => record.section === section && record.identityState === 'canonical_single');
    if (matches.length !== 1) throw new Error(`Requested source section is absent, grouped or ambiguous: ${section}`);
    return matches[0]!;
  }).sort((a, b) => a.index - b.index);
}

function validateScope(options: SourceAuditOptions): void {
  if(options.unqualifiedNotesFallback!==undefined&&(options.unqualifiedNotesFallback!==true||options.titleProducer!==true||options.all!==true||options.sections!==undefined||options.resumeFrom!==undefined||options.resumeSha256!==undefined||options.shardedReport!==undefined||options.parseOnceTitleWitness!==undefined||options.literalSourceBrackets!==undefined))throw new Error('Unqualified Notes fallback requires cold aggregate title producer; mixed/sharded/parse-once profile held');
  if(options.literalSourceBrackets!==undefined&&(options.literalSourceBrackets!==true||options.literalCandidateOrdinary!==true||options.titleProducer!==true||options.all!==true||options.sections!==undefined||options.resumeFrom!==undefined||options.resumeSha256!==undefined||options.shardedReport!==undefined))throw new Error('Literal source brackets require cold ordinary aggregate title producer; sharded profile held');
  if(options.acceptedGitBatch!==undefined&&(options.acceptedGitBatch!==true||options.titleProducer!==true||options.all!==true||options.sections!==undefined||options.resumeFrom!==undefined||options.resumeSha256!==undefined))throw new Error('Accepted Git batch requires cold all-owner title producer');
  if(options.shardedReport!==undefined&&(options.shardedReport!==true||options.parseOnceTitleWitness!==true))throw new Error('Sharded report requires cold parse-once title witness');
  if(options.parseOnceTitleWitness!==undefined&&(options.parseOnceTitleWitness!==true||options.streamArchiveStamp===undefined))throw new Error('Parse-once witness requires cold streaming aggregate title audit');
  if (options.streamArchiveStamp !== undefined && (typeof options.streamArchiveStamp !== 'string' || !options.titleProducer || !options.all || options.sections || options.resumeFrom !== undefined || options.resumeSha256 !== undefined)) throw new Error('Streaming selected member requires cold aggregate all-owner title producer');
  if(options.literalCandidateOrdinary!==undefined&&options.literalCandidateOrdinary!==true)throw new Error('Invalid private literal ordinary candidate profile');
  if(options.literalCandidateTables!==undefined&&options.literalCandidateTables!==true)throw new Error('Invalid private literal candidate table profile');
  if (options.titleProducer && (!options.all || options.sections || options.resumeFrom || options.resumeSha256)) throw new Error('Title producer requires a cold all-owner audit');
  if (Boolean(options.all) === Boolean(options.sections)) throw new Error('Choose exactly one of explicit sections or all inventory');
  if (options.sections && (!options.sections.length || new Set(options.sections).size !== options.sections.length
    || options.sections.some(section => !/^\d+[A-Za-z0-9-]*$/.test(section)))) throw new Error('Select distinct canonical section identifiers');
  const date = new Date(options.generatedAt);
  if (!Number.isFinite(date.valueOf()) || date.toISOString() !== options.generatedAt) throw new Error('A fixed canonical generation timestamp is required');
}

async function initialize(options: SourceAuditOptions,compact=false,admission?:IssuedActualCompactAdmission) {
  validateScope(options);
  const source = admission ? await readIssuedActualInventory(admission,options) : await auditInventory(options.inventory);
  if(options.literalCandidateOrdinary&&source.schemaVersion!=='usct.retained-source-inventory/v2')throw new Error('Literal ordinary candidates require aggregate audit inventory');
  if(options.literalCandidateTables&&source.schemaVersion!=='usct.retained-source-inventory/v2')throw new Error('Literal candidate tables require aggregate audit inventory');
  if (options.titleProducer && source.schemaVersion !== 'usct.retained-source-inventory/v2') throw new Error('Title producer requires aggregate audit inventory');
  await requireAuditCommit(options.dataRepository, options.acceptedRef);
  const streaming = options.streamArchiveStamp !== undefined;
  const xml = streaming ? undefined : await auditSource(options.archive, source);
  const resume = await loadAuditResume({ ...(options.resumeFrom ? { directory: options.resumeFrom } : {}),
    ...(options.resumeSha256 ? { sha256: options.resumeSha256 } : {}) });
  const writer = await freshAuditWriter(resolve(options.outputDirectory));
  let retained: RetainedAuditMember | undefined;
  if (streaming) {
    // Recheck exact held inventory immediately before the first member read.
    // Never parse a mutable named descriptor in the actual branch.
    if(admission)await readIssuedActualInventory(admission,options);
    retained = await materializeAuditMember(writer, options.archive, source, options.streamArchiveStamp!,admission);
  }
  else await writer.write('input.xml', xml!);
  const sourceInventory = await auditSourceInventory(writer, source,options.unqualifiedNotesFallback===true,admission);
  const recipe = await sourceAuditRecipe(sourceInventory,options.literalCandidateTables,options.literalCandidateOrdinary,options.acceptedGitBatch,streaming ? STREAM_MEMBER_PROFILE : undefined, compact?COMPACT_TITLE_WITNESS_PROFILE:options.parseOnceTitleWitness ? TITLE_WITNESS_PROFILE : undefined,compact?COMPACT_REPORT_PROFILE:options.shardedReport ? SHARDED_REPORT_PROFILE : undefined,options.literalSourceBrackets,options.unqualifiedNotesFallback);
  const acceptedInventory = await acceptedAuditInventory(options.dataRepository, options.acceptedRef, source.title,
    sourceInventory.records.flatMap(record => record.path ? [record.path] : []));
  return { options, source, writer, sourceInventory, recipe, acceptedInventory, resume, retained, selected: selectedRecords(options, sourceInventory) };
}
type AuditRun = Awaited<ReturnType<typeof initialize>> & {titleWitness?:{operationSha256:string;receiptSha256:string}};

async function finish(run: AuditRun, records: AuditRow[], batches: unknown[]): Promise<AuditSummary> {
  const { options, writer, source, sourceInventory, recipe, acceptedInventory, selected, resume } = run;
  records.sort((a, b) => a.index - b.index);
  const operationalFailures = records.some(record => record.operationallyComplete === false);
  const selectedFragmentQualified = records.length > 0 && records.every(item => item.candidatePass)
    && (!options.all || acceptedInventory.extraPaths.length === 0);
  const manifest = { schemaVersion: 'usct.source-correction-audit/v1', state: 'renderer-fragment-audit', source, sourceInventory, recipe, acceptedInventory,
    scope: { mode: options.all ? 'all' : 'explicit', identifiers: selected.map(record => record.identifier), ...(recipe.candidateTableTypography ? {candidateTableTypography:recipe.candidateTableTypography} : {}), ...(recipe.candidateOrdinaryTypography ? {candidateOrdinaryTypography:recipe.candidateOrdinaryTypography} : {}), ...(recipe.acceptedGitReadProfile ? {acceptedGitReadProfile:recipe.acceptedGitReadProfile} : {}), ...(recipe.literalBracketProjectionProfile?{literalBracketProjectionProfile:recipe.literalBracketProjectionProfile}:{}), ...(recipe.unqualifiedNotesFallbackProfile?{unqualifiedNotesFallbackProfile:recipe.unqualifiedNotesFallbackProfile}:{}),
      ...(run.retained ? {sourceTransportProfile: STREAM_MEMBER_PROFILE, inputMaterializationReceiptSha256:run.retained.receiptSha256} : {}),
      ...(run.titleWitness?{titleWitnessProfile:TITLE_WITNESS_PROFILE,titleWitnessOperationSha256:run.titleWitness.operationSha256,titleWitnessReceiptSha256:run.titleWitness.receiptSha256}:{}) },
    acceptedRef: options.acceptedRef, generatedAt: options.generatedAt, selectedFragmentQualified, operationalFailures,
    completeInventoryFragmentQualified: Boolean(options.all) && selectedFragmentQualified, publisherAcquisitionVerified: false,
    dataAccepted: false, buildCompleted: false, deploymentVerified: false, batches, records, transport: await auditTransport(writer.root,'',undefined,run.retained,run.titleWitness) };
  const bytes = auditJson(manifest);
  if (Buffer.byteLength(bytes) > 32 * 1024 ** 2) throw new Error('Canonical audit manifest exceeds 32 MiB');
  await writer.write('audit-manifest.json', bytes);
  await writer.write('audit-operation.json', auditJson({ reusedCandidates: resume.reusedCandidates, invalidatedCandidates: resume.invalidatedCandidates }));
  return { selectedFragmentQualified, operationalFailures, manifestSha256: auditSha(bytes) };
}

/** Stage independent diagnostics; accepted corpus, checkpoints, tags and publication state remain read-only. */
export async function auditSourceCorrection(options: SourceAuditOptions): Promise<Result<AuditSummary>> {
  try {
    const run:AuditRun = await initialize(options);
    const canonical = run.selected.filter(record => record.identityState === 'canonical_single');
    const titleManifests = options.titleProducer && canonical.length ? await auditTitleProducer(run.writer, run.source, options.generatedAt, canonical,run.recipe.literalBracketProjectionProfile,run.recipe.unqualifiedNotesFallbackProfile) : undefined;
    const records: AuditRow[] = [];
    const batches = [];
    const prepared:PreparedAuditBatch[]=[];
    const sharded=options.shardedReport&&run.retained?privateShardedTitleWriter(run.writer,{source:run.source,sourceInventory:run.sourceInventory,recipe:run.recipe,acceptedInventory:run.acceptedInventory,acceptedRef:options.acceptedRef,generatedAt:options.generatedAt,retained:run.retained}):undefined;
    if(options.shardedReport&&!sharded)throw new Error('Sharded report requires retained input');
    let completedWindows=0;
    for (let index = 0; index < canonical.length; index += 100) {
      const name = `batch-${String(index / 100).padStart(4, '0')}`;
      const titleProducerManifestSha = titleManifests?.get(name);
      if (titleManifests && !titleProducerManifestSha) throw new Error('Missing completed title producer window');
      const context={...run,acceptedPaths:run.acceptedInventory.paths,records:canonical.slice(index,index+100),name,...(titleProducerManifestSha?{titleProducerManifestSha}:{})};
      if(options.parseOnceTitleWitness)prepared.push(await prepareTitleAuditBatch(run.writer,context));
      else {const batch=await auditBatch(run.writer,context);records.push(...batch.records);batches.push(batch.manifest);}
    }
    if(options.parseOnceTitleWitness){
      if(!run.retained||!prepared.length)throw new Error('Parse-once title witness requires retained input and canonical windows');
      for await(const item of auditTitleWitness(run.writer,run.source,run.retained,prepared)){
        const pins={operationSha256:item.operationSha256,receiptSha256:item.receiptSha256};
        if(run.titleWitness&&JSON.stringify(run.titleWitness)!==JSON.stringify(pins))throw new Error('Title witness receipt closure differs');
        run.titleWitness=pins;
        const batch=await finishTitleAuditBatch(run.writer,item.prepared,item.witnesses);
        if(sharded)await sharded.addCanonical(item.prepared.context.records,batch.manifest,batch.records);
        else {records.push(...batch.records);batches.push(batch.manifest);}
        completedWindows++;
      }
      if(!run.titleWitness||completedWindows!==prepared.length)throw new Error('Title witness result closure differs');
      prepared.length=0;
    }
    if(sharded){
      const held=run.selected.filter(record=>record.identityState!=='canonical_single');
      for(let index=0;index<held.length;index+=100){
        const expected=held.slice(index,index+100);
        await sharded.addIdentity(expected,expected.map(record=>({...record,candidatePass:false,storedPass:false,classification:'identity_unresolved'})));
      }
      if(!run.titleWitness)throw new Error('Missing sharded title witness terminal');
      await run.writer.write('audit-operation.json',auditJson({reusedCandidates:run.resume.reusedCandidates,invalidatedCandidates:run.resume.invalidatedCandidates}));
      return ok(await sharded.finish(run.titleWitness));
    }
    for (const record of run.selected.filter(record => record.identityState !== 'canonical_single')) {
      records.push({ ...record, candidatePass: false, storedPass: false, classification: 'identity_unresolved' });
    }
    return ok(await finish(run, records, batches));
  } catch (error: unknown) { return err(error instanceof Error ? error : new Error(String(error))); }
}

/** Pure start predicate, no injectable measurement or override. */
export function compactProbeStartCapacity(availableBytes:bigint,memAvailableKiB:number):boolean {
  return typeof availableBytes==='bigint'&&availableBytes>=2684354560n&&Number.isSafeInteger(memAvailableKiB)&&memAvailableKiB>=3500000;
}
/** Enforced at the direct API as well as at the explicit probe CLI. Path
 * names alone confer no source authority; parent still owns invented scope.
 * Reject non-invented roots and escapes before any source/file-content read.
 */
async function requireInventedCompactProbeRoot(options:SourceAuditOptions){
  const root=dirname(options.outputDirectory);
  if(!isAbsolute(options.outputDirectory)||resolve(options.outputDirectory)!==options.outputDirectory||
      !/^invented-compact-title-probe-[A-Za-z0-9_-]+$/.test(basename(root)))throw new Error('Private compact probe requires invented root');
  for(const p of [options.inventory,options.archive,options.dataRepository]){
    if(!isAbsolute(p)||resolve(p)!==p||!p.startsWith(root+'/')||p===options.outputDirectory||p.startsWith(options.outputDirectory+'/'))throw new Error('Private compact probe path outside invented root');
  }
  if(await realpath(root)!==root)throw new Error('Private compact probe root not canonical');
  const st=await lstat(root);
  if(!st.isDirectory()||st.uid!==process.getuid?.()||(st.mode&0o777)!==0o700)throw new Error('Private compact probe root not private');
  for(const [p,isDirectory] of [[options.inventory,false],[options.archive,false],[options.dataRepository,true]] as const){
    if(await realpath(p)!==p)throw new Error('Private compact probe linked input');
    const x=await lstat(p);
    if(x.uid!==st.uid||(x.mode&0o022)!==0|| (isDirectory?!x.isDirectory():!x.isFile()||x.nlink!==1))throw new Error('Private compact probe input custody held');
  }
  try{await lstat(options.outputDirectory);throw new Error('Private compact probe output already exists');}
  catch (e: unknown) {
    if (!(e && (typeof e === 'object') && ('code' in e) && (e.code === 'ENOENT'))) throw e;
  }
  return root;
}
/** Private explicit compact probe only. Produces complete independent witness
 * observations and compact frame transport for the invented-review fixture,
 * but deliberately does not publish a final report index or claim release.
 * Real source lane remains held until independently verified final V3 parent.
 */
function requireCompactColdOptions(options:SourceAuditOptions){
  if(options.all!==true||options.titleProducer!==true||options.acceptedGitBatch!==true||options.parseOnceTitleWitness!==true||options.shardedReport!==true||
      !options.streamArchiveStamp||options.sections!==undefined||options.resumeFrom!==undefined||options.resumeSha256!==undefined||options.unqualifiedNotesFallback!==undefined||options.literalSourceBrackets!==undefined)throw new Error('Private compact cold probe scope held');
}
export async function auditCompactTitleProbe(options:SourceAuditOptions,runtime:CompactTitleRuntime,finalProof?:'invented-private-v3'){
  if(finalProof!==undefined&&finalProof!=='invented-private-v3')throw new Error('Private compact final proof profile held');
  requireCompactColdOptions(options);
  const root=await requireInventedCompactProbeRoot(options);
  return runCompactTitle(options,runtime,root,finalProof!==undefined);
}
/** Separate direct actual boundary. The current signed integration is
 * requires independently issued custody; arbitrary controls fail before
 * filesystem/source access. Do not use invented API/CLI for actual controls.
 */
export async function auditActualCompactTitle(control:unknown){
  const admission=requireIssuedActualCompactAdmission(control);
  requireCompactColdOptions(admission.options);
  return runCompactTitle(admission.options,admission.runtime,admission.stageRoot,true,admission);
}
async function runCompactTitle(options:SourceAuditOptions,runtime:CompactTitleRuntime,root:string,finalProof:boolean,admission?:IssuedActualCompactAdmission){
  if(admission){assertIssuedActualCompactAdmission(admission);if(options.outputDirectory!==admission.outputDirectory||root!==admission.stageRoot)throw new Error('Private actual compact root held');}
  // The reviewed owned large-title start floor stays mandatory before
  // initialize can open any input. No override and no inferred approval.
  const fs=await statfs(root,{bigint:true});
  const memory=/^MemAvailable:\s+(\d+)\s+kB$/m.exec(await readFile('/proc/meminfo','utf8'));
  if(!compactProbeStartCapacity(fs.bavail*fs.bsize,memory?Number(memory[1]):0))throw new Error('Private compact probe capacity held before source');
  const run=await initialize(options,true,admission);
  if(admission)verifyActualCompactPreOwner(admission,run.source,run.recipe,run.acceptedInventory.paths,options);
  if(!run.retained)throw new Error('Private compact probe requires retained source');
  const budget=createCompactTitleBudget(run.writer);run.writer=budget.writer;
  const parent=join(run.writer.root,'compact-evidence');await mkdir(parent,{mode:0o700});
  await budget.checkpoint();
  const canonical=run.selected.filter(row=>row.identityState==='canonical_single');
  if(!canonical.length)throw new Error('Private compact probe requires a canonical window');
  const manifests=await auditTitleProducer(run.writer,run.source,options.generatedAt,canonical);
  await budget.checkpoint();
  const prepared:PreparedAuditBatch[]=[],verified:(CompactVerifiedWindow|null)[]=[],shards:Shard['descriptor'][]=[];
  for(let index=0;index<canonical.length;index+=100){
    const ordinal=index/100,name='batch-'+String(ordinal).padStart(4,'0'),manifestSha=manifests.get(name);
    if(!manifestSha)throw new Error('Missing compact producer window');
    const context={...run,acceptedPaths:run.acceptedInventory.paths,records:canonical.slice(index,index+100),name,titleProducerManifestSha:manifestSha};
    const p=await prepareCompactTitleAuditBatch(run.writer,context,async rows=>{
      const intent=plannedCompactHtmlPaths(rows),actual=await createObservedCompactHtmlWindow(parent,ordinal,intent);
      let raw=0,entries=0;
      return {
        ...actual,
        async write(path,bytes){await budget.chargeHtml(bytes.length);raw+=bytes.length;entries++;return actual.write(path,bytes);},
        async pack(pins){const receipt=await actual.pack(pins,plan=>budget.beforeExactPack(raw,entries,plan).then(()=>undefined));await budget.chargeCompactIndex(receipt.indexBytes);await budget.checkpoint();return receipt;},
        async retire(rawReceipt,hash){const result=await actual.retire(rawReceipt,hash);await budget.checkpoint();return result;}
      };
    });
    const v=await verifyCompactHtmlCapture(run.writer,p,{executable:runtime.executable,byteLength:runtime.executablePin.byteLength,sha256:runtime.executablePin.sha256});
    prepared.push(p);verified.push(v);
    await budget.checkpoint();
  }
  const maxRaw=Math.max(0,...verified.map(v=>v?.rawBytes??0));
  const maxEntries=Math.max(0,...verified.map(v=>v?.observedPins.length??0));
  if(maxEntries)await budget.beforeWindowPhase('witness',maxRaw,maxEntries);
  let completed=0,producerHeld=0,witnessPass=0,witnessHeld=0,operationalFailures=false;
  let operationSha256:string|undefined,receiptSha256:string|undefined;
  for await(const item of auditCompactTitleWitness(run.writer,run.source,run.retained,prepared,verified,runtime)){
    if((operationSha256&&operationSha256!==item.operationSha256)||(receiptSha256&&receiptSha256!==item.receiptSha256))throw new Error('Private compact witness closure differs');
    operationSha256=item.operationSha256;receiptSha256=item.receiptSha256;
    const batch=await finishTitleAuditBatch(run.writer,item.prepared,item.witnesses);
    producerHeld+=batch.records.filter(r=>r.classification==='producer_held').length;
    for(const record of batch.records){if(record.classification==='producer_held')continue;if(record.operationallyComplete===false)operationalFailures=true;
      if(record.candidateWitness?.pass)witnessPass++;else witnessHeld++;}
    const shard=canonicalReportShard(completed,item.prepared.context.records,batch.manifest,batch.records);
    await run.writer.write(shard.descriptor.path,shard.raw);shards.push(shard.descriptor);await budget.checkpoint();completed++;
  }
  if(completed!==prepared.length||!operationSha256||!receiptSha256)throw new Error('Private compact witness did not close all windows');
  const held=run.selected.filter(r=>r.identityState!=='canonical_single');
  for(let i=0;i<held.length;i+=100){
    const expected=held.slice(i,i+100),shard=identityReportShard(i/100,expected,expected.map(r=>({...r,candidatePass:false,storedPass:false,classification:'identity_unresolved'})));
    await run.writer.write(shard.descriptor.path,shard.raw);shards.push(shard.descriptor);
  }
  await run.writer.write('audit-operation.json',auditJson({reusedCandidates:run.resume.reusedCandidates,invalidatedCandidates:run.resume.invalidatedCandidates}));
  const observed=await budget.checkpoint();
  if(producerHeld+witnessPass+witnessHeld!==canonical.length)throw new Error('Private compact probe count conservation differs');
  if(finalProof){
    if(operationalFailures)throw new Error('Private compact final proof has operational holds');
    const config={source:run.source,sourceInventory:run.sourceInventory,recipe:run.recipe,acceptedInventory:run.acceptedInventory,
      acceptedRef:options.acceptedRef,generatedAt:options.generatedAt,retained:run.retained,verified,witness:{operationSha256,receiptSha256},shards};
    const final=admission?await finishActualCompactTitleReport(run.writer,config,admission):await finishCompactTitleReport(run.writer,config);
    return {...final,finalReportHeld:false as const,operationalFailures:false as const,canonical:canonical.length,identityHeld:held.length,producerHeld,witnessPass,witnessHeld,operationSha256,receiptSha256,recipeSha256:run.recipe.sha256};
  }
  const summary={schema:'usct.private-compact-title-probe/v1',candidateOnly:true,releaseAuthority:false,finalReportHeld:true,reason:'compact-final-report-not-issued',
    canonical:canonical.length,identityHeld:held.length,producerHeld,witnessPass,witnessHeld,operationalFailures,operationSha256,receiptSha256,recipeSha256:run.recipe.sha256,logicalRawHtmlAndIndexBytes:observed.compactRawBytes,peakObservedAllocatedBytes:observed.peakObservedAllocatedBytes};
  await run.writer.write('compact-probe-held.json',auditJson(summary));await budget.checkpoint();return summary;
}
