import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, mkdtempSync, openSync, readFileSync, readSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { canRunChapterNative, runCurrentChapterNativeWithAssets } from './ch3-50a-native-launch.js';
import { renderPinnedTitle42SearchControl } from './private-single-reader-test-support.mjs';
import { withOnePrivateStaticRoute } from './private-static-fixture-host.js';

const checkout = fileURLToPath(new URL('../../', import.meta.url));
const fixture = fileURLToPath(new URL('./current-title9-chapter2-fixture.py', import.meta.url));
const installer = fileURLToPath(new URL('./current-title9-chapter2-search-profile.py', import.meta.url));
const oracle = new URL('./fixtures/genuine-olrc/title9-chapter2-current-search-expected.json', import.meta.url);
const marker = '<article data-pagefind-body ';
const route = 'src/pages/statute/[...slug].astro';
const browse = 'browse/title-9/chapter-2/';
const held = 'statute/title-42/chapter-21/section-1983/index.html';
const statute = Array.from({ length: 8 }, (_, i) => 'statute/title-9/chapter-2/section-' + (201 + i) + '/index.html');
const chapter = [browse + 'index.html', ...statute];
const capsuleSha256 = 'fae904042a90c80149b05e223cd2ff2cee1a9be30b5d1c1443f74962fc9a1837';
const installationSha256 = '69b198f4e9d10f2abdbdc7bd8babc7c5937d368f87036b55d330dbfe7edbacfa';
const routeSha256 = 'c475d89488218304e0443a62390b7c3bc38d348e253a355ff7cbe19973845907';
const physicalPin = '92dc2a2a07dac0d757dae6eb8ab283da0af7afa5af0e3e730d68147c3bb8deef';
const packetPin = '96b2a83bd7552741b251eafdd0c6d3615460a8c389c34a2f69e7fca21309456a';
const nativePin = 'd0bddba816aa6c8556970ba52e0dec0ce528978c077b3073a190af7b032ea769';
const assetPacketPin = 'ce28e3a744a635b25e873d3a3d90c8c37f8ba8db18aa6f32da5f4348434dbf1f';
const joinPin = '025f8b9d266688fe39a4937944d254da4f2b1324e9d4d98c7dcb37aaaeb35cad';
const archivePin = 'ee60ac248dd7e70c8c9e1a3ba6c81b47e324a21905c65301ad24b145e0df8bc2';
const tarCheck = fileURLToPath(new URL('./current-ch2-mixed-tar-fixture.py', import.meta.url));
const forceUtf8 = new TextDecoder('utf-8', { fatal: true });
const sha = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');
const canonical = (value: unknown) => JSON.stringify(value, (_, node) =>
  node && typeof node === 'object' && !Array.isArray(node)
    ? Object.fromEntries(Object.keys(node).sort().map(key => [key, node[key]]))
    : node);

function python(script: string, ...args: string[]): string {
  const run = spawnSync('python3', ['-I', '-S', '-B', script, ...args], {
    cwd: checkout, encoding: 'utf8', timeout: 6500, killSignal: 'SIGKILL', maxBuffer: 256 * 1024,
    env: { PATH: process.env.PATH ?? '/usr/bin:/bin', LC_ALL: 'C.UTF-8' },
  });
  if (run.error) throw run.error;
  expect(run.status, 'Bound fixture script status').toBe(0);
  expect(run.stderr, 'Unexpected fixture diagnostic').toBe('');
  return run.stdout;
}

function readPage(dir: string, path: string): string {
  const fd = openSync(join(dir, 'dist', path), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const before = fstatSync(fd, { bigint: true });
    if (!before.isFile() || before.nlink !== 1n || before.size <= 0n || before.size > 16384n) {
      throw new Error('Unexpected private search leaf');
    }
    const bytes = Buffer.alloc(Number(before.size) + 1);
    let size = 0;
    while (size < bytes.length) {
      const count = readSync(fd, bytes, size, bytes.length - size, null);
      if (count === 0) break;
      size += count;
    }
    const after = fstatSync(fd, { bigint: true });
    if (BigInt(size) !== before.size || before.dev !== after.dev || before.ino !== after.ino
        || before.ctimeNs !== after.ctimeNs || before.mtimeNs !== after.mtimeNs || before.size !== after.size) {
      throw new Error('Private search leaf changed during readback');
    }
    return forceUtf8.decode(bytes.subarray(0, size));
  } finally { closeSync(fd); }
}

it.skipIf(!canRunChapterNative)('renders latest Chapter 2 and admits only eight exact owners into native search', async () => {
  const payloads = JSON.parse(python(fixture, '--inputs')) as Record<string, string>;
  expect(Object.keys(payloads).sort()).toEqual([
    'astro.config.mjs', 'package.json', 'src/components/ReaderStatuteBody.astro',
    'src/components/candidate/ContentNodes.astro', 'src/components/candidate/PrivateBrowseLayout.astro',
    'src/components/candidate/PrivateOwnerLayout.astro', 'src/inputs/capsule.json', 'src/inputs/source-notes-grant.json',
    'src/pages/browse/[...slug].astro', route,
  ].sort());
  expect(sha(payloads['src/inputs/capsule.json']!)).toBe(capsuleSha256);
  expect(sha(payloads['src/inputs/source-notes-grant.json']!)).toBe(installationSha256);
  const baseline: Record<string, string> = {}, pages: Record<string, string> = {};
  let proposed = '';
  const stage = (files: Record<string, string>) => (_root: string, put: (p: string, value: string) => void) => {
    for (const [path, value] of Object.entries(files)) put(path, value);
  };
  withOnePrivateStaticRoute(browse, stage(payloads), (_raw, root) => {
    // The independent fixture retains its genuine no-search assertions.
    proposed = python(installer, checkout, root, '--emit-review-source');
    expect(sha(proposed)).toBe(routeSha256);
    for (const path of chapter) baseline[path] = readPage(root, path);
  }, chapter);
  withOnePrivateStaticRoute(browse, stage({ ...payloads, [route]: proposed }), (_raw, root) => {
    for (const path of chapter) {
      const html = readPage(root, path);
      if (path === browse + 'index.html') {
        expect(html.includes('data-pagefind-body')).toBe(false);
        expect(html === baseline[path]).toBe(true);
      } else {
        expect(html.split('data-pagefind-body').length).toBe(2);
        expect(html.split(marker).length).toBe(2);
        expect(html.replace(marker, '<article ') === baseline[path]).toBe(true);
      }
      pages[path] = html;
    }
  }, chapter);
  pages[held] = forceUtf8.decode(renderPinnedTitle42SearchControl());
  const physical = Object.fromEntries(Object.entries(pages).map(([path, html]) =>
    [path, { bytes: Buffer.byteLength(html), sha256: sha(html) }]));
  const checkedReadbackRaw = canonical({
    profile: 'private-ch2-current-positive-physical-readback/v1', edition: 'pl-119-162not155',
    capsuleSha256, installationSha256, routeSha256, pages: physical,
  });
  expect(sha(checkedReadbackRaw)).toBe(physicalPin);
  const oracleRaw = forceUtf8.decode(readFileSync(oracle));
  expect(sha(oracleRaw)).toBe('8fb6960db1e1469323daabe93915d308c4a67389255413b025dea58e00b461a8');
  const packet = canonical({ oracleRaw, checkedReadbackRaw, pages });
  expect(sha(packet)).toBe(packetPin);
  const {report, assetPacket} = await runCurrentChapterNativeWithAssets(packet, physicalPin);
  expect(sha(report)).toBe(nativePin);
  expect(assetPacket.length).toBe(654093);
  expect(sha(assetPacket)).toBe(assetPacketPin);
  const result = JSON.parse(report);
  const url = (num: number) => '/us-code-tracker/statute/title-9/chapter-2/section-' + num + '/';
  expect(result.version).toBe('1.5.2');
  expect(result.nativeUrls).toEqual(Array.from({ length: 8 }, (_, i) => url(201 + i)));
  expect(result.queries).toEqual({ operative201:[url(201)], operative207:[url(207)], excludedCredit201:[], excludedTitle42:[] });
  expect(result.loaded).toContain('wasm.en.pagefind');
  expect(result.physicalReceiptSha256).toBe(physicalPin);
  expect(result.candidateOnly).toBe(true);
  expect(result.releaseEligible).toBe(false);

  // Come from independently witnessed previous source/native results, not the TAR.
  // The known independently observed wire must match the same output.
  const receiptRaw = canonical({
    schema: 'usct.private-current-ch2-mixed-tar-receipt/v1',
    edition: 'pl-119-162not155', candidateOnly: true, releaseEligible: false,
    oracleSha256: sha(oracleRaw), html:physical, assets:result.assetManifest, nativeUrls:result.nativeUrls,
    nativeResultSha256:nativePin, physicalReceiptSha256:physicalPin,
  });
  expect(Buffer.byteLength(receiptRaw)).toBe(4904);
  expect(sha(receiptRaw)).toBe(joinPin);
  const dir = mkdtempSync(join(tmpdir(), 'civic-current-ch2-mixed-tar-'));
  try {
    writeFileSync(join(dir, 'asset-packet.bin'), assetPacket, { flag:'wx', mode:0o600 });
    writeFileSync(join(dir, 'candidate-input.json'), JSON.stringify({
      pages, physicalRaw:checkedReadbackRaw, nativeRaw:report, receiptRaw,
    }), { flag:'wx', mode:0o600 });
    const artifact = JSON.parse(python(tarCheck, dir, physicalPin, nativePin, joinPin));
    expect(artifact).toMatchObject({
      candidateOnly:true, releaseEligible:false, liveAdmissionChecked:false, nativeRuntimeReexecuted:false,
      htmlFiles:10, assetFiles:22, archiveBytes:727040, archiveSha256:archivePin, expectedReceiptSha256:joinPin,
      negativeCases:['extraNoindex','missingWasm','nonzeroTrailer','sameWidthIndex','selfRepinnedJoin','unalignedTrailer','wrongPriorNativePin'],
    });
  } finally {
    rmSync(dir, { recursive:true, force:true });
  }
}, 75_000);
