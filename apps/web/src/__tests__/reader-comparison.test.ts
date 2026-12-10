import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { runGenerateDiffs } from '../../../../scripts/generate-diffs';
import { inspectComparison } from '../lib/reader-comparison';

it('inspects real sealed products and withholds missing, ambiguous and unverified evidence', async () => {
  const repo = await mkdtemp(join(tmpdir(), 'reader-comparison-'));
  const output = join(repo, 'diffs');
  const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
  const first = 'statutes/title-12/chapter-1/section-1.md';
  const second = 'statutes/title-12/chapter-2/section-1.md';
  const unique = 'statutes/title-12/chapter-1/section-2.md';
  const unchanged = 'statutes/title-12/chapter-1/section-3.md';
  try {
    git('init', '-q');
    for (const path of [first, second, unique, unchanged]) {
      await mkdir(dirname(join(repo, path)), { recursive: true });
      await writeFile(join(repo, path), 'Original text.\n');
    }
    git('add', 'statutes');
    const commit = () => git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.org', 'commit', '-qm', 'fixture');
    commit();
    git('tag', 'pl-1-1');
    for (const path of [first, unique]) await writeFile(join(repo, path), 'Updated text.\n');
    git('add', 'statutes');
    commit();
    git('tag', 'pl-1-2');
    git('tag', 'pl-1-3');
    const head = git('rev-parse', 'HEAD');
    const { manifest } = await runGenerateDiffs({ repo, output });
    vi.stubGlobal('fetch', async (path: string) => new Response(await readFile(path)));
    const inspect = (path: string, from = 'pl-1-1', to = 'pl-1-2', page = head) =>
      inspectComparison(manifest, from, to, path, page, output + '/');

    expect((await inspect(unique)).state).toBe('changed');
    expect((await inspect(first)).state).toBe('withheld');
    expect((await inspect(second)).state).toBe('withheld');
    expect((await inspect(first, 'pl-1-1', 'pl-1-2', 'a'.repeat(40))).state).toBe('withheld');
    expect((await inspect(unique, 'pl-1-1', 'pl-1-2', 'a'.repeat(40))).state).toBe('unavailable');
    expect((await inspect(unchanged)).state).toBe('unavailable');
    expect(git('rev-parse', 'pl-1-2:' + unique)).toBe(git('rev-parse', 'pl-1-3:' + unique));
    expect((await inspect(unique, 'pl-1-2', 'pl-1-3')).state).toBe('identical');
    expect((await inspect(unique, 'pl-1-1', 'pl-1-3')).state).toBe('unavailable');
    await writeFile(join(output, 'pl-1-1_pl-1-2/title-12/section-2.json'), '{}');
    expect((await inspect(unique)).state).toBe('unavailable');
    await writeFile(join(output, 'pl-1-2_pl-1-3/inventory.json'), '{}');
    expect((await inspect(unique, 'pl-1-2', 'pl-1-3')).state).toBe('unavailable');
  } finally {
    vi.unstubAllGlobals();
    await rm(repo, { recursive: true, force: true });
  }
});
