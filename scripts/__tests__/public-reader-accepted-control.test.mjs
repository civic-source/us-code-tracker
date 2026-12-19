import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync,
  readdirSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'vitest';

const root = fileURLToPath(new URL('../../', import.meta.url));
const app = 'apps/web';
const originalApp = join(root, app);
const route = 'src/pages/statute/[...slug].astro';
const receipt = 'public/publication-receipt.json';
const fixture = JSON.parse(readFileSync(new URL(
  './fixtures/genuine-olrc/accepted-control-15usc7.json', import.meta.url,
), 'utf8'));
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const pagefindBase = new URL('https://private-control.invalid/pagefind/');
const archiveLimit = 16 * 1024 * 1024;
const withdrawnSlug = 'title-18/chapter-47/section-1001';

function run(cmd, args, cwd, env, { timeout = 12_000, maxBuffer = 512 * 1024, input } = {}) {
  try {
    return execFileSync(cmd, args, { cwd, env, timeout, maxBuffer, input,
      stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
  } catch (error) {
    throw new Error(`${cmd} ${args.join(' ')} failed: ${error.stderr?.toString() || error.message}`, { cause: error });
  }
}

function stageApp(web, env, withdrawnMarkdown) {
  const paths = run('git', ['ls-files', '-z', '--', app], root, env).toString().split('\0').filter(Boolean);
  assert(paths.includes(`${app}/${route}`));
  assert(paths.length < 1_024);
  let bytes = 0;
  for (const path of paths) {
    if (path === `${app}/content-data` || path.startsWith(`${app}/content-data/`)) continue;
    const rel = path.slice(app.length + 1);
    // The separate route-index endpoint requires pristine complete accepted data Git custody.
    // It remains unchanged and outside this two-route private regression scope.
    if (rel.startsWith('src/pages/') && rel !== route && rel !== 'src/pages/index.astro') continue;
    const input = join(root, path);
    const stat = lstatSync(input);
    assert(stat.isFile(), `Unexpected app input: ${path}`);
    bytes += stat.size;
    assert(bytes < 16 * 1024 * 1024, 'Bounded first-party source/assets');
    const output = join(web, rel);
    mkdirSync(dirname(output), { recursive: true });
    copyFileSync(input, output);
  }
  const modules = join(web, 'node_modules');
  mkdirSync(modules);
  // Share installed packages, not the checkout's writable .astro or Vite caches.
  for (const name of readdirSync(join(originalApp, 'node_modules'))) {
    if (!name.startsWith('.')) symlinkSync(join(originalApp, 'node_modules', name), join(modules, name));
  }
  for (const folder of [
    'statutes/title-15/chapter-1', 'statutes/title-18/chapter-47', 'annotations', 'regulations', 'legislative',
  ]) {
    mkdirSync(join(web, 'content-data', folder), { recursive: true });
  }
  // These are genuine historical bytes, never a receipt generated for the test.
  writeFileSync(join(web, receipt), fixture.receipt);
  writeFileSync(join(web, 'content-data/statutes/title-15/chapter-1/section-7.md'), fixture.markdown);
  writeFileSync(join(web, `content-data/statutes/${withdrawnSlug}.md`), withdrawnMarkdown);
}

function assertPagefindName(name) {
  assert(/^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/.test(name));
  assert(!name.split('/').some((part) => part === '.' || part === '..'));
}

function pagefindArchiveName(input) {
  const url = new URL(input);
  assert.equal(url.origin, pagefindBase.origin);
  assert(url.pathname.startsWith(pagefindBase.pathname));
  // Reject fragments, credentials, aliases and other URL normalization before selecting a TAR member.
  assert.equal(input, url.origin + url.pathname + url.search);
  const name = url.pathname.slice(pagefindBase.pathname.length);
  assertPagefindName(name);
  // Pagefind 1.5.2 loadEntry uses Date.now() to bust only the entry metadata cache.
  assert(name === 'pagefind-entry.json' ? /^\?ts=[1-9]\d{12}$/.test(url.search) : url.search === '');
  return name;
}

function archiveMember(bytes, name, cwd, env) {
  return run('tar', ['-xOf', '-', './' + name], cwd, env, { input: bytes });
}

async function checkSearch(archiveBytes, mixedArchiveBytes, cwd, env) {
  const asset = (name) => {
    assertPagefindName(name);
    const path = 'pagefind/' + name;
    const bytes = archiveMember(archiveBytes, path, cwd, env);
    assert.deepEqual(bytes, archiveMember(mixedArchiveBytes, path, cwd, env), path);
    return bytes;
  };
  const entry = JSON.parse(asset('pagefind-entry.json').toString());
  assert.equal(entry.version, '1.5.2');
  assert(entry.languages.en.page_count >= 1);
  const visited = new Set();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const name = pagefindArchiveName(typeof input === 'string' ? input : input.url ?? input.href);
    visited.add(name);
    return new Response(new Uint8Array(asset(name)), { headers: {
      'content-type': /wasm\.[a-z-]+\.pagefind$/.test(name) ? 'application/wasm' : 'application/octet-stream',
    } });
  };
  try {
    const runtime = 'data:text/javascript;base64,' + asset('pagefind.js').toString('base64');
    const { createInstance } = await import(/* @vite-ignore */ runtime);
    const pf = createInstance({ basePath: pagefindBase.href, baseUrl: '/us-code-tracker/' });
    try {
      const result = await pf.search('corporations');
      const hits = (await Promise.all(result.results.map((row) => row.data())))
        .filter((hit) => hit.url.includes('/statute/'));
      assert.equal(hits.length, 1);
      assert.equal(hits[0].url, `/us-code-tracker/statute/${fixture.route.slug}/`);
      assert.match(hits[0].content, /corporations and associations existing under or authorized/);
      const withheld = await pf.search('statements');
      for (const row of withheld.results) {
        const hit = await row.data();
        assert(!new URL(hit.url, pagefindBase).pathname.replace(/\/$/, '').endsWith(`/statute/${withdrawnSlug}`),
          'Withdrawn statute appeared in native search');
      }
      assert.equal((await pf.search('prosecutorial')).results.length, 0);
      assert([...visited].some((name) => name.endsWith('.pf_fragment')));
    } finally {
      await pf.destroy();
    }
  } finally {
    globalThis.fetch = oldFetch;
  }
}

test('native Pagefind cache-busts only the archive entry metadata', () => {
  const base = pagefindBase.href;
  const stamp = '?ts=1797661672000';
  assert.equal(pagefindArchiveName(base + 'pagefind-entry.json' + stamp), 'pagefind-entry.json');
  assert.equal(pagefindArchiveName(base + 'fragment/en_abc.pf_fragment'), 'fragment/en_abc.pf_fragment');
  for (const invalid of [
    base + 'pagefind-entry.json',
    base + 'pagefind-entry.json?ts=invalid',
    base + 'pagefind-entry.json?ts=0179766167200',
    base + 'pagefind-entry.json' + stamp + '&ts=1797661672001',
    base + 'pagefind-entry.json' + stamp + '&extra=1',
    base + 'pagefind-entry.json' + stamp + '#fragment',
    base + 'fragment/en_abc.pf_fragment' + stamp,
    base + '../pagefind/pagefind-entry.json' + stamp,
    base + '%70agefind-entry.json' + stamp,
    'https://wrong.invalid/pagefind/pagefind-entry.json' + stamp,
    'https://user@private-control.invalid/pagefind/pagefind-entry.json' + stamp,
    'https://private-control.invalid/pagefind-foreign/pagefind-entry.json' + stamp,
  ]) assert.throws(() => pagefindArchiveName(invalid), Error, invalid);
});

function captureArchive(dist, web, env, excludes = []) {
  const bytes = run('tar', ['--sort=name', '--dereference', '--hard-dereference', '-C', dist, '-cf', '-',
    '--exclude=.git', '--exclude=.github', "--exclude=.[^/]*", ...excludes, '.'], web, env, { maxBuffer: archiveLimit });
  assert(bytes.length > 0 && bytes.length <= archiveLimit, 'Bounded archive');
  return bytes;
}

function tarPaths(bytes, web, env) {
  return run('tar', ['-tf', '-'], web, env, { input: bytes }).toString().trimEnd().split('\n');
}

test.skipIf(process.platform !== 'linux')('accepted §7 and withdrawn §1001: one real Astro build and native search', async () => {
  const accepted = '7297bf86fe00c0f850e1da9df5af5a03383fea70';
  const exactReceiptSha = 'efdaa6eddae68d77634c5be8a5e7715ef7686c72f2cd00e805ee9e5df41a578d';
  const exactTextSha = '3b8447a9554bf31924908ca9484bf3dba516ce1a617e2eb9fba9fbae7ca3f308';
  assert.equal(sha(fixture.receipt), exactReceiptSha);
  assert.equal(createHash('sha1').update(`blob ${Buffer.byteLength(fixture.markdown)}\0`)
    .update(fixture.markdown).digest('hex'), '39be070c9b542111338759a9a67e780c3966b917');
  assert.equal(JSON.parse(fixture.receipt).acceptedDataCommitSha, accepted);
  assert.equal(fixture.route.textSha256, exactTextSha);
  // Reuse the checked-in withheld body; this is the accepted Git blob, not a fabricated bad input.
  const bodies = JSON.parse(readFileSync(join(originalApp, 'src/__tests__/fixtures/withdrawn-current-bodies.json'), 'utf8'));
  const withdrawnMarkdown = "---\ntitle: \"Section 1001 - Statements or entries generally\"\nusc_title: 18\nusc_section: \"1001\"\nchapter: 47\ncurrent_through: \"PL 119-142\"\nclassification: \"18 U.S.C. § 1001\"\ngenerated_at: \"2026-11-23T21:25:44.028Z\"\nstatus: \"active\"\n---\n\n" + bodies['1001'] + '\n';
  assert.equal(createHash('sha1').update(`blob ${Buffer.byteLength(withdrawnMarkdown)}\0`)
    .update(withdrawnMarkdown).digest('hex'), 'a1ef0e13a56423c8509effe4807930de9ecce3f7');
  const scratch = mkdtempSync(join(tmpdir(), 'usct-ci-15usc7-'));
  const web = join(scratch, app);
  const env = { PATH: process.env.PATH, HOME: scratch, NODE_OPTIONS: '--max-old-space-size=2048', CI: '1',
    ASTRO_TELEMETRY_DISABLED: '1', npm_config_offline: 'true', GIT_OPTIONAL_LOCKS: '0' };
  try {
    stageApp(web, env, withdrawnMarkdown);
    run(process.execPath, [join(web, 'node_modules/astro/bin/astro.mjs'), 'build'], web, env, { timeout: 60_000 });
    run(process.execPath, [join(web, 'node_modules/pagefind/lib/runner/bin.cjs'), '--site', 'dist'], web, env);
    const dist = join(web, 'dist');
    assert(!existsSync(join(dist, 'route-index')));
    assert.equal(sha(readFileSync(join(dist, receipt.slice('public/'.length)))), exactReceiptSha);
    const pathname = `statute/${fixture.route.slug}/index.html`;
    const actual = readFileSync(join(dist, pathname));
    assert.match(actual.toString(), /href="https:\/\/www\.govinfo\.gov\/link\/statute\/26\/210">26 Stat\. 210<\/a>/);
    const withheldPath = `statute/${withdrawnSlug}/index.html`;
    const withheldHTML = readFileSync(join(dist, withheldPath), 'utf8');
    assert.match(withheldHTML, /<html\b[^>]*\bdata-pagefind-ignore="all"/);
    assert.match(withheldHTML, /<section\b[^>]*\bdata-current-source-fallback(?=[\s=>])/);
    assert.match(withheldHTML, /Current text temporarily unavailable/);
    assert.doesNotMatch(withheldHTML, /\sdata-(?:statute-(?:route|edition|status)|pagefind-body)(?=[\s=>])/);
    assert.doesNotMatch(withheldHTML, /falsifies, conceals, or covers up/);

    // Same build, two captures. The complete mixed archive must fail the positive manifest.
    // The separate proof archive removes only the withheld HTML, not any native search data.
    const mixedArchiveBytes = captureArchive(dist, web, env);
    const archiveBytes = captureArchive(dist, web, env, [`--exclude=./${withheldPath}`]);
    const withheldMember = './' + withheldPath;
    const mixedPaths = tarPaths(mixedArchiveBytes, web, env);
    assert.equal(mixedPaths.filter((name) => name === withheldMember).length, 1);
    assert.deepEqual(tarPaths(archiveBytes, web, env), mixedPaths.filter((name) => name !== withheldMember));
    assert.deepEqual(archiveMember(archiveBytes, pathname, web, env), actual);
    assert.equal(archiveMember(mixedArchiveBytes, withheldPath, web, env).toString(), withheldHTML);
    const artifact = join(scratch, 'accepted-control.tar');
    const mixedArtifact = join(scratch, 'mixed-held-control.tar');
    writeFileSync(artifact, archiveBytes, { flag: 'wx', mode: 0o600 });
    writeFileSync(mixedArtifact, mixedArchiveBytes, { flag: 'wx', mode: 0o600 });
    const coverage = JSON.stringify({ schema: 'usct.reader-archive-coverage/v1', release: 'pl-119-142',
      dataCommit: accepted, receiptSha256: exactReceiptSha, pages: [{ slug: fixture.route.slug,
        edition: 'PL 119-142', status: 'active', textSha256: exactTextSha }] });
    const expectation = join(scratch, 'control.json');
    writeFileSync(expectation, coverage);
    const verify = (tarPath) => run('python3', ['-B', resolve(root, 'scripts/verify-reader-archive.py'),
      tarPath, expectation, '--expected-coverage-sha256', sha(coverage)], web, env);
    assert.throws(() => verify(mixedArtifact), /unplanned or duplicate current-law page: 'statute\/title-18\/chapter-47\/section-1001\/index\.html'/);
    const result = JSON.parse(verify(artifact).toString());
    assert.equal(result.currentPages, 1);
    assert.equal(result.dataCommit, accepted);
    assert.equal(result.archiveSha256, sha(archiveBytes));
    await checkSearch(archiveBytes, mixedArchiveBytes, web, env);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}, 100_000);
