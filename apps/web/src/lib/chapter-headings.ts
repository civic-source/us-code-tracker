import publisherHeadings from '../data/official-chapter-headings.json';

type PublisherHeading = string | { label: string; bracketed: boolean };

interface PublisherHeadingEntry {
  headings: Record<string, Record<string, PublisherHeading>>;
}

const catalog: Record<string, PublisherHeadingEntry> = publisherHeadings;

/** Only return a heading witnessed for the exact published data edition and route. */
export function officialChapterHeading(release: string, title: string, chapter: string): PublisherHeading | null {
  if (!Object.hasOwn(catalog, release)) return null;
  const headings = catalog[release]?.headings;
  if (!headings || !Object.hasOwn(headings, title)) return null;
  const chapters = headings[title];
  const key = chapter.toLowerCase();
  return chapters && Object.hasOwn(chapters, key) ? chapters[key] ?? null : null;
}


/** Rejoin source punctuation around the whole chapter label, not just its heading. */
export function chapterLabelParts(number: string, heading: PublisherHeading | null): { number: string; caption: string } {
  if (heading === null) return { number, caption: '' };
  if (typeof heading === 'string') return { number, caption: `—\u00a0${heading}` };
  return {
    number: heading.bracketed ? `[${number}` : number,
    caption: `—\u00a0${heading.label}${heading.bracketed ? ']' : ''}`,
  };
}
