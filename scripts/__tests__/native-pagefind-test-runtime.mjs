// Closed test-only host for pinned native search and its bounded backend lifecycle.
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  closeSync, constants, createWriteStream, fchmodSync, fstatSync, mkdirSync, openSync,
  readSync, realpathSync, writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';

const H = bytes => createHash('sha256').update(bytes).digest('hex');
const ordered = xs => [...xs].sort();
const origin = 'https://inert.invalid/pagefind/';
const base = '/us-code-tracker/';
async function boundedInput() {
  const chunks = []; let inputBytes = 0;
  for await (const b of process.stdin) {
    inputBytes += b.length;
    assert(inputBytes <= 128 * 1024, 'input cap'); chunks.push(b);
  }
  return JSON.parse(Buffer.concat(chunks).toString());
}

export async function runLegacyCh3And50A(nativeDirectory, freshFlag) {
  const r = await boundedInput();
  assert.deepEqual(ordered(Object.keys(r)), ['manifest','seed','web']);
  assert.equal(typeof r.manifest, 'string');
  assert.equal(typeof r.seed, 'string');
  assert.equal(Buffer.byteLength(r.manifest), 3573);
  assert.equal(H(r.manifest), 'c6e2ee4c38765182e8871415f83e36807c68fe2edc509ca5de1d069fa5e27f3e');
  const fresh = freshFlag === '--fresh-static-verified';
  assert(fresh || freshFlag === undefined, 'unexpected legacy fixture mode');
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
  const querySpecs = Object.entries(m.queries).flatMap(([type, cases]) =>
    Object.entries(cases).map(([key,row]) => ({key,phrase:row.phrase,route:row.route,
      present:type==='require',policy:'legacy-membership'})));
  const observed = await native({nativeDirectory,webPackage:r.web,rows:m.rows,seed,registered,querySpecs,strictCurrent:false});
  return {
    evidenceScope:fresh?'private-fresh-static-native-fixture-only':'private-frozen-native-snapshot-only',
    ...observed, ...(fresh ? { freshPageBytes } : {}),releaseEligible:false,
  };
}

export async function runCurrentCh2(nativeDirectory, physicalReceiptPin, webPackage, retainAssets = false, scope = 'ch2') {
  assert(scope === 'ch2' || scope === 'ch2-appendix-pair', 'unsupported current native scope');
  const appendixPair = scope === 'ch2-appendix-pair';
  const r = await boundedInput();
  assert.deepEqual(ordered(Object.keys(r)), ['checkedReadbackRaw','oracleRaw','pages']);
  assert.match(physicalReceiptPin, /^[a-f0-9]{64}$/);
  assert.equal(typeof r.oracleRaw, 'string');
  assert.equal(H(r.oracleRaw), '8fb6960db1e1469323daabe93915d308c4a67389255413b025dea58e00b461a8');
  assert.equal(typeof r.checkedReadbackRaw, 'string');
  assert(Buffer.byteLength(r.checkedReadbackRaw) <= 16 * 1024);
  assert.equal(H(r.checkedReadbackRaw), physicalReceiptPin, 'detached physical receipt pin mismatch');
  const oracle = JSON.parse(r.oracleRaw);
  const receipt = JSON.parse(r.checkedReadbackRaw);
  assert.equal(oracle.schema, 'usct.private-pl119-162not155-ch2-search-expected/v1');
  assert.equal(oracle.edition, 'pl-119-162not155');
  assert.equal(oracle.candidateOnly, true);
  assert.equal(oracle.releaseEligible, false);
  assert.deepEqual(ordered(Object.keys(receipt)), ['capsuleSha256','edition','installationSha256','pages','profile','routeSha256']);
  assert.equal(receipt.profile, appendixPair ? 'private-current-ch2-appendix-mixed-physical-readback/v1'
    : 'private-ch2-current-positive-physical-readback/v1');
  assert.equal(receipt.edition, oracle.edition);
  assert.equal(receipt.capsuleSha256, oracle.approvedCandidateInputCapsuleRawSha256);
  assert.equal(receipt.installationSha256, '69b198f4e9d10f2abdbdc7bd8babc7c5937d368f87036b55d330dbfe7edbacfa');
  assert.equal(receipt.routeSha256, 'c475d89488218304e0443a62390b7c3bc38d348e253a355ff7cbe19973845907');
  const registered = Array.from({length:8}, (_,i) => base+'statute/title-9/chapter-2/section-'+(201+i)+'/');
  assert.deepEqual(oracle.owners.map(row => row.url), registered);
  const held = base+'statute/title-42/chapter-21/section-1985/';
  const browse = base+'browse/title-9/chapter-2/';
  const oldNoindex = base+'statute/title-42/chapter-21/section-1983/';
  assert.deepEqual(oracle.neverIndex, [browse, oldNoindex, held]);
  const appendix = base+'appendix/pl-119-162not155/title-18a/criminal-procedure/';
  const excluded = appendixPair ? [browse, appendix+'rule-2/', appendix+'rule-8/'] : [browse, oldNoindex];
  const seed = r.pages;
  const m = {rows: [...registered, ...excluded].map(url=>({path:url.slice(base.length)+'index.html'}))};
  const paths = ordered(m.rows.map(row=>row.path));
  assert.deepEqual(ordered(Object.keys(seed)), paths);
  assert.deepEqual(ordered(Object.keys(receipt.pages)), paths);
  const freshPageBytes = {};
  let totalHtml = 0;
  for (const {path: leaf} of m.rows) {
    const html = seed[leaf];
    assert.equal(typeof html, 'string');
    const bytes = Buffer.byteLength(html);
    assert(bytes > 0 && bytes <= 16 * 1024 && (totalHtml += bytes) <= 96 * 1024);
    const physical = {bytes, sha256:H(html)};
    assert.deepEqual(receipt.pages[leaf], physical, 'physical receipt differs from submitted HTML');
    freshPageBytes[leaf] = physical;
  }
  if (!appendixPair) {
    assert.deepEqual(freshPageBytes[m.rows[9].path], {bytes:4931,sha256:'ab7d58562d0af977037e7ff88fe4b720044d3f012e950ca45a140669dbb3403a'});
  }
  const names = ['operative201','operative207','excludedCredit201','excludedTitle42'];
  assert.equal(oracle.queries.length,names.length);
  const querySpecs = oracle.queries.map((row,i)=>{
    assert(Object.hasOwn(row,'include') !== Object.hasOwn(row,'exclude'));
    return {key:names[i],phrase:row.phrase,urls:row.include ?? [],policy:'current-exact'};
  });
  if (appendixPair) {
    // Title 42 is no longer a rendered noindex control in this profile.
    querySpecs.pop();
    querySpecs.push({key:'excludedRule2',phrase:'eliminate unjustifiable expense and delay',urls:[],policy:'current-exact'},
      {key:'excludedRule8',phrase:'Joinder of Offenses or Defendants',urls:[],policy:'current-exact'});
  }
  const observed=await native({nativeDirectory,webPackage,rows:m.rows,seed,registered,querySpecs,strictCurrent:true,retainAssets});
  return {evidenceScope:appendixPair ? 'private-current-ch2-appendix-fresh-native-only/v1' : 'private-current-ch2-fresh-static-native-fixture-only',
    ...observed,freshPageBytes,physicalReceiptSha256:physicalReceiptPin,candidateOnly:true,releaseEligible:false};
}


/** Pinned Pagefind starts the verified service synchronously inside createIndex(). */
export function startWithObservedNativeBackend(binary, start, observe) {
  assert(typeof binary === 'string' && isAbsolute(binary), 'expected verified native executable path');
  const spawn = childProcess.spawn;
  let spawned = false;
  childProcess.spawn = function (file, args, options) {
    assert(!spawned && file === binary, 'unexpected Pagefind service launch');
    assert.deepEqual(args, ['--service'], 'unexpected Pagefind service arguments');
    spawned = true;
    const backend = spawn.call(this, file, args, options);
    observe(new Promise(resolve => backend.once('close', (code, signal) => resolve({code, signal}))));
    return backend;
  };
  try {
    return start();
  } finally {
    childProcess.spawn = spawn;
  }
}

/** The pinned library's public close() unrefs, kills and returns without waiting. */
export async function awaitNativeBackendClose(closed) {
  let timer;
  try {
    // Deliberately referenced: Pagefind unrefs its child and stdio before close.
    const {code, signal} = await Promise.race([closed, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Verified Pagefind backend close deadline')), 2500);
    })]);
    assert((code === 0 && signal === null) || (code === null && signal === 'SIGTERM'),
      'Verified Pagefind backend exited unexpectedly');
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function native({nativeDirectory,webPackage,rows,seed,registered,querySpecs,strictCurrent,retainAssets=false}) {
  // The trusted parent supplies the exact installed dependency anchor and an
  // exclusive scratch directory, with separate OS/process supervision.
  const pkgDir = realpathSync(join(dirname(webPackage), 'node_modules', 'pagefind'));
  function readHeld(path, digest, cap) {
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const st = fstatSync(fd, {bigint:true});
      assert(st.isFile() && st.size > 0n && st.size <= BigInt(cap));
      const raw = Buffer.alloc(Number(st.size) + 1);
      let at = 0;
      while (at < raw.length) {
        const count = readSync(fd, raw, at, raw.length-at, at);
        if (!count) break;
        at += count;
      }
      const after = fstatSync(fd, {bigint:true});
      assert.equal(at, Number(st.size));
      for (const k of ['dev','ino','size','mtimeNs','ctimeNs']) assert.equal(after[k], st[k]);
      const bytes = raw.subarray(0, at);
      assert.equal(H(bytes), digest);
      return bytes;
    } finally { closeSync(fd); }
  }
  const verifiedMeta = readHeld(join(pkgDir,'package.json'),
    'd7d3b49b1e21d3d1efa63661f34ad69a8084ac68ff3678288dff925494bc0acd',32*1024);
  const meta = JSON.parse(verifiedMeta);
  assert.equal(meta.name, 'pagefind');
  assert.equal(meta.version, '1.5.2');
  assert.equal(meta.type, 'module');
  assert.equal(meta.exports['.'].import, './lib/index.js');
  const modules = {
    'index.js':'fca67a33b7c6458d471da7b5d46edcfb7cf7e35516914aecaa9f43a3af955ad2',
    'service.js':'14d80b6108f6c51646a005fcaf4f4c9d5e2fca1c4f2c1db2a7c17cae28d14c3d',
    'encoding.js':'58ba50976a0693c84842becb3f1cb9db41d738b2074fa38522a24382292d7847',
    'resolveBinary.js':'a8ecab0ab276e9306a3f9e285d5d14a4ace421bf70c03c390f4061032d53cf6f',
  };
  const esm = Object.entries(modules).map(([name, digest])=>[name, readHeld(join(pkgDir,'lib',name),digest,64*1024)]);
  assert.equal(process.platform + '/' + process.arch, 'linux/x64');
  const nativeDir = realpathSync(join(dirname(pkgDir), '@pagefind', 'linux-x64'));
  const nativeMetaBytes = readHeld(join(nativeDir,'package.json'),
    'b31a680b61cf819253f1e3cdbedd4f2da47e31c26e88efc8e636585f233dfb9f',32*1024);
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
  const bin = join(nativeDirectory, 'pagefind_extended');
  const output = openSync(bin,
    constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
  try {
    writeFileSync(output, verified);
    fchmodSync(output, 0o500);
  } finally {
    closeSync(output);
  }
  const copy = join(nativeDirectory, 'verified-esm');
  mkdirSync(copy, {mode:0o700});
  mkdirSync(join(copy,'lib'), {mode:0o700});
  function save(path, raw) {
    const fd = openSync(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
    try { writeFileSync(fd, raw); fchmodSync(fd, 0o400); } finally { closeSync(fd); }
  }
  save(join(copy,'package.json'),verifiedMeta);
  for (const [name,raw] of esm) save(join(copy,'lib',name),raw);
  // Only verified private copies are loaded; this fetch trap is application
  // scope, not all-socket isolation. The parent owns process/egress controls.
  process.env.PAGEFIND_EXTENDED_BINARY_PATH = bin;
  globalThis.fetch = () => { throw Error('No host fetch permitted in this consumer'); };
  const pf = await import(pathToFileURL(join(copy,'lib','index.js')));
  const assets = new Map();
  let index;
  let backendClosed;
  let indexingFailure;
  try {
    const created = await startWithObservedNativeBackend(bin, () => pf.createIndex(),
      closed => { backendClosed = closed; });
    assert(backendClosed, 'pinned Pagefind did not expose its service child');
    index = created.index;
    assert(index && created.errors.length === 0, 'native createIndex');
    for (const row of rows) {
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
  } catch (error) {
    indexingFailure = {error};
    throw error;
  } finally {
    const teardown = [];
    try { if (index) await index.deleteIndex(); } catch (error) { teardown.push(error); }
    try { await pf.close(); } catch (error) { teardown.push(error); }
    try { if (backendClosed) await awaitNativeBackendClose(backendClosed); } catch (error) { teardown.push(error); }
    if (teardown.length) {
      throw new AggregateError(indexingFailure ? [indexingFailure.error, ...teardown] : teardown,
        indexingFailure ? 'Native indexing and backend cleanup failed' : 'Verified native backend cleanup failed');
    }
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
  assert.equal(en.page_count, registered.length, 'native index escaped exact approved owner count');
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
    for (const spec of querySpecs) {
      const batch = await q.search('"'+spec.phrase+'"');
      assert(batch.results.length <= registered.length);
      const urls = await Promise.all(batch.results.map(async item => (await item.data()).url));
      assert(new Set(urls).size === urls.length && urls.every(url => registered.includes(url)),
             'query escaped native owner scope');
      if (spec.policy === 'legacy-membership') {
        assert.equal(urls.includes(spec.route), spec.present, 'query membership: '+spec.key);
      } else {
        assert(spec.policy === 'current-exact');
        assert.deepEqual(urls, spec.urls, 'exact query scope: '+spec.key);
      }
      queries[spec.key] = urls;
    }
  } finally { await q.destroy(); }
  assert(requests > 0 && loaded.has('pagefind-entry.json'));
  if (strictCurrent) {
    assert(loaded.has('wasm.en.pagefind') && loaded.has(metaPaths[0])
      && [...loaded].some(k=>k.startsWith('index/')) && [...loaded].some(k=>k.startsWith('fragment/')),
      'exact native runtime asset classes not observed');
  }
  const assetManifest = Object.fromEntries(ordered(assets.keys()).map(k => [k, { bytes:assets.get(k).length, sha256:H(assets.get(k)) }]));
  if (retainAssets) {
    assert(strictCurrent);
    // One fixed inherited pipe, after all physical/semantic/runtime checks.
    // The default and legacy stdout JSON are unchanged.
    const keys = ordered(assets.keys());
    const header = Buffer.from(JSON.stringify(keys.map(name => ({
      name, bytes:assetManifest[name].bytes, sha256:assetManifest[name].sha256,
    }))));
    assert(header.length <= 16 * 1024);
    const prefix = Buffer.alloc(4);
    prefix.writeUInt32BE(header.length);
    const capsule = Buffer.concat([prefix, header, ...keys.map(name => assets.get(name))]);
    assert(capsule.length <= 2 * 1024 * 1024 + 16 * 1024 + 4);
    await new Promise((resolve, reject) => {
      const pipe = createWriteStream('', {fd:3, autoClose:false});
      pipe.once('error', reject);
      pipe.end(capsule, resolve);
    });
  }
  return {version:entry.version,nativeUrls:ordered(nativeUrls),queries,assetManifest,loaded:ordered(loaded),requests};
}
