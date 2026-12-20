import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, readSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';
import { prepareTitle42ReaderFixture } from './title42-private-reader-witness.mjs';

const sha = raw => createHash('sha256').update(raw).digest('hex');
const read = file => readFileSync(new URL(file, import.meta.url));
export const rootFiles = [
  ['candidate/PrivateOwnerLayout.astro', '../../apps/web/src/components/candidate/PrivateOwnerLayout.astro'],
  ['candidate/ContentNodes.astro', '../../apps/web/src/components/candidate/ContentNodes.astro'],
  ['ReaderStatuteBody.astro', '../../apps/web/src/components/ReaderStatuteBody.astro'],
];

export function buildStatic(stage) {
  writeFileSync(join(stage, 'package.json'), '{"name":"title13-private-projection","private":true,"type":"module"}\n', { flag: 'wx' });
  writeFileSync(join(stage, 'astro.config.mjs'),
    'export default {base:"/us-code-tracker",trailingSlash:"always",output:"static",'
    + 'cacheDir:"./cache/astro",vite:{cacheDir:"./cache/vite"}};\n', { flag: 'wx' });
  // Only resolve the installed Astro package, never mount the whole dependency tree.
  symlinkSync(fileURLToPath(new URL('../../apps/web/node_modules/astro', import.meta.url)),
    join(stage, 'node_modules/astro'), 'dir');
  return spawnSync(process.execPath, [join(stage, 'node_modules/astro/bin/astro.mjs'), 'build'], {
    cwd: stage, encoding: 'utf8', timeout: 30_000, maxBuffer: 512 * 1024,
    env: {
      PATH: process.env.PATH ?? '', CI: '1', TZ: 'UTC', ASTRO_TELEMETRY_DISABLED: '1',
      HOME: join(stage, 'home'), TMPDIR: join(stage, 'tmp'),
      XDG_CACHE_HOME: join(stage, 'cache'), XDG_CONFIG_HOME: join(stage, 'home', '.config'),
      XDG_DATA_HOME: join(stage, 'home', '.local', 'share'),
    },
  });
}

export function verifyStaticReader({ input, policy, grant }, { relative, size, digest }) {
  const stage = mkdtempSync(join(tmpdir(), 'civic-private-reader-'));
  try {
    for (const location of ['src/components/candidate', 'src/pages/statute', 'src/inputs', 'node_modules', 'tmp', 'home']) {
      mkdirSync(join(stage, location), { recursive: true });
    }
    for (const [target, source] of rootFiles) writeFileSync(join(stage, 'src/components', target), read(source), { flag: 'wx' });
    writeFileSync(join(stage, 'src/pages/statute/[...slug].astro'), read('../private-single-owner-route.astro'), { flag: 'wx' });
    const inputs = { 'single-owner': input, 'single-owner-policy': policy, 'source-notes-grant': grant };
    for (const [name, value] of Object.entries(inputs)) writeFileSync(join(stage, 'src/inputs', name + '.json'), JSON.stringify(value), { flag: 'wx' });
    const built = buildStatic(stage);
    expect(built.error).toBeUndefined();
    expect(built.status, built.stderr).toBe(0);
    const paths = readdirSync(join(stage, 'dist'), { recursive: true, withFileTypes: true })
      .filter(entry => entry.isFile()).map(entry => entry.name);
    expect(paths).toEqual(['index.html']);
    const fd = openSync(join(stage, 'dist', relative, 'index.html'), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    let body;
    try {
      const info = fstatSync(fd);
      expect(info.isFile()).toBe(true);
      expect(info.size).toBe(size);
      body = Buffer.alloc(size + 1);
      let cursor = 0;
      while (cursor < body.length) {
        const count = readSync(fd, body, cursor, body.length - cursor, null);
        if (count === 0) break;
        cursor += count;
      }
      expect(cursor).toBe(size);
      body = body.subarray(0, cursor);
    } finally {
      closeSync(fd);
    }
    // The digest pins the HTML independently checked against its source roles.
    expect(sha(body)).toBe(digest);
    expect(body.toString('utf8')).toContain('content="noindex,nofollow"');
    expect(body.toString('utf8')).not.toContain('data-pagefind-body');
    return body;
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

export function renderPinnedTitle42SearchControl() {
  const native = read('./fixtures/genuine-olrc/title42-section1983-detached-frame.json').toString('utf8');
  const expected = read('./fixtures/genuine-olrc/title42-section1983-independent-roles.json');
  return verifyStaticReader(prepareTitle42ReaderFixture(native, expected), {
    relative: 'statute/title-42/chapter-21/section-1983', size: 4931,
    digest: 'ab7d58562d0af977037e7ff88fe4b720044d3f012e950ca45a140669dbb3403a',
  });
}
