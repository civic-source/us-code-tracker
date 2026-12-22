#!/usr/bin/env npx tsx
/**
 * Import historical OLRC release points as git commits (delta-only).
 *
 * USCT-005 & USCT-006:
 * - Tracks completion per exact release point and title in `state.releaseLedger`
 *   so an earlier failed release R2 remains retryable on `--resume` even after R3 succeeds.
 * - Stages and validates all titles in a release BEFORE committing and tagging;
 *   never commits or tags an incomplete release point.
 * - Uses immutable release tagging (`publishImmutableReleaseTag`) without `git tag -f`.
 */

import { planOwnedCandidateShards } from './lib/owned-candidate-shards.js';
import { extractArchiveMember } from './lib/olrc-archive-member.js';
import { scheduleCandidateSourceMembers } from './lib/candidate-source-member-scheduler.js';
import { createHash } from 'node:crypto';
import { writeFile, readFile, mkdir, rm } from 'node:fs/promises';
import { err, ok, type Result } from '../packages/types/src/index.js';
import { compileOwnedTitle, traceOwnedTitleAdmission } from '../packages/transformer/src/owned-title.js';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { parseArgs } from 'node:util';

import { createLogger, TokenBucket } from '../packages/shared/src/index.js';
import { XmlToMarkdownAdapter } from '../packages/transformer/src/index.js';
import type { MarkdownFile } from '../packages/transformer/src/index.js';

import { buildManifest, detectDelta } from './lib/delta-detector.js';
import {
  scrapeReleasePoints,
  filterRange,
  parseReleasePointStr,
  releasePointKey,
  releasePointTagName,
  type ReleasePointId,
} from './lib/release-points.js';
import {
  loadState,
  saveState,
  gitCommit,
  publishImmutableReleaseTag,
  downloadAndExtractXml,
  shouldProcessReleaseOnResume,
  recordReleaseLedgerOutcome,
  computeReleaseManifestHash,
  type ImportState,
  type TitleScopeOutcome,
} from './lib/import-helpers.js';

const log = createLogger('import-history');

// --- Progress file ---

interface ImportProgress {
  currentReleasePoint: string;
  totalProcessed: number;
  totalRemaining: number;
  sectionsChangedTotal: number;
  peakMemoryMB: number;
  elapsedSeconds: number;
  estimatedRemainingSeconds: number | null;
}

async function writeProgress(
  repoPath: string,
  progress: ImportProgress
): Promise<void> {
  await writeFile(
    join(repoPath, '.import-progress.json'),
    JSON.stringify(progress, null, 2) + '\n',
    'utf-8'
  );
}

// --- Constants ---

const ALL_TITLES = Array.from({ length: 54 }, (_, i) => (i + 1).toString().padStart(2, '0'));
const MAX_CONCURRENT = 5;
const INTER_TITLE_DELAY_MS = 1000;

export interface ImportMetrics {
  releasePointsProcessed: number;
  titlesChanged: number;
  sectionsChanged: number;
  startTime: number;
}

export interface StagedTitleUpdate {
  paddedTitle: string;
  outcome: TitleScopeOutcome;
  allFiles: MarkdownFile[];
  changedFiles: MarkdownFile[];
  deletedPaths: string[];
  newManifest?: Record<string, string>;
}

/**
 * Fetch and transform a batch of titles into memory without mutating disk or state yet,
 * so a release point can be accepted or rejected transactionally (USCT-005).
 */
export async function stageBatch(
  batch: string[],
  rp: ReleasePointId,
  state: ImportState,
  rateLimiter: TokenBucket,
  fetcherFn: typeof downloadAndExtractXml = downloadAndExtractXml
): Promise<StagedTitleUpdate[]> {
  const fetchedResults = await Promise.all(
    batch.map(async (paddedTitle) => {
      const fetched = await fetcherFn(rp, paddedTitle, rateLimiter, log);
      if (fetched.kind === 'failed') {
        return { paddedTitle, outcome: 'failed' as const, files: [] as MarkdownFile[] };
      }
      if (fetched.kind === 'absent') {
        return { paddedTitle, outcome: 'absent' as const, files: [] as MarkdownFile[] };
      }

      const transformer = new XmlToMarkdownAdapter(rp.label);
      const result = transformer.transformToFiles(fetched.xml);
      if (!result.ok) {
        log.warn('Transform failed', { title: paddedTitle, error: result.error.message });
        return { paddedTitle, outcome: 'failed' as const, files: [] as MarkdownFile[] };
      }
      return { paddedTitle, outcome: 'ok' as const, files: result.value };
    })
  );

  const staged: StagedTitleUpdate[] = [];
  for (const { paddedTitle, outcome, files } of fetchedResults) {
    if (outcome !== 'ok' || files.length === 0) {
      staged.push({
        paddedTitle,
        outcome,
        allFiles: [],
        changedFiles: [],
        deletedPaths: [],
      });
      continue;
    }

    const currentManifest = buildManifest(files);
    const previousRaw = state.manifests[paddedTitle];
    const previousManifest = new Map<string, string>(
      previousRaw ? Object.entries(previousRaw) : []
    );
    const delta = detectDelta(previousManifest, currentManifest);

    const manifestObj: Record<string, string> = {};
    for (const [k, v] of currentManifest) {
      manifestObj[k] = v;
    }

    if (delta.changed.length === 0 && delta.deleted.length === 0) {
      staged.push({
        paddedTitle,
        outcome: 'ok',
        allFiles: files,
        changedFiles: [],
        deletedPaths: [],
        newManifest: manifestObj,
      });
      continue;
    }

    const changedSet = new Set(delta.changed);
    const changedFiles = files.filter((f) => changedSet.has(f.path));

    staged.push({
      paddedTitle,
      outcome: 'ok',
      allFiles: files,
      changedFiles,
      deletedPaths: delta.deleted,
      newManifest: manifestObj,
    });
  }

  return staged;
}

const MAX_OWNED_TITLE_CANDIDATE_BYTES = 2 * 1024 * 1024;

/**
 * Opt-in companion to stageBatch for an independently pinned small regular
 * member. Deliberately not a StagedTitleUpdate: nothing for the legacy
 * transaction to commit and no publisher, source-text or release authority.
 */
type OwnedTitleCandidateScope = Readonly<{
  memberName: string; memberBytes: number; sourceSha256: string; generatedAt: string;
  inventoryJson: string; inventorySha256: string;
}>;
type OwnedTitleIdentity = { publisherId: string; identifier: string; chapterIdentifier: string;
  sourceStatus: 'active' | null; path: string };
type OwnedTitleBodyRow = OwnedTitleIdentity & {bodyMarkdown: string};
type OwnedTitleCandidateMeta = { candidateOnly: true; releaseEligible: false; manifestSha256: string;
  sourceSha256: string; release: string };

export async function stageOwnedTitleCandidate(
  rp: ReleasePointId, paddedTitle: string, scope: OwnedTitleCandidateScope,
  rateLimiter: TokenBucket, fetcher: typeof downloadAndExtractXml,
): Promise<Result<OwnedTitleCandidateMeta & { sections: OwnedTitleBodyRow[] }>> {
  return consumeOrdinaryOwnedTitleCandidate(rp, paddedTitle, scope, rateLimiter, fetcher, 512 * 1024,
    (meta, sections) => ({ ...meta, sections }));
}

async function consumeOrdinaryOwnedTitleCandidate<T>(
  rp: ReleasePointId, paddedTitle: string, scope: OwnedTitleCandidateScope,
  rateLimiter: TokenBucket, fetcher: typeof downloadAndExtractXml,
  legacyBodyLimit: number | null,
  consume: (meta: OwnedTitleCandidateMeta, rows: OwnedTitleBodyRow[], expected: OwnedTitleIdentity[]) => T,
): Promise<Result<T>> {
  const { memberName, memberBytes, sourceSha256, generatedAt, inventoryJson, inventorySha256 } = scope;
  const release = parseReleasePointStr(`pl/${rp.congress}/${rp.lawSegment ?? rp.law}`);
  if (!release || release.label !== rp.label || release.law !== rp.law
      || !/^(?:0[1-9]|[1-4][0-9]|5[0-24])$/.test(paddedTitle)
      || memberName !== `usc${paddedTitle}.xml` || !Number.isSafeInteger(memberBytes)
      || memberBytes <= 0 || memberBytes > MAX_OWNED_TITLE_CANDIDATE_BYTES
      || !/^[0-9a-f]{64}$/.test(sourceSha256) || !/^[0-9a-f]{64}$/.test(inventorySha256)
      || Buffer.byteLength(inventoryJson) > 128 * 1024
      || createHash('sha256').update(inventoryJson).digest('hex') !== inventorySha256) {
    return err(new Error('Unsupported or unpinned owned title scope'));
  }
  try {
    const fetched = await fetcher(release, paddedTitle, rateLimiter, log);
    if (fetched.kind !== 'ok' || Buffer.byteLength(fetched.xml) !== memberBytes
        || createHash('sha256').update(fetched.xml).digest('hex') !== sourceSha256) {
      return err(new Error('Pinned owned title member absent or changed'));
    }
    const options = { title: String(Number(paddedTitle)), release: release.label, generatedAt, sourceSha256 };
    const trace = traceOwnedTitleAdmission(fetched.xml, options, inventoryJson, inventorySha256);
    if (!trace.ok) return trace;
    if (!trace.value.records.length || trace.value.records.some(record => record.state !== 'identity-only')) {
      return err(new Error('Owned title has a held or empty ordinary cohort'));
    }
    // Trace just reconciled these exact external fields against actual source.
    // Read that same pinned receipt again only for the field-by-field emitted join.
    const expected = (JSON.parse(inventoryJson) as {
      records: OwnedTitleIdentity[];
    }).records;
    const compiled = compileOwnedTitle(fetched.xml, options);
    if (!compiled.ok) return compiled;
    if (compiled.value.notices.length || compiled.value.sections.length !== expected.length) {
      return err(new Error('Owned title emitted roster differs'));
    }
    const sections = [];
    let bodyBytes = 0;
    for (const [i, row] of expected.entries()) {
      const item = compiled.value.sections[i]!;
      const rawStatus = item.owner.statusEvidence === 'unmarked' ? null : item.owner.status;
      if (item.routeState !== 'chapter' || item.owner.status !== 'active' || item.path !== row.path
          || item.owner.publisherId !== row.publisherId || item.owner.identifier !== row.identifier
          || item.owner.chapterIdentifier !== row.chapterIdentifier || rawStatus !== row.sourceStatus) {
        return err(new Error('Owned title emitted owner, path or status differs'));
      }
      // A heading, Credit or Notes alone is not evidence the compiler emitted a
      // body. This presence check makes no claim about legal-text fidelity.
      const beforeEditorial = item.bodyMarkdown.split(/^## (?:Source Credit|Notes)$/m, 1)[0] ?? '';
      if (!beforeEditorial.split('\n').some(line => line.trim() && !/^\s*#{1,6}(?:\s|$)/.test(line))) {
        return err(new Error('Owned title emitted empty body'));
      }
      bodyBytes += Buffer.byteLength(item.bodyMarkdown);
      if (legacyBodyLimit !== null && bodyBytes > legacyBodyLimit) {
        return err(new Error('Bounded owned title body output'));
      }
      sections.push({ publisherId: item.owner.publisherId, identifier: item.owner.identifier,
        chapterIdentifier: row.chapterIdentifier, sourceStatus: row.sourceStatus, path: item.path,
        bodyMarkdown: item.bodyMarkdown });
    }
    return ok(consume({ candidateOnly: true, releaseEligible: false, manifestSha256: inventorySha256,
      sourceSha256, release: release.label }, sections, expected));
  } catch (error: unknown) {
    return err(error instanceof Error ? error : new Error('Owned title candidate failed'));
  }
}

/**
 * Optional offline candidate member. The caller owns independently verified
 * archive/member/roster pins; this is not a publisher or release approval.
 */
type HeldOwnedArchiveTitleInput = Readonly<{
    archivePath: string;
    archivePin: { sha256: string; byteLength: number };
    memberPin: { name: string; sha256: string; byteLength: number };
    selection: { archiveEntries: number; memberCrc32: string };
    inventory?: { json: string; sha256: string };
    generatedAt: string;
  }>;

export async function stageOwnedArchiveTitleCandidate(
  rp: ReleasePointId, paddedTitle: string, input: HeldOwnedArchiveTitleInput, rateLimiter: TokenBucket,
) {
  return consumeHeldOwnedArchiveTitle(rp, paddedTitle, input,
    (scope, fetcher) => stageOwnedTitleCandidate(rp, paddedTitle, scope, rateLimiter, fetcher),
    value => ({ state: 'member-projected' as const, inventorySha256: value.manifestSha256,
      projectedOwnerCount: value.sections.length }));
}

async function consumeHeldOwnedArchiveTitle<T extends OwnedTitleCandidateMeta, U>(
  rp: ReleasePointId, paddedTitle: string, input: HeldOwnedArchiveTitleInput,
  consume: (scope: OwnedTitleCandidateScope, fetcher: typeof downloadAndExtractXml) => Promise<Result<T>>,
  selected: (value: T) => U,
) {
  const { archivePath, generatedAt } = input;
  const archivePin = { ...input.archivePin };
  const memberPin = { ...input.memberPin };
  const selection = { ...input.selection };
  const inventory = input.inventory === undefined ? undefined : { ...input.inventory };
  const base = { candidateOnly: true as const, releaseEligible: false as const,
    edition: rp.label, member: memberPin.name, sourceSha256: memberPin.sha256 };
  if (!Number.isSafeInteger(memberPin.byteLength) || memberPin.byteLength < 1
      || memberPin.byteLength > MAX_OWNED_TITLE_CANDIDATE_BYTES) {
    return { ...base, state: 'member-held' as const, at: 'pre-read' as const, reason: 'unsupported-member-width' as const };
  }
  if (inventory === undefined) {
    return { ...base, state: 'member-held' as const, at: 'pre-read' as const, reason: 'missing-independent-inventory' as const };
  }
  let attempted = false, verified = false;
  const result = await consume({
    memberName: memberPin.name, memberBytes: memberPin.byteLength, sourceSha256: memberPin.sha256,
    generatedAt, inventoryJson: inventory.json, inventorySha256: inventory.sha256,
  }, async (boundRelease, boundTitle) => {
    if (attempted || boundRelease.label !== base.edition || boundTitle !== paddedTitle) {
      throw new Error('Unexpected held member selection');
    }
    attempted = true;
    const held = await extractArchiveMember({ archivePath, archivePin, memberPin, selection });
    if (!held.ok) throw held.error;
    const xml = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(held.value);
    verified = true;
    return { kind: 'ok', xml };
  });
  if (!result.ok) {
    return { ...base, state: 'member-held' as const, at: !attempted ? 'pre-read' as const
      : !verified ? 'holder' as const : 'producer' as const };
  }
  const value = result.value;
  if (!verified || value.candidateOnly !== true || value.releaseEligible !== false
      || value.sourceSha256 !== memberPin.sha256 || value.manifestSha256 !== inventory.sha256
      || value.release !== base.edition) throw new Error('Candidate member result scope differs');
  return { ...base, ...selected(value) };
}

/** Offline preview of identity and body presence for one ordinary member, not legal fidelity.
 * The caller obtains expected pins independently of input. Neither the measured
 * schedule nor the returned identity report is owner or publication approval.
 * The initial schedule is unchanged; selected reports this one member's outcome.
 */
type ScheduledSourceInput = Readonly<{
    officialRaw: string;
    policyRaw: string;
    archivePath: string;
    inventoryJson?: string;
    generatedAt: string;
  }>;
type ScheduledSourceExpected = Readonly<{
    edition: string;
    memberName: string;
    policySha256: string;
    inventorySha256?: string;
  }>;

function bindScheduledOwnedArchiveTitleCandidate(input: ScheduledSourceInput, expected: ScheduledSourceExpected) {
  // Audit exact inventory and edition before handing any path to the holder.
  const { officialRaw, policyRaw, archivePath, inventoryJson, generatedAt } = input;
  const { edition, memberName, policySha256, inventorySha256 } = expected;
  const schedule = scheduleCandidateSourceMembers({ officialRaw, policyRaw, expectedPolicySha256: policySha256 });
  if (schedule.edition !== edition) throw new Error('Selected candidate edition differs from detached scope');
  if ((inventoryJson === undefined) !== (inventorySha256 === undefined)) {
    throw new Error('Selected candidate inventory is not bound to detached scope');
  }
  const inventory = inventoryJson === undefined || inventorySha256 === undefined ? undefined
    : { json: inventoryJson, sha256: inventorySha256 };
  const member = schedule.members.find(row => row.source.memberName === memberName);
  const match = /^usc((?:0[1-9]|[1-4][0-9]|5[0-24]))\.xml$/.exec(memberName);
  if (!member || !match || member.kind !== 'held') {
    throw new Error('Selected ordinary candidate member is not in the measured source lane');
  }
  // The scheduler does not expose archive bytes/CRC in its public DTO. Read the
  // same immutable, already authenticated manifest string, not detached caller pins.
  const declared = JSON.parse(officialRaw) as { edition: string; archiveBytes: number; archiveSha256: string;
    members: { name: string; bytes: number; crc32: string; sha256: string; filenameFamily: string }[] };
  const row = declared.members.find(r => r.name === memberName);
  const point = parseReleasePointStr('pl/' + edition.replace('-', '/'));
  if (!row || row.filenameFamily !== 'regular' || row.sha256 !== member.source.memberSha256
      || row.bytes !== member.source.memberBytes || declared.edition !== edition
      || !point || point.label !== `PL ${edition}` || declared.members.length !== schedule.members.length) {
    throw new Error('Measured scheduler row is not the exact selected archive member');
  }
  return { schedule, point, paddedTitle: match[1]!, request: {
    archivePath, archivePin: { sha256: declared.archiveSha256, byteLength: declared.archiveBytes },
    memberPin: { name: row.name, sha256: row.sha256, byteLength: row.bytes },
    selection: { archiveEntries: declared.members.length, memberCrc32: row.crc32 },
    ...(inventory === undefined ? {} : { inventory }), generatedAt,
  } };
}

export async function stageScheduledOwnedArchiveTitleCandidate(
  input: ScheduledSourceInput, expected: ScheduledSourceExpected, rateLimiter: TokenBucket,
) {
  const { schedule, point, paddedTitle, request } = bindScheduledOwnedArchiveTitleCandidate(input, expected);
  const selected = await stageOwnedArchiveTitleCandidate(point, paddedTitle, request, rateLimiter);
  return { schedule, selected };
}

/** One held ordinary member, source pin and full ordered join, then private prewrite shard plan.
 * No materializer/handoff here. Keep the receipt bytes and SHA as a separate prewrite observation.
 * XML and compiler arrays still materialize; caps on the original member and legacy API are unchanged. */
export async function planScheduledOwnedArchiveTitleCandidate(
  input: ScheduledSourceInput, expected: ScheduledSourceExpected, rateLimiter: TokenBucket,
) {
  const { schedule, point, paddedTitle, request } = bindScheduledOwnedArchiveTitleCandidate(input, expected);
  const selected = await consumeHeldOwnedArchiveTitle(point, paddedTitle, request,
    (scope, fetcher) => consumeOrdinaryOwnedTitleCandidate(point, paddedTitle, scope, rateLimiter, fetcher, null,
      (meta, sections, expectedRows) => {
        const plan = planOwnedCandidateShards(sections, expectedRows, {
          edition: meta.release, memberSha256: meta.sourceSha256, inventorySha256: meta.manifestSha256,
        });
        return { ...meta, ...plan, projectedOwnerCount: sections.length };
      }),
    value => ({ state: 'member-planned' as const, inventorySha256: value.manifestSha256,
      projectedOwnerCount: value.projectedOwnerCount, receiptRaw: value.receiptRaw,
      receiptSha256: createHash('sha256').update(value.receiptRaw).digest('hex'), files: value.files }));
  return { schedule, selected };
}

/** Report a complete held source identity/hold roster, never a legal body or route approval. */
export async function traceScheduledOwnedArchiveTitleCandidate(
  input: ScheduledSourceInput, expected: ScheduledSourceExpected,
) {
  const { schedule, point, paddedTitle, request } = bindScheduledOwnedArchiveTitleCandidate(input, expected);
  const { memberPin, inventory } = request;
  const base = { candidateOnly: true as const, releaseEligible: false as const,
    edition: point.label, member: memberPin.name, sourceSha256: memberPin.sha256 };
  const hold = (at: 'pre-read' | 'holder' | 'trace', reason: string) =>
    ({ schedule, selected: { ...base, state: 'member-held' as const, at, reason } });
  if (!Number.isSafeInteger(memberPin.byteLength) || memberPin.byteLength < 1
      || memberPin.byteLength > MAX_OWNED_TITLE_CANDIDATE_BYTES) {
    return hold('pre-read', 'unsupported-member-width');
  }
  if (!inventory || Buffer.byteLength(inventory.json) > 128 * 1024
      || !/^[0-9a-f]{64}$/.test(inventory.sha256)
      || createHash('sha256').update(inventory.json).digest('hex') !== inventory.sha256) {
    return hold('pre-read', 'missing-or-unbound-independent-inventory');
  }
  const held = await extractArchiveMember(request);
  if (!held.ok) return hold('holder', 'pinned-member-unavailable');
  let source: string;
  try {
    source = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(held.value);
  } catch {
    return hold('trace', 'invalid-source-encoding');
  }
  const title = String(Number(paddedTitle));
  const trace = traceOwnedTitleAdmission(source, { title, release: point.label,
    generatedAt: request.generatedAt, sourceSha256: memberPin.sha256 }, inventory.json, inventory.sha256);
  if (!trace.ok) return hold('trace', 'independent-owner-trace-refused');
  const result = trace.value;
  if (result.candidateOnly !== true || result.releaseEligible !== false || result.title !== title
      || result.release !== point.label || result.sourceSha256 !== memberPin.sha256
      || result.manifestSha256 !== inventory.sha256 || !result.records.length) {
    return hold('trace', 'bounded-owner-report-refused');
  }
  const records: Array<{
    publisherId: string; identifier: string;
  } & ({ state: 'identity-only'; reason: null } | {
    state: 'held';
    reason: 'typed-grouped-disposition-required' | 'typed-nonoperative-disposition-required' | 'chapterless-routing-required';
  })> = [];
  let identityOnlyCount = 0;
  for (const { publisherId, identifier, state, reason } of result.records) {
    if (typeof publisherId !== 'string' || !publisherId || typeof identifier !== 'string' || !identifier) {
      return hold('trace', 'bounded-owner-report-refused');
    }
    if (state === 'identity-only' && reason === null) {
      records.push({ publisherId, identifier, state, reason });
      identityOnlyCount++;
    } else if (state === 'held' && (reason === 'typed-grouped-disposition-required'
        || reason === 'typed-nonoperative-disposition-required' || reason === 'chapterless-routing-required')) {
      records.push({ publisherId, identifier, state, reason });
    } else {
      return hold('trace', 'bounded-owner-report-refused');
    }
  }
  const selected = { ...base, state: 'member-identity-accounted' as const, inventorySha256: inventory.sha256,
    identityOnlyCount, heldCount: records.length - identityOnlyCount, records };
  // The report limit excludes the separately bounded, unchanged candidate schedule.
  if (Buffer.byteLength(JSON.stringify(selected)) > 128 * 1024) {
    return hold('trace', 'bounded-owner-report-refused');
  }
  return { schedule, selected };
}

/**
 * Process a single release point with transactional completeness (USCT-005)
 * and immutable release tagging (USCT-006).
 */
export async function processReleasePoint(
  rp: ReleasePointId,
  state: ImportState,
  rateLimiter: TokenBucket,
  metrics: ImportMetrics,
  totalPoints: number,
  options: {
    repoPath: string;
    titlesToProcess: string[];
    dryRun: boolean;
    allowCorrectionRevision?: boolean;
    fetcherFn?: typeof downloadAndExtractXml;
    interTitleDelayMs?: number;
  }
): Promise<{ failedTitles: number; collisionError?: string }> {
  const {
    repoPath,
    titlesToProcess,
    dryRun,
    allowCorrectionRevision = false,
    fetcherFn = downloadAndExtractXml,
    interTitleDelayMs = INTER_TITLE_DELAY_MS,
  } = options;

  log.info('Processing release point', { label: rp.label, key: releasePointKey(rp) });

  const key = releasePointKey(rp);
  const existingLedger = state.releaseLedger?.[key];
  const stagingDir = join(repoPath, '.import-staging', key);

  // Load any previously retained staged title snapshots for this release (AUD-001 / USCT-005)
  const retainedStaged = new Map<string, StagedTitleUpdate>();
  for (const t of titlesToProcess) {
    const prior = existingLedger?.titleOutcomes[t];
    const cacheFile = join(stagingDir, `${t}.json`);
    if (prior === 'ok' && existsSync(cacheFile)) {
      try {
        const cached = JSON.parse(await readFile(cacheFile, 'utf-8')) as {
          paddedTitle: string;
          allFiles: MarkdownFile[];
          newManifest: Record<string, string>;
        };
        const currentManifest = buildManifest(cached.allFiles);
        const previousRaw = state.manifests[t];
        const previousManifest = new Map<string, string>(
          previousRaw ? Object.entries(previousRaw) : []
        );
        const delta = detectDelta(previousManifest, currentManifest);
        const changedSet = new Set(delta.changed);
        retainedStaged.set(t, {
          paddedTitle: t,
          outcome: 'ok',
          allFiles: cached.allFiles,
          changedFiles: cached.allFiles.filter((f) => changedSet.has(f.path)),
          deletedPaths: delta.deleted,
          newManifest: cached.newManifest,
        });
      } catch {
        // Corrupted cache file; will re-fetch below
      }
    } else if (prior === 'absent') {
      retainedStaged.set(t, {
        paddedTitle: t,
        outcome: 'absent',
        allFiles: [],
        changedFiles: [],
        deletedPaths: [],
      });
    }
  }

  // Fetch every title not already retained with verified bytes for this release
  const titlesNeeded = titlesToProcess.filter((t) => !retainedStaged.has(t));

  const freshlyStaged: StagedTitleUpdate[] = [];
  for (let i = 0; i < titlesNeeded.length; i += MAX_CONCURRENT) {
    const batch = titlesNeeded.slice(i, i + MAX_CONCURRENT);
    const stagedBatch = await stageBatch(batch, rp, state, rateLimiter, fetcherFn);
    freshlyStaged.push(...stagedBatch);

    if (i + MAX_CONCURRENT < titlesNeeded.length && interTitleDelayMs > 0) {
      await new Promise<void>((r) => setTimeout(r, interTitleDelayMs));
    }
  }

  const allStaged: StagedTitleUpdate[] = [
    ...retainedStaged.values(),
    ...freshlyStaged,
  ];

  const titleOutcomes: Record<string, TitleScopeOutcome> = {};
  let failedTitles = 0;
  let totalChanged = 0;
  let totalTitlesChanged = 0;

  for (const s of allStaged) {
    titleOutcomes[s.paddedTitle] = s.outcome;
    if (s.outcome === 'failed') {
      failedTitles++;
    } else if (s.changedFiles.length > 0 || s.deletedPaths.length > 0) {
      totalTitlesChanged++;
      totalChanged += s.changedFiles.length;
    }
  }

  // USCT-005 & AUD-001: If ANY title failed at this release point, DO NOT write partial files to statutes/
  // or create a release tag! Persist successful titles' bytes in `.import-staging/<key>/` so resuming R2
  // reconstructs the complete R2 tree even after a later release R3 has modified the working tree.
  if (failedTitles > 0) {
    log.error('Release point had failed titles; staging aborted and release remains retryable', {
      label: rp.label,
      failedTitles,
    });
    if (!dryRun) {
      for (const s of freshlyStaged) {
        if (s.outcome === 'ok' && s.allFiles.length > 0 && s.newManifest) {
          await mkdir(stagingDir, { recursive: true });
          await writeFile(
            join(stagingDir, `${s.paddedTitle}.json`),
            JSON.stringify({
              paddedTitle: s.paddedTitle,
              allFiles: s.allFiles,
              newManifest: s.newManifest,
            }),
            'utf-8'
          );
        }
      }
    }
    recordReleaseLedgerOutcome(state, rp, titleOutcomes);
    if (!dryRun) {
      await saveState(repoPath, state);
    }
    return { failedTitles };
  }

  // All requested titles succeeded or were legitimately absent:
  // Clean up the staging directory for THIS completed release only (preserving any other incomplete release's staging cache!)
  if (!dryRun) {
    await rm(stagingDir, { recursive: true, force: true });
  }

  // Apply ALL files for every title in this release so resuming an earlier release R2 after R3
  // never leaves R3 bytes in R2's committed tree (AUD-001)
  for (const s of allStaged) {
    if (s.outcome === 'ok' && s.newManifest) {
      const priorPaths = Object.keys(state.manifests[s.paddedTitle] ?? {});
      const newPathSet = new Set(s.allFiles.map((f) => f.path));
      state.manifests[s.paddedTitle] = s.newManifest;
      if (!dryRun) {
        for (const file of s.allFiles) {
          const fullPath = join(repoPath, file.path);
          await mkdir(dirname(fullPath), { recursive: true });
          await writeFile(fullPath, file.content, 'utf-8');
        }
        for (const p of [...s.deletedPaths, ...priorPaths.filter((oldP) => !newPathSet.has(oldP))]) {
          await rm(join(repoPath, p), { force: true });
        }
      }
    } else if (s.outcome === 'absent') {
      const priorPaths = Object.keys(state.manifests[s.paddedTitle] ?? {});
      delete state.manifests[s.paddedTitle];
      if (!dryRun) {
        for (const p of priorPaths) {
          await rm(join(repoPath, p), { force: true });
        }
      }
    }
  }

  const manifestHash = computeReleaseManifestHash(state.manifests);
  let tagName = releasePointTagName(rp, 1);
  let commitSha = '';
  let revision = 1;
  let supersedesTag: string | undefined;

  if (totalChanged > 0 || totalTitlesChanged > 0) {
    const commitMsg = `chore(law): Update to ${rp.label}`;
    if (dryRun) {
      log.info('Dry run: would commit', { message: commitMsg, tag: tagName });
    } else {
      await gitCommit(repoPath, commitMsg);
      const tagRes = await publishImmutableReleaseTag(repoPath, rp, {
        state,
        manifestHash,
        allowCorrectionRevision,
      });

      if (tagRes.kind === 'collision_error') {
        log.error('Immutable release identity collision', {
          tag: tagRes.tagName,
          message: tagRes.message,
        });
        return { failedTitles: 1, collisionError: tagRes.message };
      }

      tagName = tagRes.tagName;
      commitSha = tagRes.commitSha;
      revision = tagRes.revision;
      if (tagRes.kind === 'superseded_revision') {
        supersedesTag = tagRes.supersedesTag;
      }
      log.info('Committed and published immutable release tag', {
        message: commitMsg,
        tag: tagName,
        kind: tagRes.kind,
      });
    }
  } else if (!dryRun) {
    // Even if a release point had 0 changed files relative to the current tree, ensure it receives
    // its immutable release tag on the current tree so the ledger's tagName is valid (AUD-001).
    const tagRes = await publishImmutableReleaseTag(repoPath, rp, {
      state,
      manifestHash,
      allowCorrectionRevision,
    });
    if (tagRes.kind === 'collision_error') {
      return { failedTitles: 1, collisionError: tagRes.message };
    }
    tagName = tagRes.tagName;
    commitSha = tagRes.commitSha;
    revision = tagRes.revision;
    log.info('Tagged release point with no text changes', { label: rp.label, tag: tagName });
  } else {
    log.info('No changes for release point', { label: rp.label });
  }

  recordReleaseLedgerOutcome(state, rp, titleOutcomes, {
    tagName,
    commitSha,
    manifestHash,
    revision,
    supersedesTag,
  });

  if (!dryRun) {
    await saveState(repoPath, state);
  }

  metrics.releasePointsProcessed++;
  metrics.titlesChanged += totalTitlesChanged;
  metrics.sectionsChanged += totalChanged;

  if (!dryRun) {
    const elapsed = (performance.now() - metrics.startTime) / 1000;
    const avgPerRp =
      metrics.releasePointsProcessed > 0 ? elapsed / metrics.releasePointsProcessed : 0;
    const memUsage = process.memoryUsage();
    const peakMB = Math.round(memUsage.rss / 1024 / 1024);
    await writeProgress(repoPath, {
      currentReleasePoint: rp.label,
      totalProcessed: metrics.releasePointsProcessed,
      totalRemaining: totalPoints - metrics.releasePointsProcessed,
      sectionsChangedTotal: metrics.sectionsChanged,
      peakMemoryMB: peakMB,
      elapsedSeconds: Math.round(elapsed),
      estimatedRemainingSeconds:
        avgPerRp > 0 ? Math.round(avgPerRp * (totalPoints - metrics.releasePointsProcessed)) : null,
    });
  }

  return { failedTitles: 0 };
}

// --- CLI Entry Point ---

async function main(): Promise<void> {
  const { values: args } = parseArgs({
    options: {
      repo: { type: 'string', short: 'r' },
      start: { type: 'string' },
      end: { type: 'string' },
      title: { type: 'string', short: 't' },
      'dry-run': { type: 'boolean', default: false },
      resume: { type: 'boolean', default: false },
      'allow-correction-revision': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
    strict: true,
  });

  if (args.help || !args.repo) {
    const msg = `
Usage: npx tsx scripts/import-history.ts --repo <path> [options]

Options:
  --repo, -r                   Path to the us-code git repository (required)
  --start                      Start release point, e.g. pl/119/1 (inclusive)
  --end                        End release point, e.g. pl/119/73 (inclusive)
  --title, -t                  Process only this title number (e.g. 18)
  --dry-run                    Show what would change without committing
  --resume                     Resume and retry any incomplete/failed release points
  --allow-correction-revision  Create a -revN superseding tag instead of failing on tag collision
  --help, -h                   Show this help message
`;
    process.stdout.write(msg + '\n');
    process.exit(args.help ? 0 : 1);
  }

  const repoPath = args.repo;
  const dryRun = args['dry-run'] ?? false;
  const allowCorrectionRevision = args['allow-correction-revision'] ?? false;
  const titleFilter = args.title?.padStart(2, '0');
  const titlesToProcess = titleFilter ? [titleFilter] : ALL_TITLES;

  const metrics: ImportMetrics = {
    releasePointsProcessed: 0,
    titlesChanged: 0,
    sectionsChanged: 0,
    startTime: performance.now(),
  };

  const rateLimiter = new TokenBucket({
    capacity: MAX_CONCURRENT,
    refillRate: 1,
    refillIntervalMs: INTER_TITLE_DELAY_MS,
  });

  log.info('Scraping OLRC release points index');
  const allPoints = await scrapeReleasePoints();
  log.info('Found release points', { count: allPoints.length });

  const startRp = args.start ? parseReleasePointStr(args.start) : undefined;
  const endRp = args.end ? parseReleasePointStr(args.end) : undefined;

  if (args.start && !startRp) {
    log.error('Invalid --start format, expected pl/{congress}/{law}', { value: args.start });
    process.exit(1);
  }
  if (args.end && !endRp) {
    log.error('Invalid --end format, expected pl/{congress}/{law}', { value: args.end });
    process.exit(1);
  }

  let points = filterRange(allPoints, startRp ?? undefined, endRp ?? undefined);
  const state = await loadState(repoPath);

  if (args.resume) {
    const before = points.length;
    points = points.filter((p) => shouldProcessReleaseOnResume(p, state, titlesToProcess));
    log.info('Resuming historical import via release ledger', {
      totalInRange: before,
      toProcessOrRetry: points.length,
      skippedComplete: before - points.length,
      incompleteGaps: state.incompleteReleases ?? [],
    });
  }

  log.info('Processing release points', {
    total: points.length,
    dryRun,
    titleFilter: titleFilter ? parseInt(titleFilter, 10) : 'all',
  });

  let releasePointsWithFailures = 0;
  for (const rp of points) {
    try {
      const { failedTitles } = await processReleasePoint(rp, state, rateLimiter, metrics, points.length, {
        repoPath,
        titlesToProcess,
        dryRun,
        allowCorrectionRevision,
      });
      if (failedTitles > 0) releasePointsWithFailures++;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log.error('Release point failed, continuing to next (recorded as failed in ledger)', {
        label: rp.label,
        error: msg,
      });
      const failedOutcomes: Record<string, TitleScopeOutcome> = {};
      for (const t of titlesToProcess) failedOutcomes[t] = 'failed';
      recordReleaseLedgerOutcome(state, rp, failedOutcomes);
      if (!dryRun) await saveState(repoPath, state);
      releasePointsWithFailures++;
    }
  }

  const elapsed = (performance.now() - metrics.startTime) / 1000;
  log.info('Import complete', {
    releasePointsProcessed: metrics.releasePointsProcessed,
    titlesChanged: metrics.titlesChanged,
    sectionsChanged: metrics.sectionsChanged,
    releasePointsWithFailures,
    incompleteReleases: state.incompleteReleases ?? [],
    elapsedSeconds: Math.round(elapsed),
    dryRun,
  });

  if (releasePointsWithFailures > 0 || (state.incompleteReleases?.length ?? 0) > 0) {
    log.error('Import finished with unrecovered failures or gaps; rerun with --resume to retry', {
      releasePointsWithFailures,
      incompleteReleases: state.incompleteReleases,
    });
    process.exit(1);
  }
}

if (process.argv[1]?.endsWith('import-history.ts')) {
  main().catch((error: unknown) => {
    log.error('Fatal error', { error: error instanceof Error ? error.message : String(error) });
    process.exit(1);
  });
}
