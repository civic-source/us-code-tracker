// Offline replay of a reviewed authority-note cohort. Original and excerpt coordinates stay distinct.
import { lstat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  EcfrBulkAuthoritySchema,
  type EcfrBulkIndex,
  type EcfrBulkSnapshot,
  type EcfrBulkSource,
} from '@civic-source/types';
import { extractTitle, extractorIdentity } from './lib/ecfr-bulk-parser.js';
import { projectEcfrCohort } from './lib/ecfr-bulk-projection.js';
import { canonicalJson, digestBytes, snapshotIdFor } from './lib/ecfr-bulk-store.js';
import { readAuditInput } from './lib/source-audit-io.js';
import { auditCommand } from './lib/source-audit-process.js';
import type { AuditSourceInventory } from './lib/source-audit-oracle.js';

type Inventory = typeof import('./python/ecfr_quality_fixtures/inventory.json');
type Pin = { path: string; sha256: string; byteLength: number };
const here = dirname(fileURLToPath(import.meta.url));
const manifestSha = '05f0f3380065b0875960631afe4e45a2336d46e67941a1e875da4d200a603522';
const manifestPath = join(here, 'python/ecfr_quality_fixtures/inventory.json');
const targetOracle = join(here, 'python/uslm_fidelity_batch.py');

async function pinned(directory: string, pin: Pin) {
  try {
    const bytes = await readAuditInput(join(directory, pin.path), 64 * 1024);
    if (bytes.length !== pin.byteLength || digestBytes(bytes) !== pin.sha256) {
      throw new Error('Local excerpt differs from its reviewed pin');
    }
    return bytes;
  } catch (error: unknown) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
    throw error;
  }
}

async function targetIdentity(directory: string, target: Inventory['target'], edition: string) {
  const expected = { edition, expected_identifier: target.identifier };
  if (edition !== target.edition)
    return { ...expected, state: 'edition_mismatch', available_edition: target.edition };
  if (!(await pinned(directory, target))) return { ...expected, state: 'acquisition_gap' };
  const run = await auditCommand(
    'python3',
    [
      '-B',
      targetOracle,
      '--inventory',
      '--xml',
      join(directory, target.path),
      '--expected-source-sha256',
      target.sha256,
      '--title',
      target.uscTitle,
      '--release',
      edition,
    ],
    { maxBuffer: 128 * 1024, timeout: 10000 },
  );
  if (run.code !== 0) throw new Error('Pinned target source inventory failed');
  const inventory = JSON.parse(run.stdout.toString()) as AuditSourceInventory;
  const [record] = inventory.records;
  if (
    inventory.source_xml_sha256 !== target.sha256 ||
    inventory.releaseLabel !== edition ||
    inventory.records.length !== 1 ||
    record?.identityState !== 'canonical_single' ||
    record.identifier !== target.identifier ||
    record.section !== target.section
  ) {
    throw new Error('Target is absent or ambiguous in the requested edition');
  }
  return {
    edition,
    identifier: record.identifier,
    state: 'resolved',
    source_sha256: target.memberSha256,
    source_locator: {
      member: target.member,
      start: target.start,
      end: target.end,
      sha256: target.rangeSha256,
    },
    excerpt_sha256: target.sha256,
    excerpt_locator: record.locator,
  };
}

async function projectWitness(directory: string, inv: Inventory) {
  const source = await extractTitle({
    filePath: join(directory, inv.slice.path),
    cfrTitle: inv.source.title,
    sourceSha256: inv.slice.sha256,
  });
  if (!source.ok) throw new Error('Local eCFR authority extraction failed');
  const original = EcfrBulkAuthoritySchema.parse(inv.authority);
  const [local] = source.value.authorities;
  if (source.value.authorities.length !== 1 || !local)
    throw new Error('Expected one retained authority note');
  for (const key of [
    'scope',
    'part',
    'section',
    'agency',
    'heading',
    'tag',
    'text',
    'rawText',
  ] as const) {
    if (local[key] !== original[key])
      throw new Error('Local extraction differs from archived authority record');
  }
  return { source: source.value, original, local };
}

async function projectNote(directory: string, inv: Inventory) {
  const { source, original, local } = await projectWitness(directory, inv);
  const identity = await extractorIdentity();
  if (!identity.ok) throw new Error('Cannot identify the eCFR extractor');
  // Project only the requalified record from the archived index, in its original coordinates.
  const retained = {
    ...source,
    sourceSha256: inv.source.blob.sha256,
    amendmentDateText: inv.source.amendmentDateText,
    authorities: [original],
  };
  const index: EcfrBulkIndex = {
    schemaVersion: 'usct.ecfr-bulk-index/v1',
    titles: [retained],
    extractorVersion: identity.value.version,
    extractorDigest: identity.value.digest,
  };
  const bytes = canonicalJson(index) + '\n';
  const scopedIndex = { sha256: digestBytes(bytes), byteLength: Buffer.byteLength(bytes) };
  const view: Omit<EcfrBulkSnapshot, 'snapshotId'> = {
    schemaVersion: 'usct.ecfr-bulk-snapshot/v1',
    capturedAt: inv.capturedAt,
    inventoryTitles: inv.selectedTitles,
    selectedTitles: [inv.source.title],
    sources: [inv.source],
    index: scopedIndex,
    extractorVersion: index.extractorVersion,
    extractorDigest: index.extractorDigest,
  };
  const scope = { ...view, snapshotId: snapshotIdFor(view) };
  const projection = projectEcfrCohort(scope, index, inv.target.uscTitle, [
    inv.target.section,
    inv.ambiguous.section,
    inv.body.uscSection,
  ]);
  if (!projection.ok) throw projection.error;
  return { projection: projection.value, original, local };
}

async function searchedEvidence(directory: string, inv: Inventory, edition: string) {
  const slice = await pinned(directory, inv.slice);
  if (!slice) return null;
  const { projection, original, local } = await projectNote(directory, inv);
  const [matched, ambiguous, body] = projection.sections;
  const hit = matched?.hits[0];
  if (
    matched?.hits.length !== 1 ||
    !hit ||
    ambiguous?.hits.length !== 0 ||
    body?.hits.length !== 0 ||
    !projection.unresolvedCitationCount ||
    !original.rawText.includes(inv.ambiguous.citation)
  ) {
    throw new Error('Authority projection differs from the reviewed cohort');
  }
  // The exact original P bytes are retained in the local slice; it is outside the AUTH note.
  const bodyBytes = Buffer.from('<P>' + inv.body.text + '</P>');
  if (digestBytes(bodyBytes) !== inv.body.sha256 || !slice.includes(bodyBytes))
    throw new Error('Body control differs');
  return {
    authority: original,
    excerpt_sha256: inv.slice.sha256,
    excerpt_locator: local.nodePath,
    projection_version: projection.projectionVersion,
    scoped_index_sha256: projection.indexSha256,
    scoped_projection_id: projection.snapshotId,
    citation: hit.matchedCitation,
    match_type: hit.matchType,
    extraction_state: hit.extractionState,
    editorial_review: hit.editorialReview,
    target: await targetIdentity(directory, inv.target, edition),
    unresolved: {
      citation: inv.ambiguous.citation,
      state: 'unresolved',
      syntax_count: projection.unresolvedCitationCount,
    },
    body_control: {
      citation: inv.body.citation,
      cfr_section: inv.body.section,
      locator: inv.body.nodePath,
      source_line: inv.body.sourceLine,
      paragraph_sha256: inv.body.sha256,
      authority_hits: body.hits.length,
    },
  };
}

function finding(
  inv: Inventory,
  source: EcfrBulkSource,
  evidence: Awaited<ReturnType<typeof searchedEvidence>>,
) {
  return {
    dataset: 'ecfr',
    unit: 'selected CFR title excerpt',
    provision: 'title-' + source.title,
    version: inv.snapshotId,
    rule: 'ecfr.scoped_authority_evidence',
    rule_version: '1',
    severity: 'info',
    source_url: source.url,
    source_sha256: source.blob.sha256,
    source_locator: evidence?.authority.nodePath ?? source.url,
    expected: 'local authority evidence in the selected title',
    observed: evidence
      ? evidence.authority.rawText
      : 'no reviewed local excerpt in this replay scope',
    disposition: evidence ? 'verified' : 'acquisition_gap',
    numerator: evidence ? 1 : 0,
    denominator: 1,
    publisher_modified_at: source.lastModified,
    retrieved_at: source.retrievedAt,
    amendment_text: source.amendmentDateText,
    ...(evidence ? { evidence } : {}),
  };
}

async function recipeHashes() {
  const entries = await Promise.all(
    [
      'ecfr-quality.ts',
      'lib/ecfr-bulk-projection.ts',
      'lib/ecfr-bulk-parser.ts',
      'lib/ecfr-bulk-store.ts',
      'python/ecfr_bulk_extract.py',
      'python/uslm_fidelity_batch.py',
      'python/uslm_fidelity.py',
      'python/uslm_fidelity_inventory.py',
    ].map(async (name) => [name, digestBytes(await readAuditInput(join(here, name), 256 * 1024))]),
  );
  return Object.fromEntries(entries);
}

async function run() {
  const args = parseArgs({
    allowPositionals: true,
    options: { 'target-edition': { type: 'string' } },
  });
  if (args.positionals.length !== 1) throw new Error('Expected one local excerpt directory');
  const directory = resolve(args.positionals[0]!);
  if (!(await lstat(directory)).isDirectory()) throw new Error('Expected local excerpt directory');
  const bytes = await readAuditInput(manifestPath, 64 * 1024);
  if (digestBytes(bytes) !== manifestSha) throw new Error('Reviewed inventory digest mismatch');
  const inv = JSON.parse(bytes.toString()) as Inventory;
  const evidence = await searchedEvidence(
    directory,
    inv,
    args.values['target-edition'] ?? inv.target.edition,
  );
  const findings = [finding(inv, inv.source, evidence), finding(inv, inv.unsearchedSource, null)];
  const captured = findings.filter((row) => row.numerator === 1).length;
  const dispositions: Record<string, number> = {};
  for (const row of findings)
    dispositions[row.disposition] = (dispositions[row.disposition] ?? 0) + 1;
  return {
    format: 'quality-run/v1',
    state: 'inconclusive',
    manifest_sha256: manifestSha,
    recipe: await recipeHashes(),
    findings,
    dispositions,
    coverage: { numerator: captured, denominator: findings.length },
    archive: {
      snapshot_id: inv.snapshotId,
      captured_at: inv.capturedAt,
      archive_sha256: inv.archive.sha256,
      index_sha256: inv.index.sha256,
      inventory_titles: inv.inventoryTitles,
      captured_titles: inv.capturedTitles,
    },
    local_scope: {
      unit: 'selected title with a retained authority-note excerpt',
      selected_titles: inv.selectedTitles,
      captured_excerpt_titles: evidence ? [inv.source.title] : [],
      searched_titles: evidence ? [inv.source.title] : [],
    },
  };
}

try {
  console.log(canonicalJson(await run()));
  process.exitCode = 2;
} catch (error: unknown) {
  const message =
    error instanceof Error && !('code' in error) ? error.message : 'Could not read local input';
  console.log(
    canonicalJson({
      format: 'quality-run/v1',
      state: 'failed',
      findings: [],
      coverage: null,
      error: message,
    }),
  );
  process.exitCode = 3;
}
