import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

test('appendix owner inventory accepts the pinned source shape and rejects owner drift', () => {
  const folder = fileURLToPath(new URL('../python/', import.meta.url));
  const result = spawnSync('python3', ['-B', '-m', 'unittest', 'discover', '-s', folder, '-p',
    'test_appendix_owner_inventory.py'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 12_000,
  });
  if (result.error) throw result.error;
  expect(result.status, [result.stdout, result.stderr].join('\n')).toBe(0);
}, 15_000);
