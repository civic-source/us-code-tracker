import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { gunzipSync } from 'node:zlib';
import { historicalSourcePins } from '../../../../scripts/lib/olrc-historical-sources.js';
import { createHash } from 'node:crypto';
import { compileHistoricalSection } from '../../../../scripts/lib/olrc-history-materialize.js';
import { readReviewedHistoricalVersions, readActiveHistoricalVersions } from '../../../../scripts/lib/genuine-history-catalog.js';
import { historicalMembership } from '../../../../scripts/lib/historical-qualification.js';
import provenance from '../../../../scripts/__tests__/fixtures/genuine-olrc/provenance.json' with { type: 'json' };

const execute = promisify(execFile);
const root = resolve(process.cwd(), '../..');

function sourceImports(code: string): string {
  return code.replace(/'(?:\.\.\/)+(scripts\/[^']+)'/g,
    (_match, path: string) => JSON.stringify(pathToFileURL(join(root, path + '.ts')).href));
}

async function prepareReader(directory: string): Promise<void> {
  await writeFile(join(directory, 'layout.astro'), '<html lang="en"><head><meta charset="utf-8" /></head><body><article data-pagefind-body><slot /></article></body></html>');
  const component = sourceImports(await readFile('src/components/HistoricalReader.astro', 'utf8'))
    .replace("'../layouts/BaseLayout.astro'", JSON.stringify(join(directory, 'layout.astro')));
  await writeFile(join(directory, 'reader.astro'), component);
  for (const route of ['history/[release]/[title]/[section].astro', 'history/collection/[collection]/[title]/[section].astro']) {
    const destination = join(directory, 'src/pages', route);
    await mkdir(join(destination, '..'), { recursive: true });
    const code = sourceImports(await readFile(join('src/pages', route), 'utf8'))
      .replace(/'(?:\.\.\/)+components\/HistoricalReader.astro'/, JSON.stringify(join(directory, 'reader.astro')));
    await writeFile(destination, code);
  }
  await writeFile(join(directory, 'src/pages/current.astro'), '<html lang="en"><body><article data-pagefind-body>Current-only sentinel</article></body></html>');
  await writeFile(join(directory, 'astro.config.mjs'), 'import { defineConfig } from "astro/config"; export default defineConfig({base:"/",site:"https://local.invalid"});');
}

async function independentWitness(path: string, fixture: typeof provenance.records[number]): Promise<void> {
  const input = join(root, 'scripts/__tests__/fixtures/genuine-olrc', fixture.fixture);
  const xml = await readFile(input, 'utf8');
  expect(createHash('sha256').update(xml).digest('hex')).toBe(fixture.fixtureSha256);
  const witness = await execute('python3', [join(root, 'scripts/python/uslm_fidelity.py'), '--xml', input,
    '--html', path, '--section', `/us/usc/t18/s${fixture.section}`, '--expected-source-sha256', fixture.fixtureSha256]);
  expect(JSON.parse(witness.stdout).accepted).toBe(true);
}

type HistoricalVersion = Awaited<ReturnType<typeof readReviewedHistoricalVersions>>[number];
function assertHistoricalChrome(html: string, version: HistoricalVersion, collection: string): void {
  const proof = version.sourceQualification!;
  const source = historicalSourcePins.find(item => item.releaseId === proof.releaseId)!;
  expect(html).toContain(`href="${source.requestedUrl}"`);
  expect(html).toContain('not a statement of current law');
  // This isolated Astro fixture is built at the root mount, not the deployed site.
  const root = `/history/collection/${collection}/18/`;
  const peerNav = html.match(/<nav aria-label="Independently checked provisions in this same edition"[^>]*>([\s\S]*?)<\/nav>/)?.[1] ?? '';
  expect([...peerNav.matchAll(/href="([^"]+)"/g)].map(match => match[1])).toEqual(
    ['1001', '111', '1114'].map(section => `${root}${section}/`));
  expect(html).toContain(`href="${root}${version.uscSection}/"`);
  expect(html).not.toMatch(/<meta[^>]*http-equiv\s*=\s*['"]?refresh/i);
  expect(html.match(/<article id="current-statute-body"[^>]*>([\s\S]*?)<\/article>/)?.[1]).toBe(version.renderedHtml);
}

async function immutableReaderWitness(directory: string, version: HistoricalVersion): Promise<void> {
  const proof = version.sourceQualification!;
  const collection = historicalMembership(version).sourceReleaseId;
  const fixture = provenance.records.find(item => item.releaseId === proof.releaseId && item.section === version.uscSection)!;
  const path = join(directory, 'dist/history/collection', collection, '18', version.uscSection, 'index.html');
  const html = await readFile(path, 'utf8');
  expect(html).toContain(`data-collection-id="${collection}"`);
  expect(html).toContain('3 of 1399');
  assertHistoricalChrome(html, version, collection);
  await independentWitness(path, fixture);
}

async function activeReaderWitness(directory: string, version: HistoricalVersion): Promise<void> {
  const proof = version.sourceQualification!;
  const path = join(directory, 'dist/history', proof.releaseId, '18', version.uscSection, 'index.html');
  const html = await readFile(path, 'utf8');
  expect(html).toContain(`data-collection-id="${historicalMembership(version).sourceReleaseId}"`);
  expect(html).toContain('explicitly selected reviewed generation');
  assertHistoricalChrome(html, version, historicalMembership(version).sourceReleaseId);
  const fixture = provenance.records.find(item => item.releaseId === proof.releaseId && item.section === version.uscSection)!;
  const compiled = await compileHistoricalSection({ xml: await readFile(join(root, 'scripts/__tests__/fixtures/genuine-olrc', fixture.fixture), 'utf8'),
    releaseId: fixture.releaseId, section: fixture.section });
  if (!compiled.ok) throw compiled.error;
  expect(compiled.value.bodyMarkdown).toBe(version.bodyMarkdown);
  expect(compiled.value.renderedHtml).toBe(version.renderedHtml);
  await independentWitness(path, fixture);
}

describe('actual static historical reader templates', () => {
  it('builds thirty immutable generation pages and six explicit active aliases with source witnesses', async () => {
    await mkdir(join(process.cwd(), '.workbench'), { recursive: true });
    const directory = await mkdtemp(join(process.cwd(), '.workbench/historical-reader-'));
    try {
      await prepareReader(directory);
      await execute('pnpm', ['exec', 'astro', 'build', '--root', directory], { timeout: 60_000, maxBuffer: 2 * 1024 ** 2 });
      const indexed = await execute('pnpm', ['exec', 'pagefind', '--site', join(directory, 'dist')], { timeout: 30_000, maxBuffer: 2 * 1024 ** 2 });
      expect(indexed.stdout).toMatch(/Indexed 1 page/);
      const fragmentDir = join(directory, 'dist/pagefind/fragment');
      const fragments = await readdir(fragmentDir);
      expect(fragments).toHaveLength(1);
      expect(fragments[0]).toMatch(/\.pf_fragment$/);
      const raw = gunzipSync(await readFile(join(fragmentDir, fragments[0]!))).toString('utf8');
      const offset = raw.indexOf('{');
      expect(raw.slice(0, offset)).toMatch(/^pagefind_[a-z0-9]+$/);
      expect(JSON.parse(raw.slice(offset))).toMatchObject({ url: '/current/', content: 'Current-only sentinel.' });
      const versions = await readReviewedHistoricalVersions();
      const active = await readActiveHistoricalVersions();
      expect(versions).toHaveLength(30); expect(active).toHaveLength(6);
      const approvedAliases: Record<string, string> = {
        'pl-119-73': 'olrc-pilot-e741fa2005b973f9fa8118d0d809f86c891a66c7c0036788aff39760d6311367',
        'pl-119-142': 'olrc-pilot-a3b7ceb50259d0ecaf3e15e7a10cc9a0cc4fc8e356882c9bc0b87d1181b4aff1',
      };
      for (const version of active) {
        const proof = version.sourceQualification!;
        expect(proof.recipeSha256).toBe('e929c0e43c0346b37f4354c0e5695bef6f185060bf26ae2c21bf092ff00f0354');
        expect(historicalMembership(version).sourceReleaseId).toBe(approvedAliases[proof.releaseId]);
      }
      const registry = await readFile(join(root, 'data/olrc-history-pilot/generations.json'), 'utf8');
      expect(JSON.parse(registry).generations.slice(0, 4)).toEqual([
        {
          recipeSha256: '3c19099e859fe3e6c807ebffd5c01fa2d25d230fa2ac38be03900fdcb4e1a5ad',
          materializationsSha256: '14472b9dc765216b600292e9df1dbb70d51783748129fd4afee7a1827bfeaeec',
          qualificationSha256: '7c2223c252fab82b04329eedaf9a3328f3b833ca4f6177316b9307daf368ba05',
        },
        {
          recipeSha256: 'ec6bdb638f414a142a29770af66d4e2895664bfc0290e168d17d6ac67e9c4d3f',
          materializationsSha256: 'e88771767d692f0f2c7e10d6c43b8ac4610eae60cee1cf31e49c993136f8af75',
          qualificationSha256: 'ca6d4e7b6fa0db5f9bb9e8002e75a0f3cc83356d251efc64e487beab6328b0bd',
        },
        {
          recipeSha256: 'bba62adada5c28a9fcb6f4fe91d8c66a0643e1b04ca24b9664ee09e41c728a66',
          materializationsSha256: '8beae280b344b2ec14a8356e56ce56b7946e12f0deb5e9ed8043a5d2bae11b61',
          qualificationSha256: 'de0e9ce050946aa83035300c7f9305322aadfbb4c18ab05ec468114c29dce4e9',
        },
        {
          recipeSha256: '648d671d68fddfd271ac265adbd4083a1788e6754d95df6bb608e6cc2e1959c5',
          materializationsSha256: '2e96efcd1172436aa5b36103d7f40ec607ef1bf7e351a374352f76352fc9fc1c',
          qualificationSha256: '1b466475b193144b011383ab192cfb688fc429f71d2cfddb6b7cabe6c46c087d',
        },
      ]);
      const current = await readFile(join(directory, 'dist/current/index.html'), 'utf8');
      expect(current).toContain('Current-only sentinel');
      expect(current).not.toContain('data-collection-id');
      const files = await readdir(join(directory, 'dist/history'), { recursive: true });
      expect(files.filter(path => path.endsWith('index.html'))).toHaveLength(36);
      for (const version of versions) await immutableReaderWitness(directory, version);
      for (const version of active) await activeReaderWitness(directory, version);
      await expect(readFile(join(directory, 'dist/history/collection', `olrc-pilot-${'f'.repeat(64)}`, '18/111/index.html'))).rejects.toMatchObject({ code: 'ENOENT' });
      await expect(readFile(join(directory, 'dist/history', 'pl-119-999', '18/111/index.html'))).rejects.toMatchObject({ code: 'ENOENT' });
      const known = historicalMembership(versions[0]!).sourceReleaseId;
      await expect(readFile(join(directory, 'dist/history/collection', known, '18/999999/index.html'))).rejects.toMatchObject({ code: 'ENOENT' });
    } finally { await rm(directory, { recursive: true }); }
  }, 90_000);
});
