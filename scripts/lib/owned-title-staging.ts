import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { link, mkdtemp, open, readFile, rm, statfs, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { compileOwnedTitle, type OwnedTitle, type OwnedTitleOptions } from '@civic-source/transformer';
import { compilerDistributions } from './source-correction-candidate.js';

export type StageOwnedTitleOptions = OwnedTitleOptions & {
  xml: string;
  inventory: string;
  inventorySha256: string;
  output: string;
};
type WitnessRow = {
  publisherId: string; identifier: string; chapterIdentifier: string | null;
  label: string; sourceStatus: string | null; disposition: 'chapter' | 'chapterless' | 'range' | 'list';
  path: string | null; members: string[] | null;
};
type OwnedRecord = WitnessRow & { bodySha256: string; bodyMarkdown: string };
const MAX_XML_BYTES = 128 * 1024 * 1024;
const MAX_INVENTORY_BYTES = 8 * 1024 * 1024;
const OUTPUT_RESERVE = 32n * 1024n * 1024n;
const digest = (input: string | Buffer) => createHash('sha256').update(input).digest('hex');

async function readPinned(path: string, pin: string, max: number, label: string): Promise<Buffer> {
  if (!/^[a-f0-9]{64}$/.test(pin)) throw new Error(`Invalid ${label} digest pin`);
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const metadata = await file.stat();
    if (!metadata.isFile() || metadata.size > max) throw new Error(`Invalid or oversized ${label} file`);
    const out = Buffer.alloc(metadata.size + 1);
    let length = 0;
    while (length < out.length) {
      const { bytesRead } = await file.read(out, length, out.length - length, null);
      if (!bytesRead) break;
      length += bytesRead;
    }
    const data = out.subarray(0, length);
    if (length !== metadata.size || digest(data) !== pin) throw new Error(`Pinned ${label} digest mismatch`);
    return data;
  } finally {
    await file.close();
  }
}

function mapRecord(
  owner: OwnedTitle['sections'][number]['owner'], path: string | null,
  disposition: WitnessRow['disposition'], members: string[] | null, bodyMarkdown: string,
): OwnedRecord {
  return {
    publisherId: owner.publisherId, identifier: owner.identifier, chapterIdentifier: owner.chapterIdentifier,
    label: owner.label, sourceStatus: owner.statusEvidence === 'unmarked' ? null : owner.status,
    disposition, path, members, bodySha256: digest(bodyMarkdown), bodyMarkdown,
  };
}

function compileRecords(title: OwnedTitle): OwnedRecord[] {
  return [
    ...title.sections.map(x => mapRecord(x.owner, x.path, x.routeState, null, x.bodyMarkdown)),
    ...title.notices.map(x => mapRecord(x.owner, null, x.owner.kind, x.owner.members, x.bodyMarkdown)),
  ];
}

function object(item: unknown): item is Record<string, unknown> {
  return item !== null && typeof item === 'object' && !Array.isArray(item);
}

const KEYS = ['publisherId', 'identifier', 'chapterIdentifier', 'label', 'sourceStatus', 'disposition', 'path', 'members'] as const;

function matches(expected: Record<string, unknown>, actual: OwnedRecord): boolean {
  return Object.keys(expected).length === KEYS.length
    && KEYS.every(key => Object.hasOwn(expected, key) && JSON.stringify(expected[key]) === JSON.stringify(actual[key]));
}

function reconcile(text: string, options: OwnedTitleOptions, records: OwnedRecord[]): void {
  const doc: unknown = JSON.parse(text);
  if (!object(doc) || doc.schema !== 'usct.publisher-owner-inventory/v1' || doc.sourceSha256 !== options.sourceSha256
      || doc.release !== options.release || doc.title !== options.title || !Array.isArray(doc.records)) {
    throw new Error('Publisher inventory does not match the pinned title, release, and source');
  }
  const rows = new Map(records.map(row => [row.publisherId, row]));
  if (rows.size !== records.length || rows.size !== doc.records.length) throw new Error('Publisher inventory coverage count mismatch');
  for (const witness of doc.records as unknown[]) {
    const row = object(witness) && typeof witness.publisherId === 'string' ? rows.get(witness.publisherId) : undefined;
    if (!row || !object(witness) || !matches(witness, row)) throw new Error(`Publisher inventory owner mismatch: ${row?.publisherId ?? 'unknown or duplicate'}`);
    rows.delete(row.publisherId);
  }
  if (rows.size) throw new Error('Publisher inventory does not cover all compiled owners');
}

type ScratchCleanup = 'complete' | 'pending';

async function clearScratch(path: string): Promise<ScratchCleanup> {
  try {
    await rm(path, { recursive: true });
    return 'complete';
  } catch {
    return 'pending';
  }
}

async function writeCompleteCandidate(out: string, content: string): Promise<ScratchCleanup> {
  const parent = dirname(out);
  const fs = await statfs(parent, { bigint: true });
  if (fs.bavail * fs.bsize < BigInt(Buffer.byteLength(content)) + OUTPUT_RESERVE) throw new Error('Insufficient candidate output space');
  const privateDir = await mkdtemp(join(parent, '.owned-title-stage-'));
  try {
    const tmp = join(privateDir, 'candidate.json');
    await writeFile(tmp, content, { flag: 'wx', mode: 0o600 });
    // A link exposes the complete candidate atomically and refuses to replace a previous one.
    await link(tmp, out);
  } catch (error: unknown) {
    await clearScratch(privateDir);
    throw error;
  }
  // A cleanup failure cannot uncommit an already visible, fully written candidate.
  return clearScratch(privateDir);
}

/** Create one immutable-by-convention local candidate artifact for a title, never a release. */
export async function stageOwnedTitle(options: StageOwnedTitleOptions) {
  const source = await readPinned(options.xml, options.sourceSha256, MAX_XML_BYTES, 'source');
  const inventory = await readPinned(options.inventory, options.inventorySha256, MAX_INVENTORY_BYTES, 'inventory');
  const decode = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  const result = compileOwnedTitle(decode.decode(source), {
    title: options.title, release: options.release, generatedAt: options.generatedAt, sourceSha256: options.sourceSha256,
    ...(options.bodyProfile === undefined ? {} : { bodyProfile: options.bodyProfile }),
  });
  if (!result.ok) throw result.error;
  const records = compileRecords(result.value);
  reconcile(decode.decode(inventory), options, records);
  const output = resolve(options.output);
  if (!output.endsWith('.json')) throw new Error('Expected a fresh candidate JSON filename');
  const counts = { chapter: 0, chapterless: 0, range: 0, list: 0 };
  for (const row of records) counts[row.disposition]++;
  const evidence = {
    source: { sha256: options.sourceSha256, bytes: source.length },
    inventory: { sha256: options.inventorySha256, bytes: inventory.length },
    compilerDistributions: await compilerDistributions(),
    lockSha256: digest(await readFile(new URL('../../pnpm-lock.yaml', import.meta.url))),
    stagingRecipeSha256: digest(await readFile(new URL(import.meta.url))),
  };
  const payload = `${JSON.stringify({
    schema: 'usct.owned-title-candidate/v1', state: 'candidate-only', provenance: result.value.provenance,
    evidence, counts, records,
  })}\n`;
  const cleanup = await writeCompleteCandidate(output, payload);
  return { sha256: digest(payload), bytes: Buffer.byteLength(payload), counts, cleanup };
}
