import { resolve } from 'node:path';
import { err, ok, type Result } from '@civic-source/types';
import { auditInventory, auditSource, requireAuditCommit, acceptedAuditInventory } from './source-audit-input.js';
import { auditJson, auditSha, freshAuditWriter } from './source-audit-io.js';
import { auditSourceInventory, type AuditSourceInventory, type AuditSourceRecord } from './source-audit-oracle.js';
import { auditBatch,prepareTitleAuditBatch,finishTitleAuditBatch,type PreparedAuditBatch } from './source-audit-batch.js';
import { auditTitleWitness,TITLE_WITNESS_PROFILE } from './source-audit-title-witness.js';
import { privateShardedTitleWriter,SHARDED_REPORT_PROFILE } from './source-audit-sharded-parent.js';
import { sourceAuditRecipe } from './source-audit-recipe.js';
import { loadAuditResume } from './source-audit-resume.js';
import { auditTransport } from './source-audit-transport.js';
import { auditTitleProducer } from './source-audit-title-producer.js';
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

async function initialize(options: SourceAuditOptions) {
  validateScope(options);
  const source = await auditInventory(options.inventory);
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
  if (streaming) retained = await materializeAuditMember(writer, options.archive, source, options.streamArchiveStamp!);
  else await writer.write('input.xml', xml!);
  const sourceInventory = await auditSourceInventory(writer, source,options.unqualifiedNotesFallback===true);
  const recipe = await sourceAuditRecipe(sourceInventory,options.literalCandidateTables,options.literalCandidateOrdinary,options.acceptedGitBatch,streaming ? STREAM_MEMBER_PROFILE : undefined, options.parseOnceTitleWitness ? TITLE_WITNESS_PROFILE : undefined,options.shardedReport ? SHARDED_REPORT_PROFILE : undefined,options.literalSourceBrackets,options.unqualifiedNotesFallback);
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
