import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, resolve, relative } from 'node:path';
import { expect, it } from 'vitest';
import { runGenerateDiffs } from '../generate-diffs.js';

function inventory(directory: string): Record<string, string> {
  const files = readdirSync(directory, { recursive: true, withFileTypes: true });
  return Object.fromEntries(files.filter(file => file.isFile()).map(file => {
    const path = join(file.parentPath, file.name);
    return [relative(directory, path), createHash('sha256').update(readFileSync(path)).digest('hex')];
  }));
}

it('removes stale release-pair assets when restoring a cached site into an existing dist', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'web-build-cache-'));
  const web = join(dir, 'apps/web');
  const assets = join(web, 'public/diffs');
  const output = join(web, 'dist/diffs');
  try {
    mkdirSync(assets, { recursive: true });
    mkdirSync(join(web, 'src/pages'), { recursive: true });
    writeFileSync(join(web, 'src/pages/index.astro'), '<html lang="en"><body>Cache fixture</body></html>');
    for (const path of ['turbo.json', 'package.json', 'pnpm-workspace.yaml', 'pnpm-lock.yaml', '.gitignore', 'apps/web/package.json']) {
      cpSync(resolve(path), join(dir, path));
    }
    mkdirSync(join(dir, 'packages/transformer'), { recursive: true });
    writeFileSync(join(dir, 'packages/transformer/package.json'), '{"name":"@civic-source/transformer","version":"0.0.1"}');
    symlinkSync(resolve('node_modules'), join(dir, 'node_modules'), 'dir');
    symlinkSync(resolve('apps/web/node_modules'), join(web, 'node_modules'), 'dir');
    execFileSync('git', ['init', '-q'], { cwd: dir });
    execFileSync('git', ['add', '.'], { cwd: dir });
    writeFileSync(join(dir, 'pnpm-workspace.yaml'), '\nverifyDepsBeforeRun: false\n', { flag: 'a' });
    const summaries = join(dir, '.turbo/runs');
    mkdirSync(summaries, { recursive: true });
    function build(): string {
      const previous = new Set(readdirSync(summaries));
      const run = spawnSync('pnpm', ['build', '--env-mode=loose', '--cache=local:rw', '--summarize'], {
        cwd: dir, encoding: 'utf8', timeout: 30_000,
        env: { ...process.env, TURBO_TELEMETRY_DISABLED: '1', ASTRO_TELEMETRY_DISABLED: '1' },
      });
      if (run.error) throw run.error;
      expect(run.status, run.stdout + run.stderr).toBe(0);
      const created = readdirSync(summaries).filter(name => name.endsWith('.json') && !previous.has(name));
      expect(created).toHaveLength(1);
      const summary: { tasks: { taskId: string; cache: { status: string } }[] } =
        JSON.parse(readFileSync(join(summaries, created[0]!), 'utf8'));
      const task = summary.tasks.find(task => task.taskId === '@civic-source/web#build');
      if (!task) throw new Error('Missing web build in Turbo run summary');
      return task.cache.status;
    }
    const repo = join(dir, 'synthetic-releases');
    const sectionDirectory = join(repo, 'statutes/title-18/chapter-47');
    mkdirSync(sectionDirectory, { recursive: true });
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repo });
    git('init', '-q');
    git('config', 'user.name', 'Diff Cache Test');
    git('config', 'user.email', 'fixture@example.invalid');
    git('config', 'commit.gpgsign', 'false');
    git('config', 'tag.gpgsign', 'false');
    function release(number: number): void {
      const tag = `pl-119-${number}`;
      writeFileSync(join(sectionDirectory, 'section-1001.md'), `---\ncurrent_through: ${tag}\n---\n# § 1001\nRevision ${number}\n`);
      git('add', '.');
      git('commit', '-qm', tag);
      git('tag', tag);
    }
    release(1);
    release(2);
    await runGenerateDiffs({ repo, output: assets });
    const first = inventory(assets);
    const saved = join(dir, 'two-release-input');
    cpSync(assets, saved, { recursive: true });
    build();
    expect(inventory(output)).toEqual(first);

    release(3);
    await runGenerateDiffs({ repo, output: assets });
    const expanded = inventory(assets);
    expect(Object.keys(expanded).length).toBeGreaterThan(Object.keys(first).length);
    build();
    expect(inventory(output)).toEqual(expanded);

    rmSync(assets, { recursive: true });
    cpSync(saved, assets, { recursive: true });
    expect(build()).toBe('HIT');
    expect(inventory(output)).toEqual(first);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 120_000);
