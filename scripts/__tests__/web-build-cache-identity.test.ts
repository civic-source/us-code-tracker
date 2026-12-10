import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * The derived diffs under apps/web/public/diffs are gitignored, so Turbo leaves
 * them out of the web build hash unless they are named as inputs. Without that,
 * a cache hit can restore a dist built against different (or no) diffs.
 */

const ROOT = join(import.meta.dirname, '..', '..');
const DIFFS = join(ROOT, 'apps', 'web', 'public', 'diffs');
const ASIDE = `${DIFFS}.web-cache-identity-test-aside`;

function webBuildHash(): string {
  const out = execFileSync(
    'pnpm',
    ['exec', 'turbo', 'run', 'build', '--filter=@civic-source/web', '--dry=json'],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }
  );
  const plan = JSON.parse(out) as { tasks: Array<{ taskId: string; hash: string }> };
  const task = plan.tasks.find((t) => t.taskId === '@civic-source/web#build');
  if (!task) throw new Error('turbo dry run did not plan @civic-source/web#build');
  return task.hash;
}

async function writeDiffs(manifest: string, index: string, pairFile?: string): Promise<void> {
  await rm(DIFFS, { recursive: true, force: true });
  await mkdir(join(DIFFS, 'pl-119-1_pl-119-2', 'title-18'), { recursive: true });
  await writeFile(join(DIFFS, 'manifest.json'), manifest);
  await writeFile(join(DIFFS, 'changed-sections.json'), index);
  await writeFile(join(DIFFS, 'pl-119-1_pl-119-2', 'title-18', 'section-1.json'), pairFile ?? '{"lines":[]}');
}

describe('web build cache identity covers derived diffs', () => {
  let movedAside = false;

  beforeAll(async () => {
    // Preserve a developer's real generated diffs; rename is instant and restored below.
    try {
      await stat(DIFFS);
      await rename(DIFFS, ASIDE);
      movedAside = true;
    } catch {
      movedAside = false;
    }
  });

  afterAll(async () => {
    await rm(DIFFS, { recursive: true, force: true });
    if (movedAside) await rename(ASIDE, DIFFS);
  });

  it('changes the web build hash when the diff manifest or index changes, and only then', async () => {
    await rm(DIFFS, { recursive: true, force: true });
    const absent = webBuildHash();

    await writeDiffs('{"producerVersion":"v","pairs":[1]}', '{"a":["x"]}');
    const v1 = webBuildHash();
    expect(v1).not.toBe(absent);
    expect(webBuildHash()).toBe(v1);

    await writeDiffs('{"producerVersion":"v","pairs":[2]}', '{"a":["x"]}');
    const manifestChanged = webBuildHash();
    expect(manifestChanged).not.toBe(v1);

    await writeDiffs('{"producerVersion":"v","pairs":[2]}', '{"a":["y"]}');
    expect(webBuildHash()).not.toBe(manifestChanged);
  }, 120_000);
});
