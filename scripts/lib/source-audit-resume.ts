import { join, resolve } from 'node:path';
import type { SourceCorrectionCandidate } from './source-correction-candidate.js';
import type { AuditInventory } from './source-audit-input.js';
import type { AuditSourceRecord } from './source-audit-oracle.js';
import type { AuditRecipe } from './source-audit-recipe.js';
import { auditSha, readAuditInput } from './source-audit-io.js';
import { auditTransport, safeAuditRelative } from './source-audit-transport.js';

export interface ResumeCandidate { key: string; path: string; sha256: string; base: SourceCorrectionCandidate }
export interface AuditResumeState { candidates: Map<string, ResumeCandidate>; reusedCandidates: number; invalidatedCandidates: number }
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const digest = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

export function auditStagingKey(options: { source: AuditInventory; recipe: AuditRecipe; generatedAt: string;
  record: AuditSourceRecord; acceptedBytes: Buffer | null }): string {
  return auditSha(JSON.stringify({ source: options.source, recipeSha256: options.recipe.sha256,
    generatedAt: options.generatedAt, identifier: options.record.identifier, path: options.record.path,
    ...(options.record.footnote ? { footnote: options.record.footnote } : {}),
    ...(options.record.notesTables ? { notesTables: options.record.notesTables } : {}),
    ...(options.record.deepItems ? {deepItems:options.record.deepItems} : {}),
    ...(options.record.operativeBlank ? { operativeBlank: options.record.operativeBlank } : {}),
    acceptedSha256: options.acceptedBytes === null ? null : auditSha(options.acceptedBytes) }));
}

interface ResumeIdentity { identifier: string; section: string; stagingKey: string; path: string }
interface ResumeRecord extends ResumeIdentity { candidatePath: string; candidateSha256: string }
function resumeIdentity(value: Record<string, unknown>, title: string): ResumeIdentity {
  if (typeof value.section !== 'string' || !/^[0-9]+[A-Za-z]*$/.test(value.section)
    || typeof value.chapter !== 'string' || !/^[A-Za-z0-9-]+$/.test(value.chapter)
    || value.identifier !== `/us/usc/t${title}/s${value.section}`
    || value.path !== `statutes/title-${title}/chapter-${value.chapter}/section-${value.section}.md`
    || !digest(value.stagingKey)) throw new Error('Invalid canonical resume identity');
  return value as unknown as ResumeIdentity;
}
function resumeRecord(value: Record<string, unknown>): ResumeRecord {
  if (typeof value.identifier !== 'string' || typeof value.candidatePath !== 'string' || !safeAuditRelative(value.candidatePath)
    || !digest(value.candidateSha256) || !digest(value.stagingKey) || typeof value.path !== 'string') {
    throw new Error('Invalid resume staging record');
  }
  return value as unknown as ResumeRecord;
}

function resumeProducer(batches: unknown[], record: ResumeRecord): SourceCorrectionCandidate {
  const matches = batches.filter(batch => object(batch) && typeof batch.name === 'string'
    && record.candidatePath === `${batch.name}-candidate/${record.path}`);
  if (matches.length !== 1 || !object(matches[0]) || !object(matches[0].candidate)) throw new Error('Resume candidate manifest is missing or ambiguous');
  const base = matches[0].candidate as unknown as SourceCorrectionCandidate;
  if (!Array.isArray(base.files) || base.files.filter(file => file.path === record.path && file.sha256 === record.candidateSha256 && (file.section === undefined || file.section === record.section)).length !== 1) {
    throw new Error('Resume staging byte identity differs from its producer manifest');
  }
  return base;
}

function resumeCandidates(root: string, report: Record<string, unknown>): Map<string, ResumeCandidate> {
  if (!Array.isArray(report.records) || !Array.isArray(report.batches)) throw new Error('Resume report has no record/batch closure');
  if (!object(report.source) || typeof report.source.title !== 'string' || !/^[0-9]+[A-Za-z]*$/.test(report.source.title)) {
    throw new Error('Invalid resume source title');
  }
  const result = new Map<string, ResumeCandidate>();
  const seen = new Set<string>();
  for (const value of report.records) {
    if (!object(value)) throw new Error('Malformed resume record');
    if (value.identityState !== 'canonical_single') continue;
    const identity = resumeIdentity(value, report.source.title);
    if (seen.has(identity.identifier)) throw new Error('Ambiguous resume staging record');
    seen.add(identity.identifier);
    if (value.classification === 'producer_held') {
      if (value.candidatePass !== false || value.storedPass !== false || value.candidatePath !== null || value.candidateSha256 !== null ||
        value.candidateWitness !== null || value.storedWitness !== null || value.storedComparison !== 'not-examined-producer-held' ||
        value.operationallyComplete !== true || !(value.storedSha256 === null || digest(value.storedSha256)) ||
        typeof value.producerHoldReason !== 'string' || !['owner-not-emitted', 'owner-ambiguous', 'unsafe-candidate-path', 'candidate-timestamp-missing',
          'candidate-markdown-too-wide', 'candidate-path-collision', 'independent-path-mismatch'].includes(value.producerHoldReason)) {
        throw new Error('Malformed held producer resume record');
      }
      continue; // no candidate bytes exist; a later explicit audit re-observes it
    }
    const record = resumeRecord(value);
    result.set(record.identifier, { key: record.stagingKey, path: join(root, record.candidatePath),
      sha256: record.candidateSha256, base: resumeProducer(report.batches, record) });
  }
  return result;
}

export async function loadAuditResume(options: { directory?: string; sha256?: string }): Promise<AuditResumeState> {
  const empty = { candidates: new Map<string, ResumeCandidate>(), reusedCandidates: 0, invalidatedCandidates: 0 };
  if (Boolean(options.directory) !== Boolean(options.sha256)) throw new Error('Resume requires both prior directory and pinned manifest SHA-256');
  if (!options.directory) return empty;
  if (!digest(options.sha256)) throw new Error('Resume manifest SHA-256 is invalid');
  const root = resolve(options.directory);
  const bytes = await readAuditInput(join(root, 'audit-manifest.json'), 32 * 1024 ** 2);
  if (auditSha(bytes) !== options.sha256) throw new Error('Pinned resume manifest digest mismatch');
  const report: unknown = JSON.parse(bytes.toString('utf8'));
  if (!object(report) || report.schemaVersion !== 'usct.source-correction-audit/v1' || !Array.isArray(report.transport)) {
    throw new Error('Unsupported resume audit manifest');
  }
  // Literal bracket projection is cold-only. Reject rewrapped manifests with
  // stripped profile controls but retained producer/row projection metadata.
  if((object(report.recipe)&&Object.hasOwn(report.recipe,'unqualifiedNotesFallbackProfile'))||(object(report.scope)&&Object.hasOwn(report.scope,'unqualifiedNotesFallbackProfile'))||
      (Array.isArray(report.records)&&report.records.some(row=>object(row)&&(Object.hasOwn(row,'unqualifiedNotesTableRole')||Object.hasOwn(row,'candidateUnqualifiedNotesFallbackProjection'))))||
      (object(report.sourceInventory)&&Array.isArray(report.sourceInventory.records)&&report.sourceInventory.records.some(row=>object(row)&&Object.hasOwn(row,'unqualifiedNotesTableRole')))||
      (Array.isArray(report.batches)&&report.batches.some(batch=>object(batch)&&object(batch.candidate)&&(Object.hasOwn(batch.candidate,'unqualifiedNotesFallbackProfile')||(Array.isArray(batch.candidate.files)&&batch.candidate.files.some(file=>object(file)&&Object.hasOwn(file,'unqualifiedNotesFallbackProjection')))))))throw new Error('Unqualified Notes fallback report is not resumable');
  if((object(report.recipe)&&Object.hasOwn(report.recipe,'literalBracketProjectionProfile'))||
      (object(report.scope)&&Object.hasOwn(report.scope,'literalBracketProjectionProfile'))||
      (Array.isArray(report.records)&&report.records.some(row=>object(row)&&Object.hasOwn(row,'candidateLiteralBracketProjection')))||
      (Array.isArray(report.batches)&&report.batches.some(batch=>object(batch)&&object(batch.candidate)&&
        (Object.hasOwn(batch.candidate,'literalBracketProfile')||(Array.isArray(batch.candidate.files)&&batch.candidate.files.some(file=>object(file)&&Object.hasOwn(file,'literalBracketProjection')))))))throw new Error('Literal bracket projection report is not resumable');
  // The opt-in Git window profile is cold-only in both directions. A normal
  // resume cannot import its records even if a recipe/staging pin is rewrapped.
  if ((object(report.recipe)&&Object.hasOwn(report.recipe,'acceptedGitReadProfile')) ||
      (object(report.scope)&&Object.hasOwn(report.scope,'acceptedGitReadProfile'))) {
    throw new Error('Accepted Git batch report is not resumable');
  }
  if ((object(report.recipe)&&(Object.hasOwn(report.recipe,'sourceTransportProfile')||Object.hasOwn(report.recipe,'titleWitnessProfile')||Object.hasOwn(report.recipe,'reportProfile'))) ||
      (object(report.scope)&&(Object.hasOwn(report.scope,'sourceTransportProfile')||Object.hasOwn(report.scope,'inputMaterializationReceiptSha256')||Object.hasOwn(report.scope,'titleWitnessProfile')||Object.hasOwn(report.scope,'titleWitnessReceiptSha256')||Object.hasOwn(report.scope,'titleWitnessOperationSha256')||Object.hasOwn(report.scope,'reportProfile')))) {
    throw new Error('Streaming or unknown materialization resume is not yet supported');
  }
  const actual = await auditTransport(root);
  if (JSON.stringify(actual) !== JSON.stringify(report.transport)) throw new Error('Resume transport is missing, corrupt or has unexpected payloads');
  return { ...empty, candidates: resumeCandidates(root, report) };
}
