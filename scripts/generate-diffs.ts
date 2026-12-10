#!/usr/bin/env npx tsx
/**
 * Pre-compute version diffs from the us-code git repo.
 * Only generates diffs for sections with meaningful BODY changes
 * (excludes frontmatter-only changes like current_through, generated_at).
 *
 * Incremental mode reuses a cached pair only when its inventory proves it was
 * produced by this generator version from the exact commits both tags resolve
 * to now, and every listed section file still has its recorded bytes. Output is
 * staged and committed only after every pair succeeds, so a failed run leaves
 * the previous manifest, index and pair directories untouched.
 *
 * Usage:
 *   npx tsx scripts/generate-diffs.ts --repo /path/to/us-code --output apps/web/public/diffs/
 *   npx tsx scripts/generate-diffs.ts --repo /path/to/us-code --output apps/web/public/diffs/ --full
 */

import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import {
  INVENTORY_FILE, serializeInventory, sha256Hex, verifyPairDirectory,
  type InventoryEntry, type PairBinding, type PairInventory,
} from './lib/diff-inventory.js';
import { streamSectionDiffs } from './lib/diff-stream.js';
import { isPlTag, parsePlTag, sortPlTags } from './lib/pl-tags.js';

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
  /** Adjacent pair keys outside the `--recent` window with no verifiable cache. */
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

interface ReleaseTag { name: string; commit: string }
interface PairResult { inventory: PairInventory; inventorySha256: string }

/** Resolve every well-formed `pl-*` tag to the commit it peels to, in release order. */
function resolveReleaseTags(repo: string): ReleaseTag[] {
  // execFileSync (no shell) + isPlTag/sortPlTags (anchored validation) keep tag
  // names carrying shell metacharacters out of every later Git argument.
  const out = execFileSync('git', [
    'for-each-ref', '--format=%(refname:lstrip=2)%00%(objecttype)%00%(objectname)%00%(*objecttype)%00%(*objectname)',
    'refs/tags/',
  ], { cwd: repo, encoding: 'utf8' });
  const commits = new Map<string, string>();
  for (const line of out.split('\n')) {
    const [name, type, oid, peeledType, peeledOid] = line.split('\0');
    if (!name || !isPlTag(name)) continue;
    const commit = type === 'commit' ? oid : peeledType === 'commit' ? peeledOid : undefined;
    if (!commit) throw new Error(`release tag ${name} does not resolve to a commit`);
    commits.set(name, commit);
  }
  return sortPlTags([...commits.keys()]).map((name) => ({ name, commit: commits.get(name) as string }));
}

function pathToOutputParts(filePath: string): { title: string; section: string } | null {
  const m = /^statutes\/(title-[^/]+)\/[^/]+\/(section-[^/]+)\.md$/.exec(filePath);
  return m ? { title: m[1] ?? '', section: m[2] ?? '' } : null;
}

/**
 * Output paths (`title-<n>/section-<id>.json`) that more than one statute file maps
 * to in `commit`. The web addresses diffs by title and section only, so a diff
 * written at such a path would be shown for every chapter's same-numbered section.
 */
function ambiguousOutputPaths(repo: string, commit: string): Set<string> {
  const out = execFileSync('git', ['ls-tree', '-r', '-z', '--name-only', commit, '--', 'statutes/'], {
    cwd: repo, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024,
  });
  const seen = new Set<string>();
  const ambiguous = new Set<string>();
  for (const filePath of out.split('\0')) {
    const parts = pathToOutputParts(filePath);
    if (!parts) continue;
    const key = `${parts.title}/${parts.section}.json`;
    if (seen.has(key)) ambiguous.add(key);
    seen.add(key);
  }
  return ambiguous;
}

async function loadExistingManifest(outputDir: string): Promise<DiffManifest | null> {
  let raw: string;
  try {
    raw = await readFile(join(outputDir, 'manifest.json'), 'utf8');
  } catch {
    return null;
  }
  try {
    return JSON.parse(raw) as DiffManifest;
  } catch {
    console.warn('  Warning: existing diff manifest is unparseable; recomputing every pair.');
    return null;
  }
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

async function computePair(
  repo: string, binding: PairBinding, pairDir: string, maxSectionDiffBytes: number
): Promise<PairResult> {
  await mkdir(pairDir, { recursive: true });
  const ambiguous = new Set([
    ...ambiguousOutputPaths(repo, binding.fromCommit), ...ambiguousOutputPaths(repo, binding.toCommit),
  ]);
  const files: InventoryEntry[] = [];
  const ambiguousSections: string[] = [];
  const seen = new Set<string>();
  const streamed = await streamSectionDiffs({
    repo, from: binding.from, to: binding.to, maxSectionDiffBytes,
    onSection: async (filePath, diff) => {
      const parts = pathToOutputParts(filePath);
      if (!parts) return;
      const path = `${parts.title}/${parts.section}.json`;
      if (ambiguous.has(path)) { ambiguousSections.push(filePath); return; }
      if (seen.has(path)) throw new Error(`two statute files map to ${path}`);
      seen.add(path);
      const body = JSON.stringify(diff);
      await mkdir(join(pairDir, parts.title), { recursive: true });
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

async function planPairs(
  options: GenerateDiffsOptions, tags: ReleaseTag[], stagingDir: string
): Promise<{ planned: PlannedPair[]; computed: string[]; reused: string[]; dropped: string[] }> {
  const { repo, output, full = false, recent, maxSectionDiffBytes = DEFAULT_MAX_SECTION_DIFF_BYTES } = options;
  const existing = full ? null : await loadExistingManifest(output);
  const cachedPairs = new Map<string, DiffManifestPair>();
  if (existing?.producerVersion === DIFF_PRODUCER_VERSION) {
    for (const p of existing.pairs) cachedPairs.set(`${p.from}_${p.to}`, p);
  }
  const n = recent ? parseInt(recent, 10) : NaN;
  const windowStart = !Number.isNaN(n) && n >= 2 && tags.length > n ? tags.length - n : 0;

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
      console.warn(`  Dropping ${key}: outside --recent window and cache unusable (${cached}).`);
      dropped.push(key);
      continue;
    }
    console.log(`  Diffing ${from.name} → ${to.name} (${cached})…`);
    const result = await computePair(repo, binding, join(stagingDir, key), maxSectionDiffBytes);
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
async function commitOutputs(
  output: string, stagingDir: string, planned: PlannedPair[], manifest: DiffManifest, index: Record<string, string[]>
): Promise<void> {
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

  const listed = new Set(planned.map((p) => p.key));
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
  console.log(`Found ${tags.length} pl-* tags: ${tags[0]?.name} … ${tags[tags.length - 1]?.name}`);
  if (tags.length < 2) throw new Error('Need at least 2 tags to generate diffs.');
  const incompleteReleases = await loadRepoIncompleteReleases(repo);

  await mkdir(output, { recursive: true });
  await removeStaleStaging(output);
  const stagingDir = await mkdtemp(join(output, STAGING_PREFIX));
  try {
    const { planned, computed, reused, dropped } = await planPairs(options, tags, stagingDir);
    const { manifest, sectionChanges } = buildOutputs(planned, incompleteReleases);
    await commitOutputs(output, stagingDir, planned, manifest, sectionChanges);
    console.log(
      `Done. ${computed.length} pairs computed, ${reused.length} reused after verification, ${dropped.length} dropped. ` +
      `${Object.keys(sectionChanges).length} sections with changes tracked. Manifest: ${output}/manifest.json`
    );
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
