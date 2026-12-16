import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

test('appendix source inventory and candidate registry and reconciliation reject owner drift', () => {
  const cwd = fileURLToPath(new URL('../python/', import.meta.url));
  const result = spawnSync('python3', [
    '-B', '-m', 'unittest', 'test_appendix_owner_inventory', 'test_appendix_owner_reconciliation',
    'test_appendix_candidate_registry',
  ], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 12_000,
  });
  if (result.error) throw result.error;
  expect(result.status, [result.stdout, result.stderr].join('\n')).toBe(0);
}, 15_000);
