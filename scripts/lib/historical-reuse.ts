import { createHash } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { ProvisionVersion } from '@civic-source/types';
import { historicalRecordDigest, readGenerationFile, readHistoricalGenerations } from './historical-qualification.js';
import type { HistoricalMaterialization } from './olrc-history-materialize.js';

const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const json = (value: unknown) => JSON.stringify(value);
const refuse = () => new Error('Historical recipe changed; verified equivalent replay required');
const root = [process.cwd(), resolve(process.cwd(), '../..')].find(dir => existsSync(join(dir, 'pnpm-lock.yaml')));
if (!root) throw refuse();
const read = (path: string) => readGenerationFile(join(root, path));

function files(dir: string, directory = root!): string[] {
  return readdirSync(join(directory, dir), { withFileTypes: true }).flatMap(entry => {
    const path = dir + '/' + entry.name;
    if (entry.isDirectory()) return files(path, directory);
    if (!entry.isFile()) throw refuse();
    return [path];
  }).sort();
}

function closure(paths: string[]): string {
  return sha(json(paths.sort().map(path => [path, sha(read(path))])));
}

function activeRows() {
  const registry = readHistoricalGenerations();
  return registry.generations.flatMap(generation => generation.versions.filter(version =>
    registry.active[version.sourceQualification!.releaseId] === generation.recipeSha256));
}

function comparable(version: ProvisionVersion) {
  // Only these two recipe-derived identity fields may differ in the decoded record.
  const { provisionVersionId: _id, sourceQualification, ...product } = version;
  const { recipeSha256: _recipe, ...source } = sourceQualification!;
  return { product, source };
}

export function assertEquivalentReplay(approved: ProvisionVersion[], replay: HistoricalMaterialization[], recipe: string) {
  if (approved.length !== 6 || replay.length !== approved.length) throw refuse();
  return approved.map(original => {
    const proof = original.sourceQualification!;
    const matches = replay.filter(row => row.version.sourceQualification?.releaseId === proof.releaseId &&
      row.version.sourceQualification.sectionIdentifier === proof.sectionIdentifier);
    if (matches.length !== 1) throw refuse();
    const { version, witness, recordSha256 } = matches[0]!;
    const candidate = version.sourceQualification!;
    if (candidate.recipeSha256 !== recipe || version.provisionVersionId !== 'pv-olrc-pilot-' + sha(json(candidate)) ||
      sha(witness) !== proof.witnessSha256 || recordSha256 !== historicalRecordDigest(version) ||
      json(comparable(version)) !== json(comparable(original))) throw refuse();
    return { version: original, recordSha256: historicalRecordDigest(original), witness };
  });
}

// Captured independently from the two approved generations on ddccc9e using the historical reader fixture.
const approvedReaderInventory = '59c3f2676ae352c73b666531b316dcaaf762b58831af415dfc5180484458d19d';

export function verifyEquivalentReader(directory: string) {
  const inventory = Object.fromEntries(files('history', directory).map(path => [
    path, sha(readGenerationFile(join(directory, path))),
  ]));
  if (sha(JSON.stringify(inventory, null, 2) + '\n') !== approvedReaderInventory) throw refuse();
}

function receipt(recipe: string, versions: ProvisionVersion[]) {
  const historicalInputs = [
    'data/olrc-history-pilot/generations.json', 'data/olrc-history-pilot/source-pins.json',
    'pnpm-workspace.yaml', 'scripts/rebuild-historical-pilot.ts',
    'scripts/lib/olrc-historical-sources.ts', 'scripts/lib/olrc-archive-member.ts',
    'scripts/python/olrc_archive_member.py', 'scripts/lib/olrc-source-cache.ts',
    'scripts/lib/historical-source-evidence.ts', 'scripts/lib/genuine-history-catalog.ts',
    'scripts/lib/historical-qualification.ts', 'scripts/lib/historical-reuse.ts',
    'scripts/lib/workbench-catalog.ts', 'scripts/lib/canonical-vertical-slice.ts',
    'apps/web/src/components/HistoricalReader.astro', ...files('apps/web/src/pages/history'),
  ];
  return {
    schemaVersion: 'usct.historical-equivalent-replay/v1', recipeSha256: recipe,
    readerFixtureSha256: approvedReaderInventory,
    lockfileSha256: sha(read('pnpm-lock.yaml')), historicalInputsSha256: closure(historicalInputs),
    publishedIndexesSha256: closure([...files('apps/web/public/search-shards'), ...files('apps/web/public/neighborhoods')]),
    records: versions.map(version => {
      const proof = version.sourceQualification!;
      return { releaseId: proof.releaseId, sectionIdentifier: proof.sectionIdentifier,
        approvedRecordSha256: historicalRecordDigest(version), witnessSha256: proof.witnessSha256,
        productAndSourceSha256: sha(json(comparable(version))) };
    }),
  };
}

export function compareHistoricalReplay(recipe: string, replay: HistoricalMaterialization[]) {
  const approved = activeRows();
  const products = assertEquivalentReplay(approved, replay, recipe);
  return { products, attestation: JSON.stringify(receipt(recipe, approved), null, 2) + '\n' };
}

export function verifyReviewedReplay(recipe: string): string {
  if (!/^[a-f0-9]{64}$/.test(recipe)) throw refuse();
  const expected = JSON.stringify(receipt(recipe, activeRows()), null, 2) + '\n';
  const path = 'data/olrc-history-pilot/replays/' + recipe + '.json';
  if (!existsSync(join(root, path)) || read(path) !== expected) throw refuse();
  return expected;
}
