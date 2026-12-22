import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

it('checks workspace disk telemetry with invented site build commands', () => {
  const result = spawnSync('sh', [resolve('apps/web/scripts/test-build-site-disk.sh')], {
    encoding: 'utf8',
    timeout: 10_000,
    maxBuffer: 64 * 1024,
    killSignal: 'SIGKILL',
  });
  expect(result.error, result.stdout + result.stderr).toBeUndefined();
  expect(result.status, result.stdout + result.stderr).toBe(0);
  expect(result.stdout).toBe('Passed 7 invented workspace-disk scenarios\n');
}, 15_000);
