import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { TokenBucket } from '../../packages/shared/src/index.js';
import { compileOwnedTitle } from '../../packages/transformer/src/owned-title.js';
import { stageOwnedTitleCandidate } from '../import-history.js';
import { parseReleasePointStr } from '../lib/release-points.js';
import type { TitleFetch } from '../lib/import-helpers.js';

const release = parseReleasePointStr('pl/119/162not155')!;
const title = (body: string) =>
  '<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"><meta><docPublicationName>Online@119-162not155</docPublicationName></meta>'
  + '<main><title identifier="/us/usc/t9"><num value="9">9</num><heading>Arbitration</heading>'
  + '<note topic="miscellaneous"><p>Direct editorial wrapper, not an owner.</p></note>'
  + '<chapter identifier="/us/usc/t9/ch1"><num value="1">1</num>' + body + '</chapter></title></main></uscDoc>';
const section = (n: number, id: string, content: string) =>
  `<section id="${id}" identifier="/us/usc/t9/s${n}"><num value="${n}">${n}</num>`
  + `<heading>Section fixture</heading>${content}</section>`;
const body = '<content><p>Exact synthetic provision.</p></content>';
const good = title(section(1,'fixture-1',body) + section(2,'fixture-2',body));
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const row = (n: number, publisherId = `fixture-${n}`) => ({
  publisherId, identifier: `/us/usc/t9/s${n}`, chapterIdentifier: '/us/usc/t9/ch1', label: String(n),
  sourceStatus: null, disposition: 'chapter', members: null, path: `statutes/title-9/chapter-1/section-${n}.md`,
});
const run = (xml: string, rows = [row(1),row(2)], fetched: TitleFetch = {kind:'ok',xml}) => {
  const sourceSha256 = hash(xml);
  // Independently specified fixture rows, not inferred from the producer or successful trace.
  const inventoryJson = JSON.stringify({schema:'usct.publisher-owner-inventory/v1',title:'9',
    release:release.label, sourceSha256, records:rows});
  return stageOwnedTitleCandidate(release,'09',{
    memberName:'usc09.xml', memberBytes:Buffer.byteLength(xml), sourceSha256, generatedAt:'2026-12-18T00:00:00.000Z',
    inventoryJson, inventorySha256:hash(inventoryJson),
  },new TokenBucket({capacity:1,refillRate:1,refillIntervalMs:1000}),async (rp,member) => {
    expect(rp.label).toBe('PL 119-162not155');
    expect(member).toBe('09');
    return fetched;
  });
};

describe('candidate owned regular-title stage (no legacy writes)', () => {
  it('joins the actual compiled owner IDs, paths and bodies to an independent fixture roster', async () => {
    const result = await run(good);
    if (!result.ok) throw result.error;
    expect(result.value.candidateOnly).toBe(true);
    expect(result.value.releaseEligible).toBe(false);
    expect(result.value.sections.map(({publisherId,path,sourceStatus})=>({publisherId,path,sourceStatus})))
      .toEqual([row(1),row(2)].map(({publisherId,path,sourceStatus})=>({publisherId,path,sourceStatus})));
    expect(result.value.sections.every(x=>x.bodyMarkdown.includes('Exact synthetic provision.'))).toBe(true);
  });

  it('rejects same visible paths with swapped publisher IDs, even after repinning the receipt', async () => {
    const result = await run(good,[row(1,'fixture-2'),row(2,'fixture-1')]);
    if (result.ok) throw new Error('Unexpected candidate');
    expect(result.error.message).toMatch(/independent manifest owner identity/iu);
  });

  it('rejects a forged reduced cohort on the same source instead of silently dropping the other owner', async () => {
    const result = await run(good,[row(1)]);
    if (result.ok) throw new Error('Unexpected candidate');
    expect(result.error.message).toMatch(/additional publisher owner/iu);
  });

  it('rejects a same-width stale fetch against the unchanged independently fixed source digest', async () => {
    const stale = good.replace('Exact synthetic provision.', 'Exact different provision.');
    expect(stale).not.toBe(good);
    expect(Buffer.byteLength(stale)).toBe(Buffer.byteLength(good));
    const result = await run(good,[row(1),row(2)],{kind:'ok',xml:stale});
    if (result.ok) throw new Error('Unexpected candidate');
    expect(result.error.message).toBe('Pinned owned title member absent or changed');
  });

  it('rejects an active heading-only section instead of counting it as body output', async () => {
    const result = await run(title(section(1,'fixture-1','')+section(2,'fixture-2',body)));
    if (result.ok) throw new Error('Unexpected candidate');
    expect(result.error.message).toBe('Owned title emitted empty body');
  });
  it('does not count real emitted Credit and Notes as operative body presence', async () => {
    const editorial = '<sourceCredit><p>Editorial credit fixture.</p></sourceCredit>'
      + '<notes><note topic="miscellaneous"><p>Editorial note fixture.</p></note></notes>';
    const xml = title(section(1,'fixture-1',editorial)+section(2,'fixture-2',body));
    const control = compileOwnedTitle(xml,{title:'9',release:release.label,
      generatedAt:'2026-12-18T00:00:00.000Z',sourceSha256:hash(xml)});
    if (!control.ok) throw control.error;
    expect(control.value.sections[0]?.bodyMarkdown).toContain('## Source Credit');
    expect(control.value.sections[0]?.bodyMarkdown).toContain('Editorial credit fixture.');
    expect(control.value.sections[0]?.bodyMarkdown).toContain('## Notes');
    expect(control.value.sections[0]?.bodyMarkdown).toContain('Editorial note fixture.');
    const result = await run(xml);
    if (result.ok) throw new Error('Unexpected candidate');
    expect(result.error.message).toBe('Owned title emitted empty body');
  });

});
