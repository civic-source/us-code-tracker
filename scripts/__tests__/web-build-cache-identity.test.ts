import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * The derived diffs under apps/web/public/diffs are gitignored, so Turbo leaves
 * them out of the web build hash unless they are named as inputs. Without that,
 * a root `pnpm build` cache hit can restore a dist built against other diffs.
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

async function writeDiffs(manifest: string, index: string, pairFile = '{"lines":[]}'): Promise<void> {
  const diffs = join(workspace, 'apps', 'web', 'public', 'diffs');
  await rm(diffs, { recursive: true, force: true });
  await mkdir(join(diffs, 'pl-119-1_pl-119-2', 'title-18'), { recursive: true });
  await writeFile(join(diffs, 'manifest.json'), manifest);
  await writeFile(join(diffs, 'changed-sections.json'), index);
  await writeFile(join(diffs, 'pl-119-1_pl-119-2', 'title-18', 'section-1.json'), pairFile);
}

/** The regression only means something while the diffs are gitignored; otherwise $TURBO_DEFAULT$ hashes them. */
function assertDiffsIgnored(): void {
  execFileSync('git', ['check-ignore', '-q', 'apps/web/public/diffs/manifest.json'], { cwd: workspace, stdio: 'ignore' });
}

describe('web build cache identity covers derived diffs', () => {
  beforeAll(async () => {
    workspace = await mkdtemp(join(tmpdir(), 'usct-web-cache-'));
    await copyWorkspaceConfig();
  });

  afterAll(async () => {
    await rm(workspace, { recursive: true, force: true });
  });

  it('changes the web build hash when the diff manifest or index changes, and only then', async () => {
    const absent = webBuildHash();

    await writeDiffs('{"producerVersion":"v","pairs":[1]}', '{"a":["x"]}');
    assertDiffsIgnored();
    const v1 = webBuildHash();
    expect(v1).not.toBe(absent);
    expect(webBuildHash()).toBe(v1);

    // Pair files are bound through the manifest's per-pair inventory hash, not hashed directly.
    await writeDiffs('{"producerVersion":"v","pairs":[1]}', '{"a":["x"]}', '{"lines":[{"type":"add"}]}');
    expect(webBuildHash()).toBe(v1);

    await writeDiffs('{"producerVersion":"v","pairs":[2]}', '{"a":["x"]}');
    const manifestChanged = webBuildHash();
    expect(manifestChanged).not.toBe(v1);

    await writeDiffs('{"producerVersion":"v","pairs":[2]}', '{"a":["y"]}');
    expect(webBuildHash()).not.toBe(manifestChanged);
  }, 120_000);
});
