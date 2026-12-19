import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { compileOwnedTitle, traceOwnedTitleAdmission } from '../owned-title.js';
import { inventory, inventoryPin, model, receipt, receiptPin, sourcePin, xml } from './owned-title-admission.fixture.js';

const sha = (value: string) => createHash('sha256').update(value).digest('hex');
const scope = { title: '27', release: 'PL 119-154', generatedAt: '2026-12-16T23:40:00.000Z' };
const options = { ...scope, sourceSha256: sourcePin };
const issued = { json: receipt, sha256: receiptPin };

// Re-sign transport-only facts in adversarial fixtures to exercise the qualified contents.
// Owner, disposition, complete ancestry and model hash remain independently frozen.
function changed(source: string, retainOldReceipt = false) {
  expect(source).not.toBe(xml);
  const sourceSha256 = sha(source);
  const manifest = JSON.stringify({ ...JSON.parse(inventory), sourceSha256 });
  const publisherInventorySha256 = sha(manifest);
  const json = JSON.stringify({ ...JSON.parse(receipt), sourceSha256, publisherInventorySha256 });
  return traceOwnedTitleAdmission(source, { ...scope, sourceSha256 }, manifest, publisherInventorySha256,
    retainOldReceipt ? issued : { json, sha256: sha(json) });
}

describe('bounded candidate title admission and typed nested notice', () => {
  it('admits the independently frozen model without synthesizing a route or search eligibility', () => {
    const result = traceOwnedTitleAdmission(xml, options, inventory, inventoryPin, issued);
    expect(result.ok && result.value.records).toEqual([{ publisherId: model.owner, identifier: model.identifier,
      state: 'typed-notice-only', reason: null }]);
    expect(result.ok && result.value.typedNotice).toEqual(model);
    expect(result.ok && result.value.releaseEligible).toBe(false);
  });

  it('keeps exact fixture default compile bytes from the pre-change Git base', () => {
    const observed = compileOwnedTitle(xml, options);
    expect(observed.ok && sha(JSON.stringify(observed.value))).toBe('89c75d1464e42a14277d0db7a6fae6d89810f21208c57514fbb3f68789b5329c');
  });

  it.each([
    ['/us/usc/t27/ch8/schI"', '/us/usc/t27/ch8/schIII"', /complete notice ancestry mismatch/],
    ['status="repealed"', 'status="omitted"', /manifest owner identity/],
    ['id="idf17e15f9-d790-11f0-bdae-a8987afac842"', 'id="idf17e15f0-d790-11f0-bdae-a8987afac842"', /manifest owner identity/],
    ['Sept. 6, 1966', 'Sept. 7, 1966', /exact typed notice atoms mismatch/],
    ['<ref href="/us/pl/89/554/s8/a">', '<ref xmlns="urn:foreign" href="/us/pl/89/554/s8/a">', /expanded name inside typed notice/],
    ['</heading><notes', '</heading>unclassified text<notes', /notice block mixed content/],
    ['id="idf17e15fb-d790-11f0-bdae-a8987afac842"', 'id="idf17e15f9-d790-11f0-bdae-a8987afac842"', /Duplicate publisher UUID/],
  ])('rejects repinned mutation of %s', (before, after, reason) => {
    const result = changed(xml.replace(before, after));
    expect(result.ok ? '' : result.error.message).toMatch(reason);
  });

  it('rejects a byte-valid receipt transferred to another source and inventory', () => {
    const result = changed(xml.replace('Sept. 6, 1966', 'Sept. 7, 1966'), true);
    expect(result.ok ? '' : result.error.message).toMatch(/receipt source or inventory binding mismatch/);
  });

  it('rejects untrusted pins before admitting output', () => {
    const badReceipt = traceOwnedTitleAdmission(xml, options, inventory, inventoryPin, { json: receipt + ' ', sha256: receiptPin });
    const badInventory = traceOwnedTitleAdmission(xml, options, inventory + ' ', inventoryPin, issued);
    const badSource = traceOwnedTitleAdmission(xml + '\n', options, inventory, inventoryPin, issued);
    expect(badReceipt.ok ? '' : badReceipt.error.message).toMatch(/receipt digest mismatch/);
    expect(badInventory.ok ? '' : badInventory.error.message).toMatch(/inventory digest mismatch/);
    expect(badSource.ok ? '' : badSource.error.message).toMatch(/source digest mismatch/);
  });
});

it('joins ordered ordinary source owners by their own IDs and actual native chapter parent', () => {
  const scope = { title: '9', release: 'PL 119-162not155', generatedAt: '2026-12-18T00:00:00.000Z' };
  const id1 = 'id00000000-0000-4000-8000-000000000001';
  const id2 = 'id00000000-0000-4000-8000-000000000002';
  const section = (id: string, n: string) =>
    `<section id="${id}" identifier="/us/usc/t9/s${n}"><num value="${n}">${n}</num>`
    + '<heading>Equal heading</heading><content><p>Equal body.</p></content></section>';
  const a = section(id1, '10'), b = section(id2, '11');
  const source = (one: string, two: string) =>
    '<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"><meta>'
    + '<docPublicationName>Online@119-162not155</docPublicationName></meta>'
    + '<main><title identifier="/us/usc/t9"><num value="9">9</num>'
    + '<chapter identifier="/us/usc/t9/ch1"><num value="1">1</num>' + one + '</chapter>'
    + '<chapter identifier="/us/usc/t9/ch2"><num value="2">2</num>' + two + '</chapter>'
    + '</title></main></uscDoc>';
  const records = [
    { publisherId: id1, identifier: '/us/usc/t9/s10', chapterIdentifier: '/us/usc/t9/ch1',
      label: '10', sourceStatus: null, disposition: 'chapter', members: null,
      path: 'statutes/title-9/chapter-1/section-10.md' },
    { publisherId: id2, identifier: '/us/usc/t9/s11', chapterIdentifier: '/us/usc/t9/ch1',
      label: '11', sourceStatus: null, disposition: 'chapter', members: null,
      path: 'statutes/title-9/chapter-1/section-11.md' },
  ];
  const check = (xml: string) => {
    const sourceSha256 = sha(xml);
    const inventory = JSON.stringify({
      schema: 'usct.publisher-owner-inventory/v1', title: scope.title, release: scope.release, sourceSha256, records,
    });
    // Re-pin transport only in negatives; the independent owner facts above do not change.
    return traceOwnedTitleAdmission(xml, { ...scope, sourceSha256 }, inventory, sha(inventory));
  };
  const good = source(a + b, '');
  const compiled = compileOwnedTitle(good, { ...scope, sourceSha256: sha(good) });
  if (!compiled.ok) throw compiled.error;
  expect(compiled.value.sections.map(s => [s.owner.publisherId, s.path]))
    .toEqual(records.map(r => [r.publisherId, r.path]));
  const joined = check(good);
  if (!joined.ok) throw joined.error;
  expect(joined.value.records).toEqual(records.map(r => ({
    publisherId: r.publisherId, identifier: r.identifier, state: 'identity-only', reason: null,
  })));
  expect(joined.value.releaseEligible).toBe(false);
  for (const [bad, ordinal] of [
    [source(b + a, ''), 0],
    [source(a, b), 1],
    [source(section(id2, '10') + section(id1, '11'), ''), 0],
  ] as const) {
    const result = check(bad);
    expect(result.ok ? '' : result.error.message)
      .toBe(`Independent manifest owner identity or role mismatch at ordinal ${ordinal}`);
  }
  const foreign = check(source(a + b.replace('<section ', '<section xmlns="urn:foreign" '), ''));
  expect(foreign.ok ? '' : foreign.error.message).toMatch(/Expected USLM namespace/);
});
