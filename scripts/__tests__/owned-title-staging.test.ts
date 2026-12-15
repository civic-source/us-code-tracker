import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { stageOwnedTitle, type StageOwnedTitleOptions } from '../lib/owned-title-staging.js';

const fsMock = vi.hoisted(() => ({ failScratchCleanup: false }));
vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof import('node:fs/promises')>();
  return { ...real, rm: (...args: Parameters<typeof real.rm>) => {
    if (fsMock.failScratchCleanup && String(args[0]).includes('.owned-title-stage-')) {
      return Promise.reject(new Error('Simulated scratch cleanup failure'));
    }
    return real.rm(...args);
  } };
});

const execute = promisify(execFile);
const fixed = '2026-12-15T00:00:00.000Z';
const release = 'PL 119-154';
const source = '<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0">'
  + '<meta><docPublicationName>Online@119-154</docPublicationName></meta>'
  + '<main><title identifier="/us/usc/t26"><num value="26">26</num>'
  + '<chapter identifier="/us/usc/t26/ch1"><num value="1">1</num>'
  + '<section id="one" identifier="/us/usc/t26/s1"><num value="1">1</num><heading>Tax imposed</heading><subsection><num>(a)</num><chapeau>First lead.</chapeau><chapeau>Second lead.</chapeau></subsection></section>'
  + '<section id="span" identifier="/us/usc/t26/s2...3" status="repealed"><num value="2 to 3">2 to 3</num><heading>Repealed</heading></section>'
  + '</chapter><section id="unrouted" identifier="/us/usc/t26/s4"><num value="4">4</num><heading>Unrouted</heading></section>'
  + '</title></main></uscDoc>';
const digest = (text: string | Buffer) => createHash('sha256').update(text).digest('hex');
const inventory = {
  schema: 'usct.publisher-owner-inventory/v1', sourceSha256: digest(source), title: '26', release,
  records: [
    { publisherId: 'one', identifier: '/us/usc/t26/s1', chapterIdentifier: '/us/usc/t26/ch1',
      label: '1', sourceStatus: null, disposition: 'chapter', path: 'statutes/title-26/chapter-1/section-1.md', members: null },
    { publisherId: 'span', identifier: '/us/usc/t26/s2...3', chapterIdentifier: '/us/usc/t26/ch1',
      label: '2 to 3', sourceStatus: 'repealed', disposition: 'range', path: null, members: ['2', '3'] },
    { publisherId: 'unrouted', identifier: '/us/usc/t26/s4', chapterIdentifier: null,
      label: '4', sourceStatus: null, disposition: 'chapterless', path: null, members: null },
  ],
};

async function fixture(run: (options: StageOwnedTitleOptions) => Promise<void>, manifest: unknown = inventory, xmlText = source) {
  const dir = await mkdtemp(join(tmpdir(), 'owned-stage-test-'));
  try {
    const xml = join(dir, 'source.xml');
    const inventoryPath = join(dir, 'inventory.json');
    const output = join(dir, 'candidate.json');
    const text = JSON.stringify(manifest);
    await Promise.all([writeFile(xml, xmlText), writeFile(inventoryPath, text)]);
    await run({ xml, inventory: inventoryPath, output, title: '26', release, generatedAt: fixed,
      sourceSha256: digest(xmlText), inventorySha256: digest(text) });
  } finally {
    await rm(dir, { recursive: true });
  }
}

describe('candidate-only owner staging', () => {
  it('writes one deterministic candidate containing routed, chapterless, and notice bodies', async () => {
    await fixture(async options => {
      const first = await stageOwnedTitle(options);
      const next = await stageOwnedTitle({ ...options, output: options.output + '.replay.json' });
      expect(first).toEqual(next);
      const payload = await readFile(options.output);
      expect(digest(payload)).toBe(first.sha256);
      const candidate = JSON.parse(payload.toString()) as { state: string; records: Array<{ bodyMarkdown: string; path: string | null }> };
      expect(candidate.state).toBe('candidate-only');
      expect(candidate.records.map(row => row.path)).toEqual(['statutes/title-26/chapter-1/section-1.md', null, null]);
      expect(candidate.records.map(row => row.bodyMarkdown)).toEqual([expect.stringContaining('Tax imposed'), expect.stringContaining('Unrouted'), expect.stringContaining('Repealed')]);
      await expect(stageOwnedTitle(options)).rejects.toMatchObject({ code: 'EEXIST' });
      expect(await readFile(options.output)).toEqual(payload);
    });
  });

  it.each([
    ['missing owner', { ...inventory, records: inventory.records.slice(0, 2) }],
    ['duplicate publisher ID', { ...inventory, records: [...inventory.records, inventory.records[0]!] }],
    ['wrong chapter', { ...inventory, records: [{ ...inventory.records[0]!, chapterIdentifier: '/us/usc/t26/ch2' }, ...inventory.records.slice(1)] }],
    ['notice given ordinary path', { ...inventory, records: [inventory.records[0]!, { ...inventory.records[1]!, path: 'statutes/title-26/chapter-1/section-3.md' }, inventory.records[2]!] }],
    ['source status substituted', { ...inventory, records: inventory.records.map(row => ({ ...row, sourceStatus: 'active' })) }],
  ])('refuses %s before writing any candidate output', async (_label, manifest) => {
    await fixture(async options => {
      await expect(stageOwnedTitle(options)).rejects.toThrow(/inventory/i);
      await expect(readFile(options.output)).rejects.toMatchObject({ code: 'ENOENT' });
    }, manifest);
  });

  it('stages the actual independent Python inventory from the same pinned XML', async () => {
    await fixture(async options => {
      const generated = await execute('python3', ['scripts/python/owned_title_inventory.py', '--xml', options.xml,
        '--source-sha256', options.sourceSha256, '--title', options.title, '--release', options.release], { timeout: 10_000, maxBuffer: 128 * 1024 });
      await writeFile(options.inventory, generated.stdout);
      const result = await stageOwnedTitle({ ...options, inventorySha256: digest(generated.stdout) });
      expect(result.counts).toEqual({ chapter: 1, chapterless: 1, range: 1, list: 0 });
      const bytes = await readFile(options.output);
      expect(digest(bytes)).toBe(result.sha256);
      expect(bytes.toString()).toContain('Unrouted');
    });
  });

  it('runs independent inventory input controls in the standard test runner', async () => {
    const result = await execute('python3', ['-m', 'unittest', 'discover', '-s', 'scripts/python',
      '-p', 'test_owned_title_inventory.py'], { timeout: 10_000, maxBuffer: 128 * 1024 });
    expect(result.stderr).toMatch(/Ran [1-9]\d* tests?/);
    expect(result.stderr).toContain('OK');
  });

  it('stages the explicit source-fidelity profile and keeps both lead paragraphs', async () => {
    await fixture(async options => {
      const baseline = await stageOwnedTitle(options);
      const output = options.output + '.profile.json';
      const reviewed = await stageOwnedTitle({ ...options, output, bodyProfile: 'source-fidelity-v1' });
      expect(reviewed.sha256).not.toBe(baseline.sha256);
      const prior = JSON.parse(await readFile(options.output, 'utf8')) as { records: Array<{ bodyMarkdown: string }> };
      const next = JSON.parse(await readFile(output, 'utf8')) as typeof prior & { provenance: { bodyProfile: string } };
      expect(prior.records[0]?.bodyMarkdown).not.toContain('Second lead.');
      expect(next.records[0]?.bodyMarkdown).toContain('  First lead.\n\n  Second lead.');
      expect(next.provenance.bodyProfile).toBe('source-fidelity-v1');
    });
  });

  it.each([
    ['mixed direct content in a numbered successor',
      '<paragraph><num>(1)</num><chapeau>Lead.</chapeau><content>Distinct obligation.</content></paragraph>',
      /competing operative content/i],
    ['subsequent unrepresented direct content',
      '<content><p>Closing condition.</p></content>', /unsupported successor: content/i],
  ])('does not stage a title while losing %s', async (_label, extra, reason) => {
    const edited = source.replace('Second lead.</chapeau></subsection>', `Second lead.</chapeau>${extra}</subsection>`);
    await fixture(async options => {
      await expect(stageOwnedTitle({ ...options, bodyProfile: 'source-fidelity-v1' })).rejects.toThrow(reason);
      await expect(readFile(options.output)).rejects.toMatchObject({ code: 'ENOENT' });
    }, { ...inventory, sourceSha256: digest(edited) }, edited);
  });

  it('reports a committed candidate even when scratch cleanup fails', async () => {
    await fixture(async options => {
      fsMock.failScratchCleanup = true;
      try {
        const receipt = await stageOwnedTitle(options);
        const candidate = await readFile(options.output);
        expect(receipt).toMatchObject({ sha256: digest(candidate), cleanup: 'pending' });
      } finally {
        fsMock.failScratchCleanup = false;
      }
    });
  });

  it('refuses unpinned inventory even if its contents would otherwise match', async () => {
    await fixture(async options => {
      await expect(stageOwnedTitle({ ...options, inventorySha256: 'a'.repeat(64) })).rejects.toThrow(/inventory.*digest/i);
      await expect(readFile(options.output)).rejects.toMatchObject({ code: 'ENOENT' });
    });
  });
});
