import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, mkdtempSync, openSync, readFileSync, readSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { withOnePrivateStaticRoute } from './private-static-fixture-host.js';
import { stagedLatestAppendixPairLayout } from './rule2-staged-layout.js';
import { canRunChapterNative, runCurrentChapterAppendixPairNative } from './ch3-50a-native-launch.js';

const here = new URL('./', import.meta.url);
const cases = new URL('./fixtures/genuine-olrc/', here);
const checkout = fileURLToPath(new URL('../../', here));
const fixture = fileURLToPath(new URL('./current-title9-chapter2-fixture.py', here));
const installer = fileURLToPath(new URL('./current-title9-chapter2-search-profile.py', here));
const reader = fileURLToPath(new URL('./rule2-static-readback.py', here));
const layout = new URL('../../apps/web/src/components/candidate/PrivateOwnerLayout.astro', here);
const sha = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');
const utf8 = new TextDecoder('utf-8', { fatal: true });
const chapter = 'browse/title-9/chapter-2/';
const statute = Array.from({ length: 8 }, (_, i) => 'statute/title-9/chapter-2/section-' + (201 + i) + '/index.html');
const root = 'appendix/pl-119-162not155/title-18a/criminal-procedure/';
const rules = [root + 'rule-2/index.html', root + 'rule-8/index.html'] as const;
const paths = [chapter + 'index.html', ...statute, ...rules];
const statuteRoute = 'src/pages/statute/[...slug].astro';
const physicalPin = '88e2abb1bdbb0d52627289907d645d191d18de51f0f49a71b54f488a69000d2f';
const joinPin = 'b20db9552325f3778177b7909ae45d7768417ae4ec10b7bc4d97a42f4532e1b6';
const archivePin = '4723afb465259aee82b733616d982c1e7f19fc17ffc711091776cbc63dfc323f';
const oraclePin = '8fb6960db1e1469323daabe93915d308c4a67389255413b025dea58e00b461a8';
const tarCheck = fileURLToPath(new URL('./current-ch2-mixed-tar-fixture.py', here));

function pinned(name: string, byteLength: number, digest: string) {
  const url = new URL(name, cases);
  const raw = readFileSync(url);
  expect(raw.length).toBe(byteLength);
  expect(sha(raw)).toBe(digest);
  return { path: fileURLToPath(url), raw: utf8.decode(raw) };
}

function python(path: string, args: string[], input?: Buffer) {
  const result = spawnSync('python3', ['-I', '-S', '-BO', path, ...args], {
    cwd: checkout, encoding: 'utf8', input, timeout: 6500, killSignal: 'SIGKILL',
    maxBuffer: 256 * 1024, env: { PATH: process.env.PATH ?? '/usr/bin:/bin', LC_ALL: 'C.UTF-8' },
  });
  if (result.error) throw result.error;
  return result;
}

function pass(path: string, args: string[], input?: Buffer) {
  const r = python(path, args, input);
  expect(r.status, r.stderr).toBe(0);
  expect(r.stderr).toBe('');
  return r.stdout;
}

function heldPage(directory: string, leaf: string): Buffer {
  // Only the fixed roster above can reach this reader.
  if (!paths.includes(leaf)) throw new Error('Unknown mixed physical route');
  const fd = openSync(join(directory, 'dist', leaf), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const before = fstatSync(fd, { bigint: true });
    if (!before.isFile() || before.nlink !== 1n || before.size < 1n || before.size > 16_384n) {
      throw new Error('Invalid mixed physical HTML leaf');
    }
    const bytes = Buffer.alloc(Number(before.size) + 1);
    let at = 0;
    while (at < bytes.length) {
      const count = readSync(fd, bytes, at, bytes.length - at, null);
      if (count === 0) break;
      at += count;
    }
    const after = fstatSync(fd, { bigint: true });
    if (BigInt(at) !== before.size || before.size !== after.size || before.dev !== after.dev
        || before.ino !== after.ino || before.ctimeNs !== after.ctimeNs || before.mtimeNs !== after.mtimeNs) {
      throw new Error('Mixed physical HTML changed while held');
    }
    return bytes.subarray(0, at);
  } finally {
    closeSync(fd);
  }
}

const canonical = (value: unknown) => JSON.stringify(value, (_, node) =>
  node && typeof node === 'object' && !Array.isArray(node)
    ? Object.fromEntries(Object.keys(node).sort().map(key => [key, node[key]]))
    : node);

it('renders both latest private lanes together and checks the same TAR with native search in hosted CI', async () => {
  const facts = pinned('rule2-latest-source-facts.json', 1609,
    '7f520fda2d6864ecc7dd92948e463f20b7870f2e818707a02851f9aa1821ab3c');
  const tape = pinned('rule2-latest-source-tape.json', 3102,
    '943e50e1163c4e01b76b272ee5ccad246b094e97fb97d7dcb6304a9b81162bc3');
  const packetDigest = '493919d73b051f4728ba329fd556b28d3bde73fadc4e74d78d013505b71f3817';
  const latestRule2 = pinned('rule2-latest-typed-evidence.json', 2912, packetDigest);
  const latestRule8 = pinned('rule8-latest-private-source-expected.json', 3661,
    'b5f217e24cb011241db41b51721a8f949cb6fe9e96a86dbe3c07f7999dfc360b');
  const roster = pinned('appendix-current-native-pair.json', 907,
    'faae7cbb02a65d9aebdcbce93e678390e7f2db407b66b4b435a0576f1f569736');
  const sourcePair = JSON.parse(roster.raw);
  const rule2 = JSON.parse(latestRule2.raw);
  const rule8 = JSON.parse(latestRule8.raw);
  expect(sourcePair).toMatchObject({
    candidateOnly: true, releaseEligible: false, typedAdmission: false, edition: 'Online@119-162not155',
    member: 'usc18a.xml', ownerCount: 104, criminalRuleCount: 77,
  });
  expect(sourcePair.rows).toMatchObject([
    { owner: rule2.source.publisherId, identifier: rule2.source.identifier, route: rules[0],
      ordinal: rule2.source.ordinal, observationSha256: rule2.source.observationSha256 },
    { owner: rule8.selected.owner, identifier: rule8.selected.identifier, route: rules[1],
      ordinal: [2, 8, 7, 5], observationSha256: '32989316854e6d4716bf6ffea773e15338d4761a92d855f6f4133a37cc2c9b0a' },
  ]);
  expect(rule2.route + 'index.html').toBe(rules[0]);
  expect(rule8.route + 'index.html').toBe(rules[1]);
  expect(rule2.source.memberSha256).toBe(sourcePair.memberSha256);
  expect(rule8.selected.memberSha256).toBe(sourcePair.memberSha256);

  const fields = JSON.parse(facts.raw);
  const native = JSON.parse(tape.raw);
  expect(fields.roleFacts.map((r: {role: string}) => r.role)).toEqual(['num', 'heading', 'content', 'sourceCredit', 'notes']);
  const [creditId] = fields.roleFacts[3].ids;
  const [notesWrapper, ...noteIds] = fields.roleFacts[4].ids;
  const seal = {
    contextOwner: fields.parentIds[2], creditId, expectedFieldsSha256: sha(facts.raw),
    expectedTapeSha256: sha(tape.raw), label: native.directRoles[0][2] + native.directRoles[1][2],
    noteIds, notesWrapper, observationSha256: rule2.source.observationSha256,
    owner: fields.ownerId, packetBytes: 2912, packetSha256: packetDigest,
  };
  const appendix = {
    ['src/pages/' + rules[0].replace('index.html', 'index.astro')]:
      pinned('rule2-latest-static-test-route.astro', 3745,
        '31a8325d9c5b9afbb16e0e5553208d77b7fe83e26d0fb2e3adaaea4c7c2a7722').raw,
    ['src/pages/' + rules[1].replace('index.html', 'index.astro')]:
      pinned('rule8-latest-private-static-test-route.astro', 1736,
        '0b71d925b9ae814e494a6892eb88e57a260dd7d7d8bec6953bc1e44f83b2d30c').raw,
    'src/components/candidate/PrivateRule2TestOwnerLayout.astro':
      stagedLatestAppendixPairLayout(utf8.decode(readFileSync(layout))),
    'src/inputs/latest-rule2-packet.json': JSON.stringify(latestRule2.raw),
    'src/inputs/latest-rule2-seal.json': JSON.stringify(seal),
    'src/inputs/rule2-typed-evidence.json': JSON.stringify(latestRule8.raw),
  };
  const chapterFiles = JSON.parse(pass(fixture, ['--inputs'])) as Record<string, string>;
  const stage = (entries: Record<string, string>) => (_dir: string, put: (path: string, data: string) => void) => {
    for (const [path, data] of Object.entries(entries)) put(path, data);
  };
  const oldPaths = [chapter + 'index.html', ...statute];
  const baseline = new Map<string, string>();
  let indexedSource = '';
  withOnePrivateStaticRoute(chapter, stage(chapterFiles), (_raw, directory) => {
    indexedSource = pass(installer, [checkout, directory, '--emit-review-source']);
    for (const leaf of oldPaths) baseline.set(leaf, utf8.decode(heldPage(directory, leaf)));
  }, oldPaths);
  expect(sha(indexedSource)).toBe('c475d89488218304e0443a62390b7c3bc38d348e253a355ff7cbe19973845907');

  const merged = { ...chapterFiles, [statuteRoute]: indexedSource, ...appendix };
  expect(Object.keys(merged).length).toBe(Object.keys(chapterFiles).length + Object.keys(appendix).length);
  const pages = new Map<string, string>();
  let physicalRaw = '';
  withOnePrivateStaticRoute(chapter, stage(merged), (_raw, directory) => {
    const measured = new Map<string, { bytes: number; sha256: string }>();
    for (const leaf of paths) {
      const raw = heldPage(directory, leaf);
      const html = utf8.decode(raw);
      measured.set(leaf, { bytes: raw.length, sha256: sha(raw) });
      pages.set(leaf, html);
      if (statute.includes(leaf)) {
        const marker = '<article data-pagefind-body ';
        expect(html.split(marker)).toHaveLength(2);
        expect(html.replace(marker, '<article ')).toBe(baseline.get(leaf));
      } else {
        expect(html).not.toContain('data-pagefind-body');
        if (leaf === oldPaths[0]) expect(html).toBe(baseline.get(leaf));
      }
      if (leaf === rules[0]) {
        expect(pass(reader, ['--latest-source-tape', facts.path, tape.path], raw))
          .toBe('exact latest private Rule 2 source-derived physical readback; no search or release\n');
      } else if (leaf === rules[1]) {
        expect(pass(reader, [latestRule8.path, '--current-rule8-bookmarks'], raw))
          .toBe('exact owned Appendix candidate bookmark semantic DOM; lexical law/Credit/Notes; no search or release\n');
        const changed = html.replace('datetime="2002-04-29"', 'datetime="2002-04-28"');
        expect(changed.length).toBe(html.length);
        expect(changed).not.toBe(html);
        const red = python(reader, [latestRule8.path, '--current-rule8-bookmarks'], Buffer.from(changed));
        expect(red.status).toBe(1);
        expect(red.stdout).toBe('');
        expect(red.stderr).toContain('wrong physical candidate Credit lane');
      }
    }
    physicalRaw = canonical({
      profile: 'private-current-ch2-appendix-mixed-physical-readback/v1', edition: 'pl-119-162not155',
      capsuleSha256: sha(chapterFiles['src/inputs/capsule.json']!),
      installationSha256: sha(chapterFiles['src/inputs/source-notes-grant.json']!),
      routeSha256: sha(indexedSource), pages: Object.fromEntries(measured),
    });
    expect(Buffer.byteLength(physicalRaw)).toBe(1957);
    expect(sha(physicalRaw)).toBe(physicalPin);
  }, paths);
  if (canRunChapterNative) await verifyNativeAndArchive(Object.fromEntries(pages), physicalRaw);
}, 75_000);

async function verifyNativeAndArchive(pages: Record<string, string>, physicalRaw: string) {
  const oracleRaw = utf8.decode(readFileSync(new URL('title9-chapter2-current-search-expected.json', cases)));
  expect(sha(oracleRaw)).toBe(oraclePin);
  const { report: nativeRaw, assetPacket } = await runCurrentChapterAppendixPairNative(
    canonical({ oracleRaw, checkedReadbackRaw: physicalRaw, pages }), physicalPin, true);
  const native = JSON.parse(nativeRaw);
  const urls = statute.map(path => '/us-code-tracker/' + path.replace(/index\.html$/, ''));
  expect(native).toMatchObject({
    version: '1.5.2', candidateOnly: true, releaseEligible: false,
    evidenceScope: 'private-current-ch2-appendix-fresh-native-only/v1', physicalReceiptSha256: physicalPin,
    nativeUrls: urls,
  });
  expect(native.queries).toEqual({
    operative201: [urls[0]], operative207: [urls[6]], excludedCredit201: [], excludedRule2: [], excludedRule8: [],
  });
  const nativePin = sha(nativeRaw);
  const receiptRaw = canonical({
    schema: 'usct.private-current-ch2-appendix-mixed-tar-receipt/v1', edition: 'pl-119-162not155',
    candidateOnly: true, releaseEligible: false, oracleSha256: oraclePin,
    html: JSON.parse(physicalRaw).pages, assets: native.assetManifest, nativeUrls: urls,
    nativeResultSha256: nativePin, physicalReceiptSha256: physicalPin,
  });
  expect(sha(receiptRaw)).toBe(joinPin);

  const directory = mkdtempSync(join(tmpdir(), 'civic-private-current-ch2-appendix-tar-'));
  try {
    writeFileSync(join(directory, 'asset-packet.bin'), assetPacket, { flag:'wx', mode:0o600 });
    writeFileSync(join(directory, 'candidate-input.json'), JSON.stringify({
      pages, physicalRaw, nativeRaw, receiptRaw,
    }), { flag:'wx', mode:0o600 });
    const archive = JSON.parse(pass(tarCheck, [directory, physicalPin, nativePin, joinPin]));
    expect(archive).toMatchObject({
      candidateOnly: true, releaseEligible: false, liveAdmissionChecked: false, nativeRuntimeReexecuted: false,
      htmlFiles: 11, statuteFiles: 8, assetFiles: 22, sourceCheckedAppendixFiles: 2, archiveBytes: 727040,
      archiveSha256: archivePin, expectedReceiptSha256: joinPin,
      negativeCases: ['extraNoindex', 'missingWasm', 'nonzeroTrailer', 'sameWidthAppendix',
        'sameWidthIndex', 'selfRepinnedJoin', 'unalignedTrailer', 'wrongPriorNativePin'],
    });
  } finally {
    rmSync(directory, { recursive:true, force:true });
  }

  // Exercise the native owner check with one real Appendix page intentionally made indexable.
  // This altered transport hash is local only; it must never be used as a source or TAR receipt.
  const rule = rules[1];
  const marker = '<article data-pagefind-ignore="all" ';
  expect(pages[rule]!.split(marker)).toHaveLength(2);
  expect(pages[rule]).toContain('noindex,nofollow');
  const phantom = { ...pages,
    [rule]: pages[rule]!.replace(marker, '<article data-pagefind-body ').replace('noindex,nofollow', 'index,follow'),
  };
  const transport = JSON.parse(physicalRaw);
  transport.pages[rule] = { bytes: Buffer.byteLength(phantom[rule]), sha256: sha(phantom[rule]) };
  const phantomRaw = canonical(transport);
  await expect(runCurrentChapterAppendixPairNative(canonical({
    oracleRaw, checkedReadbackRaw: phantomRaw, pages: phantom,
  }), sha(phantomRaw), false)).rejects.toThrow(/^Native snapshot worker failed: 1 null (?![\s\S]*AggregateError)[\s\S]*AssertionError \[ERR_ASSERTION\]: native index escaped exact approved owner count/);
}
