import publisherHeadings from '../data/official-chapter-headings.json';

interface PublisherHeadingEntry {
  headings: Record<string, Record<string, string>>;
}

const catalog: Record<string, PublisherHeadingEntry> = publisherHeadings;

/** Only return a heading witnessed for the exact published data edition and route. */
export function officialChapterHeading(release: string, title: string, chapter: string): string | null {
  if (!Object.hasOwn(catalog, release)) return null;
  const headings = catalog[release]?.headings;
  if (!headings || !Object.hasOwn(headings, title)) return null;
  const chapters = headings[title];
  const key = chapter.toLowerCase();
  return chapters && Object.hasOwn(chapters, key) ? chapters[key] ?? null : null;
}
