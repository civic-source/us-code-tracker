/** The reader can attribute text and identify its page without deciding its legal force. */
type StatuteStructuredDataInput = Readonly<{
  classification: string;
  title: string;
  canonicalUrl: string;
}>;

export function serializeStatuteStructuredData(input: StatuteStructuredDataInput): string {
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'Legislation',
    name: input.classification,
    headline: input.title.replace(/^Section \S+ - /, ''),
    legislationIdentifier: input.classification,
    legislationJurisdiction: 'US',
    isPartOf: { '@type': 'Legislation', name: 'United States Code', legislationIdentifier: 'USC' },
    url: input.canonicalUrl,
    publisher: { '@type': 'Organization', name: 'Office of the Law Revision Counsel', url: 'https://uscode.house.gov/' },
  }).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}
