/**
 * Candidate-only projection of one authenticated USLM content occurrence, before Markdown.
 * The caller owns effective namespace, publisher owner/path and independent witness admission.
 * Do not pass a namespace-stripped but unverified source tree.
 */
const OWNED_NUMBERED = new Set(['subsection', 'paragraph', 'subparagraph', 'clause', 'subclause']);
const XML_WHITESPACE = /^[\t\r\n ]*$/;
const MAX_EVENTS = 64;
const MAX_PARAGRAPHS = 32;
const MAX_TEXT_BYTES = 8192;

type Raw = Record<string, unknown>;
type Paragraph = {
  source: 'direct-lead' | 'publisher-paragraph';
  childOrdinal: number;
  block: { kind: 'paragraph'; runs: [{ kind: 'text'; text: string }] };
};
export type MixedContentProse =
  | { status: 'not-applicable'; reason: 'other-content-shape' | 'no-direct-lead' }
  | { status: 'held'; reason: 'unsupported-parent' | 'unsupported-content' | 'unsupported-child'
      | 'unsupported-paragraph' | 'significant-tail' | 'bounds'; childOrdinal?: number }
  | { status: 'matched'; paragraphs: Paragraph[] };

function object(value: unknown): Raw | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Raw : undefined;
}

function onlyFields(value: Raw, ...keys: string[]): boolean {
  return Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function text(value: unknown): string | undefined {
  const node = object(value);
  return node && onlyFields(node, '#text') && typeof node['#text'] === 'string' ? node['#text'] : undefined;
}

function paragraph(source: Paragraph['source'], childOrdinal: number, raw: string): Paragraph {
  return { source, childOrdinal, block: { kind: 'paragraph', runs: [{ kind: 'text', text: raw }] } };
}

/** Only direct literal lead + native plain p children; every unrecognized shape is held or unclaimed. */
export function projectCandidateMixedContentProse(node: unknown, ownerRole: string): MixedContentProse {
  const content = object(node);
  if (!content || !Array.isArray(content.content)) return { status: 'not-applicable', reason: 'other-content-shape' };
  const children: readonly unknown[] = content.content;
  if (children.length > MAX_EVENTS) return { status: 'held', reason: 'bounds' };

  const firstParagraph = children.findIndex(child => Object.keys(object(child) ?? {}).some(key => /(?:^|:)p$/.test(key)));
  if (firstParagraph < 0) return { status: 'not-applicable', reason: 'other-content-shape' };
  if (!OWNED_NUMBERED.has(ownerRole)) return { status: 'held', reason: 'unsupported-parent' };
  if (!onlyFields(content, 'content')) return { status: 'held', reason: 'unsupported-content' };

  let lead = '';
  let leadBytes = 0;
  let leadOrdinal: number | undefined;
  for (let i = 0; i < firstParagraph; ++i) {
    const literal = text(children[i]);
    if (literal === undefined) return { status: 'held', reason: 'unsupported-child', childOrdinal: i };
    if (leadOrdinal === undefined && !XML_WHITESPACE.test(literal)) leadOrdinal = i;
    leadBytes += Buffer.byteLength(literal);
    if (leadBytes > MAX_TEXT_BYTES) return { status: 'held', reason: 'bounds', childOrdinal: i };
    lead += literal;
  }
  if (leadOrdinal === undefined) return { status: 'not-applicable', reason: 'no-direct-lead' };

  const paragraphs: Paragraph[] = [paragraph('direct-lead', leadOrdinal, lead)];
  for (let i = firstParagraph; i < children.length; ++i) {
    const child = children[i];
    const literal = text(child);
    if (literal !== undefined) {
      if (Buffer.byteLength(literal) > MAX_TEXT_BYTES) return { status: 'held', reason: 'bounds', childOrdinal: i };
      if (!XML_WHITESPACE.test(literal)) return { status: 'held', reason: 'significant-tail', childOrdinal: i };
      continue;
    }
    const p = object(child);
    if (!p || !Object.hasOwn(p, 'p')) return { status: 'held', reason: 'unsupported-child', childOrdinal: i };
    const attrs = object(p[':@']);
    const inner = Array.isArray(p.p) && p.p.length === 1 ? text(p.p[0]) : undefined;
    if (!onlyFields(p, 'p', ':@') || !attrs || !onlyFields(attrs, '@_class', '@_style')
        || attrs['@_class'] !== 'indent0' || attrs['@_style'] !== '-uslm-lc:I11'
        || inner === undefined || XML_WHITESPACE.test(inner)) {
      return { status: 'held', reason: 'unsupported-paragraph', childOrdinal: i };
    }
    if (paragraphs.length >= MAX_PARAGRAPHS || Buffer.byteLength(inner) > MAX_TEXT_BYTES) {
      return { status: 'held', reason: 'bounds', childOrdinal: i };
    }
    paragraphs.push(paragraph('publisher-paragraph', i, inner));
  }
  return { status: 'matched', paragraphs };
}
