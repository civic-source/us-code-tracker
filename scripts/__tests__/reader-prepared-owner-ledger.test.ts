import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

test('opt-in prepared owner ledger checks scoped shards at the real CLI', () => {
  const suite = fileURLToPath(new URL('./test_reader_prepared_owner_ledger.py', import.meta.url));
  const result = spawnSync('python3', ['-B', suite], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 10_000,
  });
  if (result.error) throw result.error;
  expect(result.status, [result.stdout, result.stderr].join('\n')).toBe(0);
}, 12_000);
