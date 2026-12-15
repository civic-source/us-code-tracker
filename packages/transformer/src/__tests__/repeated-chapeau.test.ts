import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { generateOwnedSectionBody, generateSectionBody } from '../markdown-generator.js';
import { parseUslmXml } from '../parser.js';
import { findElements } from '../xml-utils.js';
import expected from './fixtures/chapeau-owners/expected.json' with { type: 'json' };

const tidy = (value: string) => value.replace(/\s+/g, ' ').trim();
const unmark = (value: string) => value.replace(/\[([0-9]+)\]\(#civic-fn-[^)]+\)/g, '$1');

function sectionChildren(xml: string): unknown[] {
  const parsed = parseUslmXml(xml);
  if (!parsed.ok) throw parsed.error;
  let scope = parsed.value.root;
  for (const tag of ['uscDoc', 'main', 'title', 'chapter', 'section']) {
    const node = findElements(scope, tag)[0];
    if (!node) throw new Error(`Missing fixture element ${tag}`);
    scope = node.children;
  }
  return scope;
}

describe('pinned publisher repeated direct chapeau paragraphs', () => {
  for (const source of expected) {
    it(`keeps every chapeau nested under ${source.owner} in ${source.edition}`, () => {
      const xml = readFileSync(new URL(`./fixtures/chapeau-owners/${source.fixture}`, import.meta.url));
      expect(createHash('sha256').update(xml).digest('hex')).toBe(source.fixtureSha256);
      const section = sectionChildren(xml.toString('utf8'));
      const output = generateOwnedSectionBody(section);
      const [operative, editorial] = output.split('## Notes');
      const lines = operative!.split('\n');
      const marker = source.title === '2' ? '    - **(A)**' : '- **(a)**';
      const owner = lines.findIndex(line => line.startsWith(marker));
      expect(owner).toBeGreaterThanOrEqual(0);
      const indent = source.title === '2' ? '      ' : '  ';
      let reader = owner + 1;
      for (const paragraph of source.paragraphs) {
        while (reader < lines.length && !lines[reader]?.trim()) reader++;
        expect(lines[reader]?.startsWith(indent)).toBe(true);
        expect(tidy(unmark(lines[reader++] ?? ''))).toBe(paragraph);
        expect(lines.filter(line => tidy(unmark(line)) === paragraph)).toHaveLength(1);
      }
      for (const note of source.footnotes) {
        expect(operative).not.toContain(note.text);
        expect(operative).toContain(`[${note.marker}](#civic-fn-${note.id})`);
        expect(editorial).toContain(`[${note.marker}](#civic-fnref-${note.id})`);
        expect(editorial?.replace(/&#(\d+);/g, (_all: string, cc: string) => String.fromCharCode(Number(cc)))).toContain(note.text);
      }
      // The qualified old historical path keeps its previous projection.
      expect(generateSectionBody(section)).not.toContain(source.paragraphs[1]);
    });
  }

  it.each(['section', 'subsection'])('rejects an unrendered content successor under %s', (role) => {
    const children = '<chapeau>Lead one.</chapeau><chapeau>Lead two.</chapeau><content><p>Closing condition.</p></content>';
    const body = role === 'section' ? children : `<subsection><num>(a)</num>${children}</subsection>`;
    const xml = `<uscDoc><main><title><chapter><section><num>1</num><heading>Test</heading>${body}</section></chapter></title></main></uscDoc>`;
    expect(() => generateOwnedSectionBody(sectionChildren(xml))).toThrow(/unsupported successor: content/i);
  });

  it('rejects a source footnote whose callout points to the wrong owner', () => {
    const row = expected.find((case_) => case_.title === '2')!;
    const source = readFileSync(new URL(`./fixtures/chapeau-owners/${row.fixture}`, import.meta.url), 'utf8');
    const broken = source.replace('idref="fn002098"', 'idref="fn999999"');
    expect(broken).not.toBe(source);
    expect(() => generateOwnedSectionBody(sectionChildren(broken))).toThrow(/qualified source pair/);
  });

  it.each(['<chapeau><sup>unsupported</sup></chapeau>', '<content>interposed</content><chapeau>Second.</chapeau>'])(
    'cannot silently flatten an unsupported repeat sequence: %s',
    (tail) => {
      const xml = `<uscDoc><main><title identifier="/us/usc/t9"><chapter><section><num>1</num><heading>Test</heading><subsection><num>(a)</num><chapeau>First.</chapeau>${tail}</subsection></section></chapter></title></main></uscDoc>`;
      expect(() => generateOwnedSectionBody(sectionChildren(xml))).toThrow(/Repeated source chapeaux/);
    },
  );
});
