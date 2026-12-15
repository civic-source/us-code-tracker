import { describe, expect, it } from 'vitest';
import { generateOwnedSectionBody } from '../markdown-generator.js';
import { parseUslmXml } from '../parser.js';
import { findElements } from '../xml-utils.js';

function render(fragment: string): string {
  const result = parseUslmXml(`<uscDoc><main><title><section><num>1</num><heading>Example</heading>${fragment}</section></title></main></uscDoc>`);
  if (!result.ok) throw result.error;
  let nodes = result.value.root;
  for (const tag of ['uscDoc', 'main', 'title', 'section']) nodes = findElements(nodes, tag)[0]!.children;
  return generateOwnedSectionBody(nodes);
}

const pair = '<content>Operative words<ref class="footnoteRef" idref="fnOwned">1</ref><note type="footnote" id="fnOwned"><num>1</num>Owner footnote.</note>.</content>';

describe('source note ownership and citations', () => {
  it('does not emit a matching quoted note as an editorial footnote or flatten an ordinary citation', () => {
    const quoted = '<quotedContent><section><note type="footnote" id="fnOwned"><num>1</num>Quoted note only.</note></section></quotedContent>';
    const other = '<notes><note><num>1</num>Separate editorial <ref href="/us/pl/91/375">Pub. L. 91–375</ref>.</note></notes>';
    const body = render(pair + quoted + other);
    const [operative, editorial] = body.split('## Notes');
    expect(operative).toContain('[1](#civic-fn-fnOwned)');
    expect(editorial?.match(/\(#civic-fnref-fnOwned\)/g)).toHaveLength(1);
    expect(editorial).not.toContain('Quoted note only.');
    expect(editorial).toContain('[Pub&#46; L&#46; 91–375](https://www.govinfo.gov/link/plaw/91/public/375)');
  });

  it('preserves a linked official source inside the actual paired footnote', () => {
    const linked = pair.replace('Owner footnote.', 'See <ref href="/us/usc/t34/s20304/b">34 U.S.C. 20304(b)</ref>.');
    const [operative, editorial] = render(linked).split('## Notes');
    expect(operative).not.toContain('34 U.S.C.');
    expect(editorial).toContain('](https://uscode.house.gov/us/usc/t34/s20304/b)');
    expect(editorial).toContain('[1](#civic-fnref-fnOwned)');
  });

  it('refuses a paired footnote whose marker does not start the source definition', () => {
    const malformed = pair.replace('<num>1</num>Owner footnote.', 'Before <num>1</num> after.');
    expect(() => render(malformed)).toThrow(/marker must start its source definition/i);
  });

  it.each(['//other.invalid/us/pl/91/375', '/us/usc/t34/../t18/s1', '/us/usc/t34/%2e%2e/s1'])(
    'refuses an unqualified editorial link target: %s',
    (target) => {
      expect(() => render(pair + `<notes><note><ref href="${target}">Unqualified citation</ref></note></notes>`)).toThrow(/qualified editorial citation/i);
    },
  );
});
