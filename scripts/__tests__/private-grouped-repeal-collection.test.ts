import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

test('checks actual private grouped collection entry with the tiny synthetic source profile', () => {
  const suite = fileURLToPath(new URL('./test_private_grouped_repeal_collection.py', import.meta.url));
  const run = spawnSync('python3', ['-BO', suite, '-v'], { encoding: 'utf8', timeout: 20_000 });
  expect(run.error).toBeUndefined();
  expect(run.status, run.stderr).toBe(0);
  expect(run.stdout).toBe('');
  expect(run.stderr).toContain('Ran 4 tests');
  expect(run.stderr).toMatch(/test_wrong_pin_and_valid_late_eof_no_commit[^\n]+\.\.\. ok/);
  expect(run.stderr).toMatch(/test_stage_actual_open_fault_does_not_poison_retry[^\n]+\.\.\. ok/);
}, 25_000);
