import { lstatSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { cleanPrivateNativeDirectory } from './ch3-50a-native-launch.js';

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
