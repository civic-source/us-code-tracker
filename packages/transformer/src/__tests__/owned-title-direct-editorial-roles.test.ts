import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { observeOwnedTitleDirectEditorialRoles } from '../owned-title.js';

const uslm = 'http://xml.house.gov/schemas/uslm/1.0';
const singular = '<note topic="miscellaneous"><p>Example.</p></note>';
const plural = `<notes>${singular}</notes>`;
const source = (direct: string, nested = '') =>
  `<uscDoc xmlns="${uslm}"><meta><docPublicationName>Online@119-154</docPublicationName></meta>`
  + '<main><title identifier="/us/usc/t9"><num value="9">9</num><heading>Arbitration</heading>'
  + direct + '<chapter identifier="/us/usc/t9/ch1"><num value="1">1</num>'
  + nested + '</chapter></title></main></uscDoc>';
const digest = (xml: string) => createHash('sha256').update(xml).digest('hex');
const observe = (xml: string, sourceSha256 = digest(xml)) => observeOwnedTitleDirectEditorialRoles(xml, {
  title: '9', release: 'PL 119-154', generatedAt: '2026-12-15T00:00:00.000Z', sourceSha256,
});

describe('candidate direct editorial role observation', () => {
  it('keeps direct publisher element order without promoting nested notes or non-elements', () => {
    const xml = source(`${singular}<!-- not an element -->\n${singular}<opaque/>${plural}`, plural);
    const result = observe(xml);
    if (!result.ok) throw result.error;
    expect(result.value).toEqual({
      candidateOnly: true, releaseEligible: false, title: '9', release: 'PL 119-154', sourceSha256: digest(xml),
      roles: [{ elementOrdinal: 2, role: 'note' }, { elementOrdinal: 3, role: 'note' }, { elementOrdinal: 5, role: 'notes' }],
    });
    const moved = observe(source(plural + singular, singular));
    if (!moved.ok) throw moved.error;
    expect(moved.value.roles).toEqual([{ elementOrdinal: 2, role: 'notes' }, { elementOrdinal: 3, role: 'note' }]);
  });

  it('rejects a stale raw pin even when the role roster is unchanged', () => {
    const xml = source(singular + plural);
    const result = observe(xml.replace('Example.', 'Different.'), digest(xml));
    if (result.ok) throw new Error('Unexpected observation');
    expect(result.error.message).toBe('Pinned source digest mismatch');
  });

  it.each(['note', 'notes'])('refuses a foreign direct %s even with fresh synthetic pins', (role) => {
    const result = observe(source(`<${role} xmlns="urn:fixture:foreign"/>`));
    if (result.ok) throw new Error('Unexpected observation');
    expect(result.error.message).toMatch(/Expected USLM namespace/);
  });

  it('enforces the byte and observation-row caps before producing a receipt', () => {
    const oversized = observe(source(' '.repeat(2 * 1024 * 1024)));
    if (oversized.ok) throw new Error('Unexpected observation');
    expect(oversized.error.message).toBe('Bounded title-admission byte limit');
    const tooMany = observe(source(singular.repeat(1025)));
    if (tooMany.ok) throw new Error('Unexpected observation');
    expect(tooMany.error.message).toBe('Bounded direct editorial role limit');
  });
});

describe('current Title 9 source-derived direct role envelope', () => {
  // Only expanded direct-element roles and order come from the independent
  // selected-member observation. No publisher section, ID, Notes, or TOC body
  // is retained. The shell below is a deliberately reduced fixture, not XML
  // bytes admitted as the current official member.
  // Original official OLRC archive: https://uscode.house.gov/download/releasepoints/us/pl/119/162not155/xml_uscAll%40119-162not155.zip
  // usc09.xml: 109544 UTF-8 bytes, CRC32 2a2c9e20,
  // SHA-256 3745b8ab3e76a6e7626c9000abd8c2471954fb62f75da80b06eaa231640e6b58.
  const current = '<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0">'
    + '<meta><docPublicationName>Online@119-162not155</docPublicationName></meta>'
    + '<main><title identifier="/us/usc/t9">'
    + '<num value="9"/><heading/><note/><note/><toc/><notes/>'
    + '<chapter/><chapter/><chapter/><chapter/>'
    + '</title></main></uscDoc>';
  const fixtureSha = 'e5fb875691f51ea26192cc42c72dd057b255b372412877286141620daa9ffbab';
  const opts = { title: '9', release: 'PL 119-162not155', generatedAt: '2026-12-18T00:00:00.000Z' };
  const roles = [{ elementOrdinal: 2, role: 'note' }, { elementOrdinal: 3, role: 'note' },
    { elementOrdinal: 5, role: 'notes' }];

  it('counts the real direct TOC slot before the current Notes wrapper', () => {
    expect(Buffer.byteLength(current)).toBe(283);
    expect(digest(current)).toBe(fixtureSha);
    const result = observeOwnedTitleDirectEditorialRoles(current, { ...opts, sourceSha256: fixtureSha });
    if (!result.ok) throw result.error;
    expect(result.value).toEqual({
      candidateOnly: true, releaseEligible: false, title: '9', release: opts.release,
      sourceSha256: fixtureSha, roles,
    });
  });

  it('does not confuse a moved wrapper or synthetic nested decoy with the observed direct slots', () => {
    const moved = current.replace('<toc/><notes/>', '<notes/><toc/>');
    const stale = observeOwnedTitleDirectEditorialRoles(moved, { ...opts, sourceSha256: fixtureSha });
    if (stale.ok) throw new Error('Unexpected observation on the original fixture pin');
    expect(stale.error.message).toBe('Pinned source digest mismatch');

    const syntheticallyMoved = observeOwnedTitleDirectEditorialRoles(moved, { ...opts, sourceSha256: digest(moved) });
    if (!syntheticallyMoved.ok) throw syntheticallyMoved.error;
    expect(syntheticallyMoved.value.roles).toEqual([...roles.slice(0, 2), { elementOrdinal: 4, role: 'notes' }]);

    const nested = current.replace('<chapter/>', '<chapter><notes><note/></notes></chapter>');
    const syntheticallyNested = observeOwnedTitleDirectEditorialRoles(nested, { ...opts, sourceSha256: digest(nested) });
    if (!syntheticallyNested.ok) throw syntheticallyNested.error;
    expect(syntheticallyNested.value.roles).toEqual(roles);
  });
});
