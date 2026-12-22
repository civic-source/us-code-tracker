import childProcess from 'node:child_process';
import { lstatSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { cleanPrivateNativeDirectory } from './ch3-50a-native-launch.js';
import { awaitNativeBackendClose, startWithObservedNativeBackend } from './native-pagefind-test-runtime.mjs';

it.skipIf(process.platform !== 'linux')('removes only known native scratch leaves, including partial stages', () => {
  const outer = mkdtempSync(join(tmpdir(), 'usct-native-cleanup-test-'));
  try {
    const partial = join(outer, 'partial');
    mkdirSync(join(partial, 'verified-esm/lib'), { recursive: true });
    writeFileSync(join(partial, 'pagefind_extended'), 'stand-in', { flag: 'wx' });
    writeFileSync(join(partial, 'verified-esm/lib/service.js'), 'stand-in', { flag: 'wx' });
    cleanPrivateNativeDirectory(partial);
    expect(() => lstatSync(partial)).toThrow();

    const sentinel = join(outer, 'sentinel');
    mkdirSync(sentinel);
    writeFileSync(join(sentinel, 'package.json'), 'outside', { flag: 'wx' });
    const link = join(outer, 'link');
    mkdirSync(link);
    symlinkSync(sentinel, join(link, 'verified-esm'), 'dir');
    expect(() => cleanPrivateNativeDirectory(link)).toThrow();
    expect(lstatSync(join(sentinel, 'package.json')).isFile()).toBe(true);

    const foreign = join(outer, 'foreign');
    mkdirSync(join(foreign, 'verified-esm/lib'), { recursive: true });
    const unexpected = join(foreign, 'verified-esm/lib/unexpected.js');
    writeFileSync(unexpected, 'retained for inspection', { flag: 'wx' });
    expect(() => cleanPrivateNativeDirectory(foreign)).toThrow('Unexpected native scratch entry');
    expect(lstatSync(unexpected).isFile()).toBe(true);
  } finally {
    rmSync(outer, { recursive: true, force: true });
  }
});

it.skipIf(process.platform !== 'linux')('observes and drains the real backend child without a standing spawn hook', async () => {
  const spawn = childProcess.spawn;
  const observed: Promise<{ code: number | null; signal: NodeJS.Signals | null }>[] = [];
  const observe = (closed: Promise<{ code: number | null; signal: NodeJS.Signals | null }>) => {
    observed.push(closed);
  };
  expect(() => startWithObservedNativeBackend('/bin/true',
    () => childProcess.spawn('/bin/true', ['--not-service']), observe)).toThrow('unexpected Pagefind service arguments');
  expect(childProcess.spawn).toBe(spawn);
  expect(observed).toHaveLength(0);
  const child = startWithObservedNativeBackend('/bin/true', () => {
    const launched = childProcess.spawn('/bin/true', ['--service']);
    launched.unref();
    return launched;
  }, observe);
  expect(childProcess.spawn).toBe(spawn);
  expect(observed).toHaveLength(1);
  await expect(awaitNativeBackendClose(observed[0]!)).resolves.toBeUndefined();
  expect(child.exitCode).toBe(0);
  await expect(awaitNativeBackendClose(Promise.resolve({ code: 7, signal: null })))
    .rejects.toThrow('Verified Pagefind backend exited unexpectedly');
});
