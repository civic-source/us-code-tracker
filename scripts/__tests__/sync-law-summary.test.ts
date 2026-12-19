import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, it } from 'vitest';

const workflow = readFileSync(new URL('../../.github/workflows/sync-law.yml', import.meta.url), 'utf8');
const step = workflow.split('      - name: Write job summary\n');
if (step.length !== 2) throw new Error('Expected one sync summary step');
const block = step[1]!.split('        run: |\n');
if (block.length !== 2) throw new Error('Expected one sync summary shell block');
const shell = block[1]!.replace(/^ {10}/gm, '');
if (shell.includes('$' + '{{')) throw new Error('Do not interpolate workflow expressions in the summary shell');

const tracker = 'a'.repeat(40);
const data = 'b'.repeat(40);
const base = { GITHUB_RUN_ID: '2345', GITHUB_RUN_ATTEMPT: '3',
  GITHUB_SHA: tracker };
const good = { SYNC_OUTCOME: 'success', EFFECTIVE_DRY_RUN: 'false', HAS_CHANGES: 'true',
  DATA_PR_OUTCOME: 'success', TRACKER_PR_OUTCOME: 'success', LATEST_RELEASE: 'PL 119-162not155',
  LATEST_SLUG: 'pl-119-162not155', DATA_SHA: data, SECTIONS_CHANGED: '0',
  DATA_PR_URL: 'https://github.com/civic-source/us-code/pull/16',
  PENDING_RELEASES: 'PL 119-102not101,PL 119-162not155',
  CREATED_TAGS: 'pl-119-102not101,pl-119-162not155-rev2' };

function summary(overrides: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'usct-sync-summary-'));
  try {
    const path = join(dir, 'summary.md');
    const result = spawnSync('bash', ['--noprofile', '--norc', '-e', '-o', 'pipefail', '-c', shell], {
      env: { PATH: '/usr/bin:/bin', ...base, ...overrides, GITHUB_STEP_SUMMARY: path },
      encoding: 'utf8', timeout: 3000, maxBuffer: 8192,
    });
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout).toBe('');
    return readFileSync(path, 'utf8');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

it('reports success, held, failed and not-run without treating missing observations as zero', () => {
  const passed = summary(good);
  expect(passed).toContain('| Detect/import | succeeded |');
  expect(passed).toContain('| Workflow run attempt | 3 |');
  expect(passed).toContain('| Tracker checkout SHA | ' + tracker + ' |');
  expect(passed).toContain('| Latest release ID | 119-162not155 |');
  expect(passed).toContain('| Data SHA (not a deployment receipt) | ' + data + ' |');
  expect(passed).toContain('| Sections changed | 0 |');
  expect(passed).toContain('| Sections annotated | not reported |');
  expect(passed).toContain('| Data repo PR | ' + good.DATA_PR_URL + ' |');
  expect(passed).toContain('| Pending releases | ' + good.PENDING_RELEASES + ' |');
  expect(passed).toContain('| Created tags | ' + good.CREATED_TAGS + ' |');

  const dry = summary({ ...good, EFFECTIVE_DRY_RUN: 'true', DATA_PR_OUTCOME: 'skipped',
    TRACKER_PR_OUTCOME: 'skipped' });
  expect(dry).toContain('| Data PR step | held |');
  expect(dry).toContain('| Tracker promotion PR step | held |');
  expect(dry).toContain('| Sections changed | not reported |');

  const failed = summary({ ...good, SYNC_OUTCOME: 'failure', DATA_PR_OUTCOME: 'skipped',
    TRACKER_PR_OUTCOME: 'skipped' });
  expect(failed).toContain('| Detect/import | failed |');
  expect(failed).toContain('| Changes detected | not reported |');
  expect(failed).toContain('| Data PR step | not-run |');
  expect(summary()).toContain('| Detect/import | not-run |');
  const cancelled = summary({ ...good, SYNC_OUTCOME: 'cancelled', DATA_PR_OUTCOME: 'skipped',
    TRACKER_PR_OUTCOME: 'skipped' });
  expect(cancelled).toContain('| Detect/import | cancelled |');
  expect(cancelled).toContain('| Data PR step | not-run |');
  expect(cancelled).toContain('| Tracker promotion PR step | not-run |');
  expect(cancelled).toContain('| Sections changed | not reported |');
});

it('omits invalid release, hashes, counts and links without rendering injected Markdown', () => {
  const text = summary({ ...good, GITHUB_SHA: 'bad|column', DATA_SHA: 'bad|hash',
    LATEST_RELEASE: 'PL 119-162', PENDING_RELEASES: 'bad\n# INJECTED', SECTIONS_CHANGED: 'bad|count',
    DATA_PR_URL: 'https://github.com/civic-source/us-code/pull/16?unexpected' });
  expect(text).toContain('| Detect/import | held |');
  expect(text).toContain('| Latest release ID | not reported |');
  expect(text).not.toMatch(/INJECTED|bad\||unexpected/);
  const stillSucceeded = summary({ ...good, GITHUB_SHA: 'bad|column', PENDING_RELEASES: 'bad\n# INJECTED',
    SECTIONS_CHANGED: 'bad|count', DATA_PR_URL: 'https://github.com/civic-source/us-code/pull/16?unexpected' });
  expect(stillSucceeded).toContain('| Detect/import | succeeded |');
  expect(stillSucceeded).toContain('| Pending releases | not reported |');
  expect(stillSucceeded).toContain('| Sections changed | not reported |');
  expect(stillSucceeded).toContain('| Data repo PR | not reported |');
  expect(stillSucceeded).not.toMatch(/INJECTED|bad\||unexpected/);
});
