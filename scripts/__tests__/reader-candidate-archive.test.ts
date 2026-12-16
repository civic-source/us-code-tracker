import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

test('candidate-only archive CLI passes its acceptance and refusal cases', () => {
  const fixtureSuite = fileURLToPath(
    new URL('./test_verify_reader_candidate_archive.py', import.meta.url),
  );
  const result = spawnSync('python3', ['-B', fixtureSuite], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 12_000,
  });

  if (result.error) throw result.error;
  expect(result.status, [result.stdout, result.stderr].join('\n')).toBe(0);
}, 15_000);
