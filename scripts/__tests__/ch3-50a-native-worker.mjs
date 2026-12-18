import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  closeSync, constants, fchmodSync, fstatSync, openSync, readFileSync,
  readSync, realpathSync, writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';

const H = bytes => createHash('sha256').update(bytes).digest('hex');
const ordered = xs => [...xs].sort();
const origin = 'https://inert.invalid/pagefind/';
const base = '/us-code-tracker/';
const chunks = [];
let inputBytes = 0;
for await (const b of process.stdin) {
  inputBytes += b.length;
  assert(inputBytes <= 128 * 1024, 'input cap');
  chunks.push(b);
}
const r = JSON.parse(Buffer.concat(chunks).toString());
assert.deepEqual(ordered(Object.keys(r)), ['manifest','seed','web']);
assert.equal(typeof r.manifest, 'string');
assert.equal(typeof r.seed, 'string');
assert.equal(Buffer.byteLength(r.manifest), 3573);
assert.equal(H(r.manifest), 'c6e2ee4c38765182e8871415f83e36807c68fe2edc509ca5de1d069fa5e27f3e');
const fresh = process.argv[3] === '--fresh-static-verified';
assert.equal(process.argv.length, fresh ? 4 : 3, 'expected a parent-owned native directory and closed fixture mode');
if (!fresh) {
  assert.equal(Buffer.byteLength(r.seed), 28513);
  assert.equal(H(r.seed), '5ed9bfd8b95a3393cd509b9bc159fbfd5f6ea8ee2d864f02332ec254febb25cd');
}
const m = JSON.parse(r.manifest);
const packet = JSON.parse(r.seed);
if (fresh) {
  assert.deepEqual(ordered(Object.keys(packet)), ['checkedReadback','pages','profile','sourceWitness']);
  assert.equal(packet.profile, 'private-nine-page-ch3-50a-fresh-static-fixture/v1');
  assert.deepEqual(ordered(Object.keys(packet.sourceWitness)), ['capsule','envelope','noticeMemberSha256']);
  const canonical = value => JSON.stringify(value, (_, node) =>
    node && typeof node === 'object' && !Array.isArray(node)
      ? Object.fromEntries(Object.entries(node).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0))
      : node);
  assert.equal(H(canonical(packet.sourceWitness.capsule)), 'eb9df94df7da8e25bc1894b1e204ea5207fb6e915b73c66953f9bdc917560ee8');
  assert.equal(H(canonical(packet.sourceWitness.envelope)), '99a358a66c8258d8c090392b8f4ad15580cce1f707678bf0e83b009b506af806');
  assert.equal(packet.sourceWitness.noticeMemberSha256, 'bd9b68af0fcc8d90752ab1c7a7792fdccb3fddaec4e89f3e9672e36c5624c62b');
} else {
  assert.deepEqual(ordered(Object.keys(packet)), ['pages','profile']);
  assert.equal(packet.profile, m.profile);
}
const seed = packet.pages;
assert.equal(m.base, base);
assert.equal(m.assetBase, origin);
assert.equal(m.releaseEligible, false);
assert.equal(m.searchExecuted, false);
assert.equal(m.stageEligible, false);
assert.equal(m.profile, 'private-nine-page-ch3-50a-detached-diagnostic-input/v1');
assert.deepEqual(ordered(Object.keys(m.queries)), ['exclude','require']);
assert.deepEqual(ordered(Object.keys(m.queries.require)), ['citizens','june']);
assert.deepEqual(ordered(Object.keys(m.queries.exclude)), ['notice','october']);
assert.equal(m.rows.length, 9);
const paths = ordered(m.rows.map(row => row.path));
assert.deepEqual(ordered(Object.keys(seed)), paths);
if (fresh) assert.deepEqual(ordered(Object.keys(packet.checkedReadback)), paths, 'fresh checker receipt roster');
const seen = new Set();
const registered = [];
const freshPageBytes = {};
let freshTotal = 0;
for (const row of m.rows) {
  const role = /^statute\/title-9\/chapter-3\/section-30[1-7]\/index\.html$/.test(row.path) ? 'statute'
    : row.path === 'browse/title-9/chapter-3/index.html' ? 'browse'
    : row.path === 'appendix/pl-119-154/title-50a/index.html' ? 'notice' : null;
  assert(role !== null && row.role === role, 'unexpected role or path');
  const href = base + row.path.slice(0, -'index.html'.length);
  assert.equal(row.url, href);
  assert(!seen.has(href), 'duplicate canonical URL');
  seen.add(href);
  assert.equal(typeof seed[row.path], 'string');
  if (fresh) {
    // The manifest fixes source scope, roles and oracle, not the new byte hashes.
    // The caller already ran the physical source/graph witnesses on these pages.
    const bytes = Buffer.byteLength(seed[row.path]);
    assert(bytes > 0 && bytes <= 16 * 1024 && (freshTotal += bytes) <= 96 * 1024, 'fresh member budget');
    const physical = { bytes, sha256:H(seed[row.path]) };
    assert.deepEqual(packet.checkedReadback[row.path], physical, 'fresh checker receipt differs from raw input: '+row.path);
    freshPageBytes[row.path] = physical;
  } else {
    assert.equal(Buffer.byteLength(seed[row.path]), row.bytes);
    assert.equal(H(seed[row.path]), row.sha256);
  }
  if (role === 'statute') registered.push(href);
}
assert.deepEqual(ordered(registered), ordered(m.expectedResultUrls));
assert.deepEqual(ordered([...seen].filter(url => !registered.includes(url))), ordered(m.neverIndex));

const pkgDir = realpathSync(join(dirname(r.web), 'node_modules', 'pagefind'));
const meta = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));
assert.equal(meta.name, 'pagefind');
assert.equal(meta.version, '1.5.2');
assert.equal(meta.exports['.'].import, './lib/index.js');
const path = join(pkgDir, 'lib', 'index.js');
assert.equal(process.platform + '/' + process.arch, 'linux/x64');
const nativeDir = realpathSync(join(dirname(pkgDir), '@pagefind', 'linux-x64'));
const nativeMetaBytes = readFileSync(join(nativeDir, 'package.json'));
assert.equal(H(nativeMetaBytes), 'b31a680b61cf819253f1e3cdbedd4f2da47e31c26e88efc8e636585f233dfb9f');
const nativeMeta = JSON.parse(nativeMetaBytes.toString('utf8'));
assert.equal(nativeMeta.name, '@pagefind/linux-x64');
assert.equal(nativeMeta.version, '1.5.2');
// Inspect and read one open descriptor; never launch the original path.
const size = 58_802_000;
const verified = Buffer.alloc(size);
const source = openSync(join(nativeDir, 'bin', 'pagefind_extended'),
  constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
try {
  const st = fstatSync(source);
  assert(st.isFile(), 'installed native binary must be a regular file');
  assert.equal(st.size, size);
  let offset = 0;
  while (offset < size) {
    const count = readSync(source, verified, offset, size - offset, offset);
    assert(count > 0, 'installed native binary ended early');
    offset += count;
  }
  assert.equal(readSync(source, Buffer.alloc(1), 0, 1, size), 0, 'installed native binary has trailing bytes');
  assert.equal(H(verified), '70cb6d23d6508bb18e77fd5403e99d7ede0ae9d2eef1ab9f049411e0c12ec380');
} finally {
  closeSync(source);
}
// The parent owns this fresh private directory and cleans it after the run.
const bin = join(process.argv[2], 'pagefind_extended');
const output = openSync(bin,
  constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
try {
  writeFileSync(output, verified);
  fchmodSync(output, 0o500);
} finally {
  closeSync(output);
}
// Only the verified private copy may run; no downloads or search via PATH.
process.env.PAGEFIND_EXTENDED_BINARY_PATH = bin;
globalThis.fetch = () => { throw Error('Network is not part of this test'); };
const pf = await import(pathToFileURL(path));
const assets = new Map();
let index;
try {
  const created = await pf.createIndex();
  index = created.index;
  assert(index && created.errors.length === 0, 'native createIndex');
  for (const row of m.rows) {
    const add = await index.addHTMLFile({ sourcePath: row.path, content: seed[row.path] });
    assert.equal(add.errors.length, 0, 'native file rejected: ' + row.path);
  }
  // addHTMLFile may report ownerless URLs before native global marker filtering.
  const result = await index.getFiles();
  assert.equal(result.errors.length, 0);
  assert(result.files.length > 7 && result.files.length <= 64, 'asset count');
  let total = 0;
  const stock = new Set('pagefind-highlight.js pagefind-worker.js pagefind-ui.js pagefind-ui.css pagefind-modular-ui.js pagefind-modular-ui.css pagefind-component-ui.js pagefind-component-ui.css'.split(' '));
  for (const f of result.files) {
    const k = f.path.replace(/^\.\//,'').replace(/^pagefind\//,'');
    assert(!assets.has(k) && (stock.has(k) || /^(?:pagefind-entry\.json|pagefind\.js|wasm\.(?:en|unknown)\.pagefind|pagefind\.en_[0-9a-f]{1,32}\.pf_meta|(?:fragment|index)\/en_[0-9a-f]{1,32}\.pf_(?:fragment|index))$/.test(k)), 'native asset path: ' + f.path);
    assert(!k.startsWith('fragment/') || k.endsWith('.pf_fragment'));
    assert(!k.startsWith('index/') || k.endsWith('.pf_index'));
    const data = Buffer.from(f.content);
    total += data.length;
    assert(data.length > 0 && data.length <= 256 * 1024 && total <= 2 * 1024 * 1024, 'asset cap');
    assets.set(k, data);
  }
} finally {
  try { if (index) await index.deleteIndex(); } finally { await pf.close(); }
}

const runtime = {
  'pagefind.js': '252d272bd34d483d19a752060f6a065114d15ab12c42d8f905ca565e2768a009',
  'wasm.en.pagefind': 'bb16c9e6d3d214d4d05cccca51df7b487b86b3657318da767f6ca9e0a2e7259d',
  'wasm.unknown.pagefind': '3a74cefceacd066e8d3bc8c52e7bc1c869544ca3d9031b44a9b7136356d5d7f4',
};
for (const [k,digest] of Object.entries(runtime)) assert.equal(H(assets.get(k)), digest);
const decode = bytes => new TextDecoder('utf-8', {fatal:true}).decode(bytes);
const carrier = (b, cap) => {
  const raw = gunzipSync(b, { maxOutputLength: cap });
  assert.equal(raw.subarray(0, 12).toString('ascii'), 'pagefind_dcd');
  assert(raw.length > 12);
  return raw.subarray(12);
};
const entry = JSON.parse(decode(assets.get('pagefind-entry.json')));
assert.equal(entry.version,'1.5.2');
assert.deepEqual(Object.keys(entry.languages), ['en']);
const en = entry.languages.en;
assert.equal(en.wasm, 'en');
assert.equal(en.page_count, 7);
const nativeUrls = [];
let shards = 0;
const metaPaths = [];
for (const [k,b] of assets) {
  if (k.startsWith('fragment/')) {
    const fr = JSON.parse(decode(carrier(b, 80 * 1024)));
    assert(typeof fr.url === 'string' && fr.url.startsWith('/statute/'));
    nativeUrls.push(base + fr.url.slice(1));
  }
  if (k.startsWith('index/')) { carrier(b,256*1024); shards++; }
  if (k.endsWith('.pf_meta')) { carrier(b,256*1024); metaPaths.push(k); }
}
assert(shards > 0);
assert.deepEqual(metaPaths, ['pagefind.' + en.hash + '.pf_meta']);
assert.deepEqual(ordered(nativeUrls), ordered(registered), 'exact native fragment URLs/uniqueness');

let requests = 0;
const loaded = new Set();
globalThis.location = new URL(origin);
globalThis.fetch = async request => {
  const h = typeof request === 'string' ? request : request.href ?? request.url;
  assert(typeof h === 'string' && h.startsWith(origin) && ++requests <= 128, 'foreign/excessive asset request');
  const k = h.slice(origin.length).replace(/^pagefind-entry\.json\?ts=\d+$/, 'pagefind-entry.json');
  assert(assets.has(k) && /^(?:pagefind-entry\.json|wasm\.en\.pagefind|pagefind\.en_[0-9a-f]{1,32}\.pf_meta|fragment\/en_[0-9a-f]{1,32}\.pf_fragment|index\/en_[0-9a-f]{1,32}\.pf_index)$/.test(k), 'unapproved asset request');
  loaded.add(k);
  return new Response(assets.get(k), { headers: { 'Content-Type':'application/octet-stream' } });
};
const { createInstance } = await import('data:text/javascript;base64,'+assets.get('pagefind.js').toString('base64'));
const q = createInstance({basePath:origin,baseUrl:base});
const queries = {};
try {
  for (const [type, cases] of Object.entries(m.queries)) {
    for (const [name, row] of Object.entries(cases)) {
      const batch = await q.search('"'+row.phrase+'"');
      assert(batch.results.length <= 7);
      const urls = await Promise.all(batch.results.map(async item => (await item.data()).url));
      assert(new Set(urls).size === urls.length && urls.every(url => registered.includes(url)), 'query escaped native owner scope');
      assert.equal(urls.includes(row.route), type === 'require', 'query membership: '+name);
      queries[name] = urls;
    }
  }
} finally { await q.destroy(); }
assert(requests > 0 && loaded.has('pagefind-entry.json'));
const assetManifest = Object.fromEntries(ordered(assets.keys()).map(k => [k, { bytes:assets.get(k).length, sha256:H(assets.get(k)) }]));
console.log(JSON.stringify({
  evidenceScope:fresh?'private-fresh-static-native-fixture-only':'private-frozen-native-snapshot-only',
  version:entry.version,nativeUrls:ordered(nativeUrls),queries,assetManifest,loaded:ordered(loaded),requests,
  ...(fresh ? { freshPageBytes } : {}),releaseEligible:false
}));
