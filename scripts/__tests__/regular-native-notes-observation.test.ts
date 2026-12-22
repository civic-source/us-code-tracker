import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

const cases = ['test_regular_native_notes_observation.py', 'test_regular_chapter_frame_pin_oracle.py',
  'test_regular_ordinary_notes_oracle.py']
  .flatMap((file) => ['-B', '-BO'].map((flags) => ({ file, flags })));

it.each(cases)('checks $file with Python $flags', ({ file, flags }) => {
  const result = spawnSync('python3', [flags, '-m', 'unittest', 'discover', '-s',
    resolve('scripts/python'), '-p', file],
  { encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' });
  expect(result.error, result.stdout + result.stderr).toBeUndefined();
  expect(result.status, result.stdout + result.stderr).toBe(0);
  expect(result.stderr).toMatch(/Ran [1-9]\d* tests?\b/);
}, 15_000);
