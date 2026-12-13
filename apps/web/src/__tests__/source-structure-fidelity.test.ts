import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { XmlToMarkdownAdapter } from '../../../../packages/transformer/src/index.js';
import witnesses from '../../../../packages/transformer/src/__tests__/fixtures/pl-119-142-structural-witnesses.json' with { type: 'json' };
import { withSubsectionAnchors } from '../lib/anchored-entry.js';

describe('verbatim official structural and inline boundaries', () => {
  for (const witness of witnesses.sections) {
    it(`preserves section ${witness.section} text, semantic lanes and continuation parents`, async () => {
      const xml = fileURLToPath(new URL(
        `../../../../packages/transformer/src/__tests__/fixtures/${witness.fixture}`, import.meta.url,
      ));
      const transformed = new XmlToMarkdownAdapter('PL 119-142').transform(readFileSync(xml, 'utf8'));
      if (!transformed.ok) throw transformed.error;
      const body = transformed.value.split('---').slice(2).join('---');
      const rendered = await withSubsectionAnchors({ body, rendered: { html: '' } });
      if (!rendered.ok) throw rendered.error;
      const temporary = mkdtempSync(join(tmpdir(), 'civic-structure-'));
      try {
        const html = join(temporary, 'page.html');
        writeFileSync(html, rendered.value.rendered.html);
        const script = fileURLToPath(new URL('../../../../scripts/python/uslm_fidelity.py', import.meta.url));
        const result = spawnSync('python3', [script, '--xml', xml, '--html', html,
          '--section', `/us/usc/t18/s${witness.section}`, '--expected-source-sha256', witness.fixtureSha256,
          '--fragment'], { encoding: 'utf8', timeout: 30_000, maxBuffer: 65_536 });
        expect(result.status, result.stderr || result.stdout).toBe(0);
        expect(JSON.parse(result.stdout) as unknown).toMatchObject({ accepted: true, html_kind: 'renderer_fragment' });
      } finally {
        rmSync(temporary, { recursive: true, force: true });
      }
    });
  }
});

const itemWitnesses = [
  ['2', '185', 's185.xml', 'e4f5b59c359d32af1ed9eea34d2ec330a331bcc52a408a293a400a0f37b9f0e4'],
  ['2', '658d', 's658d.xml', '4c1445f0ac556ba3b81c581d1c47f76a04b22c03156ba3bdf119a780def73a65'],
  ['2', '901', 's901.xml', '313afaa735410d89c8a8818e0e81603b4fee1aaf894b5d94b8645b5e351bea25'],
  ['2', '1808', 's1808.xml', '133dd217e733146f7c0829e9cf954cb6746af75402afe2619070773b905fee72'],
  ['99', '81428', 'case-distinct.xml', 'faa22fff09f9a7ebbea0fdd0d004ac75c987156d606129a48f19240a30d97c26'],
] as const;

async function checkItemWitness(
  [title, section, fixture, sha]: (typeof itemWitnesses)[number],
  check: (html: string, verify: (html: string) => SpawnSyncReturns<string>) => void,
): Promise<void> {
  const base = '../../../../packages/transformer/src/__tests__/fixtures/pl-119-154-items/';
  const xml = fileURLToPath(new URL(base + fixture, import.meta.url));
  const transformed = new XmlToMarkdownAdapter('PL 119-154').transform(readFileSync(xml, 'utf8'));
  if (!transformed.ok) throw transformed.error;
  const body = transformed.value.split('---').slice(2).join('---');
  const rendered = await withSubsectionAnchors({ body, rendered: { html: '' } });
  if (!rendered.ok) throw rendered.error;
  const temporary = mkdtempSync(join(tmpdir(), 'civic-nested-item-'));
  try {
    const path = join(temporary, 'page.html');
    const script = fileURLToPath(new URL('../../../../scripts/python/uslm_item_fidelity.py', import.meta.url));
    check(rendered.value.rendered.html, html => {
      writeFileSync(path, html);
      return spawnSync('python3', [
        script, '--xml', xml, '--html', path, '--section', `/us/usc/t${title}/s${section}`,
        '--expected-source-sha256', sha, '--fragment',
      ], { encoding: 'utf8', timeout: 30_000, maxBuffer: 65_536 });
    });
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

describe('source-owned nested items', () => {
  for (const witness of itemWitnesses) {
    it(`preserves the ordered text, ownership and anchors of items in §${witness[1]}`, async () => {
      await checkItemWitness(witness, (html, verify) => {
        const result = verify(html);
        expect(result.status, result.stderr || result.stdout).toBe(0);
        expect(JSON.parse(result.stdout) as unknown).toMatchObject({ accepted: true });
        if (witness[0] === '99') {
          expect(html).toContain('A microscope in *words* [record](/not-a-link)');
          expect(html).not.toContain('href="/not-a-link"');
          expect(html).not.toContain('<literal>');
        }
      });
    });
  }
});

describe('the nested-item fidelity oracle', () => {
  it('rejects wrong owners, changed order, lost content, a duplicated fallback and a wrong anchor', async () => {
    await checkItemWitness(itemWitnesses[4], (html, verify) => {
      const first = html.match(/<li id="subsec-a-I-aa">[^<]*<strong>\(aa\)<\/strong>[^<]+<\/li>/)?.[0];
      const second = html.match(/<li id="subsec-a-I-AA">[^<]*<strong>\(AA\)<\/strong>[^<]+<\/li>/)?.[0];
      if (!first || !second) throw new Error('Synthetic item markup not found');
      const corruption = [
        [html.replace(first, '').replace(/(<li id="subsec-a-II">[^]*?)(<\/li>)/, `$1\n<ul>${first}</ul>\n$2`), 'item_order_or_parent'],
        [html.replace(first + '\n' + second, second + '\n' + first), 'item_order_or_parent'],
        [html.replace('Keep each copy.', 'Keep.'), 'text_mismatch'],
        [html.replace('Keep each copy.', '<a href="/wrong-target">Keep each copy.</a>'), 'item_unqualified_link'],
        [html.replace(second, second.replace(' Keep each copy.', '') + '<p>Keep each copy.</p>'), 'item_own_text_mismatch'],
        [html.replace(/<h2\b[^>]*>Source Credit<\/h2>/, '<p>(aa) Use the separate record; and</p>\n$&'), 'text_mismatch'],
        [html.replace('id="subsec-a-I-AA"', 'id="subsec-a-i-AA"'), 'item_anchor_identity'],
      ] as const;
      for (const [mutated, reason] of corruption) {
        expect(mutated).not.toBe(html);
        const result = verify(mutated);
        expect(result.status, result.stderr || result.stdout).toBe(1);
        expect(JSON.parse(result.stdout) as unknown).toMatchObject({
          accepted: false,
          issues: expect.arrayContaining([expect.objectContaining({ reason })]),
        });
      }
    });
  });
});
