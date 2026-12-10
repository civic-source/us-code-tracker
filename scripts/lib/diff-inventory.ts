/**
 * Content inventory for one precomputed release-pair diff directory.
 *
 * A pair directory is reusable only when its `inventory.json` matches the
 * manifest's recorded hash, names the current producer and the exact commits
 * both tags resolve to, and lists exactly the section files on disk with
 * matching byte lengths and SHA-256 digests. Anything else is recomputed.
 */

import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

export const INVENTORY_FILE = 'inventory.json';

export interface InventoryEntry {
  /** `title-<n>/section-<id>.json`, relative to the pair directory. */
  path: string;
  bytes: number;
  sha256: string;
}

export interface PairInventory {
  producerVersion: string;
  from: string;
  to: string;
  fromCommit: string;
  toCommit: string;
  files: InventoryEntry[];
  /**
   * Changed statute source paths with no section file because another chapter's
   * file maps to the same `title/section` output path in either release tree.
   */
  ambiguousSections: string[];
}

export interface PairBinding {
  producerVersion: string;
  from: string;
  to: string;
  fromCommit: string;
  toCommit: string;
}

export function sha256Hex(data: string | Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Canonical bytes: entries sorted by path, fixed key order, trailing newline. */
export function serializeInventory(inventory: PairInventory): string {
  const files = [...inventory.files]
    .sort((a, b) => byCodeUnit(a.path, b.path))
    .map((f) => ({ path: f.path, bytes: f.bytes, sha256: f.sha256 }));
  const ambiguousSections = [...inventory.ambiguousSections].sort(byCodeUnit);
  const { producerVersion, from, to, fromCommit, toCommit } = inventory;
  const canonical = { producerVersion, from, to, fromCommit, toCommit, files, ambiguousSections };
  return `${JSON.stringify(canonical, null, 2)}\n`;
}

/** List every regular file under `pairDir` except the inventory itself, as sorted relative paths. */
async function listPairFiles(pairDir: string): Promise<string[]> {
  const entries = await readdir(pairDir, { recursive: true, withFileTypes: true });
  return entries
    .filter((e) => !e.isDirectory())
    .map((e) => join(e.parentPath, e.name).slice(pairDir.length + 1))
    .filter((p) => p !== INVENTORY_FILE)
    .sort();
}

function isInventory(value: unknown): value is PairInventory {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  const strings = ['producerVersion', 'from', 'to', 'fromCommit', 'toCommit'];
  const ambiguous = v['ambiguousSections'];
  if (!Array.isArray(ambiguous) || !ambiguous.every((p) => typeof p === 'string')) return false;
  return strings.every((k) => typeof v[k] === 'string') && Array.isArray(v['files']) &&
    (v['files'] as unknown[]).every((f) => {
      if (typeof f !== 'object' || f === null) return false;
      const e = f as Record<string, unknown>;
      return typeof e['path'] === 'string' && typeof e['bytes'] === 'number' && typeof e['sha256'] === 'string';
    });
}

function bindingMatches(inv: PairInventory, expected: PairBinding): boolean {
  return inv.producerVersion === expected.producerVersion && inv.from === expected.from &&
    inv.to === expected.to && inv.fromCommit === expected.fromCommit && inv.toCommit === expected.toCommit;
}

/**
 * Verify a cached pair directory against its manifest hash and expected binding.
 * Returns the verified inventory, or a reason string when the pair must be recomputed.
 */
export async function verifyPairDirectory(
  pairDir: string,
  expectedInventorySha256: string,
  expected: PairBinding
): Promise<{ ok: true; inventory: PairInventory } | { ok: false; reason: string }> {
  let raw: string;
  try {
    raw = await readFile(join(pairDir, INVENTORY_FILE), 'utf8');
  } catch {
    return { ok: false, reason: 'inventory missing' };
  }
  if (sha256Hex(raw) !== expectedInventorySha256) return { ok: false, reason: 'inventory hash mismatch' };
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return { ok: false, reason: 'inventory unparseable' }; }
  if (!isInventory(parsed)) return { ok: false, reason: 'inventory malformed' };
  if (!bindingMatches(parsed, expected)) return { ok: false, reason: 'inputs or producer changed' };

  const onDisk = await listPairFiles(pairDir);
  const listed = parsed.files.map((f) => f.path).sort();
  if (onDisk.length !== listed.length || onDisk.some((p, i) => p !== listed[i])) {
    return { ok: false, reason: 'file set differs from inventory' };
  }
  for (const entry of parsed.files) {
    const bytes = await readFile(join(pairDir, entry.path));
    if (bytes.length !== entry.bytes || sha256Hex(bytes) !== entry.sha256) {
      return { ok: false, reason: `content mismatch in ${entry.path}` };
    }
  }
  return { ok: true, inventory: parsed };
}
