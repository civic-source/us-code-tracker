import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

it('measures a complete GNU Pages TAR without establishing publication authority', () => {
  const result = spawnSync('python3', ['-B', '-m', 'unittest', 'discover', '-s',
    resolve('scripts/python'), '-p', 'test_reader_archive_meter.py'],
    { encoding: 'utf8', timeout: 20_000, maxBuffer: 64 * 1024 });
  expect(result.error).toBeUndefined();
  expect(result.status, result.stdout + result.stderr).toBe(0);
  expect(result.stderr).toMatch(/Ran 1 test in /);
}, 25_000);
