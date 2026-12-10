#!/usr/bin/env npx tsx
/**
 * Pre-compute version diffs from the us-code git repo.
 * Only generates diffs for sections with meaningful BODY changes
 * (excludes frontmatter-only changes like current_through, generated_at).
 *
 * Incremental mode reuses a cached pair only when its inventory proves it was
 * produced by this generator version from the exact commits both tags resolve
 * to now, and every listed section file still has its recorded bytes. Output is
 * staged and committed only after every pair succeeds, so a failure while
 * diffing leaves the previous manifest, index and pair directories untouched.
 * A crash during the final renames can leave pair directories that no longer
 * match the manifest; the next run detects the mismatch and recomputes them.
 *
 * Usage:
 *   npx tsx scripts/generate-diffs.ts --repo /path/to/us-code --output apps/web/public/diffs/
 *   npx tsx scripts/generate-diffs.ts --repo /path/to/us-code --output apps/web/public/diffs/ --full
 */

import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';

import {
  INVENTORY_FILE, serializeInventory, sha256Hex, verifyPairDirectory,
  type InventoryEntry, type PairBinding, type PairInventory,
} from './lib/diff-inventory.js';
import { OutputPathAmbiguity, outputPathFor, resolveReleaseTags, type ReleaseTag } from './lib/diff-release-tags.js';
import { streamSectionDiffs } from './lib/diff-stream.js';
import { isPlTag, parsePlTag } from './lib/pl-tags.js';

interface DiffManifestPair {
  from: string;
  to: string;
  changedSections: number;
  /** Commit the `from` tag resolved to when this pair was produced. */
  fromCommit: string;
  /** Commit the `to` tag resolved to when this pair was produced. */
  toCommit: string;
  /** SHA-256 of the pair directory's canonical inventory.json bytes. */
  inventorySha256: string;
  /** Changed sections withheld because their output path is shared by several chapters. */
  ambiguousSections?: number;
  /** True when one or more incomplete/failed releases sit between `from` and `to` (USCT-005) */
  spansIncompleteGap?: boolean;
  /** Missing/incomplete release keys between `from` and `to` (USCT-005) */
  missingReleasesBetween?: string[];
}

interface DiffManifest {
  producerVersion: string;
  pairs: DiffManifestPair[];
  incompleteReleases?: string[];
  generatedAt: string;
}

export interface GenerateDiffsResult {
  manifest: DiffManifest;
  /** Pair keys computed from Git in this run. */
  computed: string[];
  /** Pair keys reused after full inventory verification. */
  reused: string[];
  /** Adjacent pairs outside the `--recent` window with no verifiable cache: unlisted, files kept. */
  dropped: string[];
}

export interface GenerateDiffsOptions {
  repo: string;
  output: string;
  full?: boolean;
  recent?: string;
  /** Fail the run if one section's diff content exceeds this many bytes. */
  maxSectionDiffBytes?: number;
}

export const DIFF_PRODUCER_VERSION = 'usct.diff-generator/v3';
const DEFAULT_MAX_SECTION_DIFF_BYTES = 64 * 1024 * 1024;
const STAGING_PREFIX = '.staging-';

interface PairResult { inventory: PairInventory; inventorySha256: string }

async function loadExistingManifest(outputDir: string): Promise<DiffManifest | null> {
  let raw: string;
  try {
    raw = await readFile(join(outputDir, 'manifest.json'), 'utf8');
  } catch {
    return null;
  }
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { parsed = null; }
  if (!isCacheableManifest(parsed)) {
    console.warn('  Warning: existing diff manifest is malformed; recomputing every pair.');
    return null;
  }
  return parsed;
}

function isCacheableManifest(value: unknown): value is DiffManifest {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v['producerVersion'] === 'string' && Array.isArray(v['pairs']) &&
    (v['pairs'] as unknown[]).every((p) => typeof p === 'object' && p !== null &&
      typeof (p as Record<string, unknown>)['from'] === 'string' && typeof (p as Record<string, unknown>)['to'] === 'string');
}

/**
 * Read incompleteReleases from the repo's .import-state.json so diffs spanning a gap declare it (USCT-005).
 * A missing file means no recorded gaps; an unreadable or malformed one is an error, because
 * silently treating it as empty would drop the incomplete-release disclosure.
 */
export async function loadRepoIncompleteReleases(repoDir: string): Promise<string[]> {
  const path = join(repoDir, '.import-state.json');
  let raw: string;
  try {
    raw = await readFile(path, 'utf8');
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw new Error(`cannot read ${path}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
  let state: unknown;
  try {
    state = JSON.parse(raw);
  } catch (error: unknown) {
    throw new Error(`malformed ${path}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
  const list = (state as { incompleteReleases?: unknown } | null)?.incompleteReleases;
  if (list === undefined) return [];
  if (!Array.isArray(list) || !list.every((k) => typeof k === 'string')) {
    throw new Error(`malformed ${path}: incompleteReleases must be an array of strings`);
  }
  return list;
}

/** Return any incomplete release keys chronologically between `fromTag` and `toTag` (USCT-005) */
export function findGapsBetweenTags(
  fromTag: string,
  toTag: string,
  incompleteReleases: readonly string[]
): string[] {
  const [fc, fl] = parsePlTag(fromTag);
  const [tc, tl] = parsePlTag(toTag);
  if (fc === 0 || tc === 0) return [];

  return incompleteReleases.filter((key) => {
    const [kc, kl] = parsePlTag(`pl-${key}`);
    if (kc === 0) return false;
    const afterFrom = kc > fc || (kc === fc && kl > fl);
    const beforeTo = kc < tc || (kc === tc && kl < tl);
    return afterFrom && beforeTo;
  });
}

interface ComputeContext { repo: string; ambiguity: OutputPathAmbiguity; maxSectionDiffBytes: number }

async function computePair(ctx: ComputeContext, binding: PairBinding, pairDir: string): Promise<PairResult> {
  await mkdir(pairDir, { recursive: true });
  const ambiguous = ctx.ambiguity.ambiguousPaths(binding.fromCommit, binding.toCommit);
  const files: InventoryEntry[] = [];
  const ambiguousSections: string[] = [];
  const seen = new Set<string>();
  const streamed = await streamSectionDiffs({
    repo: ctx.repo, maxSectionDiffBytes: ctx.maxSectionDiffBytes,
    from: binding.from, to: binding.to, fromCommit: binding.fromCommit, toCommit: binding.toCommit,
    onSection: async (filePath, diff) => {
      const path = outputPathFor(filePath);
      if (!path) return;
      if (ambiguous.has(path)) { ambiguousSections.push(filePath); return; }
      if (seen.has(path)) throw new Error(`two statute files map to ${path}`);
      seen.add(path);
      const body = JSON.stringify(diff);
      await mkdir(join(pairDir, dirname(path)), { recursive: true });
      await writeFile(join(pairDir, path), body);
      files.push({ path, bytes: Buffer.byteLength(body), sha256: sha256Hex(body) });
    },
  });
  if (!streamed.ok) throw streamed.error;
  const inventory: PairInventory = { ...binding, files, ambiguousSections };
  const serialized = serializeInventory(inventory);
  await writeFile(join(pairDir, INVENTORY_FILE), serialized);
  return { inventory: JSON.parse(serialized) as PairInventory, inventorySha256: sha256Hex(serialized) };
}

async function reuseCachedPair(
  output: string, cached: DiffManifestPair | undefined, binding: PairBinding
): Promise<PairResult | string> {
  if (!cached || typeof cached.inventorySha256 !== 'string') return 'not in a reusable manifest';
  const pairDir = join(output, `${binding.from}_${binding.to}`);
  const verified = await verifyPairDirectory(pairDir, cached.inventorySha256, binding);
  if (!verified.ok) return verified.reason;
  if (cached.changedSections !== verified.inventory.files.length) return 'changedSections disagrees with inventory';
  return { inventory: verified.inventory, inventorySha256: cached.inventorySha256 };
}

interface PlannedPair { key: string; result: PairResult; staged: boolean }

/** Index of the first tag whose outgoing pair may be recomputed; earlier pairs are reuse-only. */
function recentWindowStart(recent: string | undefined, tagCount: number): number {
  if (recent === undefined) return 0;
  if (!/^\d+$/.test(recent) || parseInt(recent, 10) < 2) {
    throw new Error(`--recent must be an integer of at least 2, got ${JSON.stringify(recent)}`);
  }
  const n = parseInt(recent, 10);
  return tagCount > n ? tagCount - n : 0;
}

async function planPairs(
  options: GenerateDiffsOptions, tags: ReleaseTag[], stagingDir: string, existing: DiffManifest | null
): Promise<{ planned: PlannedPair[]; computed: string[]; reused: string[]; dropped: string[] }> {
  const { repo, output, full = false, recent, maxSectionDiffBytes = DEFAULT_MAX_SECTION_DIFF_BYTES } = options;
  const cachedPairs = new Map<string, DiffManifestPair>();
  if (!full && existing?.producerVersion === DIFF_PRODUCER_VERSION) {
    for (const p of existing.pairs) cachedPairs.set(`${p.from}_${p.to}`, p);
  }
  const windowStart = recentWindowStart(recent, tags.length);
  const ctx: ComputeContext = { repo, ambiguity: new OutputPathAmbiguity(repo), maxSectionDiffBytes };

  const planned: PlannedPair[] = [];
  const computed: string[] = [];
  const reused: string[] = [];
  const dropped: string[] = [];
  for (let i = 0; i < tags.length - 1; i++) {
    const from = tags[i] as ReleaseTag;
    const to = tags[i + 1] as ReleaseTag;
    const key = `${from.name}_${to.name}`;
    const binding: PairBinding = {
      producerVersion: DIFF_PRODUCER_VERSION, from: from.name, to: to.name, fromCommit: from.commit, toCommit: to.commit,
    };
    const cached = await reuseCachedPair(output, cachedPairs.get(key), binding);
    if (typeof cached !== 'string') {
      planned.push({ key, result: cached, staged: false });
      reused.push(key);
      continue;
    }
    if (i < windowStart) {
      console.warn(`  Not listing ${key}: outside --recent window and cache unverifiable (${cached}); files kept.`);
      dropped.push(key);
      continue;
    }
    console.log(`  Diffing ${from.name} → ${to.name} (${cached})…`);
    const result = await computePair(ctx, binding, join(stagingDir, key));
    const withheld = result.inventory.ambiguousSections.length;
    console.log(
      `    ${result.inventory.files.length} sections with body changes (excluded frontmatter-only)` +
      (withheld > 0 ? `; ${withheld} withheld: output path shared by several chapters` : '')
    );
    planned.push({ key, result, staged: true });
    computed.push(key);
  }
  return { planned, computed, reused, dropped };
}

/**
 * `generatedAt` records when the current content was first produced. A rerun that
 * yields the same content keeps it, so manifest.json bytes change only when the
 * diffs do and the file can key the web build cache.
 */
function stableGeneratedAt(manifest: DiffManifest, previous: DiffManifest | null): DiffManifest {
  if (!previous || typeof previous.generatedAt !== 'string') return manifest;
  const candidate = { ...manifest, generatedAt: previous.generatedAt };
  return JSON.stringify(candidate) === JSON.stringify(previous) ? candidate : manifest;
}

function buildOutputs(planned: PlannedPair[], incompleteReleases: string[]): {
  manifest: DiffManifest; sectionChanges: Record<string, string[]>;
} {
  const sectionChanges: Record<string, string[]> = {};
  const pairs = planned.map(({ result: { inventory, inventorySha256 } }) => {
    for (const file of inventory.files) {
      const key = file.path.replace(/\.json$/, '');
      (sectionChanges[key] ??= []).push(inventory.to);
    }
    const gaps = findGapsBetweenTags(inventory.from, inventory.to, incompleteReleases);
    return {
      from: inventory.from,
      to: inventory.to,
      changedSections: inventory.files.length,
      fromCommit: inventory.fromCommit,
      toCommit: inventory.toCommit,
      inventorySha256,
      ...(inventory.ambiguousSections.length > 0 ? { ambiguousSections: inventory.ambiguousSections.length } : {}),
      ...(gaps.length > 0 ? { spansIncompleteGap: true, missingReleasesBetween: gaps } : {}),
    };
  });
  const manifest: DiffManifest = {
    producerVersion: DIFF_PRODUCER_VERSION,
    pairs,
    ...(incompleteReleases.length > 0 ? { incompleteReleases } : {}),
    generatedAt: new Date().toISOString(),
  };
  return { manifest, sectionChanges };
}

function isPairKey(name: string): boolean {
  const [from, to, extra] = name.split('_');
  return extra === undefined && from !== undefined && to !== undefined && isPlTag(from) && isPlTag(to);
}

/** Move staged pairs into place, then replace the index and manifest, then prune unlisted pair dirs. */
interface CommitPlan {
  planned: PlannedPair[];
  /** Unlisted pair directories to keep: unverifiable history outside a --recent window. */
  keep: string[];
  manifest: DiffManifest;
  index: Record<string, string[]>;
}

async function commitOutputs(output: string, stagingDir: string, plan: CommitPlan): Promise<void> {
  const { planned, manifest, index } = plan;
  const retired = join(stagingDir, '.retired');
  await mkdir(retired, { recursive: true });
  for (const { key, staged } of planned) {
    if (!staged) continue;
    await rename(join(output, key), join(retired, key)).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== 'ENOENT') throw e;
    });
    await rename(join(stagingDir, key), join(output, key));
  }
  await writeFile(join(stagingDir, 'changed-sections.json'), JSON.stringify(index));
  await rename(join(stagingDir, 'changed-sections.json'), join(output, 'changed-sections.json'));
  await writeFile(join(stagingDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  await rename(join(stagingDir, 'manifest.json'), join(output, 'manifest.json'));

  const listed = new Set([...planned.map((p) => p.key), ...plan.keep]);
  for (const entry of await readdir(output, { withFileTypes: true })) {
    if (entry.isDirectory() && isPairKey(entry.name) && !listed.has(entry.name)) {
      await rm(join(output, entry.name), { recursive: true, force: true });
    }
  }
}

async function removeStaleStaging(output: string): Promise<void> {
  for (const entry of await readdir(output, { withFileTypes: true })) {
    if (entry.isDirectory() && entry.name.startsWith(STAGING_PREFIX)) {
      await rm(join(output, entry.name), { recursive: true, force: true });
    }
  }
}

// --- Main ---

export async function runGenerateDiffs(options: GenerateDiffsOptions): Promise<GenerateDiffsResult> {
  const { repo, output } = options;
  const tags = resolveReleaseTags(repo);
  recentWindowStart(options.recent, tags.length);
  console.log(`Found ${tags.length} pl-* tags: ${tags[0]?.name} … ${tags[tags.length - 1]?.name}`);
  if (tags.length < 2) throw new Error('Need at least 2 tags to generate diffs.');
  const incompleteReleases = await loadRepoIncompleteReleases(repo);

  await mkdir(output, { recursive: true });
  await removeStaleStaging(output);
  const stagingDir = await mkdtemp(join(output, STAGING_PREFIX));
  try {
    const existing = await loadExistingManifest(output);
    const { planned, computed, reused, dropped } = await planPairs(options, tags, stagingDir, existing);
    const built = buildOutputs(planned, incompleteReleases);
    const manifest = stableGeneratedAt(built.manifest, existing);
    const { sectionChanges } = built;
    await commitOutputs(output, stagingDir, { planned, keep: dropped, manifest, index: sectionChanges });
    console.log(
      `Done. ${computed.length} pairs computed, ${reused.length} reused after verification, ${dropped.length} dropped. ` +
      `${Object.keys(sectionChanges).length} sections with changes tracked. Manifest: ${output}/manifest.json`
    );
    if (dropped.length > 0) {
      console.warn(`  Unlisted, unverified pair directories kept on disk (rerun without --recent to rebuild): ${dropped.join(', ')}`);
    }
    return { manifest, computed, reused, dropped };
  } finally {
    await rm(stagingDir, { recursive: true, force: true });
  }
}

async function runCli() {
  const { values } = parseArgs({
    options: {
      repo: { type: 'string' },
      output: { type: 'string' },
      full: { type: 'boolean', default: false },
      recent: { type: 'string' },
    },
  });
  const { repo, output, full, recent } = values;

  if (!repo || !output) {
    console.error('Usage: npx tsx scripts/generate-diffs.ts --repo <path> --output <path> [--full] [--recent <n>]');
    process.exit(1);
  }

  await runGenerateDiffs({ repo, output, full, ...(recent ? { recent } : {}) });
}

if (process.argv[1]?.endsWith('generate-diffs.ts')) {
  runCli().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
