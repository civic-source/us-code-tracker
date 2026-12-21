import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

it.skipIf(process.platform !== 'linux')('keeps private worker process diagnostics finite and opt-in', () => {
  const test = fileURLToPath(new URL('./private_worker_observation_test.py', import.meta.url));
  const child = spawnSync('python3', ['-I', '-S', '-B', test], { encoding: 'utf8', timeout: 20_000, maxBuffer: 16_384, killSignal: 'SIGKILL' });
  expect(child.error).toBeUndefined();
  expect(child.status, child.stderr).toBe(0);
  expect(child.stdout).toBe('');
}, 25_000);
