import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

test('candidate owner frames stay private until the exact member closes', () => {
  const cwd = fileURLToPath(new URL('../python/', import.meta.url));
  const result = spawnSync('python3', ['-E', '-B', '-m', 'unittest', 'test_current_owner_frame_fold'], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 12_000,
    maxBuffer: 32 * 1024,
  });
  if (result.error) throw result.error;
  expect(result.status, [result.stdout, result.stderr].join('\n')).toBe(0);
  expect(result.stdout).toBe('');
  expect(result.stderr).toMatch(/^Ran 2 tests in \d+\.\d+s$/m);
  expect(result.stderr).toMatch(/^OK$/m);
}, 15_000);
