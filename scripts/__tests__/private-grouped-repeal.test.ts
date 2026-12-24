import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

test('checks the private grouped repeal source contract with Python assertions disabled', () => {
  const suite = fileURLToPath(new URL('./test_private_grouped_repeal.py', import.meta.url));
  const result = spawnSync('python3', ['-BO', suite, '-v'], {
    encoding: 'utf8',
    timeout: 20_000,
  });
  expect(result.error).toBeUndefined();
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toBe('');
  expect(result.stderr).toContain('Ran 3 tests');
  expect(result.stderr).toMatch(/test_late_valid_mutation_after_selected_shape_cannot_commit[^\n]+\.\.\. ok/);
}, 25_000);

for (const mode of ['-B', '-BO']) {
  test(`checks the invented grouped status notice candidate (${mode})`, () => {
    const suite = fileURLToPath(new URL('./test_private_grouped_status_notice.py', import.meta.url));
    const result = spawnSync('python3', [mode, suite, '-v'], { encoding: 'utf8', timeout: 20_000 });
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('Ran 4 tests');
  }, 25_000);
}
