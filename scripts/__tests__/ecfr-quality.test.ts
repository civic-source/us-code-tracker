import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../', import.meta.url));
const fixtures = fileURLToPath(new URL('../python/ecfr_quality_fixtures/', import.meta.url));

function replay(directory: string, ...args: string[]) {
  return spawnSync(
    process.execPath,
    ['--import', 'tsx', 'scripts/ecfr-quality.ts', directory, ...args],
    { cwd: root, encoding: 'utf8', timeout: 20000 },
  );
}

it('reports bounded local authority coverage for the retained eCFR snapshot', () => {
  const result = replay(fixtures);
  expect(result.status, result.stderr).toBe(2);
  const report = JSON.parse(result.stdout) as { format: string; state: string; coverage: object };
  expect(report).toMatchObject({
    format: 'quality-run/v1',
    state: 'inconclusive',
    coverage: { numerator: 1, denominator: 2 },
  });
});

it('preserves the original part authority and resolves only the target identity in its pinned USC edition', () => {
  const run = replay(fixtures);
  const result: unknown = JSON.parse(run.stdout);
  expect(result).toMatchObject({
    local_scope: {
      selected_titles: [28, 29],
      captured_excerpt_titles: [28],
      searched_titles: [28],
    },
    dispositions: { verified: 1, acquisition_gap: 1 },
    findings: [
      {
        disposition: 'verified',
        evidence: {
          authority: {
            agency: 'CHAPTER I—DEPARTMENT OF JUSTICE',
            scope: 'PART',
            part: '26',
            section: null,
            tag: 'AUTH',
            sourceLine: 21553,
          },
          citation: '18 U.S.C. 4002',
          extraction_state: 'candidate',
          editorial_review: 'unreviewed',
          target: {
            identifier: '/us/usc/t18/s4002',
            edition: 'PL 119-142',
            state: 'resolved',
            source_locator: {
              member: 'usc18.xml',
              start: 11284530,
              end: 11287436,
              sha256: '4ff1b0795ce0610009ecf1f575269156055e9b51619418d245a3110b8aecdd05',
            },
            excerpt_locator: '/us/usc/t18/main[2]/title[1]/part[1]/chapter[1]/section[1]',
          },
          unresolved: { citation: '18 U.S.C. 4001(b)', state: 'unresolved', syntax_count: 1 },
          body_control: { citation: '18 U.S.C. 3599', cfr_section: '26.22', authority_hits: 0 },
        },
      },
      {
        provision: 'title-29',
        disposition: 'acquisition_gap',
        source_sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
      },
    ],
  });
  expect(replay(fixtures).stdout).toBe(run.stdout);
});

it('does not resolve a target across USC editions', () => {
  expect(JSON.parse(replay(fixtures, '--target-edition', 'PL 119-141').stdout)).toMatchObject({
    findings: [
      {
        evidence: {
          target: {
            state: 'edition_mismatch',
            edition: 'PL 119-141',
            available_edition: 'PL 119-142',
          },
        },
      },
      { disposition: 'acquisition_gap' },
    ],
  });
});

it('separates a missing excerpt, a missing target, and a corrupt source', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'ecfr-quality-'));
  try {
    expect(JSON.parse(replay(scratch).stdout)).toMatchObject({
      coverage: { numerator: 0, denominator: 2 },
      local_scope: { searched_titles: [] },
      dispositions: { acquisition_gap: 2 },
    });
    const localXml = join(scratch, 'title28-slice.xml');
    copyFileSync(join(fixtures, 'title28-slice.xml'), localXml);
    expect(JSON.parse(replay(scratch).stdout)).toMatchObject({
      coverage: { numerator: 1, denominator: 2 },
      findings: [
        { evidence: { target: { state: 'acquisition_gap' } } },
        { disposition: 'acquisition_gap' },
      ],
    });
    writeFileSync(localXml, 'changed source');
    const corrupt = replay(scratch);
    expect(corrupt.status).toBe(3);
    expect(JSON.parse(corrupt.stdout)).toMatchObject({
      state: 'failed',
      findings: [],
      coverage: null,
    });
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});
