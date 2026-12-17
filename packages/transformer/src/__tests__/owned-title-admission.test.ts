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
