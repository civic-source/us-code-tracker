import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SourceCorrectionCandidate, AuditProducerHold, AuditProducerHoldReason } from './source-correction-candidate.js';
import type { SourceAuditOptions } from './source-audit.js';
import type { AuditInventory } from './source-audit-input.js';
import { acceptedAuditBytes } from './source-audit-input.js';
import { auditCommand } from './source-audit-process.js';
import { auditClock, auditJson, auditPhaseMetrics, auditSha, readAuditInput, type AuditPhaseMetrics, type AuditWriter } from './source-audit-io.js';
import { auditBody, auditDifference, auditRendered, type ObservedAuditHtmlPin } from './source-audit-record.js';
import { UNQUALIFIED_NOTES_FALLBACK_PROFILE } from './source-audit-unqualified-notes-table-lane.js';
import { literalBracketOwnerEligible,LITERAL_BRACKET_PROJECTION_PROFILE } from './source-audit-literal-brackets.js';
import { auditBatchWitnesses, compactAuditWitness, type AuditCheck, type AuditSourceRecord, type AuditWitness } from './source-audit-oracle.js';
import type { AuditRecipe } from './source-audit-recipe.js';
import { auditStagingKey, type AuditResumeState, type ResumeCandidate } from './source-audit-resume.js';

interface BatchContext {
  options: SourceAuditOptions; source: AuditInventory; records: AuditSourceRecord[];
  name: string; recipe: AuditRecipe; resume: AuditResumeState;
  acceptedPaths: string[];
  titleProducerManifestSha?: string;
}
interface RecordInput { sourceRecord: AuditSourceRecord; old: Buffer | null; stagingKey: string; cached?: ResumeCandidate }

async function recordInputs(context: BatchContext, metrics: AuditPhaseMetrics): Promise<RecordInput[]> {
  const result = [];
  // Keep one existing window only. The old path (including missing semantics
  // and per-owner timings) is unchanged unless explicitly selected.
  let pooled: (Buffer|null)[] | undefined;
  if(context.options.acceptedGitBatch){
    const {acceptedAuditBatch}=await import('./source-audit-accepted-batch.js');
    const batch=await acceptedAuditBatch(context.options.dataRepository,context.options.acceptedRef,context.records.map(r=>r.path!));
    if(batch.bytes.length!==context.records.length)throw new Error('Accepted Git batch width differs from owner window');
    const accepted=new Set(context.acceptedPaths);
    for(const [i,row] of context.records.entries()){
      const value=batch.bytes[i];
      if(value===undefined||(value!==null)!==accepted.has(row.path!))throw new Error('Accepted Git batch differs from immutable path inventory');
    }
    pooled=batch.bytes;
    metrics.markAcceptedGitWindow(batch.observation,pooled.filter(b=>b!==null).length);
  }
  for (const [index,sourceRecord] of context.records.entries()) {
    let old:Buffer|null;
    if(pooled){
      const value=pooled[index];
      if(value===undefined)throw new Error('Accepted Git batch result absent');
      old=value; // null is a verified missing path, never a fallback read.
    }else{
      const gitAt = auditClock();
      old = await acceptedAuditBytes(context.options.dataRepository, context.options.acceptedRef, sourceRecord.path!);
      metrics.mark('accepted-git', gitAt, { section: sourceRecord.section!, lane: 'stored' }, undefined, old?.length);
    }
    const stagingKey = auditStagingKey({ source: context.source, recipe: context.recipe,
      generatedAt: context.options.generatedAt, record: sourceRecord, acceptedBytes: old });
    const previous = context.resume.candidates.get(sourceRecord.identifier!);
    const cached = previous?.key === stagingKey ? previous : undefined;
    // Historical manifests without literal section pins can participate in
    // invalidation, but never seed a same-recipe bounded audit.
    if (cached && cached.base.files.filter(file => file.path === sourceRecord.path &&
      file.sha256 === cached.sha256 && file.section === sourceRecord.section).length !== 1) {
      throw new Error('Resume staging section differs from its producer manifest');
    }
    if (previous && !cached) context.resume.invalidatedCandidates++;
    result.push({ sourceRecord, old, stagingKey, ...(cached ? { cached } : {}) });
  }
  return result;
}

function requireProducerIdentity(candidate: SourceCorrectionCandidate, context: BatchContext): void {
  const expected = { schemaVersion: 'usct.source-correction-candidate/v1', state: 'candidate',
    source: { sha256: context.source.member.sha256, byteLength: context.source.member.byteLength }, title: context.source.title,
    generatedAt: context.options.generatedAt, releaseLabel: context.source.releaseLabel,
    dependencyLockSha256: context.recipe.files['pnpm-lock.yaml'],
    candidateProducerSha256: context.recipe.files['scripts/lib/source-correction-candidate.ts'],
    compilerDistributions: context.recipe.compilerDistributions, ...(context.recipe.literalBracketProjectionProfile?{literalBracketProfile:context.recipe.literalBracketProjectionProfile}:{}), ...(context.recipe.unqualifiedNotesFallbackProfile?{unqualifiedNotesFallbackProfile:context.recipe.unqualifiedNotesFallbackProfile}:{}) };
  const actual = { schemaVersion: candidate.schemaVersion, state: candidate.state, source: candidate.source,
    title: candidate.title, generatedAt: candidate.generatedAt, releaseLabel: candidate.releaseLabel,
    dependencyLockSha256: candidate.dependencyLockSha256, candidateProducerSha256: candidate.candidateProducerSha256,
    compilerDistributions: candidate.compilerDistributions, ...(Object.hasOwn(candidate,'literalBracketProfile')?{literalBracketProfile:candidate.literalBracketProfile}:{}), ...(Object.hasOwn(candidate,'unqualifiedNotesFallbackProfile')?{unqualifiedNotesFallbackProfile:candidate.unqualifiedNotesFallbackProfile}:{}) };
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error('Candidate producer identity differs from the pinned current recipe');
}

export async function writeAuditBatchFootnotes(writer: AuditWriter, source: AuditInventory, records: AuditSourceRecord[], name: string): Promise<string | undefined> {
  const rows = records.flatMap(record => record.footnote ? [record.footnote] : []);
  if (!rows.length) return undefined;
  if (source.schemaVersion !== 'usct.retained-source-inventory/v2') throw new Error('Footnote plan outside aggregate source scope');
  const raw = auditJson({ schemaVersion: 'usct.audit-footnote-plan/v1', sourceSha: source.member.sha256,
    edition: source.releaseLabel, rows });
  await writer.write(`${name}-footnotes.json`, raw);
  return auditSha(raw);
}

export async function writeAuditBatchTables(writer: AuditWriter, source: AuditInventory, records: AuditSourceRecord[], name: string): Promise<string | undefined> {
  const rows=records.flatMap(record=>record.notesTables ? [record.notesTables] : []);
  if(!rows.length)return undefined;
  if(source.schemaVersion!=='usct.retained-source-inventory/v2')throw new Error('Table plan outside aggregate source scope');
  const raw=auditJson({schemaVersion:'usct.audit-notes-table-plan/v1',sourceSha:source.member.sha256,edition:source.releaseLabel,rows});
  if(Buffer.byteLength(raw)>128*1024)throw new Error('Audit table plan exceeds bound');
  await writer.write(`${name}-tables.json`,raw);
  return auditSha(raw);
}

export async function writeAuditBatchDeepItems(writer:AuditWriter,source:AuditInventory,records:AuditSourceRecord[],name:string):Promise<string|undefined>{
  const rows=records.flatMap(record=>record.deepItems?[record.deepItems]:[]);
  if(!rows.length)return undefined;
  if(source.schemaVersion!=='usct.retained-source-inventory/v2')throw new Error('Deep item plan outside aggregate source scope');
  const raw=auditJson({schemaVersion:'usct.audit-deep-items-plan/v1',sourceSha:source.member.sha256,edition:source.releaseLabel,rows});
  if(Buffer.byteLength(raw)>256*1024)throw new Error('Deep item plan exceeds bound');
  await writer.write(`${name}-deep-items.json`,raw);
  return auditSha(raw);
}

export async function writeAuditBatchOperativeBlanks(writer: AuditWriter, source: AuditInventory, records: AuditSourceRecord[], name: string): Promise<string | undefined> {
  const rows=records.flatMap(record=>record.operativeBlank ? [record.operativeBlank] : []);
  if(!rows.length)return undefined;
  if(source.schemaVersion!=='usct.retained-source-inventory/v2')throw new Error('Operative blank plan outside aggregate source scope');
  const raw=auditJson({schemaVersion:'usct.audit-operative-blank-plan/v1',sourceSha:source.member.sha256,edition:source.releaseLabel,rows});
  if(Buffer.byteLength(raw)>128*1024)throw new Error('Operative blank plan exceeds bound');
  await writer.write(`${name}-operative-blanks.json`,raw);
  return auditSha(raw);
}

async function freshStage(writer: AuditWriter, context: BatchContext, inputs: RecordInput[]): Promise<SourceCorrectionCandidate> {
  const sections = inputs.map(item => item.sourceRecord.section!);
  if (context.titleProducerManifestSha === undefined) {
    if(context.recipe.unqualifiedNotesFallbackProfile)throw new Error('Unqualified Notes fallback requires title producer');
    if(context.recipe.literalBracketProjectionProfile)throw new Error('Literal bracket projection requires title producer');
    await writer.reserve((sections.length + 1) * 2 * 1024 ** 2 + inputs.filter(row=>row.sourceRecord.notesTables).length * 256 * 1024);
    const script = fileURLToPath(new URL('../prepare-source-correction.ts', import.meta.url));
    const footnoteSha = await writeAuditBatchFootnotes(writer, context.source, inputs.map(input => input.sourceRecord), context.name);
    const tableSha=await writeAuditBatchTables(writer, context.source, inputs.map(input=>input.sourceRecord), context.name);
    const deepSha=await writeAuditBatchDeepItems(writer,context.source,inputs.map(input=>input.sourceRecord),context.name);
    const deepArgs=deepSha?['--deep-items',join(writer.root,`${context.name}-deep-items.json`),'--deep-items-sha256',deepSha]:[];
    const blankSha=await writeAuditBatchOperativeBlanks(writer,context.source,inputs.map(input=>input.sourceRecord),context.name);
    const blankArgs=blankSha?['--operative-blanks',join(writer.root,`${context.name}-operative-blanks.json`),'--operative-blanks-sha256',blankSha]:[];
    const tableArgs=tableSha?['--tables',join(writer.root,`${context.name}-tables.json`),'--tables-sha256',tableSha]:[];
    const footnoteArgs = footnoteSha ? ['--footnotes', join(writer.root, `${context.name}-footnotes.json`), '--footnotes-sha256', footnoteSha] : [];
    const subdivisions = inputs.filter(input => input.sourceRecord.nativeSubdivision === true).map(input => input.sourceRecord.section!);
    const subdivisionArgs = subdivisions.length ? ['--native-subdivision-sections',subdivisions.join(',')] : [];
    const result = await auditCommand(process.execPath, ['--max-old-space-size=2048', '--import', 'tsx', script,
      '--xml', join(writer.root, 'input.xml'), '--sha256', context.source.member.sha256, '--title', context.source.title,
      '--sections', sections.join(','), '--release', context.source.releaseLabel, '--generated-at', context.options.generatedAt,
      '--output', join(writer.root, `${context.name}-candidate`), '--purpose', context.source.schemaVersion === 'usct.retained-source-inventory/v2' ? 'bounded-audit-aggregate-v2' : 'bounded-audit', ...footnoteArgs, ...tableArgs, ...subdivisionArgs, ...blankArgs, ...deepArgs]);
    await writer.adopt(`${context.name}-candidate`);
    await writer.write(`${context.name}-producer.stdout.txt`, result.stdout);
    await writer.write(`${context.name}-producer.stderr.txt`, result.stderr);
    if (result.code !== 0) throw new Error('Bounded source-correction producer failed; retained its diagnostics');
  }
  const bytes = await readAuditInput(join(writer.root, `${context.name}-candidate/candidate-manifest.json`), 2 * 1024 ** 2);
  if (context.titleProducerManifestSha !== undefined && auditSha(bytes) !== context.titleProducerManifestSha) throw new Error('Title producer manifest differs from observed completion');
  const candidate = JSON.parse(bytes.toString('utf8')) as SourceCorrectionCandidate;
  requireProducerIdentity(candidate, context);
  if (context.titleProducerManifestSha !== undefined && JSON.stringify(candidate.sections) !== JSON.stringify([...sections].sort())) {
    throw new Error('Title producer manifest section closure differs');
  }
  const wanted = new Set(inputs.map(item => item.sourceRecord.section!));
  const covered = new Set<string>();
  const paths = new Set<string>();
  const reasons = new Set<AuditProducerHoldReason>(['owner-not-emitted', 'owner-ambiguous', 'unsafe-candidate-path',
    'candidate-timestamp-missing', 'candidate-markdown-too-wide', 'candidate-path-collision']);
  if (!Array.isArray(candidate.files) || !Array.isArray(candidate.heldSections)) throw new Error('Candidate producer scope is incomplete');
  for (const file of candidate.files) {
    if (!file || Object.keys(file).length !== (3+Number(file.tablesSha256!==undefined)+Number(file.literalBracketProjection!==undefined)+Number(file.unqualifiedNotesFallbackProjection!==undefined)) || typeof file.section !== 'string' || !wanted.has(file.section) || covered.has(file.section) ||
      typeof file.path !== 'string' || !/^statutes\/title-[\da-z]+\/chapter-[A-Za-z0-9-]+\/section-[A-Za-z0-9-]+\.md$/.test(file.path) ||
      paths.has(file.path) || typeof file.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(file.sha256)) {
      throw new Error('Candidate producer file partition differs from requested staging scope');
    }
    const sourceRecord=context.records.find(row=>row.section===file.section);
    if(Boolean(sourceRecord?.notesTables)!==Boolean(file.tablesSha256) || (file.tablesSha256!==undefined&&
      (typeof file.tablesSha256!=='string'||!/^[0-9a-f]{64}$/.test(file.tablesSha256))))throw new Error('Candidate table sidecar scope mismatch');
    const projection=file.literalBracketProjection;
    if(Object.hasOwn(file,'literalBracketProjection')&&(!projection||context.recipe.literalBracketProjectionProfile!==LITERAL_BRACKET_PROJECTION_PROFILE||!sourceRecord||!literalBracketOwnerEligible(sourceRecord)||
      Object.keys(projection).length!==4||projection.profile!==LITERAL_BRACKET_PROJECTION_PROFILE||!Number.isSafeInteger(projection.glyphs)||projection.glyphs<1||projection.glyphs>2*1024**2||
      typeof projection.originalBodySha256!=='string'||!/^[a-f0-9]{64}$/.test(projection.originalBodySha256)||typeof projection.projectedBodySha256!=='string'||!/^[a-f0-9]{64}$/.test(projection.projectedBodySha256)||
      projection.originalBodySha256===projection.projectedBodySha256))throw new Error('Candidate literal bracket file projection scope mismatch');
    const notesProjection=file.unqualifiedNotesFallbackProjection;
    if(Boolean(sourceRecord?.unqualifiedNotesTableRole)!==Object.hasOwn(file,'unqualifiedNotesFallbackProjection')||
      (Object.hasOwn(file,'unqualifiedNotesFallbackProjection')&&(!notesProjection||context.recipe.unqualifiedNotesFallbackProfile!==UNQUALIFIED_NOTES_FALLBACK_PROFILE||!sourceRecord?.unqualifiedNotesTableRole||projection||file.tablesSha256||
        Object.keys(notesProjection).length!==3||notesProjection.profile!==UNQUALIFIED_NOTES_FALLBACK_PROFILE||typeof notesProjection.originalBodySha256!=='string'||!/^[a-f0-9]{64}$/.test(notesProjection.originalBodySha256)||typeof notesProjection.projectedBodySha256!=='string'||!/^[a-f0-9]{64}$/.test(notesProjection.projectedBodySha256)||notesProjection.originalBodySha256===notesProjection.projectedBodySha256)))throw new Error('Unqualified Notes fallback file projection scope mismatch');
    covered.add(file.section); paths.add(file.path);
  }
  for (const hold of candidate.heldSections) {
    if (!hold || typeof hold.section !== 'string' || !wanted.has(hold.section) || covered.has(hold.section) ||
      !reasons.has(hold.reason) || Object.keys(hold).length !== 2) throw new Error('Candidate producer hold partition differs');
    covered.add(hold.section);
  }
  if (covered.size !== wanted.size) throw new Error('Candidate producer manifest did not close the requested staging scope');
  return candidate;
}

async function stage(writer: AuditWriter, context: BatchContext, inputs: RecordInput[]): Promise<SourceCorrectionCandidate> {
  const fresh = inputs.filter(item => !item.cached);
  const base = fresh.length ? await freshStage(writer, context, fresh) : inputs[0]!.cached!.base;
  requireProducerIdentity(base, context);
  const files: SourceCorrectionCandidate['files'] = [];
  const heldSections: AuditProducerHold[] = [];
  for (const input of inputs) {
    const path = input.sourceRecord.path!;
    const section = input.sourceRecord.section!;
    if (input.cached) {
      const bytes = await readAuditInput(input.cached.path, 2 * 1024 ** 2);
      if (auditSha(bytes) !== input.cached.sha256) throw new Error('Pinned resume staging bytes changed before copying');
      await writer.write(`${context.name}-candidate/${path}`, bytes);
      const entry=input.cached.base.files.find(file=>file.path===path&&file.sha256===input.cached!.sha256&&file.section===section)!;
      if(Boolean(entry.tablesSha256)!==Boolean(input.sourceRecord.notesTables))throw new Error('Resume table scope mismatch');
      if(entry.tablesSha256){
        const tables=await readAuditInput(input.cached.path+'.tables.json',256*1024);
        if(auditSha(tables)!==entry.tablesSha256)throw new Error('Resume table sidecar changed');
        await writer.write(`${context.name}-candidate/${path}.tables.json`,tables);
      }
      files.push({ path, sha256: input.cached.sha256, section, ...(entry.tablesSha256?{tablesSha256:entry.tablesSha256}:{}) });
      context.resume.reusedCandidates++;
    } else {
      const hold = base.heldSections?.find(item => item.section === section);
      if (hold) { heldSections.push(hold); continue; }
      const file = base.files.find(item => item.section === section);
      if (!file) throw new Error('Fresh candidate section is missing from producer manifest');
      if (file.path !== path) { heldSections.push({ section, reason: 'independent-path-mismatch' }); continue; }
      files.push(file);
    }
  }
  const candidate = { ...base, sections: inputs.map(item => item.sourceRecord.section!).sort(),
    files: files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
    heldSections: heldSections.sort((a, b) => a.section < b.section ? -1 : a.section > b.section ? 1 : 0) };
  await writer.write(`${context.name}-candidate-manifest.json`, auditJson(candidate));
  return candidate;
}

async function renderRecord(writer: AuditWriter, context: BatchContext, input: RecordInput, candidate: SourceCorrectionCandidate, metrics: AuditPhaseMetrics, observeHtml?: (pin:ObservedAuditHtmlPin)=>void) {
  const { sourceRecord, old, stagingKey } = input;
  const path = sourceRecord.path!;
  const section = sourceRecord.section!;
  const entry = candidate.files.find(file => file.path === path);
  if (!entry) throw new Error('Candidate path differs from independent source mapping');
  const timing = { metrics, section, lane: 'candidate' as const };
  const readAt = auditClock();
  const current = await readAuditInput(join(writer.root, `${context.name}-candidate`, path), 2 * 1024 ** 2);
  metrics.mark('candidate-read', readAt, timing, undefined, current.length);
  const hashAt = auditClock();
  if (auditSha(current) !== entry.sha256) throw new Error('Candidate staged bytes differ from their manifest');
  metrics.mark('candidate-hash', hashAt, timing, current.length);
  if(entry.literalBracketProjection){
    const projection=entry.literalBracketProjection,body=auditBody(current);let glyphs=0;
    const reversed=body.replace(/&#(?:91|93);/g,entity=>{glyphs++;return entity==='&#91;'?'[':']';});
    if(glyphs!==projection.glyphs||auditSha(body)!==projection.projectedBodySha256||auditSha(reversed)!==projection.originalBodySha256)throw new Error('Candidate literal bracket body projection differs');
  }
  if(entry.unqualifiedNotesFallbackProjection&&auditSha(auditBody(current))!==entry.unqualifiedNotesFallbackProjection.projectedBodySha256)throw new Error('Unqualified Notes fallback staged body differs');
  const sidecarAt = auditClock();
  const tableBytes=entry.tablesSha256?await readAuditInput(join(writer.root,`${context.name}-candidate`,path+'.tables.json'),256*1024):undefined;
  if(Boolean(tableBytes)!==Boolean(sourceRecord.notesTables)||(tableBytes&&auditSha(tableBytes)!==entry.tablesSha256))throw new Error('Candidate table sidecar mismatch');
  if (tableBytes) metrics.mark('sidecar-read-hash', sidecarAt, timing, undefined, tableBytes.length);
  const ordinaryTypography=!sourceRecord.footnote&&!sourceRecord.notesTables ? context.recipe.candidateOrdinaryTypography : undefined;
  const checks: AuditCheck[] = [{ id: `${section}-candidate`, identity: sourceRecord.identifier!,
    html: `records/${section}-candidate.html`, htmlSha256: await auditRendered(writer, `records/${section}-candidate.html`, current,
      sourceRecord.footnote ? { scope: sourceRecord.footnote, edition: context.source.releaseLabel, sourceSha: context.source.member.sha256 } : undefined,
      sourceRecord.notesTables && tableBytes ? {scope:sourceRecord.notesTables,raw:tableBytes,...(context.recipe.candidateTableTypography ? {typography:context.recipe.candidateTableTypography} : {})}:undefined, timing, ordinaryTypography, observeHtml) }];
  if (old !== null) checks.push({ id: `${section}-stored`, identity: sourceRecord.identifier!,
    html: `records/${section}-stored.html`, htmlSha256: await auditRendered(writer, `records/${section}-stored.html`, old, undefined, undefined, {metrics,section,lane:'stored'}, undefined, observeHtml) });
  const label = old?.toString('utf8').match(/^current_through: (.+)$/m)?.[1];
  const acceptedReleaseMatches = old === null || label === context.source.releaseLabel || label === JSON.stringify(context.source.releaseLabel);
  const identityPaths = context.acceptedPaths.filter(path => path.endsWith(`/section-${section}.md`));
  const acceptedPathMatches = identityPaths.length <= 1 && identityPaths.every(item => item === path);
  return { record: { ...sourceRecord, ...(ordinaryTypography ? {candidateOrdinaryTypography:ordinaryTypography} : {}), ...(sourceRecord.notesTables&&context.recipe.candidateTableTypography ? {candidateTableTypography:context.recipe.candidateTableTypography} : {}), stagingKey, difference: auditDifference(old, current), acceptedReleaseMatches, acceptedPathMatches,
    storedSha256: old === null ? null : auditSha(old), candidateSha256: auditSha(current),
    candidatePath: `${context.name}-candidate/${path}`, bodySha256: auditSha(auditBody(current)) }, checks, literalBracketProjection:entry.literalBracketProjection, unqualifiedNotesFallbackProjection:entry.unqualifiedNotesFallbackProjection };
}

function classification(state: { operationallyComplete: boolean; acceptedPathMatches: boolean; acceptedReleaseMatches: boolean;
  candidatePass: boolean; storedPass: boolean; missingStored: boolean }): string {
  if (!state.operationallyComplete) return 'comparison_inconclusive';
  if (!state.acceptedPathMatches) return 'accepted_path_conflict';
  if (!state.acceptedReleaseMatches) return 'accepted_release_mismatch';
  if (!state.candidatePass) return 'current_candidate_blocked';
  if (state.storedPass) return 'both_fragment_pass';
  return state.missingStored ? 'new_source_record_fragment_pass' : 'stored_failure_current_fragment_pass';
}

export type CompactHtmlIntent = {section:string;candidateEmitted:boolean;acceptedPresent:boolean};
export type CompactHtmlPack = {indexBytes:number;indexSha256:string;archiveBytes:number;rawBytes:number;entries:number;releaseAuthority:false;retirementAuthorized:false};
/** Parent supplies the explicit observed-pin adapter in a separately reviewed
 * private profile. This seam does not issue a receipt, perform independent
 * transport verification or retire files. Loose default remains unchanged.
 */
export interface CompactHtmlWindow {
  packedRoot:string;
  write(path:string,raw:Buffer):Promise<ObservedAuditHtmlPin>;
  pack(pins:ObservedAuditHtmlPin[]):Promise<CompactHtmlPack>;
  retire(raw:Buffer,sha256:string):Promise<{retiredScratchLeaves:number;indexSha256:string;releaseAuthority:false}>;
  close():Promise<void>;
}
export type CompactHtmlFactory=(rows:CompactHtmlIntent[])=>Promise<CompactHtmlWindow>;
type CompactHtmlPrepared={window:CompactHtmlWindow;receipt:CompactHtmlPack;observedPins:ObservedAuditHtmlPin[]};
const sameHtmlPin=(a:ObservedAuditHtmlPin,b:ObservedAuditHtmlPin)=>a.path===b.path&&a.byteLength===b.byteLength&&a.sha256===b.sha256;

async function prepareAuditBatch(writer: AuditWriter, context: BatchContext, metrics: AuditPhaseMetrics, compactFactory?:CompactHtmlFactory) {
  const inputs = await recordInputs(context, metrics);
  const stageAt = auditClock();
  const candidate = await stage(writer, context, inputs);
  metrics.mark('stage', stageAt);
  let compactWindow:CompactHtmlWindow|undefined;
  const renderPins:ObservedAuditHtmlPin[]=[],capturedPins:ObservedAuditHtmlPin[]=[];
  let renderWriter=writer;
  try {
    if(compactFactory){
      if(inputs.some(input=>input.cached))throw new Error('Compact HTML excludes resumed candidate data');
      const intent=inputs.map(({sourceRecord,old})=>{
        const section=sourceRecord.section!;
        const emitted=candidate.files.filter(f=>f.section===section&&f.path===sourceRecord.path);
        const held=candidate.heldSections?.filter(f=>f.section===section)??[];
        if(emitted.length+held.length!==1)throw new Error('Compact HTML intent differs from exact producer manifest');
        return {section,candidateEmitted:emitted.length===1,acceptedPresent:old!==null};
      });
      if(intent.some(r=>r.candidateEmitted)){
        compactWindow=await compactFactory(intent);
        const capture=compactWindow;
        // Only auditRendered receives this proxy; producer evidence and
        // independent plans still use the exact existing writer and paths.
        renderWriter={...writer,async write(path,bytes){
          const raw=typeof bytes==='string'?Buffer.from(bytes):bytes;
          if(!/^records\/[0-9]+[A-Za-z]*-(?:candidate|stored)\.html$/.test(path)||raw.length>16*1024**2)throw new Error('Compact HTML write outside planned lane');
          await writer.reserve(raw.length);
          const observed=await capture.write(path,raw);
          if(!sameHtmlPin(observed,{path,byteLength:raw.length,sha256:auditSha(raw)}))throw new Error('Compact HTML capture differs from emitted bytes');
          capturedPins.push(observed);
        }};
      }
    }
    const rendered = [];
    const producerHeld = [];
    for (const input of inputs) {
      const hold = candidate.heldSections?.find(item => item.section === input.sourceRecord.section);
      if (hold) {
        // A known absent/ambiguous producer owner is a complete, non-passing
        // diagnostic accounting row. No candidate/stored witness is invented.
        producerHeld.push({ ...input.sourceRecord, stagingKey: input.stagingKey, classification: 'producer_held',
          producerHoldReason: hold.reason, operationallyComplete: true, candidatePass: false, storedPass: false,
          candidatePath: null, candidateSha256: null, candidateWitness: null, storedWitness: null,
          storedSha256: input.old === null ? null : auditSha(input.old), storedComparison: 'not-examined-producer-held' });
      } else rendered.push(await renderRecord(renderWriter, context, input, candidate, metrics, compactWindow?pin=>renderPins.push(pin):undefined));
    }

    const checks = rendered.flatMap(item => item.checks);
    let compactHtml:CompactHtmlPrepared|undefined;
    if(compactWindow){
      if(checks.length!==capturedPins.length||checks.length!==renderPins.length||
          checks.some((c,i)=>c.html!==renderPins[i]?.path||c.htmlSha256!==renderPins[i]?.sha256||!sameHtmlPin(renderPins[i]!,capturedPins[i]!)))throw new Error('Compact HTML render/check/transport pins differ');
      const receipt=await compactWindow.pack(renderPins);
      if(receipt.entries!==checks.length||receipt.rawBytes!==renderPins.reduce((n,p)=>n+p.byteLength,0)||receipt.releaseAuthority!==false||receipt.retirementAuthorized!==false)throw new Error('Compact HTML pack receipt differs');
      compactHtml={window:compactWindow,receipt,observedPins:renderPins};
    }
    return { rendered, producerHeld, candidate, checks, context, metrics,...(compactHtml?{compactHtml}:{}) };
  } catch(error:unknown){await compactWindow?.close();throw error;}
}

export type PreparedAuditBatch = Awaited<ReturnType<typeof prepareAuditBatch>>;

function finishPreparedAuditBatch(prepared: PreparedAuditBatch,witnesses:Map<string,AuditWitness>) {
  const {rendered,producerHeld,candidate,context}=prepared;
  const records = rendered.map(({ record,literalBracketProjection,unqualifiedNotesFallbackProjection }) => {
    const current = witnesses.get(`${record.section}-candidate`)!;
    const stored = witnesses.get(`${record.section}-stored`);
    const operationallyComplete = current.exitCode !== 2 && stored?.exitCode !== 2;
    if(unqualifiedNotesFallbackProjection&&current.exitCode!==2&&(current.pass||!Array.isArray(current.report.issues)||!current.report.issues.some(issue=>!!issue&&typeof issue==='object'&&'reason' in issue&&issue.reason==='table_or_footnote_structure_not_qualified')))throw new Error('Unqualified Notes fallback lost independent structural hold');
    const candidatePass = current.pass && record.acceptedReleaseMatches && record.acceptedPathMatches && operationallyComplete;
    return { ...record, ...(literalBracketProjection&&current.pass&&operationallyComplete?{candidateLiteralBracketProjection:{...literalBracketProjection,independentWitnessPass:true}}:{}), ...(unqualifiedNotesFallbackProjection?{candidateUnqualifiedNotesFallbackProjection:{...unqualifiedNotesFallbackProjection,independentStructureQualified:false}}:{}), operationallyComplete, storedPass: stored?.pass ?? false, candidatePass,
      classification: classification({ operationallyComplete, acceptedPathMatches: record.acceptedPathMatches,
        acceptedReleaseMatches: record.acceptedReleaseMatches, candidatePass, storedPass: stored?.pass ?? false,
        missingStored: record.storedSha256 === null }),
      candidateWitness: compactAuditWitness(current), storedWitness: compactAuditWitness(stored) };
  });
  return { records: [...records, ...producerHeld], manifest: { name: context.name, sections: context.records.map(record => record.section!), candidate } };
}

async function runAuditBatch(writer:AuditWriter,context:BatchContext,metrics:AuditPhaseMetrics) {
  const prepared=await prepareAuditBatch(writer,context,metrics);
  const witnessAt=auditClock();
  const witnesses: Map<string, AuditWitness> = prepared.checks.length ? await auditBatchWitnesses(writer, { checks:prepared.checks,
    sourceSha: context.source.member.sha256, batch: context.name, aggregateEditorial: context.source.schemaVersion === 'usct.retained-source-inventory/v2' }) : new Map();
  metrics.mark('witness',witnessAt);
  return finishPreparedAuditBatch(prepared,witnesses);
}

/** Cold title profile preserves compact render metadata; never retain old Markdown buffers. */
export async function prepareTitleAuditBatch(writer:AuditWriter,context:BatchContext):Promise<PreparedAuditBatch> {
  const metrics=auditPhaseMetrics(context.name,context.options.acceptedGitBatch);
  try{return await prepareAuditBatch(writer,context,metrics);}
  catch(error:unknown){try{await metrics.write(writer,false);}catch{/* preserve primary failure */}throw error;}
}

/** Explicit cold private compact seam. No existing caller and no public CLI
 * enablement until compact logical final transport and owned verifier join.
 */
export async function prepareCompactTitleAuditBatch(writer:AuditWriter,context:BatchContext,factory:CompactHtmlFactory):Promise<PreparedAuditBatch> {
  const o=context.options;
  if(o.all!==true||o.titleProducer!==true||o.parseOnceTitleWitness!==true||o.shardedReport!==true||o.acceptedGitBatch!==true||
      !o.streamArchiveStamp||o.resumeFrom!==undefined||o.resumeSha256!==undefined||o.sections!==undefined||o.unqualifiedNotesFallback!==undefined||o.literalSourceBrackets!==undefined||context.source.schemaVersion!=='usct.retained-source-inventory/v2')throw new Error('Compact HTML outside cold private large-title scope');
  const metrics=auditPhaseMetrics(context.name,o.acceptedGitBatch);
  try{return await prepareAuditBatch(writer,context,metrics,factory);}
  catch(error:unknown){try{await metrics.write(writer,false);}catch{/* preserve primary failure */}throw error;}
}

/** One shared title-witness time is retained in a distinct operation receipt. */
export async function finishTitleAuditBatch(writer:AuditWriter,prepared:PreparedAuditBatch,witnesses:Map<string,AuditWitness>) {
  let result:ReturnType<typeof finishPreparedAuditBatch>;
  try{result=finishPreparedAuditBatch(prepared,witnesses);}
  catch(error:unknown){try{await prepared.metrics.write(writer,false);}catch{/* preserve primary failure */}throw error;}
  await prepared.metrics.write(writer,true);
  return result;
}

/** Preserve completed or finite failed batch timing separately from canonical evidence. */
export async function auditBatch(writer: AuditWriter, context: BatchContext) {
  const metrics = auditPhaseMetrics(context.name,context.options.acceptedGitBatch);
  let result: Awaited<ReturnType<typeof runAuditBatch>>;
  try {
    result = await runAuditBatch(writer, context, metrics);
  } catch (error: unknown) {
    try { await metrics.write(writer, false); } catch { /* Preserve the original audit failure. */ }
    throw error;
  }
  // The private diagnostic requires its operational metrics. A quota/IO failure
  // must be held, not reported as successfully completed without measurements.
  await metrics.write(writer, true);
  return result;
}
