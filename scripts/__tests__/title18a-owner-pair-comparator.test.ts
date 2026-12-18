import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

test('candidate Title 18A owner comparison distinguishes native changes from residual changes', () => {
  const cwd = fileURLToPath(new URL('../python/', import.meta.url));
  const result = spawnSync('python3', ['-B', '-m', 'unittest', 'test_title18a_owner_pair_comparator'], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 12_000,
    maxBuffer: 32 * 1024,
  });
  if (result.error) throw result.error;
  expect(result.status, [result.stdout, result.stderr].join('\n')).toBe(0);
}, 15_000);
