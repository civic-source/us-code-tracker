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

  it('refuses reserved fragments on the default route without trusted proof', async () => {
    expect((await withSubsectionAnchors(entry)).ok).toBe(false);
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
});
