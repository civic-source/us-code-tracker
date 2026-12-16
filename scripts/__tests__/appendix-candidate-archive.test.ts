import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

test('private appendix archive readback rejects wrong owner and stale receipt', () => {
  const result = spawnSync('python3', ['-B', '-m', 'unittest', 'test_verify_appendix_candidate_archive'], {
    cwd: fileURLToPath(new URL('../python/', import.meta.url)),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 12_000,
  });
  if (result.error) throw result.error;
  expect(result.status, [result.stdout, result.stderr].join('\n')).toBe(0);
}, 15_000);
