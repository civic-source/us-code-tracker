import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { compileOwnedTitle } from '../index.js';

function record(id: string, label: string, heading: string, attributes = ''): string {
  return `<section identifier="${id}" ${attributes}><num value="${label}">${label}</num><heading>${heading}</heading><notes><note><p>Retained note.</p></note></notes></section>`;
}

function title(records: string, chapter = '/us/usc/t26/ch1'): string {
  return `<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"><meta><docPublicationName>Online@119-154</docPublicationName></meta><main><title identifier="/us/usc/t26"><num value="26">26</num><chapter identifier="${chapter}"><num value="1">1</num>${records}</chapter></title></main></uscDoc>`;
}

const singleton = record('/us/usc/t26/s3', '3', 'Tax tables for individuals', 'id="s3"');
const range = record('/us/usc/t26/s1400L...1400U–3', '1400L to 1400U–3', 'Repealed', 'id="repeal" status="repealed"');
const list = record('/us/usc/t26/s50A /us/usc/t26/s50B', '50A, 50B', 'Repealed', 'id="group" status="repealed"');
const compound = record('/us/usc/t26/s1400Z–1', '1400Z–1', 'Designation', 'id="compound"');
const compile = (data: string, sourceSha256 = createHash('sha256').update(data).digest('hex')) => compileOwnedTitle(data, {
  title: '26', release: 'PL 119-154', generatedAt: '2026-12-15T00:00:00.000Z', sourceSha256,
});

describe('owned title compile', () => {
  it('converts ordinary owners and preserves grouped notices without ordinary destinations', () => {
    const result = compile(title(singleton + range + compound + list));
    if (!result.ok) throw result.error;
    expect(result.value.sections.map(({ path, owner }) => [path, owner.publisherId, owner.chapterIdentifier])).toEqual([
      ['statutes/title-26/chapter-1/section-3.md', 's3', '/us/usc/t26/ch1'],
      ['statutes/title-26/chapter-1/section-1400Z-1.md', 'compound', '/us/usc/t26/ch1'],
    ]);
    expect(result.value.notices.map(({ owner }) => [owner.kind, owner.label, owner.status])).toEqual([
      ['range', '1400L to 1400U–3', 'repealed'], ['list', '50A, 50B', 'repealed'],
    ]);
    expect(result.value.notices[0]?.bodyMarkdown).toContain('Retained note.');
  });

  it('uses publisher status, not words in an active section heading', () => {
    const result = compile(title(record('/us/usc/t26/s6901', '6901', 'Transferred assets', 'id="assets"')));
    if (!result.ok) throw result.error;
    expect(result.value.sections[0]?.owner.status).toBe('active');
    expect(result.value.provenance.generatedAt).toBe('2026-12-15T00:00:00.000Z');
    expect(result.value.sections[0]?.bodyMarkdown).toContain('Transferred assets');
  });

  it('refuses different bytes even when the release is unchanged', () => {
    const result = compile(title(singleton), '0'.repeat(64));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.message).toBe('Pinned source digest mismatch');
  });

  it.each([
    ['wrong release', title(singleton).replace('Online@119-154', 'Online@119-142')],
    ['false source label', title(singleton.replace('value="3"', 'value="4"'))],
    ['wrong chapter title', title(singleton, '/us/usc/t27/ch1')],
    ['wrong chapter coordinate', title(singleton, '/us/usc/t26/ch2')],
    ['duplicate publisher id', title(singleton + compound.replace('id="compound"', 'id="s3"'))],
    ['normalized collision', title(compound + compound.replaceAll('–', '-').replace('id="compound"', 'id="alias"'))],
    ['active range', title(range.replace(' status="repealed"', ''))],
    ['reordered group', title(list.replace('value="50A, 50B"', 'value="50B, 50A"'))],
    ['foreign group member', title(list.replace('/us/usc/t26/s50B', '/us/usc/t27/s50B'))],
    ['unknown structural wrapper', title('<opaque>' + singleton + '</opaque>')],
  ])('rejects %s without returning partial files', (_label, xml) => {
    expect(compile(xml).ok).toBe(false);
  });
});

describe('admission preserves source identity and reader route uniqueness', () => {
  it.each([
    ['foreign prefixed section', title(singleton + compound
      .replace('<section ', '<foreign:section xmlns:foreign="urn:test:foreign" ')
      .replace('</section>', '</foreign:section>')), /namespace.*section/i],
    ['foreign default chapter', title(singleton + compound).replace('<chapter ', '<chapter xmlns="urn:test:foreign" '), /namespace.*chapter/i],
    ['foreign owner attribute', title(singleton.replace('id="s3"', 'xmlns:foreign="urn:test:foreign" foreign:id="s3"')), /qualified.*id/i],
    ['foreign number element', title(singleton.replace('<num ', '<num xmlns="urn:test:foreign" ')), /namespace.*num/i],
    ['unknown wrapper with valid sibling', title(singleton + '<opaque>' + compound + '</opaque>'), /unsupported section container: opaque/i],
    ['reader collision Z then z', title(compound + record('/us/usc/t26/s1400z-1', '1400z-1', 'Alias', 'id="alias"')), /duplicate statute destination/i],
    ['reader collision z then Z', title(record('/us/usc/t26/s1400z-1', '1400z-1', 'Alias', 'id="alias"') + compound), /duplicate statute destination/i],
  ])('refuses %s without a partial result', (_label, xml, reason) => {
    const result = compile(xml);
    if (result.ok) throw new Error('Unexpected candidate');
    expect(result.error.message).toMatch(reason);
  });

  it('retains a chapterless publisher section without inventing a destination', () => {
    const chapterless = record('/us/usc/t26/s9500', '9500', 'Trust fund code', 'id="s9500"');
    const xml = title(singleton).replace('</title>', `<subtitle identifier="/us/usc/t26/stI">${chapterless}</subtitle></title>`);
    const result = compile(xml);
    if (!result.ok) throw result.error;
    expect(result.value.sections).toHaveLength(2);
    expect(result.value.sections[1]).toMatchObject({
      path: null, routeState: 'chapterless', owner: { chapterIdentifier: null, publisherId: 's9500' },
    });
  });

  it('reports an absent status separately from an explicit publisher status', () => {
    const uid = record('/us/usc/t26/s90', '90', 'Repealed', 'id="s90" status="repealed"');
    const result = compile(title(singleton + uid));
    if (!result.ok) throw result.error;
    expect(result.value.sections.map(x => x.owner.statusEvidence)).toEqual(['unmarked', 'publisher-attribute']);
  });
});

describe('ownership exclusions use expanded XML names', () => {
  it.each(['notes', 'note', 'toc'])('rejects a foreign %s wrapper that would hide a section', (wrapper) => {
    const hidden = `<foreign:${wrapper} xmlns:foreign="urn:test:foreign">${compound}</foreign:${wrapper}>`;
    const result = compile(title(singleton + hidden));
    if (result.ok) throw new Error('Unexpected partial candidate');
    expect(result.error.message).toMatch(/Expected USLM namespace/);
  });

  it('does not assign a candidate path to an editorial quote inside genuine USLM notes', () => {
    const result = compile(title(singleton + `<editorial:notes xmlns:editorial="http://xml.house.gov/schemas/uslm/1.0">${compound}</editorial:notes>`));
    if (!result.ok) throw result.error;
    expect(result.value.sections.map(x => x.owner.identifier)).toEqual(['/us/usc/t26/s3']);
  });

  it('cannot ignore an unowned section alongside the expected main title', () => {
    const xml = title(singleton).replace('</main>', `<opaque>${compound}</opaque></main>`);
    const result = compile(xml);
    if (result.ok) throw new Error('Unexpected partial candidate');
    expect(result.error.message).toMatch(/unsupported section container: opaque/i);
  });
});

describe('authentic Title 9 direct editorial roles are not section owners', () => {
  // Exact exclusive-C14N native singular-note leaves from OLRC PL 119-154
  // usc09.xml (SHA256 817af17f4d426b6fa4a3c561cb4a22591cb6ff53f7c7ca5101ca4a587589ca2e),
  // zero-based title child slots 2 and 3. The surrounding title, plural
  // wrapper, chapter, and section below are synthetic, not an edition witness.
  const first = Buffer.from('PG5vdGUgeG1sbnM9Imh0dHA6Ly94bWwuaG91c2UuZ292L3NjaGVtYXMvdXNsbS8xLjAiIGlkPSJpZDdjOWU1NjcxLTc2Y2QtMTFmMC1iOGFlLWUzNjk5MzQ1OTJhNCIgdG9waWM9ImVuYWN0aW5nIj48cD5UaGlzIHRpdGxlIHdhcyBlbmFjdGVkIGJ5IDxyZWYgaHJlZj0iL3VzL2FjdC8xOTQ3LTA3LTMwL2NoMzkyL3MxIj5hY3QgSnVseSAzMCwgMTk0NywgY2guIDM5MiwgwqfigK8xPC9yZWY+LCA8cmVmIGhyZWY9Ii91cy9zdGF0LzYxLzY2OSI+NjEgU3RhdC4gNjY5PC9yZWY+PC9wPjwvbm90ZT4=', 'base64').toString('utf8');
  const second = Buffer.from('PG5vdGUgeG1sbnM9Imh0dHA6Ly94bWwuaG91c2UuZ292L3NjaGVtYXMvdXNsbS8xLjAiIGlkPSJpZDdjOWU1NjcyLTc2Y2QtMTFmMC1iOGFlLWUzNjk5MzQ1OTJhNCIgdG9waWM9Im1pc2NlbGxhbmVvdXMiPjxwPkN1cnJlbnTigIB0aHJvdWdo4oCAMTE5LTE1NDwvcD48L25vdGU+', 'base64').toString('utf8');
  const wrapper = '<notes><note topic="miscellaneous"><p>Synthetic separate title wrapper.</p></note></notes>';
  const section = record('/us/usc/t9/s1', '1', 'Synthetic scoped heading', 'id="synthetic-s1"');
  const carrier = (left = first, right = second, notes = wrapper) =>
    '<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"><meta><docPublicationName>Online@119-154</docPublicationName></meta>'
    + '<main><title identifier="/us/usc/t9"><num value="9">9</num><heading>Arbitration</heading>'
    + left + right + notes + '<chapter identifier="/us/usc/t9/ch1"><num value="1">1</num>'
    + section + '</chapter></title></main></uscDoc>';
  const digest = (value: string) => createHash('sha256').update(value).digest('hex');
  const run = (xml: string, sourceSha256 = digest(xml)) => compileOwnedTitle(xml, {
    title: '9', release: 'PL 119-154', generatedAt: '2026-12-15T00:00:00.000Z', sourceSha256,
  });

  it('accepts the mixed direct note/note/notes roles without promoting them to law or destinations', () => {
    expect([digest(first), digest(second)]).toEqual([
      'b102b9c5102c7f55e9d58e9b5915429f9b38ed9fa522037d04ca0d18f26988c8',
      '00611d0e03b3a53395cda3d5179852f74fa51fc7300ccb21cf4ae74a1690a215',
    ]);
    const result = run(carrier());
    if (!result.ok) throw result.error;
    expect(result.value.notices).toEqual([]);
    expect(result.value.sections.map(({ owner, path }) => [owner.publisherId, owner.identifier, path])).toEqual([
      ['synthetic-s1', '/us/usc/t9/s1', 'statutes/title-9/chapter-1/section-1.md'],
    ]);
    const withoutTitleEditorial = run(carrier('', '', ''));
    if (!withoutTitleEditorial.ok) throw withoutTitleEditorial.error;
    expect(result.value.sections).toEqual(withoutTitleEditorial.value.sections);
  });

  it('will not treat a reordered source as the pinned original even with the same section result', () => {
    const result = run(carrier(second, first), digest(carrier()));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.message).toBe('Pinned source digest mismatch');
  });

  it.each([
    ['singular note', carrier(first.replace('xmlns="http://xml.house.gov/schemas/uslm/1.0"', 'xmlns="urn:test:foreign"'))],
    ['plural notes', carrier(first, second, wrapper.replace('<notes>', '<notes xmlns="urn:test:foreign">'))],
  ])('rejects a same-visible foreign direct %s even under an explicit synthetic digest', (_label, xml) => {
    expect(xml).not.toBe(carrier());
    const result = run(xml);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.message).toMatch(/namespace.*notes?/i);
  });
});
