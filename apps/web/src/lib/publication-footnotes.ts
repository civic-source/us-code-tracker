import { createHash } from 'node:crypto';
import { z } from 'astro/zod';
import { err, ok, PublicationReceiptSchema, type PublicationReceipt, type Result } from '@civic-source/types';
import type { PinnedFootnoteInput, SourceFootnoteProof } from './anchored-entry.js';

const Sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const TitleKey = z.string().regex(/^[1-9][0-9]*[a-z]?$/);
const Section = /^\d+[A-Za-z]*(?:[-–]\d+[A-Za-z]*)*$/;
const Route = z.string().regex(/^title-[1-9][0-9]*[a-z]?\/chapter-[0-9][a-z0-9-]*\/section-[0-9][a-z0-9-]*$/);
const NoteId = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,95}$/);
const ReleaseFields = {
  publicationId: z.string().min(1).max(200),
  acceptedDataCommitSha: z.string().regex(/^[a-f0-9]{40}$/),
  acceptedDataTag: z.string().regex(/^pl-[0-9]+-[0-9]+(?:not[0-9]+)*$/),
  manifestDigest: Sha256,
};
const Pin = z.strictObject({
  schema: z.literal('usct.source-footnote-pin/v1'), ...ReleaseFields,
  bundleSha256: Sha256, sourceMembers: z.record(TitleKey, Sha256),
});
const Bundle = z.strictObject({
  schema: z.literal('usct.source-footnote-bundle/v1'), ...ReleaseFields,
  records: z.array(z.strictObject({ route: Route, proofJson: z.string().min(2).max(512 * 1024) })).max(20000),
});
const OwnerProof = z.strictObject({
  owner: z.string().max(200).regex(/^\/us\/usc\/t[0-9]+[a-z]?\/s[0-9][A-Za-z0-9–-]*$/),
  bodySha256: Sha256,
  edition: z.string().regex(/^PL [0-9]+-[0-9]+(?:not[0-9]+)*$/),
  memberSha256: Sha256,
  ownerLocator: z.string().min(1).max(4096),
  occurrences: z.array(z.strictObject({ noteId: NoteId, locator: z.string().min(1).max(4096) })).min(1).max(1000),
  edges: z.array(z.strictObject({ id: NoteId, marker: z.string().regex(/^\d{1,6}$/), count: z.number().int().min(1).max(200) })).min(1).max(500),
});

export const MAX_PUBLICATION_FOOTNOTE_BYTES = 32 * 1024 * 1024;
const digest = (bytes: string) => createHash('sha256').update(bytes).digest('hex');
const protectedFragment = (body: string) => body.includes('#civic-fn-') || body.includes('#civic-fnref-');

export type PublicationFootnoteBinding = { proof: SourceFootnoteProof; pinned: PinnedFootnoteInput };
export type FootnotePublicationEntry = { id: string; body?: string; title: string; section: string };
type ReleaseIdentity = Pick<PublicationReceipt, keyof typeof ReleaseFields>;

function sameRelease(a: ReleaseIdentity, b: ReleaseIdentity): boolean {
  return a.publicationId === b.publicationId && a.acceptedDataCommitSha === b.acceptedDataCommitSha
    && a.acceptedDataTag === b.acceptedDataTag && a.manifestDigest === b.manifestDigest;
}

function checkBinding(proofJson: string, entry: FootnotePublicationEntry, expectedEdition: string, member: string | undefined): PublicationFootnoteBinding {
  const proof = OwnerProof.parse(JSON.parse(proofJson) as unknown);
  const token = entry.section.replaceAll('–', '-').toLowerCase();
  if (proofJson !== JSON.stringify(proof) || typeof entry.body !== 'string' || !protectedFragment(entry.body)
      || !TitleKey.safeParse(entry.title).success || !Section.test(entry.section)
      || !entry.id.startsWith(`title-${entry.title}/`) || !entry.id.endsWith(`/section-${token}`)
      || proof.owner !== `/us/usc/t${entry.title}/s${entry.section}` || proof.edition !== expectedEdition
      || proof.memberSha256 !== member || digest(entry.body) !== proof.bodySha256) {
    throw new Error(`Footnote proof does not match accepted section: ${entry.id}`);
  }
  return { proof, pinned: { edition: proof.edition, memberSha256: member, proofSha256: digest(proofJson) } };
}

/** Verify artifact closure against a separately trusted tracker pin, never a pin supplied by the proof artifact. */
export function verifyFootnotePublication(input: {
  receipt: unknown; trustedPin: unknown; bundle: string; entries: readonly FootnotePublicationEntry[];
}): Result<ReadonlyMap<string, PublicationFootnoteBinding>> {
  try {
    const receipt = PublicationReceiptSchema.parse(input.receipt);
    const pin = Pin.parse(input.trustedPin);
    if (!receipt.validationPassed || !receipt.requiredScopesComplete || receipt.trackerSubmodulePinSha !== receipt.acceptedDataCommitSha
        || !sameRelease(receipt, pin) || Buffer.byteLength(input.bundle) > MAX_PUBLICATION_FOOTNOTE_BYTES
        || digest(input.bundle) !== pin.bundleSha256) throw new Error('Footnote pin does not match accepted release and bundle');
    const bundle = Bundle.parse(JSON.parse(input.bundle) as unknown);
    if (!sameRelease(receipt, bundle)) throw new Error('Footnote bundle belongs to a different publication');
    const entries = new Map(input.entries.map(row => [row.id, row]));
    if (entries.size !== input.entries.length) throw new Error('Duplicate route in accepted statute collection');
    const result = new Map<string, PublicationFootnoteBinding>();
    const edition = `PL ${receipt.acceptedDataTag.slice(3)}`;
    for (const row of bundle.records) {
      const entry = entries.get(row.route);
      if (!entry || result.has(row.route)) throw new Error(`Orphaned or duplicate footnote proof: ${row.route}`);
      result.set(row.route, checkBinding(row.proofJson, entry, edition, pin.sourceMembers[entry.title]));
    }
    for (const entry of entries.values()) {
      if (typeof entry.body === 'string' && protectedFragment(entry.body) && !result.has(entry.id)) {
        throw new Error(`Missing admitted footnote proof: ${entry.id}`);
      }
    }
    return ok(result);
  } catch (error: unknown) {
    return err(error instanceof Error ? error : new Error(String(error)));
  }
}
