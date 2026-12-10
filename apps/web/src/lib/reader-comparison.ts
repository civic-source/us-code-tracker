import type { DiffLine } from './github';

export interface ReaderPair {
  from: string;
  to: string;
  fromCommit?: string;
  toCommit?: string;
  inventorySha256?: string;
  changedSections: number;
  ambiguousSections?: number;
}

type Comparison = { state: 'changed'; lines: DiffLine[] } |
  { state: 'identical' | 'withheld' | 'unavailable' };

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function line(value: unknown): value is DiffLine {
  return record(value) && (value.type === 'context' || value.type === 'add' || value.type === 'del') && typeof value.content === 'string';
}

const tag = /^pl-\d+-\d+$/;
const commit = /^[a-f0-9]{40}$/;
const digest = /^[a-f0-9]{64}$/;

function validPair(value: unknown): value is ReaderPair {
  return record(value) && typeof value.from === 'string' && tag.test(value.from) &&
    typeof value.to === 'string' && tag.test(value.to) && typeof value.fromCommit === 'string' &&
    commit.test(value.fromCommit) && typeof value.toCommit === 'string' && commit.test(value.toCommit) &&
    typeof value.inventorySha256 === 'string' && digest.test(value.inventorySha256) &&
    typeof value.changedSections === 'number' && Number.isSafeInteger(value.changedSections) && value.changedSections >= 0 &&
    (value.ambiguousSections === undefined || (typeof value.ambiguousSections === 'number' &&
      Number.isSafeInteger(value.ambiguousSections) && value.ambiguousSections >= 0));
}

export function validCatalog(value: unknown): value is { producerVersion: string; pairs: ReaderPair[]; incompleteReleases?: string[] } {
  return record(value) && value.producerVersion === 'usct.diff-generator/v3' &&
    Array.isArray(value.pairs) && value.pairs.every(validPair) &&
    (value.incompleteReleases === undefined || (Array.isArray(value.incompleteReleases) &&
      value.incompleteReleases.every(key => typeof key === 'string')));
}

function validEntry(value: unknown): value is { path: string; bytes: number; sha256: string } {
  return record(value) && typeof value.path === 'string' && /^title-[\w-]+\/section-[\w-]+\.json$/.test(value.path) &&
    typeof value.bytes === 'number' && Number.isSafeInteger(value.bytes) && value.bytes > 0 &&
    typeof value.sha256 === 'string' && digest.test(value.sha256);
}

async function verifiedJson(url: string, digest: string, bytes?: number): Promise<unknown> {
  const response = await fetch(url, { redirect: 'error' });
  if (!response.ok) throw new Error('Comparison evidence unavailable');
  const body = await response.arrayBuffer();
  if (bytes !== undefined && body.byteLength !== bytes) throw new Error('Unexpected evidence length');
  const hash = await crypto.subtle.digest('SHA-256', body);
  const hex = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
  if (hex !== digest) throw new Error('Comparison evidence mismatch');
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)) as unknown;
}

/** v3's chapterless product is attributable only on a verified endpoint with a unique path. */
export async function inspectComparison(
  manifest: { producerVersion?: string; pairs: ReaderPair[] } | null, from: string, to: string,
  sourcePath: string, acceptedCommit: string | null, base: string,
): Promise<Comparison> {
  const unavailable = { state: 'unavailable' } as const;
  const producer = 'usct.diff-generator/v3';
  if (!validCatalog(manifest) || !tag.test(from) || !tag.test(to)) return unavailable;
  const pairs = manifest.pairs.filter(p => p.from === from && p.to === to);
  const pair = pairs[0];
  const parts = /^statutes\/(title-[\w-]+)\/chapter-[\w-]+\/(section-[\w-]+)\.md$/.exec(sourcePath);
  if (!pair || pairs.length !== 1 || !parts || !pair.inventorySha256) return unavailable;
  const dir = base + from + '_' + to + '/';
  try {
    const inventory = await verifiedJson(dir + 'inventory.json', pair.inventorySha256);
    if (!record(inventory) || inventory.producerVersion !== producer || inventory.from !== from || inventory.to !== to ||
        inventory.fromCommit !== pair.fromCommit || inventory.toCommit !== pair.toCommit ||
        !Array.isArray(inventory.files) || inventory.files.length !== pair.changedSections || !inventory.files.every(validEntry) ||
        !Array.isArray(inventory.ambiguousSections) || inventory.ambiguousSections.length !== (pair.ambiguousSections ?? 0) ||
        !inventory.ambiguousSections.every(p => typeof p === 'string' && /^statutes\/title-[\w-]+\/[^/]+\/section-[\w-]+\.md$/.test(p))) return unavailable;
    const path = parts[1] + '/' + parts[2] + '.json';
    const ambiguous = inventory.ambiguousSections.some((p: unknown) =>
      typeof p === 'string' && p.startsWith('statutes/' + parts[1] + '/') && p.endsWith('/' + parts[2] + '.md'));
    if (ambiguous) return { state: 'withheld' };
    if (acceptedCommit !== pair.fromCommit && acceptedCommit !== pair.toCommit) return unavailable;
    if (pair.fromCommit === pair.toCommit) {
      return inventory.files.length === 0 && inventory.ambiguousSections.length === 0 ? { state: 'identical' } : unavailable;
    }
    const files = inventory.files.filter(f => f.path === path);
    const file = files[0];
    if (files.length !== 1 || !file) return unavailable;
    const payload = await verifiedJson(dir + path, file.sha256, file.bytes);
    if (!record(payload) || payload.from !== from || payload.to !== to ||
        !Array.isArray(payload.lines) || !payload.lines.every(line) ||
        !payload.lines.some(l => l.type === 'add' || l.type === 'del')) return unavailable;
    return { state: 'changed', lines: payload.lines };
  } catch {
    return unavailable;
  }
}
