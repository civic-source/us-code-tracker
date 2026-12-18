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

test('private native observation wire matches the independent Rule 2 digest', () => {
  const local = (path: string) => fileURLToPath(new URL(path, import.meta.url));
  const result = spawnSync('python3', ['-I', '-S', '-B',
    local('./appendix-native-observation-fixture.py'),
    local('../python/appendix_owner_inventory.py'),
    local('./fixtures/genuine-olrc/crim27-native-observation-digests.txt'),
    local('../../packages/transformer/src/__tests__/fixtures/court-rule-native-observation.json'),
  ], {
    cwd: local('../python/'),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 4096,
    timeout: 3000,
  });
  if (result.error) throw result.error;
  expect(result.status, result.stderr).toBe(0);
  expect(result.stderr).toBe('');
  expect(result.stdout).toBe('private native observation wire; existing Rule 2 digest and mutation diagnostics only\n');
}, 5000);
