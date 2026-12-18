import { describe, expect, it, vi } from 'vitest';
import { XmlToMarkdownAdapter } from '../index.js';

const title9 = (body: string, chapter = '1') =>
  '<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"><meta>'
  + '<docPublicationName>Online@119-162not155</docPublicationName></meta><main>'
  + '<title identifier="/us/usc/t9"><num value="9">9</num><heading>Arbitration</heading>'
  + '<note topic="miscellaneous"><p>This does not own a section.</p></note>'
  + `<chapter identifier="/us/usc/t9/ch${chapter}"><num value="${chapter}">${chapter}</num>`
  + body + '</chapter></title></main></uscDoc>';
const section = (id: string, status = '') =>
  `<section identifier="/us/usc/t9/s1" id="${id}"${status}><num value="1">1</num>`
  + '<heading>Fixture</heading><content><p>Exact synthetic text.</p></content></section>';

describe('legacy owned-section emission observation (candidate only)', () => {
  const legacy = new XmlToMarkdownAdapter('PL 119-162not155');
  const observed = (xml: string) => {
    const result = legacy.transformToFilesWithOwnerObservations(xml);
    if (!result.ok) throw result.error;
    return result.value;
  };

  it('keeps the actual source ID and explicit status that an emitted path cannot establish', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-15T00:00:00.000Z'));
      const genuine = title9(section('idfixture-a'));
      const substituted = title9(section('idfixture-b', ' status="repealed"'));
      const a = observed(genuine);
      const b = observed(substituted);
      const before = legacy.transformToFiles(genuine);
      if (!before.ok) throw before.error;
      expect(a.files).toEqual(before.value);
      expect(a.files).toEqual(b.files);
      const path = 'statutes/title-9/chapter-1/section-1.md';
      expect(a.observations).toEqual([{
        publisherId: 'idfixture-a', identifier: '/us/usc/t9/s1', sourceStatus: null, outcome: 'emitted', path,
      }]);
      expect(b.observations).toEqual([{
        publisherId: 'idfixture-b', identifier: '/us/usc/t9/s1', sourceStatus: 'repealed', outcome: 'emitted', path,
      }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('records an attempted section held when legacy generation silently skips it', () => {
    // parseInt returns Infinity for this synthetic chapter. The real Markdown
    // frontmatter validator rejects it; legacy historically returns ok([]).
    const xml = title9(section('idfixture-a'), '9'.repeat(320));
    const before = legacy.transformToFiles(xml);
    if (!before.ok) throw before.error;
    expect(before.value).toEqual([]);
    expect(observed(xml)).toEqual({ files: [], observations: [{
      publisherId: 'idfixture-a', identifier: '/us/usc/t9/s1', sourceStatus: null, outcome: 'held', path: null,
    }] });
  });

  it('does not claim a complete source roster when the legacy walker misses a branch', () => {
    const xml = title9('<opaque>' + section('idfixture-a') + '</opaque>');
    expect(observed(xml)).toEqual({ files: [], observations: [] });
  });
});
