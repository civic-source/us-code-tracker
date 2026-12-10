import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

import { runGenerateDiffs } from '../generate-diffs.js';

const SECTION = 'statutes/title-18/chapter-47/section-1001.md';
const PAIR_FILE = 'title-18/section-1001.json';

function git(repo: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

async function commitRelease(repo: string, tag: string, files: Record<string, string>): Promise<string> {
  for (const [path, body] of Object.entries(files)) {
    await mkdir(join(repo, path, '..'), { recursive: true });
    await writeFile(join(repo, path), body);
  }
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '--allow-empty', '-m', tag);
  git(repo, 'tag', tag);
  return git(repo, 'rev-parse', 'HEAD');
}

function section(body: string, currentThrough = 'pl-119-1'): string {
  return `---\ncurrent_through: ${currentThrough}\n---\n# § 1001\n${body}\n`;
}

/** Delete the loose object for `rev` so any Git command that reads it fails. */
async function corruptObject(repo: string, rev: string): Promise<void> {
  const oid = git(repo, 'rev-parse', rev);
  await rm(join(repo, '.git', 'objects', oid.slice(0, 2), oid.slice(2)));
}

async function snapshotTree(root: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  async function walk(dir: string): Promise<void> {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else out.set(relative(root, full), await readFile(full, 'utf8'));
    }
  }
  await walk(root);
  return out;
}

function withoutObservation(tree: Map<string, string>): Map<string, string> {
  const copy = new Map(tree);
  const manifest = copy.get('manifest.json');
  if (manifest !== undefined) {
    const parsed = JSON.parse(manifest) as Record<string, unknown>;
    delete parsed['generatedAt'];
    copy.set('manifest.json', JSON.stringify(parsed));
  }
  return copy;
}

async function readManifest(out: string): Promise<{
  producerVersion: string;
  pairs: Array<Record<string, unknown> & { from: string; to: string; changedSections: number }>;
}> {
  return JSON.parse(await readFile(join(out, 'manifest.json'), 'utf8'));
}

let repo: string;
let out: string;

beforeEach(async () => {
  repo = await mkdtemp(join(tmpdir(), 'usct-385-data-'));
  out = await mkdtemp(join(tmpdir(), 'usct-385-out-'));
  git(repo, 'init', '-q');
  git(repo, 'config', 'user.name', 'Diff Generator Test');
  git(repo, 'config', 'user.email', 'diffs@example.invalid');
  git(repo, 'config', 'commit.gpgsign', 'false');
  git(repo, 'config', 'tag.gpgsign', 'false');
});

afterEach(async () => {
  await rm(repo, { recursive: true, force: true });
  await rm(out, { recursive: true, force: true });
});

describe('generate-diffs fails closed on Git failure', () => {
  it('rejects a failing git diff instead of recording a successful empty pair, and keeps the last good manifest', async () => {
    await commitRelease(repo, 'pl-119-1', { [SECTION]: section('V1') });
    await commitRelease(repo, 'pl-119-2', { [SECTION]: section('V2') });
    await runGenerateDiffs({ repo, output: out });
    const goodManifest = await readFile(join(out, 'manifest.json'), 'utf8');
    const goodIndex = await readFile(join(out, 'changed-sections.json'), 'utf8');

    await commitRelease(repo, 'pl-119-3', { [SECTION]: section('V3') });
    await corruptObject(repo, `pl-119-3:${SECTION}`);

    await expect(runGenerateDiffs({ repo, output: out })).rejects.toThrow(/git diff .*pl-119-2\.\.pl-119-3/);
    expect(await readFile(join(out, 'manifest.json'), 'utf8')).toBe(goodManifest);
    expect(await readFile(join(out, 'changed-sections.json'), 'utf8')).toBe(goodIndex);
    await expect(stat(join(out, 'pl-119-2_pl-119-3'))).rejects.toThrow();
  });

  it('exits non-zero from the CLI entry point and leaves no manifest when the first run cannot diff', async () => {
    await commitRelease(repo, 'pl-119-1', { [SECTION]: section('V1') });
    await commitRelease(repo, 'pl-119-2', { [SECTION]: section('V2') });
    await corruptObject(repo, `pl-119-2:${SECTION}`);

    const cli = spawnSync('npx', ['tsx', 'scripts/generate-diffs.ts', '--repo', repo, '--output', out], {
      cwd: join(import.meta.dirname, '..', '..'),
      encoding: 'utf8',
    });
    expect(cli.status).not.toBe(0);
    expect(cli.stderr).toMatch(/git diff .*pl-119-1\.\.pl-119-2/);
    await expect(stat(join(out, 'manifest.json'))).rejects.toThrow();
  }, 30_000);

  it('fails closed when one section diff exceeds the per-section byte bound', async () => {
    await commitRelease(repo, 'pl-119-1', { [SECTION]: section('V1') });
    await commitRelease(repo, 'pl-119-2', { [SECTION]: section('V2\n'.repeat(4000)) });

    await expect(
      runGenerateDiffs({ repo, output: out, maxSectionDiffBytes: 1024 })
    ).rejects.toThrow(/exceeds 1024 bytes/);
    await expect(stat(join(out, 'manifest.json'))).rejects.toThrow();
  });

  it('rejects a malformed .import-state.json rather than silently dropping incomplete-release disclosure', async () => {
    await commitRelease(repo, 'pl-119-1', { [SECTION]: section('V1'), '.import-state.json': '{not json' });
    await commitRelease(repo, 'pl-119-2', { [SECTION]: section('V2') });

    await expect(runGenerateDiffs({ repo, output: out })).rejects.toThrow(/\.import-state\.json/);
  });
});

describe('generate-diffs binds reused pairs to verified inputs', () => {
  it('records a genuine zero-change pair bound to both commits and reuses it on a warm run', async () => {
    const c1 = await commitRelease(repo, 'pl-119-1', { [SECTION]: section('Same', 'pl-119-1') });
    const c2 = await commitRelease(repo, 'pl-119-2', { [SECTION]: section('Same', 'pl-119-2') });

    const first = await runGenerateDiffs({ repo, output: out });
    const pair = (await readManifest(out)).pairs[0];
    expect(pair).toMatchObject({ from: 'pl-119-1', to: 'pl-119-2', changedSections: 0, fromCommit: c1, toCommit: c2 });
    expect(pair?.['inventorySha256']).toMatch(/^[0-9a-f]{64}$/);
    expect(first.computed).toEqual(['pl-119-1_pl-119-2']);

    const warm = await runGenerateDiffs({ repo, output: out });
    expect(warm.reused).toEqual(['pl-119-1_pl-119-2']);
    expect(warm.computed).toEqual([]);
  });

  it('recomputes a pair whose section JSON was corrupted without changing the file count', async () => {
    await commitRelease(repo, 'pl-119-1', { [SECTION]: section('V1') });
    await commitRelease(repo, 'pl-119-2', { [SECTION]: section('V2') });
    await runGenerateDiffs({ repo, output: out });
    const target = join(out, 'pl-119-1_pl-119-2', PAIR_FILE);
    const good = await readFile(target, 'utf8');

    await writeFile(target, JSON.stringify({ from: 'pl-119-1', to: 'pl-119-2', lines: [] }));
    const warm = await runGenerateDiffs({ repo, output: out });

    expect(warm.computed).toEqual(['pl-119-1_pl-119-2']);
    expect(await readFile(target, 'utf8')).toBe(good);
  });

  it('recomputes a pair when an extra unlisted file appears in its directory', async () => {
    await commitRelease(repo, 'pl-119-1', { [SECTION]: section('V1') });
    await commitRelease(repo, 'pl-119-2', { [SECTION]: section('V2') });
    await runGenerateDiffs({ repo, output: out });
    await writeFile(join(out, 'pl-119-1_pl-119-2', 'title-18', 'section-9999.json'), '{}');

    const warm = await runGenerateDiffs({ repo, output: out });
    expect(warm.computed).toEqual(['pl-119-1_pl-119-2']);
    await expect(stat(join(out, 'pl-119-1_pl-119-2', 'title-18', 'section-9999.json'))).rejects.toThrow();
  });

  it('recomputes a pair when a release tag is moved to a different commit', async () => {
    await commitRelease(repo, 'pl-119-1', { [SECTION]: section('V1') });
    await commitRelease(repo, 'pl-119-2', { [SECTION]: section('V2') });
    await runGenerateDiffs({ repo, output: out });

    git(repo, 'tag', '-d', 'pl-119-2');
    const moved = await commitRelease(repo, 'pl-119-2', { [SECTION]: section('V2-corrected') });
    const warm = await runGenerateDiffs({ repo, output: out });

    expect(warm.computed).toEqual(['pl-119-1_pl-119-2']);
    expect((await readManifest(out)).pairs[0]?.['toCommit']).toBe(moved);
    expect(await readFile(join(out, 'pl-119-1_pl-119-2', PAIR_FILE), 'utf8')).toContain('V2-corrected');
  });

  it('recomputes every pair when the manifest producer version differs', async () => {
    await commitRelease(repo, 'pl-119-1', { [SECTION]: section('V1') });
    await commitRelease(repo, 'pl-119-2', { [SECTION]: section('V2') });
    await runGenerateDiffs({ repo, output: out });
    const manifestPath = join(out, 'manifest.json');
    const stale = JSON.parse(await readFile(manifestPath, 'utf8')) as Record<string, unknown>;
    stale['producerVersion'] = 'usct.diff-generator/v2';
    await writeFile(manifestPath, JSON.stringify(stale));

    const warm = await runGenerateDiffs({ repo, output: out });
    expect(warm.computed).toEqual(['pl-119-1_pl-119-2']);
    expect(warm.reused).toEqual([]);
  });

  it('drops a cached pair that is no longer adjacent once an intermediate release is tagged', async () => {
    await commitRelease(repo, 'pl-119-1', { [SECTION]: section('V1') });
    const middle = await commitRelease(repo, 'tmp-middle', { [SECTION]: section('V2') });
    git(repo, 'tag', '-d', 'tmp-middle');
    await commitRelease(repo, 'pl-119-3', { [SECTION]: section('V3') });
    await runGenerateDiffs({ repo, output: out });
    expect((await readManifest(out)).pairs.map((p) => `${p.from}_${p.to}`)).toEqual(['pl-119-1_pl-119-3']);

    git(repo, 'tag', 'pl-119-2', middle);
    await runGenerateDiffs({ repo, output: out });

    const keys = (await readManifest(out)).pairs.map((p) => `${p.from}_${p.to}`);
    expect(keys).toEqual(['pl-119-1_pl-119-2', 'pl-119-2_pl-119-3']);
    const index = JSON.parse(await readFile(join(out, 'changed-sections.json'), 'utf8')) as Record<string, string[]>;
    expect(index['title-18/section-1001']).toEqual(['pl-119-2', 'pl-119-3']);
    await expect(stat(join(out, 'pl-119-1_pl-119-3'))).rejects.toThrow();
  });

  it('discloses, rather than overwrites, a changed section whose title/section output path is shared by two chapters', async () => {
    const shared169 = 'statutes/title-10/chapter-169/section-2892.md';
    const shared171 = 'statutes/title-10/chapter-171/section-2892.md';
    await commitRelease(repo, 'pl-119-1', {
      [SECTION]: section('V1'), [shared169]: section('A1'), [shared171]: section('B1'),
    });
    await commitRelease(repo, 'pl-119-2', { [SECTION]: section('V2'), [shared169]: section('A2') });

    await runGenerateDiffs({ repo, output: out });

    const pairDir = join(out, 'pl-119-1_pl-119-2');
    await expect(stat(join(pairDir, 'title-10', 'section-2892.json'))).rejects.toThrow();
    expect(await readFile(join(pairDir, PAIR_FILE), 'utf8')).toContain('V2');
    const pair = (await readManifest(out)).pairs[0];
    expect(pair).toMatchObject({ changedSections: 1, ambiguousSections: 1 });
    const inventory = JSON.parse(await readFile(join(pairDir, 'inventory.json'), 'utf8')) as Record<string, unknown>;
    expect(inventory['ambiguousSections']).toEqual([shared169]);
    const index = JSON.parse(await readFile(join(out, 'changed-sections.json'), 'utf8')) as Record<string, string[]>;
    expect(Object.keys(index)).toEqual(['title-18/section-1001']);
  });

  it('withholds a section that moves between chapters instead of failing every run', async () => {
    const oldHome = 'statutes/title-10/chapter-1/section-5.md';
    const newHome = 'statutes/title-10/chapter-2/section-5.md';
    await commitRelease(repo, 'pl-119-1', { [SECTION]: section('V1'), [oldHome]: section('Moved') });
    await rm(join(repo, oldHome));
    await commitRelease(repo, 'pl-119-2', { [SECTION]: section('V2'), [newHome]: section('Moved') });

    await runGenerateDiffs({ repo, output: out });

    const inventory = JSON.parse(
      await readFile(join(out, 'pl-119-1_pl-119-2', 'inventory.json'), 'utf8')
    ) as Record<string, unknown>;
    expect(inventory['ambiguousSections']).toEqual([oldHome, newHome]);
    expect((await readManifest(out)).pairs[0]).toMatchObject({ changedSections: 1, ambiguousSections: 2 });
  });

  it('keeps out-of-window history it cannot verify when --recent limits recomputation', async () => {
    await commitRelease(repo, 'pl-119-1', { [SECTION]: section('V1') });
    await commitRelease(repo, 'pl-119-2', { [SECTION]: section('V2') });
    await commitRelease(repo, 'pl-119-3', { [SECTION]: section('V3') });
    await runGenerateDiffs({ repo, output: out });
    const manifestPath = join(out, 'manifest.json');
    const stale = JSON.parse(await readFile(manifestPath, 'utf8')) as Record<string, unknown>;
    stale['producerVersion'] = 'usct.diff-generator/v2';
    await writeFile(manifestPath, JSON.stringify(stale));

    const recent = await runGenerateDiffs({ repo, output: out, recent: '2' });

    expect(recent.computed).toEqual(['pl-119-2_pl-119-3']);
    expect(recent.dropped).toEqual(['pl-119-1_pl-119-2']);
    expect(await readFile(join(out, 'pl-119-1_pl-119-2', PAIR_FILE), 'utf8')).toContain('V2');
  });

  it('rejects a --recent value that is not an integer of at least 2', async () => {
    await commitRelease(repo, 'pl-119-1', { [SECTION]: section('V1') });
    await commitRelease(repo, 'pl-119-2', { [SECTION]: section('V2') });

    await expect(runGenerateDiffs({ repo, output: out, recent: 'abc' })).rejects.toThrow(/--recent/);
    await expect(runGenerateDiffs({ repo, output: out, recent: '1' })).rejects.toThrow(/--recent/);
    await expect(stat(join(out, 'manifest.json'))).rejects.toThrow();
  });

  it('treats a structurally malformed manifest as no cache instead of failing every run', async () => {
    await commitRelease(repo, 'pl-119-1', { [SECTION]: section('V1') });
    await commitRelease(repo, 'pl-119-2', { [SECTION]: section('V2') });
    await runGenerateDiffs({ repo, output: out });
    await writeFile(join(out, 'manifest.json'), JSON.stringify({ producerVersion: 'usct.diff-generator/v3', pairs: 7 }));

    const rerun = await runGenerateDiffs({ repo, output: out });
    expect(rerun.computed).toEqual(['pl-119-1_pl-119-2']);
  });

  it('diffs the --repo repository even when GIT_DIR points at a different one', async () => {
    await commitRelease(repo, 'pl-119-1', { [SECTION]: section('V1') });
    await commitRelease(repo, 'pl-119-2', { [SECTION]: section('V2') });
    const decoy = await mkdtemp(join(tmpdir(), 'usct-385-decoy-'));
    const saved = process.env['GIT_DIR'];
    try {
      git(decoy, 'init', '-q');
      process.env['GIT_DIR'] = join(decoy, '.git');
      await runGenerateDiffs({ repo, output: out });
    } finally {
      if (saved === undefined) delete process.env['GIT_DIR'];
      else process.env['GIT_DIR'] = saved;
      await rm(decoy, { recursive: true, force: true });
    }
    expect(await readFile(join(out, 'pl-119-1_pl-119-2', PAIR_FILE), 'utf8')).toContain('V2');
  });

  it('leaves manifest.json byte-identical when a rerun changes nothing, so it can serve as a build cache input', async () => {
    await commitRelease(repo, 'pl-119-1', { [SECTION]: section('V1') });
    await commitRelease(repo, 'pl-119-2', { [SECTION]: section('V2') });
    await runGenerateDiffs({ repo, output: out });
    const first = await readFile(join(out, 'manifest.json'), 'utf8');
    await new Promise((resolve) => setTimeout(resolve, 5));

    await runGenerateDiffs({ repo, output: out });
    expect(await readFile(join(out, 'manifest.json'), 'utf8')).toBe(first);
    await runGenerateDiffs({ repo, output: out, full: true });
    expect(await readFile(join(out, 'manifest.json'), 'utf8')).toBe(first);

    await commitRelease(repo, 'pl-119-3', { [SECTION]: section('V3') });
    await runGenerateDiffs({ repo, output: out });
    expect(await readFile(join(out, 'manifest.json'), 'utf8')).not.toBe(first);
  });

  it('produces byte-identical canonical output from a clean run and a warm incremental run', async () => {
    await commitRelease(repo, 'pl-119-1', { [SECTION]: section('V1') });
    await commitRelease(repo, 'pl-119-2', {
      [SECTION]: section('V2'),
      'statutes/title-5/chapter-1/section-101.md': section('New section'),
    });
    await commitRelease(repo, 'pl-119-3', { [SECTION]: section('V2', 'pl-119-3') });

    const clean = await mkdtemp(join(tmpdir(), 'usct-385-clean-'));
    try {
      await runGenerateDiffs({ repo, output: clean, full: true });
      await runGenerateDiffs({ repo, output: out });
      const warm = await runGenerateDiffs({ repo, output: out });
      expect(warm.computed).toEqual([]);
      expect(withoutObservation(await snapshotTree(out))).toEqual(withoutObservation(await snapshotTree(clean)));
    } finally {
      await rm(clean, { recursive: true, force: true });
    }
  });
});
