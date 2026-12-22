import { spawnSync } from 'node:child_process';
import { closeSync, constants, fstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { expect } from 'vitest';

const web = new URL('../../apps/web/', import.meta.url);
const source = readFileSync(new URL('src/components/candidate/PrivateOwnerLayout.astro', web), 'utf8');
const frameSource = readFileSync(new URL('src/components/ReaderStatuteBody.astro', web), 'utf8');
const slotSource = readFileSync(new URL('src/components/candidate/ContentNodes.astro', web), 'utf8');

// Shared one-route static host; the independent nine-route archive/native test below is unchanged.
export function withOnePrivateStaticRoute(route: string, stage: (root: string, put: (path: string, bytes: string) => void) => void,
  verify: (raw: Buffer, root: string) => void, fixturePaths?: string[]) {
  const astro = realpathSync(new URL('node_modules/astro/', web));
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'astro-one-private-static-'));
  try {
    const put = (path: string, bytes: string) => {
      const dest = join(root, path);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, bytes, { flag: 'wx' });
    };
    if (!fixturePaths) {
      put('package.json', '{"private":true,"type":"module"}');
      put('astro.config.mjs', "export default {base:'/us-code-tracker/',output:'static',trailingSlash:'always',compressHTML:true,build:{format:'directory'}};");
      put('src/components/candidate/PrivateOwnerLayout.astro', source);
      put('src/components/ReaderStatuteBody.astro', frameSource);
      put('src/components/candidate/ContentNodes.astro', slotSource);
    }
    stage(root, put);
    mkdirSync(join(root, 'node_modules'));
    symlinkSync(astro, join(root, 'node_modules/astro'), 'dir');
    const run = spawnSync(process.execPath, [join(astro, 'bin/astro.mjs'), 'build', '--root', root], {
      cwd: root, encoding: 'utf8', timeout: 12_000, killSignal: 'SIGKILL', maxBuffer: 512 * 1024,
      env: { PATH: process.env.PATH, HOME: root, XDG_CACHE_HOME: join(root, '.cache'), TMPDIR: root,
        CI: 'true', ASTRO_TELEMETRY_DISABLED: '1', DO_NOT_TRACK: '1', NPM_CONFIG_OFFLINE: 'true' },
    });
    if (run.error) throw run.error;
    expect(run.status, run.stderr.slice(-1500)).toBe(0);
    const dist = join(root, 'dist');
    const output = readdirSync(dist, { withFileTypes: true, recursive: true });
    expect(output.every(e => e.isDirectory() || e.isFile())).toBe(true);
    expect(output.filter(e => e.isFile()).map(e => relative(dist, join(e.parentPath, e.name))).sort()).toEqual((fixturePaths ?? [`${route}index.html`]).slice().sort());
    const fd = openSync(join(dist, route, 'index.html'), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const before = fstatSync(fd);
      if (!before.isFile() || before.nlink !== 1 || before.size <= 0 || before.size > 16 * 1024) {
        throw new Error('Invalid single private HTML output');
      }
      const data = Buffer.alloc(before.size + 1);
      let total = 0;
      while (total < data.length) {
        const count = readSync(fd, data, total, data.length - total, null);
        if (count === 0) break;
        total += count;
      }
      const after = fstatSync(fd);
      if (total !== before.size || before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size
          || before.ctimeMs !== after.ctimeMs || before.mtimeMs !== after.mtimeMs) {
        throw new Error('Single private HTML output changed during readback');
      }
      verify(data.subarray(0, total), root);
    } finally {
      closeSync(fd);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

