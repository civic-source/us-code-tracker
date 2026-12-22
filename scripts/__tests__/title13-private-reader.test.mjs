import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { projectOrderedEditorialReferencesNotesChildren as projectNotes, projectOrderedNotesChildren as historicalNotes } from '../../packages/transformer/src/candidate-typed-notes.js';
import { prepareTitle13ReaderFixture } from './title13-private-reader-witness.mjs';
import { buildStatic, renderPinnedTitle42SearchControl, rootFiles, verifyStaticReader } from './private-single-reader-test-support.mjs';

const sha = raw => createHash('sha256').update(raw).digest('hex');
const read = file => readFileSync(new URL(file, import.meta.url));
// Private witness from OLRC PL 119-162 except 119-155, usc13.xml
// (e2de1ca723cdce21c987f64d128cddcd3c56ab5f496c46c99f2d6989402c2dd2).
// Independent XML owner byte range [178825,181126), raw SHA-256
// 86fa8c31bf4c41296769593fc99d3b708810af188770c41c74bae625379a6b43.
// The structural frame is a checked test fixture, not an archive or a publication grant.
const frame = read('./fixtures/genuine-olrc/title13-section26-detached-frame.json').toString('utf8');
test('authenticates the genuine nested owner and preserves only its exact Notes roles', () => {
  const { tree } = prepareTitle13ReaderFixture(frame);
  expect(() => historicalNotes(tree.children)).toThrow('unsupported editorial attributes');
  const wrongAncestor = JSON.parse(frame);
  wrongAncestor.context[2][1] = '/us/usc/t13/ch1/schI';
  expect(() => prepareTitle13ReaderFixture(JSON.stringify(wrongAncestor))).toThrow();
  const wrongRole = structuredClone(tree.children);
  const noteElements = wrongRole.find(node => node.notes).notes.filter(node => node.note);
  noteElements[1][':@']['@_topic'] = 'effectiveDate';
  expect(() => projectNotes(wrongRole)).toThrow('unsupported editorial attributes');
  const wrongLocator = structuredClone(tree.children);
  const refs = wrongLocator.find(node => node.notes).notes.filter(node => node.note)[1].note.find(node => node.p).p.filter(node => node.ref);
  refs[1][':@']['@_href'] = '/us/pl/89/554/s8/b';
  const observed = projectNotes(wrongLocator);
  refs[1][':@']['@_href'] = '/us/stat/80/632';
  expect(() => projectNotes(wrongLocator)).toThrow('unsupported References in Text public law subdivision locator');
  expect(observed.notes[1].paragraph[3].text).toEqual(projectNotes(tree.children).notes[1].paragraph[3].text);
  expect(sha(JSON.stringify(observed))).not.toBe('6de8a112ba5991e84a9c0ab27400fa89b112112ced75f2b4d4be9791ace85830');
});

test('serves the Title 13 candidate through the unchanged private Astro route without a search grant', () => {
  const prepared = prepareTitle13ReaderFixture(frame);
  expect(prepared.policy.contentSha256).toBe('fa9f97b3ec81c76da498454c2e764dae45a6cb60e7a6f16acc27f7c6748bbca4');
  verifyStaticReader(prepared, { relative: 'statute/title-13/chapter-1/section-26', size: 3140,
    digest: '1cfaed5db018a155653e93094627182069e386c02d866d8e3fd9f2d66f5301ae' });
}, 35_000);

test('renders genuine Title 42 §1983 with exact private roles and no search grant', () => {
  renderPinnedTitle42SearchControl();
}, 35_000);


test('renders the deepest legal leaf and refuses to discard a deeper element', () => {
  const expected = 'deepest text & <escaped>';
  for (const levels of [10, 11]) {
    const stage = mkdtempSync(join(tmpdir(), 'civic-reader-depth-'));
    try {
      for (const location of ['src/components/candidate', 'src/pages', 'node_modules', 'tmp', 'home']) {
        mkdirSync(join(stage, location), { recursive: true });
      }
      const [target, source] = rootFiles[1];
      writeFileSync(join(stage, 'src/components', target), read(source), { flag: 'wx' });
      let content = [{ text: expected }];
      for (let depth = levels - 1; depth >= 0; depth--) {
        content = [{ tag: 'div', attrs: { 'data-level': String(depth) }, children: content }];
      }
      writeFileSync(join(stage, 'src/pages/index.astro'),
        '---\nimport ContentNodes from "../components/candidate/ContentNodes.astro";\n'
        + 'const content = ' + JSON.stringify(content) + ';\n---\n'
        + '<!doctype html><html lang="en"><head><title>Depth test</title></head>'
        + '<body><ContentNodes {content} /></body></html>\n', { flag: 'wx' });
      const built = buildStatic(stage);
      expect(built.error).toBeUndefined();
      if (levels === 10) {
        expect(built.status, built.stderr).toBe(0);
        const output = readFileSync(join(stage, 'dist/index.html'), 'utf8');
        expect(output).toContain('<div data-level="9">deepest text &amp; &lt;escaped&gt;</div>');
      } else {
        expect(built.status).toBe(1);
        expect(built.stderr).toContain('Candidate renderer exceeded content depth limit');
        expect(existsSync(join(stage, 'dist/index.html'))).toBe(false);
      }
    } finally {
      rmSync(stage, { recursive: true, force: true });
    }
  }
}, 65_000);
