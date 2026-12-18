import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { canRunChapterNative, runChapterNative } from './ch3-50a-native-launch.js';

// Native runs only as an ordinary frozen-lockfile Linux/x64 GitHub CI test.
// Local controlled execution has a separate reviewed launcher and is not this test.
it.skipIf(!canRunChapterNative)(
  'indexes only the seven original owner pages from the exact private nine-page snapshot',
  async () => {
    const fixture = new URL('./fixtures/genuine-olrc/', import.meta.url);
    const manifest = readFileSync(new URL('ch3-50a-native-manifest.json',fixture), 'utf8');
    const seed = readFileSync(new URL('ch3-50a-native-seed.json',fixture), 'utf8');
    const web = fileURLToPath(new URL('../../apps/web/package.json', import.meta.url));
    const input = JSON.stringify({ manifest, seed, web });
    expect(Buffer.byteLength(input)).toBeLessThan(128 * 1024);
    const result = await runChapterNative(input);
    const observed = JSON.parse(result) as {evidenceScope:string; version:string; nativeUrls:string[]; releaseEligible:boolean; queries: Record<string,string[]>};
    const expected = JSON.parse(manifest) as {expectedResultUrls:string[]};
    expect(observed.evidenceScope).toBe('private-frozen-native-snapshot-only');
    expect(observed.version).toBe('1.5.2');
    expect(observed.nativeUrls).toEqual(expected.expectedResultUrls);
    expect(observed.releaseEligible).toBe(false);
    expect(Object.keys(observed.queries).sort()).toEqual(['citizens','june','notice','october']);
  }, 16000);
