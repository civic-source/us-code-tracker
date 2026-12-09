import { spawnSync } from 'node:child_process';
import { expect, it } from 'vitest';

it('replays the frozen triage cohort and checks advisory receipt isolation', () => {
  const result = spawnSync('python3', ['-B', '-m', 'unittest', 'discover',
    '-s', 'scripts/python', '-p', 'test_triage*.py'], {
    encoding: 'utf8', timeout: 45_000, maxBuffer: 2 * 1024 ** 2,
  });
  expect(result.status, result.stdout + result.stderr).toBe(0);
}, 50_000);
