import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkAnnotationCollection } from '../lib/annotation-collection-admission.js';

const run = promisify(execFile);
const source = 'annotations/title-1/section-1.yaml';
const cases = "targetSection: '1 U.S.C. 1'\nlastSyncedET: 'fixture'\ncases: []\n";
// Unit tests isolate staging and readback; the replay with real Astro tests the loader.
const stub = `#!/usr/bin/env node
const fs = require('node:fs');
if (process.env.GH_TOKEN) process.exit(2);
const schema = fs.readFileSync('src/content.config.ts', 'utf8');
const p = 'content-data/annotations/title-1/section-1.yaml';
const staged = fs.readFileSync(p, 'utf8');
const sections = fs.readdirSync('content-data/annotations/title-1').sort();
const paths = sections.map(n => 'content-data/annotations/title-1/' + n);
if (!paths.every(path => fs.readFileSync(path, 'utf8').includes('cases: []'))) process.exit(4);
if (!staged.includes('cases: []')) process.exit(3);
fs.mkdirSync('dist');
fs.writeFileSync('dist/annotation-paths.json', JSON.stringify(
  schema === 'missing' ? [] : schema === 'duplicate' ? [p, p] : paths
));
`;

let root = '';
let tracker = '';
let data = '';

async function git(cwd: string, ...args: string[]) {
  return (await run('git', args, { cwd, timeout: 5000 })).stdout.trim();
}

async function commit(cwd: string) {
  await git(cwd, "add", "-A");
  await git(cwd, '-c', 'user.email=test@example.invalid', '-c', 'user.name=Test', 'commit', '-qm', 'Test fixture');
}

async function identity() {
  const commitSha = await git(data, 'rev-parse', 'HEAD');
  const treeSha = await git(data, 'rev-parse', 'HEAD^{tree}');
  return { commitSha, treeSha, tagName: 'pl-119-1' };
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'annotation-admission-test-'));
  tracker = join(root, 'tracker');
  data = join(root, 'data');
  await mkdir(join(tracker, 'apps/web/src'), { recursive: true });
  await mkdir(join(data, 'annotations/title-1'), { recursive: true });
  await git(tracker, 'init', '-q');
  await git(data, 'init', '-q');
  await writeFile(join(tracker, 'apps/web/src/content.config.ts'), 'good');
  await writeFile(join(tracker, 'apps/web/package.json'), '{}');
  await writeFile(join(tracker, 'pnpm-lock.yaml'), 'fixture');
  await commit(tracker);
  await mkdir(join(tracker, 'apps/web/node_modules/.bin'), { recursive: true });
  await writeFile(join(tracker, 'apps/web/node_modules/.bin/astro'), stub, { mode: 0o700 });
  await writeFile(join(data, source), cases);
  await commit(data);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  if (root) await rm(root, { recursive: true, force: true });
});

describe('annotation promotion admission', () => {
  it('reads exact Git bytes, not the mutable working tree, and strips workflow secrets', async () => {
    vi.stubEnv('GH_TOKEN', 'synthetic-not-for-child');
    await writeFile(join(data, source), 'invalid working-tree data');
    const candidate = await identity();
    const result = await checkAnnotationCollection(tracker, data, candidate);
    expect(result).toMatchObject(candidate);
    expect(result.annotations).toBe(1);
    expect(result.inventorySha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('preserves binary framing and repeated blob IDs across distinct paths', async () => {
    const second = 'annotations/title-1/section-2.yaml';
    const third = 'annotations/title-1/section-3.yaml';
    const unterminated = cases + '# different last line without newline';
    await writeFile(join(data, second), cases);
    await writeFile(join(data, third), unterminated);
    await commit(data);
    const proof = await checkAnnotationCollection(tracker, data, await identity());
    const entries = await Promise.all(([[source, cases], [second, cases], [third, unterminated]] as const).map(async ([path, content]) => {
      const bytes = Buffer.from(content);
      return {
        path,
        gitBlob: await git(data, 'rev-parse', 'HEAD:' + path),
        sha256: createHash('sha256').update(bytes).digest('hex'),
        bytes: bytes.length,
      };
    }));
    expect(proof.annotations).toBe(3);
    expect(proof.inventorySha256).toBe(createHash('sha256').update(JSON.stringify(entries)).digest('hex'));
  });

  it('rejects a blob above the size budget', async () => {
    await writeFile(join(data, source), Buffer.alloc(1024 * 1024 + 1));
    await commit(data);
    await expect(checkAnnotationCollection(tracker, data, await identity()))
      .rejects.toThrow('Annotation bytes exceed check budget');
  });

  it('rejects a mismatched candidate tree', async () => {
    await expect(checkAnnotationCollection(tracker, data, {
      ...await identity(), treeSha: '0'.repeat(40),
    })).rejects.toThrow('Candidate commit and tree differ');
  });

  it('rejects symlinks rather than dereferencing them', async () => {
    await symlink('section-1.yaml', join(data, 'annotations/title-1/section-2.yaml'));
    await commit(data);
    await expect(checkAnnotationCollection(tracker, data, await identity()))
      .rejects.toThrow('Unsupported or duplicate annotation tree entry');
  });

  it('rejects an unexpected annotation tree path', async () => {
    await writeFile(join(data, 'annotations/title-1/inventory.yaml'), cases);
    await commit(data);
    await expect(checkAnnotationCollection(tracker, data, await identity()))
      .rejects.toThrow('Unsupported or duplicate annotation tree entry');
  });

  it('rejects a silently empty inventory', async () => {
    await rm(join(data, source));
    await commit(data);
    await expect(checkAnnotationCollection(tracker, data, await identity()))
      .rejects.toThrow('Empty annotation inventory');
  });

  it.each(['missing', 'duplicate'])('rejects %s loader readback', async (problem) => {
    await writeFile(join(tracker, 'apps/web/src/content.config.ts'), problem);
    await git(tracker, 'add', 'apps/web/src/content.config.ts');
    await git(tracker, '-c', 'user.email=test@example.invalid', '-c', 'user.name=Test', 'commit', '-qm', 'Schema control');
    await expect(checkAnnotationCollection(tracker, data, await identity()))
      .rejects.toThrow('Astro loaded a different annotation inventory');
  });

  it('rejects a lockfile that differs from the selected Tracker commit', async () => {
    await writeFile(join(tracker, 'pnpm-lock.yaml'), 'substituted');
    await expect(checkAnnotationCollection(tracker, data, await identity()))
      .rejects.toThrow('Tracker dependency inputs differ');
  });
});
