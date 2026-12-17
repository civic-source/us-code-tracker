import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

it('checks the private chapter scope and exact reciprocal graph without building', () => {
  const test = fileURLToPath(new URL('../python/test_chapter_private_reader.py', import.meta.url));
  const result = spawnSync('python3', ['-BO', test], { encoding: 'utf8', timeout: 8_000 });
  if (result.error) throw result.error;
  expect(result.status, result.stderr).toBe(0);
});
