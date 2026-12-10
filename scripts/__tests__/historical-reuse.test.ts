import { describe, expect, it, vi } from 'vitest';
import { readActiveHistoricalVersions } from '../lib/genuine-history-catalog.js';
import { historicalMembership } from '../lib/historical-qualification.js';

import { readFileSync } from 'node:fs';
import * as qualification from '../lib/historical-qualification.js';
import { assertEquivalentReplay, verifyReviewedReplay } from '../lib/historical-reuse.js';
import { historicalRecipeDigest } from '../lib/olrc-history-materialize.js';

describe('requalified historical reader', () => {
  it('retains the six approved members and exact publisher aliases after recipe-only replay', async () => {
    const active = await readActiveHistoricalVersions();
    expect(active).toHaveLength(6);
    const collections = new Set(active.map(version => historicalMembership(version).sourceReleaseId));
    expect([...collections].sort()).toEqual([
      'olrc-pilot-5264964aa90d521b91e8c9f4fbe6a5e252eae8e2b7a65f091bb408bf2706c0ad',
      'olrc-pilot-6048623a16c93f24943da7a2e8248d47573282e880787064b4a892c35208456b',
    ]);
  });
});

it('refuses a stale recipe and a changed reviewed receipt', async () => {
  const recipe = await historicalRecipeDigest();
  expect(() => verifyReviewedReplay('a'.repeat(64))).toThrow();
  const read = qualification.readGenerationFile;
  const spy = vi.spyOn(qualification, 'readGenerationFile').mockImplementation(path =>
    path.endsWith('/' + recipe + '.json') ? read(path).replace('productAndSourceSha256', 'different') : read(path));
  try { expect(() => verifyReviewedReplay(recipe)).toThrow(); } finally { spy.mockRestore(); }
});

it('refuses a replay with a changed locator, member, rendered fragment or witness', async () => {
  const approved = await readActiveHistoricalVersions();
  const recipe = approved[0]!.sourceQualification!.recipeSha256;
  const rows = approved.map(version => {
    const proof = version.sourceQualification!;
    return { version: structuredClone(version), recordSha256: qualification.historicalRecordDigest(version),
      witness: readFileSync(`data/olrc-history-pilot/generations/${recipe}/witnesses/${proof.releaseId}-${version.uscSection}-witness.json`, 'utf8') };
  });
  assertEquivalentReplay(approved, rows, recipe);
  for (const mutate of [
    (row: typeof rows[number]) => { row.version.uscChapter = '999'; },
    (row: typeof rows[number]) => { row.version.sourceQualification!.memberSha256 = '0'.repeat(64); },
    (row: typeof rows[number]) => { row.version.renderedHtml += ' changed'; },
    (row: typeof rows[number]) => { row.witness += ' '; },
  ]) {
    const changed = structuredClone(rows);
    mutate(changed[0]!);
    changed[0]!.recordSha256 = qualification.historicalRecordDigest(changed[0]!.version);
    expect(() => assertEquivalentReplay(approved, changed, recipe)).toThrow();
  }
});

it('refuses a modified historical search or neighborhood index', async () => {
  const recipe = await historicalRecipeDigest();
  const read = qualification.readGenerationFile;
  for (const directory of ['search-shards', 'neighborhoods']) {
    const spy = vi.spyOn(qualification, 'readGenerationFile').mockImplementation(path =>
      path.endsWith('/' + directory + '/manifest.json') ? read(path) + ' ' : read(path));
    try { expect(() => verifyReviewedReplay(recipe)).toThrow(); } finally { spy.mockRestore(); }
  }
});
