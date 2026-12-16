import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Tracker no longer publishes diffs, but gitignored files left under public/diffs
 * must invalidate a clean Turbo cache entry so Astro can reject the stale assets.
 * This includes direct comparison payloads even when their manifest is absent.
 *
 * The plan is computed in a throwaway git workspace holding copies of the real
 * workspace config (turbo.json, manifests, lockfile), so the developer's own
 * apps/web/public/diffs is never touched.
 */

const ROOT = join(import.meta.dirname, '..', '..');
const TURBO = join(ROOT, 'node_modules', '.bin', 'turbo');

let workspace: string;

function hermeticEnv(): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('TURBO_')));
}

function webBuildHash(): string {
  const out = execFileSync(TURBO, ['run', 'build', '--filter=@civic-source/web', '--dry=json'], {
    cwd: workspace, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'],
    env: { ...hermeticEnv(), TURBO_TELEMETRY_DISABLED: '1', DO_NOT_TRACK: '1' },
  });
  const plan = JSON.parse(out) as { tasks: Array<{ taskId: string; hash: string }> };
  const task = plan.tasks.find((t) => t.taskId === '@civic-source/web#build');
  if (!task) throw new Error('turbo dry run did not plan @civic-source/web#build');
  return task.hash;
}

async function copyWorkspaceConfig(): Promise<void> {
  for (const file of ['package.json', 'pnpm-workspace.yaml', 'pnpm-lock.yaml', 'turbo.json', '.gitignore']) {
    await copyFile(join(ROOT, file), join(workspace, file));
  }
  const packageDirs = ['apps/web', ...(await readdir(join(ROOT, 'packages'))).map((p) => `packages/${p}`)];
  for (const dir of packageDirs) {
    await mkdir(join(workspace, dir), { recursive: true });
    await copyFile(join(ROOT, dir, 'package.json'), join(workspace, dir, 'package.json'));
  }
  const git = (...args: string[]): void => {
    execFileSync('git', args, { cwd: workspace, stdio: 'ignore' });
  };
  git('init', '-q');
  git('add', '-A');
  git('-c', 'user.name=cache-test', '-c', 'user.email=cache-test@example.invalid', '-c', 'commit.gpgsign=false',
    'commit', '-q', '-m', 'workspace config');
}

async function writeDiffs(manifest: string | null, index: string | null, pairFile = '{"lines":[]}'): Promise<void> {
  const diffs = join(workspace, 'apps', 'web', 'public', 'diffs');
  await rm(diffs, { recursive: true, force: true });
  await mkdir(join(diffs, 'pl-119-1_pl-119-2', 'title-18'), { recursive: true });
  if (manifest !== null) await writeFile(join(diffs, 'manifest.json'), manifest);
  if (index !== null) await writeFile(join(diffs, 'changed-sections.json'), index);
  await writeFile(join(diffs, 'pl-119-1_pl-119-2', 'title-18', 'section-1.json'), pairFile);
}

/** The regression only means something while the diffs are gitignored; otherwise $TURBO_DEFAULT$ hashes them. */
function assertDiffsIgnored(path: string): void {
  execFileSync('git', ['check-ignore', '-q', path], { cwd: workspace, stdio: 'ignore' });
}

describe('web build cache identity rejects cached legacy comparisons', () => {
  beforeAll(async () => {
    workspace = await mkdtemp(join(tmpdir(), 'usct-web-cache-'));
    await copyWorkspaceConfig();
  });

  afterAll(async () => {
    await rm(workspace, { recursive: true, force: true });
  });

  it('changes the web build hash for stale catalogs and direct payloads', async () => {
    const absent = webBuildHash();

    await writeDiffs('{"producerVersion":"v","pairs":[1]}', '{"a":["x"]}');
    assertDiffsIgnored('apps/web/public/diffs/manifest.json');
    const v1 = webBuildHash();
    expect(v1).not.toBe(absent);
    expect(webBuildHash()).toBe(v1);

    // A direct product must invalidate cache reuse independently of the catalogs.
    await writeDiffs('{"producerVersion":"v","pairs":[1]}', '{"a":["x"]}', '{"lines":[{"type":"add"}]}');
    expect(webBuildHash()).not.toBe(v1);

    await writeDiffs('{"producerVersion":"v","pairs":[2]}', '{"a":["x"]}');
    const manifestChanged = webBuildHash();
    expect(manifestChanged).not.toBe(v1);

    await writeDiffs('{"producerVersion":"v","pairs":[2]}', '{"a":["y"]}');
    expect(webBuildHash()).not.toBe(manifestChanged);

    await writeDiffs(null, null);
    assertDiffsIgnored('apps/web/public/diffs/pl-119-1_pl-119-2/title-18/section-1.json');
    expect(webBuildHash()).not.toBe(absent);
  }, 120_000);
});
