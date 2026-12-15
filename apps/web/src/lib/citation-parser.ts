import { USC_SECTION_LABEL_PATTERN, uscSectionRouteToken } from '@civic-source/types';

const citationPattern = new RegExp(
  String.raw`^(?:title\s+)?(\d+[a-z]?)\s*(?:u\.?s\.?c\.?a?|title|:|§)?\s*(?:sec(?:tion)?\.?|§|:|-)?\s*(${USC_SECTION_LABEL_PATTERN})((?:\([a-zA-Z0-9]+\)){0,5})$`,
  'i',
);

export interface CitationJump {
  title: string;
  section: string;
  display: string;
  pinpoint?: string[];
}

/**
 * Parses informal or formal U.S. Code legal citations into title and section.
 * Handles:
 * - "18 usc 111", "18 U.S.C. § 111", "18 U.S.C. 111"
 * - "title 18 section 111", "Title 18 § 111"
 * - "18 § 111", "18:111", "18-111"
 * - "42 usc 1983", "26 usc 501", "5 usc 552"
 */
export function parseCitation(input: string): CitationJump | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const match = citationPattern.exec(trimmed);

  if (!match) return null;

  const title = match[1]?.toLowerCase();
  const label = match[2];
  const section = label && uscSectionRouteToken(label);

  if (!title || !section) return null;

  const pinpoint = [...(match[3] ?? '').matchAll(/\(([a-zA-Z0-9]+)\)/g)].map(part => part[1]!);
  return {
    title,
    section,
    display: `${title.toUpperCase()} U.S.C. § ${label}${match[3] ?? ''}`,
    ...(pinpoint.length ? { pinpoint } : {}),
  };
}
