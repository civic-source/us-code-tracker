import { execFileSync } from 'node:child_process';
import { expect, it } from 'vitest';

it('checks the production Python archive verifier against positive and negative TAR fixtures', () => {
  const result = execFileSync(
    'python3', ['-m', 'unittest', 'discover', '-s', 'scripts/__tests__', '-p', 'test_verify_reader_archive.py'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 10_000 },
  );
  expect(result).toBe('');
});
