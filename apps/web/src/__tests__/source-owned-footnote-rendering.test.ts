import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { withSubsectionAnchors, withSourceFootnoteLinks } from '../lib/anchored-entry.js';

const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const body = '# Witness\n\nFirst[1](#civic-fn-demo) and second[1](#civic-fn-demo).\n\n## Notes\n\n[1](#civic-fnref-demo) Payload [↩ 2](#civic-fnref-demo--occ-2)';
const entry = { sourceOwner: '/us/usc/t99/s1', body, rendered: { html: '' } };
const proof = {
  owner: entry.sourceOwner, bodySha256: digest(body), edition: 'PL 119-154', memberSha256: 'a'.repeat(64),
  ownerLocator: 'section[1]', edges: [{ id: 'demo', marker: '1', count: 2 }],
  occurrences: [{ noteId: 'demo', locator: 'section[1]/content[1]/ref[1]' }, { noteId: 'demo', locator: 'section[1]/content[1]/ref[2]' }],
};
const pin = { edition: proof.edition, memberSha256: proof.memberSha256, proofSha256: digest(JSON.stringify(proof)) };

describe('source-bound footnotes through the statute reader', () => {
  it('binds both callout occurrences and both returns to unique actual HTML IDs', async () => {
    const render = await withSourceFootnoteLinks(entry, proof, pin);
    if (!render.ok) throw render.error;
    const html = render.value.rendered.html;
    expect(html.match(/id="civic-fn-demo"/g)).toHaveLength(1);
    expect(html.match(/href="#civic-fn-demo"/g)).toHaveLength(2);
    for (const id of ['civic-fnref-demo', 'civic-fnref-demo--occ-2']) {
      expect(html.match(new RegExp(`id="${id}"`, 'g'))).toHaveLength(1);
      expect(html.match(new RegExp(`href="#${id}"`, 'g'))).toHaveLength(1);
    }
    expect(html.match(/role="doc-noteref"/g)).toHaveLength(2);
    expect(html.match(/role="doc-footnote"/g)).toHaveLength(1);
  });

  it('leaves ordinary renderer behavior unchanged without inventing footnote IDs', async () => {
    const rendered = await withSubsectionAnchors(entry);
    if (!rendered.ok) throw rendered.error;
    expect(rendered.value.rendered.html).toContain('href="#civic-fn-demo"');
    expect(rendered.value.rendered.html).not.toMatch(/id="civic-fn|role="doc-(?:noteref|footnote|backlink)"/);
  });

  it('rejects stray reserved fragments despite a correctly pinned empty proof', async () => {
    const empty = { ...proof, edges: [], occurrences: [] };
    const pinned = { ...pin, proofSha256: digest(JSON.stringify(empty)) };
    expect((await withSourceFootnoteLinks(entry, empty, pinned)).ok).toBe(false);
  });

  it('rejects correct-looking links if bound to another source owner or body', async () => {
    expect((await withSourceFootnoteLinks({ ...entry, sourceOwner: '/us/usc/t99/s2' }, proof, pin)).ok).toBe(false);
    expect((await withSourceFootnoteLinks({ ...entry, body: body + ' tampered' }, proof, pin)).ok).toBe(false);
  });

  it('rejects a mismatched return even with a pin for the altered body', async () => {
    const changed = body.replace('↩ 2](#civic-fnref-demo--occ-2)', '↩ 2](#civic-fnref-demo)');
    const edge = { ...proof, bodySha256: digest(changed) };
    const copied = { ...pin, proofSha256: digest(JSON.stringify(edge)) };
    expect((await withSourceFootnoteLinks({ ...entry, body: changed }, edge, copied)).ok).toBe(false);
  });

  it.each([
    ['peer editorial heading after Notes', body.replace('## Notes\n\n','## Notes\n\n## Miscellaneous\n\n')],
    ['nested editorial heading after Notes', body.replace('## Notes\n\n','## Notes\n\n### Miscellaneous\n\n')],
    ['formatted source-credit heading', body.replace('First[1]', '## Source *Credit*\n\nFirst[1]')],
  ])('rejects proof links in %s, even when the alternate body is pinned', async (_case, changed) => {
    const candidate = { ...proof, bodySha256: digest(changed) };
    const pinned = { ...pin, proofSha256: digest(JSON.stringify(candidate)) };
    expect((await withSourceFootnoteLinks({ ...entry, body: changed }, candidate, pinned)).ok).toBe(false);
  });

  it('keeps source-credit rewrites alongside valid proof-linked footnotes', async () => {
    const changed = body.replace('## Notes','## Source *Credit*\n\n[100 Stat. 3207–59](https://www.govinfo.gov/link/statute/100/3207)\n\n## *Notes*');
    const candidate = { ...proof, bodySha256: digest(changed) };
    const pinned = { ...pin, proofSha256: digest(JSON.stringify(candidate)) };
    const r = await withSourceFootnoteLinks({ ...entry, body: changed }, candidate, pinned);
    if (!r.ok) throw r.error;
    expect(r.value.rendered.html).toContain('id="civic-fn-demo"');
    expect(r.value.rendered.html).toContain('#page=60');
  });


  it('rejects an extra nonliteral same-document fragment reaching a proved ID', async () => {
    const changed = body + '\n\n## Source Credit\n\n[Unproved](#%63ivic-fn-demo)';
    const candidate = { ...proof, bodySha256: digest(changed) };
    const pinned = { ...pin, proofSha256: digest(JSON.stringify(candidate)) };
    expect((await withSourceFootnoteLinks({ ...entry, body: changed }, candidate, pinned)).ok).toBe(false);
  });

  it('rejects encoded reserved fragments with a correctly pinned empty proof', async () => {
    const changed = '# Witness\n\n[Unproved](#%63ivic-fn-demo)';
    const candidate = { ...proof, bodySha256: digest(changed), occurrences: [], edges: [] };
    const pinned = { ...pin, proofSha256: digest(JSON.stringify(candidate)) };
    expect((await withSourceFootnoteLinks({ ...entry, body: changed }, candidate, pinned)).ok).toBe(false);
  });

});
