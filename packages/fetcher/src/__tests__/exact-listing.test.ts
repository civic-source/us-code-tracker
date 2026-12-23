import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { selectExactOlrcListing } from '../exact-listing.js';

const page = 'https://uscode.house.gov/download.html';
const edition = '119-162not155';
const zip = (title: string, key = edition) => 'download/releasepoints/us/pl/119/' + key.slice(4) + '/xml_usc' + title + '@' + key + '.zip';
const a = (title: string) => '<a href="' + zip(title) + '">XML</a>';
const currency = 'All files are current through Public Law 119-162 (December 12, 2026), except for PL 119-155.';
const header = '<h3 class="releasepointinformation">Public Law 119-162, except for Public Law 119-155</h3>';
const links = a('All') + '<div class="uscitemlist">' + a('9') + a('50A') + '</div>';
const listing = (items = links, desc = currency, head = header) =>
  '<!DOCTYPE html><html><head><title>Invented test</title></head><body><main><h2>Current Release Point</h2>' +
  head + '<p class="releasepointdescription">' + desc + '</p>' + items + '</main></body></html>';
const select = (html: string, key = edition, source = page) =>
  selectExactOlrcListing(Buffer.from(html), source, key);

describe('opt-in exact OLRC listing selection', () => {
  it('binds the exact downloaded bytes and advertised edition without asserting a corpus', () => {
    const html = listing(links, 'Each update of the United States Code is a release point. ' +
      'This page provides downloadable files for the current release point. ' + currency +
      ' Titles in <b>bold</b> have been changed since the last release point.');
    expect(select(html)).toEqual({
      schema: 'usct.olrc-exact-listing-selection/v1', edition, sourceUrl: page,
      listingSha256: createHash('sha256').update(html).digest('hex'), dateET: '2026-12-12T00:00:00.000Z',
      aggregateUrl: 'https://uscode.house.gov/' + zip('All'),
      titleLinks: ['9', '50a'].map((title, i) => ({ title, url: 'https://uscode.house.gov/' + zip(i ? '50A' : title) })),
      corpusAuthority: false,
    });
    expect(select(html, '119-162')).toBeUndefined();
    expect(select(html, edition, page + '?redirect=1')).toBeUndefined();
  });

  it('supports ordinary exact identity and normalizes only advertised @ spelling', () => {
    const key = '119-162';
    const html = listing(
      ['All', '18'].map(t => '<a href="/' + zip(t, key).replace('@', '%40') + '">XML</a>').join(''),
      'All files are current through Public Law 119-162 (December 12, 2026).',
      '<h3 class="releasepointinformation">Public Law 119-162</h3>',
    );
    expect(select(html, key)?.titleLinks).toEqual([{ title: '18', url: 'https://uscode.house.gov/' + zip('18', key) }]);
  });

  it.each([
    '<!-- FAKE -->', '<script>FAKE</script>', '<style>FAKE</style>', '<textarea>FAKE</textarea>',
    '<template>FAKE</template>', '<div hidden>FAKE</div>', '<svg><foreignObject>FAKE</foreignObject></svg>',
    '<div data-observed="FAKE"></div>',
  ])('does not treat inert DOM or attribute text as a link: %s', wrapper => {
    const fake = a('18').replaceAll('"', "'");
    const item = wrapper.replace('FAKE', fake);
    expect(select(listing(a('All') + item))).toBeUndefined();
    expect(select(listing(links + item))?.titleLinks.map(t => t.title)).toEqual(['9', '50a']);
  });

  it.each([
    a('All'), a('09'), a('50a'), '<a href="https://example.test/' + zip('18') + '">XML</a>',
    '<a href="//uscode.house.gov/' + zip('18') + '">XML</a>',
    '<a href="' + zip('18').replace('/162not155/', '/162/') + '">XML</a>',
    '<a href="' + zip('18').replace('@119-162not155', '@119-162') + '">XML</a>',
    '<a href="' + zip('18') + '?other=1">XML</a>',
    '<a href="' + zip('18') + '" HREF="' + zip('18') + '">XML</a>',
  ])('rejects an ambiguous or mismatched advertised ZIP: %s', extra => {
    expect(select(listing(links + extra))).toBeUndefined();
  });

  it('holds incomplete or conflicting evidence without fallback', () => {
    expect(select(listing(links, currency + ' hidden claim'))).toBeUndefined();
    expect(select(listing(links, currency, header.replace('119-155', '119-156')))).toBeUndefined();
    expect(select(listing(links, currency, header + header))).toBeUndefined();
    expect(select(listing(links, currency).replace('<main>', '<main><h2>Current Release Point</h2>'))).toBeUndefined();
    expect(select(listing(links).replace('<head>', '<head><base href="https://example.test/">'))).toBeUndefined();
    expect(select(listing(links) + ' '.repeat(2 * 1024 * 1024))).toBeUndefined();
    expect(selectExactOlrcListing(Uint8Array.of(0xff), page, edition)).toBeUndefined();
  });

  it.each(['119-0162not155', '119-162not0155', '119-162not155and155', '119-162not155and154', '119-162not162'])(
    'rejects noncanonical release identity %s', key => expect(select(listing(), key)).toBeUndefined(),
  );
});

describe('structural and final URL parity', () => {
  it('rejects a duplicate aggregate nested under visible inline markup', () => {
    expect(select(listing(links + '<span>' + a('All') + '</span>'))).toBeUndefined();
  });
  it('rejects a duplicate appendix nested under visible inline markup', () => {
    expect(select(listing(links + '<strong>' + a('50a') + '</strong>'))).toBeUndefined();
  });
  it('rejects a nested competing edition declaration', () => {
    expect(select(listing(links + '<div>' + header.replace('119-162', '119-161') + '</div>'))).toBeUndefined();
  });
  it('rejects a relative target that points outside /download on the modern page', () => {
    expect(select(listing(links.replaceAll('download/releasepoints', 'releasepoints')))).toBeUndefined();
  });
  it('rejects a relative target that duplicates /download on the legacy page', () => {
    expect(select(listing(links), edition, 'https://uscode.house.gov/download/download.shtml')).toBeUndefined();
    expect(select(listing(links.replaceAll('download/releasepoints', 'releasepoints')),
      edition, 'https://uscode.house.gov/download/download.shtml')?.titleLinks).toHaveLength(2);
  });
});

describe('document base and exact visible section boundaries', () => {
  it('rejects a native href-bearing base even inside a hidden ancestor', () => {
    expect(select(listing().replace('<main>', '<main><div hidden><base href="https://uscode.house.gov/elsewhere/"></div>'))).toBeUndefined();
  });
  it('does not interpret a base in inert template content or script text as document base', () => {
    const nativeText = '<base href="https://uscode.house.gov/elsewhere/">';
    expect(select(listing('<template>' + nativeText + '</template><script>' + nativeText + '</script>' + links))?.titleLinks).toHaveLength(2);
  });
  it('does not satisfy the current listing with archive links after a sibling h1', () => {
    expect(select(listing('<h1>Other Release Point</h1>' + links))).toBeUndefined();
  });
  it('holds nested h1/h2 boundaries rather than borrowing a nested section', () => {
    expect(select(listing('<div><h2>Prior Release Points</h2>' + links + '</div>'))).toBeUndefined();
    expect(select(listing(links + '<div><h1>Other Release Points</h1>' + a('All') + '</div>'))).toBeUndefined();
  });
  it('keeps the current listing distinct from a later direct h1 or h2 section', () => {
    for (const tag of ['h1', 'h2']) {
      const heading = '<' + tag + '>Prior Release Points</' + tag + '>';
      expect(select(listing(links + heading + a('All')))?.titleLinks).toHaveLength(2);
    }
  });
  it('does not take listing authority from a closed details subtree', () => {
    expect(select(listing('<details><summary>Related downloads</summary>' + links + '</details>'))).toBeUndefined();
    expect(select(listing(links + '<details><summary>Related downloads</summary>' + a('All') + '</details>'))?.titleLinks).toHaveLength(2);
  });
  it('accepts links in an explicitly open details wrapper in the exact section', () => {
    expect(select(listing('<details open><summary>Current archive files</summary>' + links + '</details>'))?.titleLinks).toHaveLength(2);
  });
});

describe('supported static listing containers', () => {
  it.each([
    '<dialog>ARCHIVES</dialog>', '<dialog open>ARCHIVES</dialog>',
    '<details name="shared" open><summary>Current files</summary>ARCHIVES</details>',
    '<object data="manual.html">ARCHIVES</object>', '<canvas>ARCHIVES</canvas>',
    '<video>ARCHIVES</video>', '<button type="button">ARCHIVES</button>',
  ])('assigns no listing authority to a transient or fallback subtree: %s', wrapper => {
    const item = wrapper.replace('ARCHIVES', links);
    expect(select(listing(item))).toBeUndefined();
    expect(select(listing(links + item))?.titleLinks.map(t => t.title)).toEqual(['9', '50a']);
  });

  it('keeps links in native list and table wrappers, not embedded-resource URLs', () => {
    const item = '<embed src="' + zip('18') + '">' +
      '<ul><li>' + a('All') + '</li></ul><table><tbody><tr><td>' + a('9') +
      '</td><td>' + a('50A') + '</td></tr></tbody></table>';
    expect(select(listing(item))?.titleLinks.map(t => t.title)).toEqual(['9', '50a']);
  });

  it('does not grant authority to a custom wrapper or accept embed source as an anchor', () => {
    expect(select(listing('<custom-downloads>' + links + '</custom-downloads>'))).toBeUndefined();
    expect(select(listing(a('All') + '<embed src="' + zip('18') + '">'))).toBeUndefined();
    expect(select(listing(links + '<object><embed src="' + zip('18') + '">' + a('18') +
      '</object>'))?.titleLinks.map(t => t.title)).toEqual(['9', '50a']);
  });
});
