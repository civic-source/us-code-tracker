import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { compileOwnedTitle, traceOwnedTitleAdmission } from '../owned-title.js';

const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const uid = (n: number): string => 'id00000000-0000-0000-0000-' + String(n).padStart(12, '0');
const title = '/us/usc/t13';
const chapter = title + '/ch1';
const titleId = uid(1);
const chapterId = uid(2);
const cfg = { title: '13', release: 'PL 119-154', generatedAt: '2026-12-16T23:40:00.000Z' };
const ancestry = [['title', title, titleId], ['chapter', chapter, chapterId]];
const twoRefs = '<ref href="/us/act/1921-04-01/ch1">Apr. 1, 1921, ch. 1</ref>, <ref href="/us/stat/42/1">42 Stat. 1</ref>';
const dated = 'Added <ref href="/us/pl/85/207/s5">Pub. L. 85–207, § 5</ref>, <date date="1957-08-28">Aug. 28, 1957</date>, <ref href="/us/stat/71/481">71 Stat. 481</ref>';
const xml = '<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"><meta><docPublicationName>Online@119-154</docPublicationName></meta>' +
  '<main><title identifier="/us/usc/t13" id="' + titleId + '"><num value="13">13</num><chapter identifier="' + chapter +
  '" id="' + chapterId + '"><num value="1">1</num>' +
  '<section identifier="' + title + '/s1" id="' + uid(3) + '"><num value="1">§ 1.</num><heading> First example</heading>' +
  '<content><p class="indent0" style="-uslm-lc:I11">One plain paragraph remains.</p></content><sourceCredit id="' + uid(4) +
  '">(' + twoRefs + '.)</sourceCredit></section>' +
  '<section identifier="' + title + '/s2" id="' + uid(5) + '"><num value="2">§ 2.</num><heading> Second example</heading>' +
  '<content><p class="indent0" style="-uslm-lc:I11">Authorized legal prose remains.</p></content><sourceCredit id="' + uid(6) +
  '">(' + dated + '.)</sourceCredit></section></chapter></title></main></uscDoc>';

// Handwritten independent expected role atoms, words, tails and ancestry; do not derive from candidate output or transformed XML.
const expected = [{
  owner: uid(3), identifier: title + '/s1', ancestors: ancestry, number: '§ 1.', heading: ' First example',
  paragraph: 'One plain paragraph remains.', creditOwner: uid(4),
  credit: [
    { kind: 'text', text: '(' },
    { kind: 'inert-locator', locator: '/us/act/1921-04-01/ch1', text: 'Apr. 1, 1921, ch. 1' },
    { kind: 'text', text: ', ' },
    { kind: 'inert-locator', locator: '/us/stat/42/1', text: '42 Stat. 1' },
    { kind: 'text', text: '.)' },
  ], searchEligible: false,
}, {
  owner: uid(5), identifier: title + '/s2', ancestors: ancestry, number: '§ 2.', heading: ' Second example',
  paragraph: 'Authorized legal prose remains.', creditOwner: uid(6),
  credit: [
    { kind: 'text', text: '(Added ' },
    { kind: 'inert-locator', locator: '/us/pl/85/207/s5', text: 'Pub. L. 85–207, § 5' },
    { kind: 'text', text: ', ' },
    { kind: 'date', date: '1957-08-28', text: 'Aug. 28, 1957' },
    { kind: 'text', text: ', ' },
    { kind: 'inert-locator', locator: '/us/stat/71/481', text: '71 Stat. 481' },
    { kind: 'text', text: '.)' },
  ], searchEligible: false,
}];
const issuerRows = expected.map(m => ({ owner: m.owner, identifier: m.identifier, ancestors: m.ancestors,
  modelSha256: sha(JSON.stringify(m)) }));

function signedTransport(source = xml, owners = issuerRows) {
  const sourceSha256 = sha(source);
  const inventory = JSON.stringify({ schema: 'usct.publisher-owner-inventory/v1', title: cfg.title,
    release: cfg.release, sourceSha256, records: [1, 2].map((i) => ({ publisherId: uid(i * 2 + 1),
      identifier: title + '/s' + i, chapterIdentifier: chapter, label: String(i), sourceStatus: null,
      disposition: 'chapter', members: null, path: 'statutes/title-13/chapter-1/section-' + i + '.md' })) });
  const inventoryPin = sha(inventory);
  const json = JSON.stringify({ sourceSha256, publisherInventorySha256: inventoryPin, owners });
  return { source, options: { ...cfg, sourceSha256 }, inventory, inventoryPin, receipt: { json, sha256: sha(json) } };
}
function candidate(t = signedTransport()) {
  return traceOwnedTitleAdmission(t.source, t.options, t.inventory, t.inventoryPin, undefined, t.receipt);
}

describe('bounded typed operative admission (never a render or search grant)', () => {
  it('preserves both exact source profiles and whole-title identity count', () => {
    const r = candidate();
    if (!r.ok) throw r.error;
    expect(r.value.typedOperatives).toEqual(expected);
    expect(r.value.records.map(x => x.state)).toEqual(['typed-operative-only', 'typed-operative-only']);
    expect(r.value.releaseEligible).toBe(false);
    expect(r.value.records).toHaveLength(2);
  });

  it('keeps the pre-change default compiler fixture hash and does not project without independent receipts', () => {
    const t = signedTransport();
    const compiled = compileOwnedTitle(t.source, t.options);
    if (!compiled.ok) throw compiled.error;
    expect(sha(JSON.stringify(compiled.value))).toBe('1ef33adaec65376982cf19999e3b657729a39f2d2c1092be9b701923779ca30b');
    const trace = traceOwnedTitleAdmission(t.source, t.options, t.inventory, t.inventoryPin);
    if (!trace.ok) throw trace.error;
    expect(trace.value.typedOperatives).toBeUndefined();
    expect(trace.value.records.map(x => x.state)).toEqual(['identity-only', 'identity-only']);
  });

  it.each([
    ['Authorized legal prose remains.', 'Substituted legal prose remains.', /exact operative model digest/],
    ['date="1957-08-28"', 'date="1957-08-29"', /exact operative model digest/],
    ['<date ', '<date xmlns="urn:foreign" ', /expanded name inside typed notice/],
    ['/us/pl/85/207/s5', '/us/xx/85/207/s5', /Source Credit roles/],
  ] as const)('rejects same-owner mutated source %s with repinned transport', (before, after, message) => {
    const changed = xml.replace(before, after);
    expect(changed).not.toBe(xml);
    const r = candidate(signedTransport(changed));
    expect(r.ok ? '' : r.error.message).toMatch(message);
  });

  it('rejects an actual same-count ancestry mismatch and a distinct same-owner model pin', () => {
    const t = signedTransport(xml, [issuerRows[0]!, { ...issuerRows[1]!, ancestors: [
      ancestry[0]!, ['chapter', title + '/ch2', chapterId],
    ] }]);
    const r = candidate(t);
    expect(r.ok ? '' : r.error.message).toMatch(/operative ancestry/);
    const changed = candidate(signedTransport(xml, [issuerRows[0]!, { ...issuerRows[1]!, modelSha256: '0'.repeat(64) }]));
    expect(changed.ok ? '' : changed.error.message).toMatch(/exact operative model digest/);
  });

  it('rejects duplicate/equal JSON keys and noncompact receipt encoding even when byte pins are recomputed', () => {
    const t = signedTransport();
    const malformed = [
      t.receipt.json.replace('{"sourceSha256":', '{"sourceSha256":"' + t.options.sourceSha256 + '","sourceSha256":'),
      t.receipt.json + '\n',
    ];
    for (const json of malformed) {
      expect(json).not.toBe(t.receipt.json);
      const r = candidate({ ...t, receipt: { json, sha256: sha(json) } });
      expect(r.ok ? '' : r.error.message).toMatch(/compact duplicate-free typed operative receipt/);
    }
  });

  it('preserves the existing small-title input cap', () => {
    const t = signedTransport();
    const r = candidate({ ...t, source: t.source + ' '.repeat(2 * 1024 * 1024) });
    expect(r.ok ? '' : r.error.message).toMatch(/title-admission byte limit/);
  });
});
