import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

it.each(['-B', '-BO'])('checks regular native Notes observations with Python %s', (flags) => {
  const result = spawnSync('python3', [flags, '-m', 'unittest', 'discover', '-s',
    resolve('scripts/python'), '-p', 'test_regular_native_notes_observation.py'],
  { encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
  expect(result.error, result.stdout + result.stderr).toBeUndefined();
  expect(result.status, result.stdout + result.stderr).toBe(0);
  expect(result.stderr).toMatch(/Ran [1-9]\d* tests?\b/);
}, 15_000);
