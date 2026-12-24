import { unified } from '@astrojs/markdown-remark';
import rehypeSanitize from 'rehype-sanitize';
import { err, ok } from '@civic-source/types';
import type { Result } from '@civic-source/types';
import subsectionAnchors from './subsection-anchors.js';
import sourceCreditLinks from './source-credit-links.js';

import { bindSourceFootnoteLinks, rejectUnboundFootnoteLinks } from './source-footnote-links.js';
import type { FootnoteEdge } from './source-footnote-links.js';

export const statuteMarkdown = unified({ rehypePlugins: [rehypeSanitize] });
const currentAnchoredMarkdown = (literal: boolean) => unified({
  ...(literal ? { smartypants: false } : {}),
  rehypePlugins: [rehypeSanitize, sourceCreditLinks, subsectionAnchors],
});
const anchoredMarkdown = currentAnchoredMarkdown(false);
const literalAnchoredMarkdown = currentAnchoredMarkdown(true);
export const LEGACY_CURRENT_PROFILE = 'legacy-smart-typography/v1' as const;
export const LITERAL_CURRENT_PROFILE = 'publisher-literal-punctuation/v1' as const;
export type CurrentReaderProfile = typeof LEGACY_CURRENT_PROFILE | typeof LITERAL_CURRENT_PROFILE;
const renderers = new Map<CurrentReaderProfile, ReturnType<typeof anchoredMarkdown.createRenderer>>();

interface RenderedEntry { body?: string; rendered?: { html: string } }

/** Only standalone section pages receive subsection IDs; chapter rollups retain their HTML. */
export async function withSubsectionAnchors<T extends RenderedEntry>(entry: T, profile: CurrentReaderProfile = LEGACY_CURRENT_PROFILE): Promise<Result<T>> {
  if (typeof entry.body !== 'string' || !entry.rendered) return err(new Error('Statute rendering requires the retained body and compiled HTML'));
  if (profile !== LEGACY_CURRENT_PROFILE && profile !== LITERAL_CURRENT_PROFILE) return err(new Error('Unknown current reader profile'));
  try {
    let renderer = renderers.get(profile);
    if (!renderer) {
      renderer = (profile === LEGACY_CURRENT_PROFILE ? anchoredMarkdown : literalAnchoredMarkdown).createRenderer({});
      renderers.set(profile, renderer);
    }
    const compiled = await (await renderer).render(entry.body);
    return ok({ ...entry, rendered: { ...entry.rendered, html: compiled.code } });
  } catch { return err(new Error('Could not compile subsection anchors')); }
}

export interface SourceFootnoteProof {
  owner: string;
  bodySha256: string;
  edition: string;
  memberSha256: string;
  ownerLocator: string;
  occurrences: ReadonlyArray<{ noteId: string; locator: string }>;
  edges: readonly FootnoteEdge[];
}
export interface PinnedFootnoteInput {
  edition: string;
  memberSha256: string;
  proofSha256: string;
}

async function digest(body: string): Promise<string> {
  const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body));
  return [...new Uint8Array(raw)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

/** Source-owned reader entry point. The caller must supply independently admitted publisher evidence. */
export async function withSourceFootnoteLinks<T extends RenderedEntry & { sourceOwner: string }>(
  entry: T, proof: SourceFootnoteProof, pinned: PinnedFootnoteInput,
): Promise<Result<T>> {
  const body = entry.body;
  if (!entry.rendered || typeof body !== 'string' || !proof.owner || proof.owner !== entry.sourceOwner
      || await digest(body) !== proof.bodySha256 || proof.edition !== pinned.edition
      || !/^[a-f0-9]{64}$/.test(proof.memberSha256) || proof.memberSha256 !== pinned.memberSha256
      || await digest(JSON.stringify(proof)) !== pinned.proofSha256) {
    return err(new Error('Source footnote proof does not bind the pinned source, owner and body'));
  }
  const locators = new Set(proof.occurrences.map(edge => edge.locator));
  const counts = new Map<string, number>();
  for (const { noteId, locator } of proof.occurrences) {
    if (!proof.ownerLocator || !locator.startsWith(proof.ownerLocator + '/')) {
      return err(new Error('Footnote occurrence is outside its source owner'));
    }
    counts.set(noteId, (counts.get(noteId) ?? 0) + 1);
  }
  if (locators.size !== proof.occurrences.length || counts.size !== proof.edges.length
      || proof.edges.some(edge => counts.get(edge.id) !== edge.count)) {
    return err(new Error('Footnote occurrence inventory differs from its proof'));
  }
  try {
    const plugin = proof.edges.length ? () => bindSourceFootnoteLinks(proof.edges) : rejectUnboundFootnoteLinks;
    const checked = unified({ rehypePlugins: [rehypeSanitize, sourceCreditLinks, subsectionAnchors, plugin] });
    const compiled = await (await checked.createRenderer({})).render(body);
    return ok({ ...entry, rendered: { ...entry.rendered, html: compiled.code } });
  } catch { return err(new Error('Could not compile source-owned footnotes')); }
}
