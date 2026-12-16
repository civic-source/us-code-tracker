import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

test('manifest-only preflight checks exact candidate partitions without publishing', () => {
  const suite = fileURLToPath(new URL('./test_reader_partition_preflight.py', import.meta.url));
  const result = spawnSync('python3', ['-B', suite], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 12_000,
  });

  if (result.error) throw result.error;
  expect(result.status, [result.stdout, result.stderr].join('\n')).toBe(0);
}, 15_000);
