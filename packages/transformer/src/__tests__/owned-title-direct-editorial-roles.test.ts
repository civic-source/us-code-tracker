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
