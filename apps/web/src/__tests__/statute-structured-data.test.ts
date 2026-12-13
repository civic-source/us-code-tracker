import { describe, expect, it } from 'vitest';
import { serializeStatuteStructuredData } from '../lib/statute-structured-data.js';

describe('statute structured data', () => {
  const statute = {
    classification: '25 U.S.C. § 100',
    title: 'Section 100 - Repealed. Fixture title.',
    canonicalUrl: 'https://civic-source.github.io/us-code-tracker/statute/title-25/chapter-4/section-100/',
  };

  it('keeps identity and source but does not infer legal facts from acquisition metadata', () => {
    const early = { ...statute, generatedAt: '2000-01-01', status: 'active' };
    const late = { ...statute, generatedAt: '2026-12-13', status: 'repealed' };
    const json = serializeStatuteStructuredData(early);
    expect(json).toEqual(serializeStatuteStructuredData(late));
    const structured = JSON.parse(json);
    expect(structured).toMatchObject({
      '@type': 'Legislation',
      name: statute.classification,
      headline: 'Repealed. Fixture title.',
      legislationIdentifier: statute.classification,
      url: statute.canonicalUrl,
      publisher: { name: 'Office of the Law Revision Counsel' },
    });
    expect(structured).not.toHaveProperty('dateModified');
    expect(structured).not.toHaveProperty('legislationLegalForce');
  });

  it('round-trips text while keeping literal script delimiters inert', () => {
    const headline = '</script><script id="injected">1</script> &';
    const raw = serializeStatuteStructuredData({ ...statute, title: 'Section 100 - ' + headline });
    expect(raw).not.toMatch(/[<>&]/);
    expect(JSON.parse(raw).headline).toEqual(headline);
  });
});
