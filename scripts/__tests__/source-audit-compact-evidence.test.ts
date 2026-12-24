import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

it('checks invented compact evidence byte parity and independent Python verification', () => {
  // Use the same Node as Vitest and the normal CI Python. Run the explicit
  // node:test fixture in-process so Vitest does not discover it a second time.
  const result = spawnSync(process.execPath, ['--test', '--test-isolation=none',
    '--test-reporter=tap', resolve('scripts/__tests__/source-audit-compact-evidence.invented.mjs')],
  { encoding: 'utf8', timeout: 45_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL',
    env: { ...process.env, COMPACT_TEST_PYTHON: 'python3' } });
  expect(result.error, result.stdout + result.stderr).toBeUndefined();
  expect(result.signal, result.stdout + result.stderr).toBeNull();
  expect(result.status, result.stdout + result.stderr).toBe(0);
  expect(result.stdout).toMatch(/^# tests 7$/m);
  expect(result.stdout).toMatch(/^# pass 7$/m);
  expect(result.stdout).toMatch(/^# fail 0$/m);
  expect(result.stdout).toMatch(/^# cancelled 0$/m);
  expect(result.stdout).toMatch(/^# skipped 0$/m);
}, 50_000);
