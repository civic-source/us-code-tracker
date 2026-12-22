import { spawnSync } from 'node:child_process';
import { closeSync, constants, fstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';

it.skipIf(process.platform !== 'linux' && process.platform !== 'darwin')(
  'reports only bounded and verified Pages build diagnostics using the workflow summary',
  () => {
    // Execute the actual workflow's one inline Python block, not a parallel implementation.
    const workflow = readFileSync(new URL('../../.github/workflows/deploy-site.yml', import.meta.url), 'utf8');
    const stages = workflow.split('      - name: Summarize Pages build diagnostics\n');
    expect(stages).toHaveLength(2);
    const body = stages[1]?.split('\n  deploy:\n')[0] ?? '';
    expect(body).toContain('continue-on-error: true');
    const scriptParts = body.split("          python3 -I -B - 2>/dev/null <<'PY'\n");
    expect(scriptParts).toHaveLength(2);
    const endParts = scriptParts[1]?.split('\n          PY\n') ?? [];
    expect(endParts).toHaveLength(2);
    expect(endParts[1]?.trim()).toBe('');
    const scriptLines = endParts[0]?.split('\n') ?? [];
    expect(scriptLines.every(line => line === '' || line.startsWith('          '))).toBe(true);
    const script = scriptLines.map(line => line.slice(10)).join('\n');
    expect(Buffer.byteLength(script)).toBeLessThan(12 * 1024);

    const root = mkdtempSync(join(tmpdir(), 'pages-summary-test-'));
    try {
      const site = join(root, 'apps', 'web', 'public');
      const summary = join(root, 'summary.md');
      mkdirSync(site, { recursive: true });
      const tracker = 'a'.repeat(40);
      const data = 'b'.repeat(40);
      const olderTracker = 'c'.repeat(40);
      const publication = 'pub-pl-119-162not155-' + data.slice(0, 12);
      const validReceipt = {
        schemaVersion: 'usct.publication-receipt/v1',
        acceptedDataTag: 'pl-119-162not155',
        acceptedDataCommitSha: data,
        trackerSubmodulePinSha: data,
        trackerBuildCommitSha: olderTracker,
        publicationId: publication,
        validationPassed: true,
        requiredScopesComplete: true,
      };
      const run = (overrides: Record<string, string>, receipt: object) => {
        writeFileSync(join(site, 'publication-receipt.json'), JSON.stringify(receipt));
        writeFileSync(summary, '');
        const result = spawnSync('python3', ['-I', '-B', '-c', script], {
          cwd: root, encoding: 'utf8', timeout: 3000, maxBuffer: 8 * 1024,
          env: {
            PATH: process.env.PATH ?? '/usr/bin:/bin',
            GITHUB_RUN_ID: '4321', GITHUB_RUN_ATTEMPT: '2',
            GITHUB_SHA: tracker, PAGES_BUILD_STATUS: 'success', PAGES_DATA_REF: 'success', PAGES_DATA_SHA: data,
            PAGES_RECEIPT: 'success', PAGES_SITE: 'success', PAGES_PACKAGE_BUDGET: 'success',
            PAGES_RAW_TAR_BYTES: '80001000', PAGES_UPLOAD: 'success', ...overrides,
            GITHUB_STEP_SUMMARY: summary,
          },
        });
        if (result.error) throw result.error;
        expect(result.status).toBe(0);
        expect(result.stdout).toBe('');
        expect(result.stderr).toBe('');
        // Verify and read the same held file descriptor; never reopen a checked path.
        const fd = openSync(summary, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
        try {
          expect(fstatSync(fd).isFile()).toBe(true);
          const buffer = Buffer.alloc(8 * 1024);
          let used = 0;
          while (used < buffer.length) {
            const count = readSync(fd, buffer, used, buffer.length - used, null);
            if (count === 0) break;
            used += count;
          }
          expect(used).toBeLessThan(buffer.length);
          return buffer.subarray(0, used).toString('utf8');
        } finally {
          closeSync(fd);
        }
      };

      const success = run({}, validReceipt);
      expect(success).toContain('Workflow run: [4321](https://github.com/civic-source/us-code-tracker/actions/runs/4321); attempt: 2; rerun: yes');
      expect(success).toContain('Workflow tracker SHA: ' + tracker);
      expect(success).toContain('Checked-out data SHA: ' + data);
      expect(success).toContain('Workspace receipt ID (verification step succeeded): ' + publication);
      expect(success).not.toContain(olderTracker);
      expect(success).toContain('| Build site (Astro + Pagefind, combined) | success |');
      expect(success).toContain('Pre-upload raw TAR bytes: 80001000');
      expect(success).toContain('Upload transport size and peak memory: not measured');

      const held = run({
        PAGES_BUILD_STATUS: 'failure', PAGES_PACKAGE_BUDGET: 'failure', PAGES_UPLOAD: 'skipped',
        PAGES_RAW_TAR_BYTES: '1000000020',
      }, validReceipt);
      expect(held).toContain('Build job status: failure');
      expect(held).toContain('| Check raw TAR budget | failure |');
      expect(held).toContain('| Upload Pages artifact | skipped |');
      expect(held).toContain('Pre-upload raw TAR bytes: 1000000020');

      const privateMarker = 'do-not-emit-diagnostic-input';
      const unsafe = run({
        GITHUB_STEP_SUMMARY: join(root, 'unused-summary.md'),
        GITHUB_RUN_ID: '4321\n' + privateMarker, GITHUB_RUN_ATTEMPT: '1|' + privateMarker,
        GITHUB_SHA: privateMarker, PAGES_RAW_TAR_BYTES: '42 ' + privateMarker, PAGES_SITE: privateMarker,
      }, { ...validReceipt, publicationId: publication + '\n' + privateMarker, optionalText: privateMarker });
      expect(unsafe).toContain('Workflow run: unavailable; attempt: unavailable; rerun: unavailable');
      expect(unsafe).toContain('Workflow tracker SHA: unavailable');
      expect(unsafe).toContain('Workspace receipt ID (verification step succeeded): unavailable');
      expect(unsafe).toContain('Pre-upload raw TAR bytes: unavailable');
      expect(unsafe).toContain('| Build site (Astro + Pagefind, combined) | unavailable |');
      expect(unsafe).not.toContain(privateMarker);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
  12_000,
);
