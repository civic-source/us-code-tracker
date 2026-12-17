import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

const source = (path: string) => fileURLToPath(new URL(path, import.meta.url));

test('private single-owner prepare binds the full nine-file synthetic stage', () => {
  const replay = spawnSync('python3', ['-I', '-S', '-BO',
    source('./prepare-private-single-owner-fixture.py'),
    source('../prepare-private-single-owner.py'),
    source('../private_single_owner_prepare.py'),
    source('../render-private-reader-capsule.py'),
    source('../private-single-owner-route.astro'),
  ], { encoding: 'utf8', timeout: 15000 });
  expect(replay.error).toBeUndefined();
  expect(replay.status, replay.stderr).toBe(0);
  expect(replay.stderr).toBe('');
  expect(replay.stdout.trim()).toBe(
    'synthetic CLI: python -I -S -BO, 9 actual byte-exact files, five negatives no stdout/allocation',
  );
});

test('independently pinned synthetic mixed Notes roles at the existing pure prepare gate', () => {
  const replay = spawnSync('python3', ['-I', '-S', '-BO',
    source('./prepare-private-mixed-owner-fixture.py'),
    source('../private_single_owner_prepare.py'),
  ], { encoding: 'utf8', timeout: 15000 });
  expect(replay.error).toBeUndefined();
  expect(replay.status, replay.stderr).toBe(0);
  expect(replay.stderr).toBe('');
  expect(replay.stdout.trim()).toBe('synthetic mixed profile: nine in-memory leaves, eight negatives, no stage');
});
