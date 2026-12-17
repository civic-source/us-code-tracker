import { describe, expect, it } from 'vitest';
import { XmlToMarkdownAdapter } from '../index.js';

describe('numbered USLM item fallback', () => {
  it('preserves an unrecognized item shape with a diagnostic without detaching supported siblings', () => {
    const xml = `<uscDoc><main><title><num value="99">99</num><chapter><num value="1">1</num>
      <section identifier="/us/usc/t99/s1"><num value="1">1.</num><heading>Example</heading>
        <subsection><num>(a)</num>
          <item><num>(A)</num><content>Numbered item prose.</content></item>
          <item><num>(B)</num><content>First source sentence.</content><content>Second source sentence.</content></item>
        </subsection>
      </section></chapter></title></main></uscDoc>`;
    const result = new XmlToMarkdownAdapter('PL fixture').transformToFiles(xml);
    if (!result.ok) throw result.error;
    expect(result.value).toHaveLength(1);
    const file = result.value[0];
    expect(file?.content).toContain('  - **(A)** Numbered item prose&#46;');
    expect(file?.content.match(/Numbered item prose&#46;/g)).toHaveLength(1);
    expect(file?.content).toContain('(B) First source sentence. Second source sentence.');
    expect(file?.unsupportedStructures).toEqual([
      expect.objectContaining({
        elementName: 'item',
        fallbackText: '(B) First source sentence. Second source sentence.',
      }),
    ]);
  });
});

it('keeps the source citation text in its item and records its unresolved target', async () => {
  const { readFile } = await import('node:fs/promises');
  const xml = await readFile(new URL('./fixtures/pl-119-154-items/s185.xml', import.meta.url), 'utf8');
  const result = new XmlToMarkdownAdapter('PL 119-154').transformToFiles(xml);
  if (!result.ok) throw result.error;
  const file = result.value[0];
  const diagnostics = file?.unsupportedStructures?.filter(item => item.elementName === 'ref');
  expect(diagnostics).toHaveLength(1);
  expect(diagnostics?.every(item =>
    item.fallbackText === 'section 922(g)(9) of title 18'
    && item.reason.endsWith(': /us/usc/t18/s922/g/9')
    && item.locator.includes('/item['))).toBe(true);
  expect(file?.content.match(/section 922&#40;g&#41;&#40;9&#41; of title 18/g)).toHaveLength(1);
});
