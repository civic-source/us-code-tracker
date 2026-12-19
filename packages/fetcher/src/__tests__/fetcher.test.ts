import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createHash } from 'node:crypto';
import {
  OlrcFetcher,
  sha256,
  fetchWithRetry,
  parseReleasePoints,
  parsePriorReleasePoints,
  parseCurrentRelease,
  parseOlrcDateToIso,
  readBodyCapped,
  readBytesCapped,
} from '../fetcher.js';
import {
  OLRC_DOWNLOAD_PAGE,
  OLRC_LEGACY_DOWNLOAD_PAGE,
  OLRC_PRIOR_RELEASE_POINTS_PAGE,
  OLRC_LEGACY_PRIOR_RELEASE_POINTS_PAGE,
} from '../constants.js';
import { HashStore } from '../hash-store.js';
import { createLogger } from '@civic-source/shared';
import type { ReleasePoint } from '@civic-source/types';

// --- sha256 ---

describe('sha256', () => {
  it('returns correct hex digest', () => {
    const buf = Buffer.from('hello');
    const expected = createHash('sha256').update(buf).digest('hex');
    expect(sha256(buf)).toBe(expected);
  });

  it('returns different hashes for different inputs', () => {
    expect(sha256(Buffer.from('a'))).not.toBe(sha256(Buffer.from('b')));
  });
});

// --- parseCurrentRelease ---

describe('parseCurrentRelease', () => {
  it('extracts public law and date from download page header', () => {
    const html = `<h2>Public Law 119-73 (01/23/2026)</h2>`;
    const result = parseCurrentRelease(html);
    expect(result).toBeDefined();
    expect(result?.publicLaw).toBe('PL 119-73');
    expect(result?.congress).toBe('119');
    expect(result?.law).toBe('73');
    expect(result?.dateET).toBe('2026-01-23T00:00:00.000Z');
  });

  it('returns undefined for HTML with no release info', () => {
    expect(parseCurrentRelease('<html><body>No info</body></html>')).toBeUndefined();
  });

  it('parses Nov-2026 OLRC prose date format and header fallback', () => {
    const html = `
      <h3 class="releasepointinformation">Public Law 119-142</h3>
      <p class="releasepointdescription">All files are current through Public Law 119-142 (November 10, 2026).</p>
    `;
    const result = parseCurrentRelease(html);
    expect(result).toEqual({
      publicLaw: 'PL 119-142',
      congress: '119',
      law: '142',
      dateET: '2026-11-10T00:00:00.000Z',
    });

    const headerOnly = `<h3 class="releasepointinformation">Public Law 119-142</h3>`;
    expect(parseCurrentRelease(headerOnly)).toEqual({
      publicLaw: 'PL 119-142',
      congress: '119',
      law: '142',
      dateET: '',
    });
  });

  it('parseOlrcDateToIso validates calendar bounds for both formats', () => {
    expect(parseOlrcDateToIso('01/23/2026')).toBe('2026-01-23T00:00:00.000Z');
    expect(parseOlrcDateToIso('November 10, 2026')).toBe('2026-11-10T00:00:00.000Z');
    expect(parseOlrcDateToIso('July 2, 2026')).toBe('2026-07-02T00:00:00.000Z');
    expect(parseOlrcDateToIso('February 30, 2026')).toBeUndefined();
    expect(parseOlrcDateToIso('02/30/2026')).toBeUndefined();
  });
});

// --- parsePriorReleasePoints ---

describe('parsePriorReleasePoints', () => {
  const sampleHtml = `
    <ul class="releasepoints">
      <li class="releasepoint">
        <a class="releasepoint" href="/download/releasepoints/us/pl/119/73not60/usc-rp@119-73not60.htm">
          Public Law 119-73 (01/23/2026)</a>
      </li>
      <li class="releasepoint">
        <a class="releasepoint" href="/download/releasepoints/us/pl/113/21/usc-rp@113-21.htm">
          Public Law 113-21 (07/18/2013)</a>
      </li>
      <li class="releasepoint">
        <a class="releasepoint" href="/download/releasepoints/us/pl/118/200/usc-rp@118-200.htm">
          Public Law 118-200 (11/15/2024)</a>
      </li>
    </ul>
  `;

  it('extracts all prior release points', () => {
    const points = parsePriorReleasePoints(sampleHtml);
    expect(points).toHaveLength(3);
  });

  it('parses publicLaw correctly', () => {
    const points = parsePriorReleasePoints(sampleHtml);
    expect(points[0]?.publicLaw).toBe('PL 113-21');
    expect(points[1]?.publicLaw).toBe('PL 118-200');
    expect(points[2]?.publicLaw).toBe('PL 119-73');
  });

  it('parses congress and law numbers', () => {
    const points = parsePriorReleasePoints(sampleHtml);
    // Sorted chronologically — oldest first
    expect(points[0]?.congress).toBe('113');
    expect(points[0]?.law).toBe('21');
  });

  it('converts dates to ISO 8601', () => {
    const points = parsePriorReleasePoints(sampleHtml);
    expect(points[0]?.dateET).toBe('2013-07-18T00:00:00.000Z');
    expect(points[2]?.dateET).toBe('2026-01-23T00:00:00.000Z');
  });

  it('returns chronological order (oldest first)', () => {
    const points = parsePriorReleasePoints(sampleHtml);
    for (let i = 1; i < points.length; i++) {
      const prev = points[i - 1];
      const curr = points[i];
      if (prev && curr) {
        expect(prev.dateET <= curr.dateET).toBe(true);
      }
    }
  });

  it('handles "not" exclusion paths', () => {
    const html = `
      <a class="releasepoint" href="/download/releasepoints/us/pl/119/73not60/usc-rp@119-73not60.htm">
        Public Law 119-73 (01/23/2026)</a>
    `;
    const points = parsePriorReleasePoints(html);
    expect(points).toHaveLength(1);
    expect(points[0]?.law).toBe('73not60');
    expect(points[0]?.path).toContain('73not60');
  });

  it('returns empty array for HTML with no matching links', () => {
    expect(parsePriorReleasePoints('<html><body>Nothing</body></html>')).toEqual([]);
  });

  it('parses Nov-2026 OLRC priorreleasepoints.html format including exclusions and sorting', () => {
    const html = `
      <ul class="releasepoints">
        <li class="releasepoint"><a class="releasepoint" href="download/119-138.html">Public Law 119-138 (November 3, 2026), affecting titles 21, 22.</a></li>
        <li class="releasepoint"><a class="releasepoint" href="download/119-102.html">Public Law 119-102 (July 12, 2026), affecting titles 7, 12.</a></li>
        <li class="releasepoint"><a class="releasepoint" href="download/119-102not101.html">Public Law 119-102not101 (July 12, 2026), except 119-101, affecting titles 5, 16.</a></li>
      </ul>
    `;
    const points = parsePriorReleasePoints(html);
    expect(points.map((p) => `${p.congress}-${p.law}`)).toEqual([
      '119-102not101',
      '119-102',
      '119-138',
    ]);
    expect(points[0]?.dateET).toBe('2026-07-12T00:00:00.000Z');
    expect(points[2]?.publicLaw).toBe('PL 119-138');
    expect(points[2]?.dateET).toBe('2026-11-03T00:00:00.000Z');
  });

  it('does not catastrophically backtrack on malformed prior release HTML (ReDoS)', () => {
    const evil = `href="/download/releasepoints/us/pl/119/1/${'a'.repeat(40000)}`;
    const start = performance.now();
    const points = parsePriorReleasePoints(evil);
    expect(points).toEqual([]);
    expect(performance.now() - start).toBeLessThan(100);
  });
});

// --- parseReleasePoints ---

describe('parseReleasePoints', () => {
  it('extracts release points from HTML links with real publicLaw/dateET', () => {
    const html = `
      <h2>Public Law 118-200 (11/15/2024)</h2>
      <a href="/download/releasepoints/us/pl/118/200/xml_usc42@118-200.zip">Title 42</a>
      <a href="/download/releasepoints/us/pl/118/200/xml_usc26@118-200.zip">Title 26</a>
    `;
    const points = parseReleasePoints(html);
    expect(points).toHaveLength(2);
    expect(points[0]?.title).toBe('42');
    expect(points[0]?.publicLaw).toBe('PL 118-200');
    expect(points[0]?.dateET).toBe('2024-11-15T00:00:00.000Z');
    expect(points[0]?.uslmUrl).toContain('xml_usc42@118-200.zip');
    expect(points[1]?.title).toBe('26');
  });

  it('returns empty array for HTML with no matching links', () => {
    expect(parseReleasePoints('<html><body>Nothing here</body></html>')).toEqual([]);
  });

  it('parses the redesigned OLRC page with relative releasepoints hrefs', () => {
    // Trimmed fixture extracted verbatim from the live OLRC download.shtml
    // (Public Law 119-99). Links are now RELATIVE: no leading slash and no
    // `/download/` prefix. The xml_uscAll link must be skipped.
    const html = `
      <h2>Current Release Point</h2>
      <h3 class="releasepointinformation">Public Law 119-99 (06/12/2026)</h3>
      <div class="itemdownloadlinks">
        <a href="releasepoints/us/pl/119/99/xml_uscAll@119-99.zip" title="All USC Titles in XML">[XML]</a>
      </div>
      <div class="itemdownloadlinks">
        <a href="releasepoints/us/pl/119/99/xml_usc01@119-99.zip" title="Title 1 XML">[XML]</a>
      </div>
      <div class="itemdownloadlinks">
        <a href="releasepoints/us/pl/119/99/xml_usc05a@119-99.zip" title="Title 5 App. XML">[XML]</a>
      </div>
      <div class="itemdownloadlinks">
        <a href="releasepoints/us/pl/119/99/xml_usc18@119-99.zip" title="Title 18 XML">[XML]</a>
      </div>
      <div class="itemdownloadlinks">
        <a href="releasepoints/us/pl/119/99/xml_usc42@119-99.zip" title="Title 42 XML">[XML]</a>
      </div>
    `;
    const points = parseReleasePoints(html);

    // One entry per title; xml_uscAll skipped.
    // The live page emits zero-padded title tokens (xml_usc01, xml_usc05a),
    // so the captured title preserves that padding.
    expect(points).toHaveLength(4);
    expect(points.map((p) => p.title)).toEqual(['01', '05a', '18', '42']);

    for (const p of points) {
      expect(p.publicLaw).toBe('PL 119-99');
      expect(p.uslmUrl.startsWith('https://uscode.house.gov/download/releasepoints/')).toBe(true);
    }

    const byTitle = new Map(points.map((p) => [p.title, p]));
    expect(byTitle.get('01')?.uslmUrl).toContain('xml_usc01@119-99.zip');
    expect(byTitle.get('05a')?.uslmUrl).toContain('xml_usc05a@119-99.zip');
    expect(byTitle.get('18')?.uslmUrl).toContain('xml_usc18@119-99.zip');
    expect(byTitle.get('42')?.uslmUrl).toContain('xml_usc42@119-99.zip');
  });

  it('handles titles with letter suffixes (e.g., 5a)', () => {
    const html = `
      <h2>Public Law 118-200 (11/15/2024)</h2>
      <a href="/download/releasepoints/us/pl/118/200/xml_usc5a@118-200.zip">Title 5a</a>
    `;
    const points = parseReleasePoints(html);
    expect(points).toHaveLength(1);
    expect(points[0]?.title).toBe('5a');
  });

  it('deduplicates titles (only one entry per title number)', () => {
    const html = `
      <h2>Public Law 118-200 (11/15/2024)</h2>
      <a href="/download/releasepoints/us/pl/118/200/xml_usc42@118-200.zip">XML</a>
      <a href="/download/releasepoints/us/pl/118/200/htm_usc42@118-200.zip">XHTML</a>
    `;
    const points = parseReleasePoints(html);
    expect(points).toHaveLength(1);
  });

  it('falls back to empty publicLaw when header is missing', () => {
    const html = `<a href="/download/releasepoints/us/pl/118/200/xml_usc01@118-200.zip">T1</a>`;
    const points = parseReleasePoints(html);
    expect(points).toHaveLength(1);
    expect(points[0]?.publicLaw).toBe('');
  });

  it('does not produce an off-host uslmUrl for an absolute foreign-host href (SSRF)', () => {
    // An attacker-controlled page that points a release-point link at a
    // foreign host must never yield a uslmUrl that fetchXml would fetch.
    const html = `
      <h2>Public Law 118-200 (11/15/2024)</h2>
      <a href="https://evil.example/download/releasepoints/us/pl/1/1/xml_usc18@1-1.zip">Evil</a>
    `;
    const points = parseReleasePoints(html);
    // The link is either skipped or rewritten to the OLRC host — never evil.example.
    for (const p of points) {
      expect(p.uslmUrl).not.toContain('evil.example');
      expect(p.uslmUrl.startsWith('https://uscode.house.gov/')).toBe(true);
    }
  });

  it('does not catastrophically backtrack on malformed input (CodeQL js/polynomial-redos)', () => {
    // Long string of repeated non-quote chars that look like an unclosed href.
    // The old [^"]* prefix would let the engine try every cut point.
    const evil = `href="${'a'.repeat(40000)}/releasepoints/us/pl/118/200/xml_usc42@118-200X`;
    const start = performance.now();
    const points = parseReleasePoints(evil);
    const elapsedMs = performance.now() - start;
    expect(points).toEqual([]);
    expect(elapsedMs).toBeLessThan(100);
  });
});

describe('current OLRC release with one explicit exclusion', () => {
  // Synthetic contract, not a reconstruction of the current official HTML.
  const fixture = `
    <div><h2>Earlier release points</h2>
      <a href="download/119-154.html">Public Law 119-154 (December 2, 2026)</a>
      <a href="download/119-102not101.html">Public Law 119-102not101 (July 12, 2026), except 119-101</a>
      <a href="/download/releasepoints/us/pl/119/154/xml_usc18a@119-154.zip">Prior ZIP</a>
    </div>
    <!-- <div><h2>Current Release Point</h2><h3 class="releasepointinformation">Public Law 119-200</h3></div> -->
    <script>const decoy = '<a href="/download/releasepoints/us/pl/119/162/xml_usc18a@119-162.zip">decoy</a>';</script>
    <section>
      <h2>Current Release Point</h2>
      <h3 class="releasepointinformation">Public Law 119-162</h3>
      <p class="releasepointdescription">All files are current through Public Law 119-162 (December 12, 2026), except for PL 119-155.</p>
      <a href="/download/releasepoints/us/pl/119/162not155/xml_uscAll%40119-162not155.zip">Archive</a>
      <a href="releasepoints/us/pl/119/162not155/xml_usc18a@119-162not155.zip">18A</a>
      <a href="releasepoints/us/pl/119/162not155/xml_usc01@119-162not155.zip">1</a>
      <a href="releasepoints/us/pl/119/162not155/xml_usc18a%40119-162not155.zip">18A duplicate spelling</a>
    </section>`;
  it('binds the same current date, exclusion and exact ZIP identities without coalescing prior editions', () => {
    expect(parseCurrentRelease(fixture)).toEqual({congress:'119',law:'162not155',
      publicLaw:'PL 119-162not155',dateET:'2026-12-12T00:00:00.000Z'});
    expect(parseReleasePoints(fixture).map(p => [p.title,p.releaseSegment,p.publicLaw,p.dateET,p.uslmUrl])).toEqual([
      ['01','119/162not155','PL 119-162not155','2026-12-12T00:00:00.000Z',
        'https://uscode.house.gov/download/releasepoints/us/pl/119/162not155/xml_usc01@119-162not155.zip'],
      ['18a','119/162not155','PL 119-162not155','2026-12-12T00:00:00.000Z',
        'https://uscode.house.gov/download/releasepoints/us/pl/119/162not155/xml_usc18a@119-162not155.zip'],
    ]);
    expect(parsePriorReleasePoints(fixture).map(p => p.law)).toEqual(['102not101','154']);
  });

  it('leaves an ordinary active release intact despite actual prior exclusions and inert decoys', () => {
    const exclusion = fixture.slice(fixture.indexOf('    <section>'));
    const prior = '<a href="download/119-102not101.html">Public Law 119-102not101 (July 12, 2026), except 119-101</a>';
    const ordinary = `<section><h2>Current Release Point</h2>
      <h3 class="releasepointinformation">Public Law 119-154 (December 2, 2026)</h3>
      <a href="/download/releasepoints/us/pl/119/154/xml_usc18a@119-154.zip">Current 18A</a>
    </section>`;
    const html = '<html><head>' + exclusion + '</head><body>' + prior +
      '<!--' + exclusion + '-->' + '<script>const decoy=' + JSON.stringify(exclusion) + ';</script>' +
      '<svg><path/>' + exclusion + '</svg><math>' + exclusion + '</math><details>' + exclusion +
      '</details><template>' + exclusion + '</template>' + ordinary + '</body></html>';
    expect(parsePriorReleasePoints(prior).map(p => p.law)).toEqual(['102not101']);
    expect(parseCurrentRelease(html)).toEqual({congress:'119',law:'154',publicLaw:'PL 119-154',
      dateET:'2026-12-02T00:00:00.000Z'});
    expect(parseReleasePoints(html).map(p => [p.publicLaw,p.uslmUrl])).toEqual([
      ['PL 119-154','https://uscode.house.gov/download/releasepoints/us/pl/119/154/xml_usc18a@119-154.zip'],
    ]);
  });

  it('refuses unhinted wrapped current exclusions instead of using ordinary ZIPs', () => {
    const ordinary = `<section><h2>Current Release Point</h2>
      <h3 class="releasepointinformation">Public Law 119-154 (December 2, 2026)</h3>
      <p class="releasepointdescription">All files are current through Public Law 119-154 (December 2, 2026).</p>
      <a href="/download/releasepoints/us/pl/119/154/xml_usc18a@119-154.zip">Current 18A</a>
    </section>`;
    expect(parseCurrentRelease(ordinary)?.law).toBe('154');
    expect(parseReleasePoints(ordinary)).toHaveLength(1);
    const wrapped = ordinary.replace('2026).</p>', '2026), <strong>except for</strong> PL 119-155.</p>');
    expect(parseCurrentRelease(wrapped)).toBeUndefined();
    expect(parseReleasePoints(wrapped)).toEqual([]);
    for (const malformed of [
      ordinary.replace('>Current Release Point</h2>', '><span>Current Release Point</span></h2>'),
      wrapped.replace('<p class="releasepointdescription">', '<div><p class="releasepointdescription">').replace('</p>', '</p></div>'),
      wrapped.replace('class="releasepointdescription"', 'class="other-role"'),
      ordinary.replace(/<p class="releasepointdescription">[^<]+<\/p>/, ', except for PL 119-155.'),
    ]) {
      expect(parseCurrentRelease(malformed)).toBeUndefined();
      expect(parseReleasePoints(malformed)).toEqual([]);
    }
  });

  it('does not use date/label/href from a decoy or ambiguous current exclusion group', () => {
    const clearCurrent = fixture.slice(0,fixture.indexOf('    <section>')) +
      '<!--' + fixture.slice(fixture.indexOf('    <section>')) + '-->';
    const aggregateHref = '/download/releasepoints/us/pl/119/162not155/xml_uscAll%40119-162not155.zip';
    const aggregateAtOrigin = (origin: string) => {
      const parts = fixture.split(`href="${aggregateHref}"`);
      if (parts.length !== 2) throw new Error('Expected one exact aggregate ZIP link in fixture');
      return `${parts[0]}href="${origin}${aggregateHref}"${parts[1]}`;
    };
    const rejected = [
      clearCurrent,
      '<h3 class="releasepointinformation">Public Law 119-162not155</h3>',
      fixture.replace('<section>', '<section hidden>'),
      fixture.replace('December 12, 2026','February 30, 2026'),
      fixture.replace('except for PL 119-155','except for PL 119-156'),
      fixture.replace('except for PL 119-155','except for PL 119-155 and PL 119-156'),
      fixture.replace('xml_usc18a@119-162not155.zip','xml_usc18a@119-162.zip'),
      fixture.replace('<p class="releasepointdescription">','<p class="releasepointdescription" class="conflict">'),
      fixture.replace('releasepoints/us/pl/119/162not155/xml_usc18a@',
        'https://evil.example/download/releasepoints/us/pl/119/162not155/xml_usc18a@'),
      aggregateAtOrigin('http://uscode.house.gov'),
      aggregateAtOrigin('//uscode.house.gov'),
      fixture.replace('/162not155/xml_usc01@','/162/xml_usc01@'),
      fixture.replace('<p class="releasepointdescription">','<h3 class="releasepointinformation">Public Law 119-162</h3><p class="releasepointdescription">'),
    ];
    for (const html of rejected) {
      expect(html).not.toBe(fixture);
      expect(parseCurrentRelease(html)).toBeUndefined();
      expect(parseReleasePoints(html)).toEqual([]);
    }
  });
});

// Compact witness of the rendered publisher structure, not raw publisher response bytes.
// Only the first two independently observed title ZIPs are retained; CI stays offline.
const currentOlrcExclusionListing = '<div class="content-width"><h2>Current Release Point</h2>'
  + '<h3 class="releasepointinformation">Public Law 119-162, except for Public Law 119-155</h3>'
  + '<p class="releasepointdescription">Each update of the United States Code is a release point. '
  + 'This page provides downloadable files for the current release point. '
  + 'All files are current through Public Law 119-162 (December 12, 2026), except for Public Law 119-155. '
  + 'Titles in <b>bold</b> have been changed since the last release point.</p>'
  + '<p class="uscxmlresources">A <a href="download/resources/USLM-User-Guide.pdf">User Guide</a> is provided.</p>'
  + '<p class="releasepointdescription">Information about the currency of United States Code titles is available on the '
  + '<a href="currency.html">Currency</a> page. Files for prior release points are available on the '
  + '<a href="priorreleasepoints.html">Prior Release Points</a> page.</p>'
  + '<hr class="textbreak"><div class="uscitemlist"><div class="uscitem"><div class="itemcurrency">&nbsp;</div>'
  + '<div class="itemdownloadlinks"><a href="download/releasepoints/us/pl/119/162not155/xml_uscAll@119-162not155.zip">[XML]</a></div></div>'
  + ['01', '02'].map(title => '<div class="uscitem"><div class="itemcurrency">119-162, except 119-155</div>'
    + '<div class="itemdownloadlinks"><a href="download/releasepoints/us/pl/119/162not155/xml_usc'
    + title + '@119-162not155.zip">[XML]</a></div></div>').join('')
  + '</div></div>';

describe('observed current OLRC download listing', () => {
  it('binds one explicit exclusion and date to discovered first-party ZIPs without authorizing the bytes', () => {
    expect(parseCurrentRelease(currentOlrcExclusionListing)).toEqual({
      congress: '119', law: '162not155', publicLaw: 'PL 119-162not155', dateET: '2026-12-12T00:00:00.000Z',
    });
    const points = parseReleasePoints(currentOlrcExclusionListing);
    expect(points).toEqual(['01', '02'].map(title => ({
      title, releaseSegment: '119/162not155', publicLaw: 'PL 119-162not155', dateET: '2026-12-12T00:00:00.000Z',
      uslmUrl: 'https://uscode.house.gov/download/releasepoints/us/pl/119/162not155/xml_usc'
        + title + '@119-162not155.zip',
      sha256Hash: '0'.repeat(64),
    })));
  });

  it('canonicalizes the encoded separator only by rebuilding the matched archive filename', () => {
    const encoded = currentOlrcExclusionListing.split('@119-162not155.zip').join('%40119-162not155.zip');
    expect(encoded).not.toBe(currentOlrcExclusionListing);
    expect(parseCurrentRelease(encoded)).toEqual(parseCurrentRelease(currentOlrcExclusionListing));
    expect(parseReleasePoints(encoded)).toEqual(parseReleasePoints(currentOlrcExclusionListing));
  });

  it.each([
    ['conflicting prose heading', (html: string) => html.replace('except for Public Law 119-155</h3>', 'except for Public Law 119-154</h3>')],
    ['currency line duplicated', (html: string) => html.replace('<hr', '<p class="releasepointdescription">All files are current through Public Law 119-162 (December 12, 2026), except for Public Law 119-155.</p><hr')],
    ['changed informational authority', (html: string) => html.replace('href="currency.html"', 'href="https://example.org/currency.html"')],
    ['contradictory title-row badge', (html: string) => html.replace('119-162, except 119-155', '119-162, except 119-154')],
    ['contradictory ZIP filename', (html: string) => html.replace('xml_usc02@119-162not155.zip', 'xml_usc02@119-162.zip')],
    ['date wrapped inside currency authority', (html: string) => html.replace('(December 12, 2026)', '(<b>December 12, 2026</b>)')],
    ['foreign ZIP origin', (html: string) => html.replace('href="download/releasepoints/us/pl/119/162not155/xml_usc02', 'href="https://example.org/download/releasepoints/us/pl/119/162not155/xml_usc02')],
    ['foreign aggregate ZIP', (html: string) => html.replace('href="download/releasepoints/us/pl/119/162not155/xml_uscAll', 'href="https://example.org/download/releasepoints/us/pl/119/162not155/xml_uscAll')],
    ['missing aggregate XML', (html: string) => html.replace('xml_uscAll@119-162not155.zip', 'htm_uscAll@119-162not155.zip')],
    ['mismatched aggregate edition', (html: string) => html.replace('xml_uscAll@119-162not155.zip', 'xml_uscAll@119-162.zip')],
    ['aggregate without titles', (html: string) => html.replace(/xml_usc(0[12])@/g, 'htm_usc$1@')],
  ] as const)('holds %s', (_case, mutate) => {
    expect(parseCurrentRelease(mutate(currentOlrcExclusionListing))).toBeUndefined();
    expect(parseReleasePoints(mutate(currentOlrcExclusionListing))).toEqual([]);
  });
});

describe('ambiguous current OLRC publisher markup cannot downgrade to legacy', () => {
  const missingCurrentScope = (marker: string) => '<div>' + marker
    + '<h3 class="releasepointinformation">Public Law 119-162 (December 12, 2026)</h3>'
    + '<p class="releasepointdescription">All files are current through Public Law 119-162 (December 12, 2026), '
    + 'ex<strong>cept</strong> for Public Law 119-155.</p>'
    + '<a href="download/releasepoints/us/pl/119/162/xml_usc01@119-162.zip">[XML]</a></div>';

  it.each([
    ['renamed marker', '<h2>Latest Release Point</h2>'],
    ['nested renamed marker', '<div><h2><span>Latest Release Point</span></h2></div>'],
    ['missing marker', ''],
  ] as const)('refuses legacy fallback with %s', (_case, marker) => {
    const html = missingCurrentScope(marker);
    expect(parseCurrentRelease(html)).toBeUndefined();
    expect(parseReleasePoints(html)).toEqual([]);
  });

  const boundedLegacy = '<h2>Public Law 119-154 (12/02/2026)</h2>'
    + '<a href="/download/releasepoints/us/pl/119/154/xml_usc01@119-154.zip">[XML]</a>';
  const oversized = () => boundedLegacy + '<!--' + 'x'.repeat(2 * 1024 * 1024) + '-->';

  it('refuses an over-budget scan before using its otherwise valid legacy prefix', () => {
    expect(parseCurrentRelease(boundedLegacy)?.law).toBe('154');
    expect(parseReleasePoints(boundedLegacy).map(point => point.title)).toEqual(['01']);
    const html = oversized();
    expect(parseCurrentRelease(html)).toBeUndefined();
    expect(parseReleasePoints(html)).toEqual([]);
  });

  it.each([
    ['ambiguous current scope', () => missingCurrentScope('<div><h2><span>Latest Release Point</span></h2></div>')],
    ['over-budget publisher response', oversized],
  ] as const)('holds both current and historical discovery for %s', async (_case, getHtml) => {
    const html = getHtml();
    const prior = '<a class="releasepoint" href="/download/releasepoints/us/pl/119/154/usc-rp@119-154.htm">'
      + 'Public Law 119-154 (12/02/2026)</a>';
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(html))
      .mockResolvedValueOnce(new Response(prior))
      .mockResolvedValueOnce(new Response(html));
    try {
      const fetcher = new OlrcFetcher();
      for (const result of [await fetcher.listReleasePoints(), await fetcher.listHistoricalReleasePoints()]) {
        expect(result.ok).toBe(false);
        if (result.ok) throw new Error('Ambiguous current listing was accepted');
        expect(result.error.message).toBe('Unbound current exclusion release identity');
      }
    } finally {
      fetchMock.mockRestore();
    }
  });
});

// --- fetchWithRetry ---

describe('fetchWithRetry', () => {
  const logger = createLogger('test', 'error');

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('returns response on success', async () => {
    const mockResponse = new Response('ok', { status: 200 });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(mockResponse);

    const result = await fetchWithRetry('https://example.com', logger);
    expect(result.ok).toBe(true);
  });

  it('retries on 500 errors with exponential backoff', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('', { status: 500, statusText: 'Internal Server Error' }))
      .mockResolvedValueOnce(new Response('', { status: 500, statusText: 'Internal Server Error' }))
      .mockResolvedValueOnce(new Response('ok', { status: 200 }));

    const result = await fetchWithRetry('https://example.com', logger);
    expect(result.ok).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it('returns error after exhausting retries', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('', { status: 500, statusText: 'Error' }));

    const result = await fetchWithRetry('https://example.com', logger);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.message).toContain('500');
    }
  });

  it('retries on network errors', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new Error('ECONNRESET'))
      .mockRejectedValueOnce(new Error('ECONNRESET'))
      .mockRejectedValueOnce(new Error('ECONNRESET'));

    const result = await fetchWithRetry('https://example.com', logger);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.message).toContain('3 attempts');
    }
  });
});

// --- HashStore ---

describe('HashStore', () => {
  let store: HashStore;
  let tmpDir: string;

  beforeEach(async () => {
    const { mkdtemp } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    tmpDir = await mkdtemp(join(tmpdir(), 'hashstore-test-'));
    store = new HashStore(tmpDir);
  });

  it('returns undefined for unknown keys', async () => {
    expect(await store.getHash('nonexistent')).toBeUndefined();
  });

  it('stores and retrieves hashes', async () => {
    await store.setHash('key1', 'abc123');
    expect(await store.getHash('key1')).toBe('abc123');
  });

  it('detects when hash has changed', async () => {
    await store.setHash('key1', 'hash-v1');
    expect(await store.hasChanged('key1', 'hash-v1')).toBe(false);
    expect(await store.hasChanged('key1', 'hash-v2')).toBe(true);
  });

  it('reports changed for new keys', async () => {
    expect(await store.hasChanged('new-key', 'any-hash')).toBe(true);
  });

  it('persists across instances', async () => {
    await store.setHash('persist', 'value');
    const store2 = new HashStore(tmpDir);
    expect(await store2.getHash('persist')).toBe('value');
  });
});

// --- OlrcFetcher ---

describe('OlrcFetcher', () => {
  const logger = createLogger('test', 'error');

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('listReleasePoints fetches and parses the download page', async () => {
    const html = `
      <h2>Public Law 118-200 (11/15/2024)</h2>
      <a href="/download/releasepoints/us/pl/118/200/xml_usc42@118-200.zip">T42</a>
    `;
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(html, { status: 200 }));

    const fetcher = new OlrcFetcher({ logger });
    const result = await fetcher.listReleasePoints();
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toHaveLength(1);
      expect(result.value[0]?.title).toBe('42');
      expect(result.value[0]?.publicLaw).toBe('PL 118-200');
    }
  });

  it('listReleasePoints filters by title', async () => {
    const html = `
      <h2>Public Law 118-200 (11/15/2024)</h2>
      <a href="/download/releasepoints/us/pl/118/200/xml_usc42@118-200.zip">T42</a>
      <a href="/download/releasepoints/us/pl/118/200/xml_usc26@118-200.zip">T26</a>
    `;
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(html, { status: 200 }));

    const fetcher = new OlrcFetcher({ logger });
    const result = await fetcher.listReleasePoints('26');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toHaveLength(1);
      expect(result.value[0]?.title).toBe('26');
    }
  });

  it('listHistoricalReleasePoints fetches and merges prior + current', async () => {
    const priorHtml = `
      <a class="releasepoint" href="/download/releasepoints/us/pl/113/21/usc-rp@113-21.htm">
        Public Law 113-21 (07/18/2013)</a>
      <a class="releasepoint" href="/download/releasepoints/us/pl/118/200/usc-rp@118-200.htm">
        Public Law 118-200 (11/15/2024)</a>
    `;
    const currentHtml = `<h2>Public Law 119-73 (01/23/2026)</h2>`;

    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(priorHtml, { status: 200 }))
      .mockResolvedValueOnce(new Response(currentHtml, { status: 200 }));

    const fetcher = new OlrcFetcher({ logger });
    const result = await fetcher.listHistoricalReleasePoints();
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toHaveLength(3);
      // Oldest first
      expect(result.value[0]?.publicLaw).toBe('PL 113-21');
      expect(result.value[2]?.publicLaw).toBe('PL 119-73');
    }
  });

  it('listReleasePoints falls back to legacy download page ONLY on HTTP 404', async () => {
    const legacyHtml = `
      <h2>Public Law 118-200 (11/15/2024)</h2>
      <a href="/download/releasepoints/us/pl/118/200/xml_usc18@118-200.zip">T18</a>
    `;
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('Not Found', { status: 404, statusText: 'Not Found' }))
      .mockResolvedValueOnce(new Response(legacyHtml, { status: 200 }));

    const fetcher = new OlrcFetcher({ logger });
    const result = await fetcher.listReleasePoints('18');
    expect(result.ok).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(fetchSpy.mock.calls[0]?.[0]).toBe(OLRC_DOWNLOAD_PAGE);
    expect(fetchSpy.mock.calls[1]?.[0]).toBe(OLRC_LEGACY_DOWNLOAD_PAGE);
    if (result.ok) {
      expect(result.value).toHaveLength(1);
      expect(result.value[0]?.title).toBe('18');
    }
  });

  it('listHistoricalReleasePoints falls back to legacy prior page ONLY on HTTP 404', async () => {
    const legacyPrior = `
      <a class="releasepoint" href="/download/releasepoints/us/pl/113/21/usc-rp@113-21.htm">
        Public Law 113-21 (07/18/2013)</a>
    `;
    const currentHtml = `
      <h3 class="releasepointinformation">Public Law 119-142</h3>
      <p>Current through Public Law 119-142 (November 10, 2026).</p>
    `;
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('Not Found', { status: 404, statusText: 'Not Found' }))
      .mockResolvedValueOnce(new Response(legacyPrior, { status: 200 }))
      .mockResolvedValueOnce(new Response(currentHtml, { status: 200 }));

    const fetcher = new OlrcFetcher({ logger });
    const result = await fetcher.listHistoricalReleasePoints();
    expect(result.ok).toBe(true);
    expect(fetchSpy.mock.calls[0]?.[0]).toBe(OLRC_PRIOR_RELEASE_POINTS_PAGE);
    expect(fetchSpy.mock.calls[1]?.[0]).toBe(OLRC_LEGACY_PRIOR_RELEASE_POINTS_PAGE);
    if (result.ok) {
      expect(result.value.map((p) => p.publicLaw)).toEqual(['PL 113-21', 'PL 119-142']);
    }
  });

  it('does NOT fall back to legacy download page on HTTP 500 outages', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response('Server Error', { status: 500, statusText: 'Internal Server Error' })
      );
      const fetcher = new OlrcFetcher({ logger });
      const result = await fetcher.listReleasePoints();
      expect(result.ok).toBe(false);
      // 3 retry attempts strictly on primary URL, zero calls to legacy URL
      expect(fetchSpy).toHaveBeenCalledTimes(3);
      for (const call of fetchSpy.mock.calls) {
        expect(call[0]).toBe(OLRC_DOWNLOAD_PAGE);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['73', '73', ['119-73']],
    ['73', '73not60', ['119-73', '119-73not60']],
    ['73not60', '73not60', ['119-73not60']],
    ['73not60', '73', ['119-73', '119-73not60']],
  ] as const)('uses the full historical identity (prior %s, current %s)', async (
    priorLaw, currentLaw, expected,
  ) => {
    // Legacy anchor text names only the base law, even on an exclusion path.
    const priorHtml = `
      <a class="releasepoint" href="/download/releasepoints/us/pl/119/${priorLaw}/usc-rp@119-${priorLaw}.htm">
        Public Law 119-73 (01/23/2026)</a>
    `;
    const currentHtml = currentLaw.includes('not')
      ? '<div><h2>Current Release Point</h2>'
        + '<h3 class="releasepointinformation">Public Law 119-73, except for Public Law 119-60</h3>'
        + '<p class="releasepointdescription">All files are current through Public Law 119-73 (01/23/2026), except for Public Law 119-60.</p>'
        + '<a href="download/releasepoints/us/pl/119/73not60/xml_uscAll@119-73not60.zip">[XML]</a>'
        + '<a href="download/releasepoints/us/pl/119/73not60/xml_usc01@119-73not60.zip">[XML]</a></div>'
      : `<h2>Public Law 119-${currentLaw} (01/23/2026)</h2>`;

    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(priorHtml, { status: 200 }))
      .mockResolvedValueOnce(new Response(currentHtml, { status: 200 }));

    const fetcher = new OlrcFetcher({ logger });
    const result = await fetcher.listHistoricalReleasePoints();
    if (!result.ok) throw result.error;
    expect(result.value.map(({ congress, law }) => `${congress}-${law}`).sort()).toEqual(expected);
  });

  it('fetchXml returns error for non-ZIP content', async () => {
    const nonZip = Buffer.from('this is not a zip file at all');
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(nonZip, { status: 200 })
    );

    const rp: ReleasePoint = { title: '42', publicLaw: 'PL 118-200', dateET: '2024-01-01T00:00:00Z', uslmUrl: 'https://example.com/t42.zip', sha256Hash: '0'.repeat(64) };
    const fetcher = new OlrcFetcher({ logger });
    const result = await fetcher.fetchXml(rp);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.message).toContain('not a valid ZIP');
    }
  });

  it('fetchXml rejects a response whose Content-Length exceeds the size cap', async () => {
    // Advertise a body far larger than MAX_DOWNLOAD_BYTES (300 MiB).
    const oversized = String(314572800 + 1);
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('PK', { status: 200, headers: { 'content-length': oversized } })
    );

    const rp: ReleasePoint = { title: '42', publicLaw: 'PL 118-200', dateET: '2024-01-01T00:00:00Z', uslmUrl: 'https://example.com/t42.zip', sha256Hash: '0'.repeat(64) };
    const fetcher = new OlrcFetcher({ logger });
    const result = await fetcher.fetchXml(rp);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.message).toContain('size limit');
    }
  });

  it('fetchXml skips download when hash is unchanged', async () => {
    // Create a fake ZIP (starts with PK signature)
    const zipContent = Buffer.from([0x50, 0x4b, 0x03, 0x04, ...Buffer.from('fake-zip-data')]);
    const hash = sha256(zipContent);

    const { mkdtemp } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const tmpDir = await mkdtemp(join(tmpdir(), 'fetcher-test-'));
    const hashStore = new HashStore(tmpDir);

    const rp: ReleasePoint = { title: '42', publicLaw: 'PL 118-200', dateET: '2024-01-01T00:00:00Z', uslmUrl: 'https://example.com/t42.zip', sha256Hash: '0'.repeat(64) };
    const hashKey = `xml:${rp.title}:${rp.uslmUrl}`;
    await hashStore.setHash(hashKey, hash);

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(zipContent, { status: 200 })
    );

    const fetcher = new OlrcFetcher({ logger, hashStore });
    const result = await fetcher.fetchXml(rp);
    expect(result.ok).toBe(true);
    if (result.ok) {
      // Empty string means cached/unchanged
      expect(result.value).toBe('');
    }
  });

  it('fetchXml returns base64 content for valid ZIP', async () => {
    const zipContent = Buffer.from([0x50, 0x4b, 0x03, 0x04, ...Buffer.from('zip-payload')]);

    const { mkdtemp } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const tmpDir = await mkdtemp(join(tmpdir(), 'fetcher-test-'));
    const hashStore = new HashStore(tmpDir);

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(zipContent, { status: 200 })
    );

    const rp: ReleasePoint = { title: '42', publicLaw: 'PL 118-200', dateET: '2024-01-01T00:00:00Z', uslmUrl: 'https://example.com/t42.zip', sha256Hash: '0'.repeat(64) };
    const fetcher = new OlrcFetcher({ logger, hashStore });
    const result = await fetcher.fetchXml(rp);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.length).toBeGreaterThan(0);
      // Verify it's valid base64 that decodes to our content
      const decoded = Buffer.from(result.value, 'base64');
      expect(decoded[0]).toBe(0x50); // P
      expect(decoded[1]).toBe(0x4b); // K
    }
  });
});

// --- Logger ---

describe('createLogger', () => {
  it('startTimer returns elapsed time function', async () => {
    const output: string[] = [];
    const origWrite = process.stdout.write;
    process.stdout.write = (chunk: string | Uint8Array) => {
      output.push(String(chunk));
      return true;
    };

    try {
      const log = createLogger('test', 'info');
      const done = log.startTimer('operation');
      // Small delay to ensure measurable time
      await new Promise((resolve) => setTimeout(resolve, 5));
      done();

      expect(output.length).toBeGreaterThanOrEqual(1);
      const lastOutput = output[output.length - 1];
      expect(lastOutput).toBeDefined();
      const entry = JSON.parse(lastOutput!) as Record<string, unknown>;
      expect(entry['message']).toBe('operation completed');
      expect(typeof entry['elapsedMs']).toBe('number');
    } finally {
      process.stdout.write = origWrite;
    }
  });

  it('respects minimum log level', () => {
    const output: string[] = [];
    const origWrite = process.stdout.write;
    process.stdout.write = (chunk: string | Uint8Array) => {
      output.push(String(chunk));
      return true;
    };

    try {
      const log = createLogger('test', 'warn');
      log.debug('should not appear');
      log.info('should not appear');
      log.warn('should appear');
      expect(output).toHaveLength(1);
      expect(output[0] ?? '').toContain('should appear');
    } finally {
      process.stdout.write = origWrite;
    }
  });
});

// --- readBodyCapped (streaming size guard) ---

describe('readBodyCapped', () => {
  /** Build a streamed Response (no Content-Length) from string chunks. */
  function streamedResponse(chunks: string[], onCancel?: () => void): Response {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const c of chunks) controller.enqueue(encoder.encode(c));
        controller.close();
      },
      cancel() {
        onCancel?.();
      },
    });
    return new Response(stream);
  }

  it('returns the full decoded body when under the cap', async () => {
    const res = streamedResponse(['<html>', 'body', '</html>']);
    expect(await readBodyCapped(res, 1000)).toBe('<html>body</html>');
  });

  it('returns null and cancels the stream once the running total exceeds the cap', async () => {
    let cancelled = false;
    // Three 4-byte chunks (12 bytes) against a 5-byte cap: must abort, not buffer all.
    const res = streamedResponse(['aaaa', 'bbbb', 'cccc'], () => {
      cancelled = true;
    });
    expect(await readBodyCapped(res, 5)).toBeNull();
    expect(cancelled).toBe(true);
  });

  it('does not corrupt multi-byte UTF-8 split across chunk boundaries', async () => {
    // "é" is two UTF-8 bytes (0xC3 0xA9); split them across two chunks.
    const encoder = new TextEncoder();
    const bytes = encoder.encode('café');
    const split1 = bytes.slice(0, 3); // "ca" + first byte of "é"
    const split2 = bytes.slice(3); // second byte of "é"
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(split1);
        controller.enqueue(split2);
        controller.close();
      },
    });
    expect(await readBodyCapped(new Response(stream), 1000)).toBe('café');
  });
});

// --- readBytesCapped (binary streaming size guard used by fetchXml) ---

describe('readBytesCapped (#231)', () => {
  function streamedResponse(chunks: Uint8Array[], onCancel?: () => void): Response {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const c of chunks) controller.enqueue(c);
        controller.close();
      },
      cancel() {
        onCancel?.();
      },
    });
    return new Response(stream);
  }

  it('returns the full buffer when under the cap', async () => {
    const res = streamedResponse([Uint8Array.from([0x50, 0x4b]), Uint8Array.from([1, 2, 3])]);
    const buf = await readBytesCapped(res, 1000);
    expect(buf).not.toBeNull();
    expect(buf && Array.from(buf)).toEqual([0x50, 0x4b, 1, 2, 3]);
  });

  it('returns null and cancels the stream once the cap is exceeded (no full buffering)', async () => {
    // A body with NO Content-Length (chunked) — the case the pre-check cannot
    // catch and the old arrayBuffer() path would have fully buffered.
    let cancelled = false;
    const res = streamedResponse(
      [new Uint8Array(4), new Uint8Array(4), new Uint8Array(4)], // 12 bytes
      () => {
        cancelled = true;
      }
    );
    expect(await readBytesCapped(res, 5)).toBeNull();
    expect(cancelled).toBe(true);
  });

  it('falls back to a buffered read when there is no body stream', async () => {
    const res = new Response(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
    Object.defineProperty(res, 'body', { value: null });
    const buf = await readBytesCapped(res, 1000);
    expect(buf && Array.from(buf)).toEqual([0x50, 0x4b, 0x03, 0x04]);
  });
});
