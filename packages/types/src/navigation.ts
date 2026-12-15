import { z } from 'zod';

/** Full USLM section display label. Only the observed en dash and ASCII hyphen
 * are equivalent for lookup. Keep the publisher's spelling for display. */
export const USC_SECTION_LABEL_PATTERN = String.raw`\d+[a-zA-Z]*(?:[-–]\d+[a-zA-Z]*)*`;
const fullSectionLabel = new RegExp(`^${USC_SECTION_LABEL_PATTERN}(?![\\s\\S])`);

export function asciiUscSectionLabel(label: string): string | null {
  return fullSectionLabel.test(label) ? label.replaceAll('–', '-') : null;
}

export function uscSectionRouteToken(label: string): string | null {
  return asciiUscSectionLabel(label)?.toLowerCase() ?? null;
}

export const RouteIdentitySchema = z.strictObject({
  publicationId: z.string().min(1).max(160),
  acceptedDataCommitSha: z.string().regex(/^[0-9a-f]{40}$/),
  releaseId: z.string().regex(/^pl-\d+-[0-9a-z-]+$/),
  titleId: z.string().regex(/^\d+[a-z]?$/),
});
export type RouteIdentity = z.infer<typeof RouteIdentitySchema>;

export const RouteIndexSchema = z.strictObject({
  schemaVersion: z.literal('usct.route-index/v1'),
  identity: RouteIdentitySchema,
  entries: z.array(z.strictObject({
    // v1 carries an ASCII lookup token, not the publisher's display label.
    section: z.string().regex(/^\d+[a-zA-Z]*(?:-\d+[a-zA-Z]*)*(?![\s\S])/),
    path: z.string().regex(/^title-\d+[a-z]?\/chapter-\d+[a-zA-Z-]*\/section-[0-9a-zA-Z-]+$/),
    disposition: z.string().min(1).max(80),
  })).max(20000),
});
export type RouteIndex = z.infer<typeof RouteIndexSchema>;
