import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { diagnoseExactOlrcListing, diagnosePublisherCurrentOnly } from '../exact-listing.js';

const CURRENT = 'https://uscode.house.gov/download.html';
const PRIOR = 'https://uscode.house.gov/priorreleasepoints.html';
const KEY = '120-12not11';
const encoder = new TextEncoder();
const bytes = (x: string) => encoder.encode(x);
const digest = (x: string) => createHash('sha256').update(bytes(x)).digest('hex');
const wrap = (x: string) => '<!doctype html><html><head><title>Invented listing</title></head><body><div class="page_content_internal"><div id="content-width" data-pagefind-body>' + x + '</div></div></body></html>';
const priorLink = '<a href="priorreleasepoints.html">Prior Release Points</a>';
const currentLink = '<a href="download.html">Download</a>';
const current = wrap(
  '<h2>Current Release Point</h2><h3 class="releasepointinformation">Public Law 120-12, except for Public Law 120-11</h3>' +
  '<p class="releasepointdescription">All files are current through Public Law 120-12 (March 12, 2027), except for Public Law 120-11.</p>' +
  '<p class="releasepointdescription">Information about the currency of United States Code titles is available on the <a href="currency.html">Currency</a> page. Files for prior release points are available on the ' + priorLink + ' page.</p>' +
  '<div><a href="download/releasepoints/us/pl/120/12not11/xml_uscAll@120-12not11.zip">[XML]</a></div>' +
  '<div><a href="download/releasepoints/us/pl/120/12not11/xml_usc01@120-12not11.zip">[XML]</a></div>',
);
const directive = '<p class="releasepointdescription">Each update of the United States Code is a release point. Downloadable files for the current release point are available on the main ' + currentLink + ' page.</p>';
const row = (key: string, text: string) => '<li class="releasepoint"><a class="releasepoint" href="download/' + key + '.html">' + text + '</a></li>';
const newest = row('120-10', 'Public Law 120-10 (March 8, 2027), affecting titles 16, 34.');
const older = row('120-8not7', 'Public Law 120-8 (March 1, 2027), except for Public Law 120-7, except 120-7, affecting titles 5, 16.');
const prior = wrap('<h2>Prior Release Points</h2>' + directive + '<ul class="releasepoints">' + newest + older + '</ul>');
const select = (r = prior, c = current, currentUrl = CURRENT, priorUrl = PRIOR) =>
  diagnosePublisherCurrentOnly(bytes(c), currentUrl, bytes(r), priorUrl, KEY);
const hold = (r: string, reason: string, c = current) => expect(select(r, c)).toEqual({ phase: 'held', reason });

describe('publisher-current-only metadata evidence (invented)', () => {
  it('matches reciprocal official page roles and explicit agreeing redundant exclusion', () => {
    expect(select()).toEqual({ phase: 'selected', evidence: {
      schema: 'usct.olrc-publisher-current-only/v1', state: 'publisher-current-only', edition: KEY,
      dateET: '2027-03-12T00:00:00.000Z', currentSourceUrl: CURRENT, currentListingSha256: digest(current),
      priorSourceUrl: PRIOR, priorListingSha256: digest(prior),
      advertisedPrior: [
        { edition: '120-10', dateET: '2027-03-08T00:00:00.000Z', url: 'https://uscode.house.gov/download/120-10.html' },
        { edition: '120-8not7', dateET: '2027-03-01T00:00:00.000Z', url: 'https://uscode.house.gov/download/120-8not7.html' },
      ], corpusAuthority: false, releaseAuthority: false,
    } });
    expect(diagnoseExactOlrcListing(bytes(current), CURRENT, KEY).phase).toBe('selected');
  });
  it('also accepts publisher prose carrying exact excluded key in label without redundant prose', () => {
    expect(select(prior.replace('120-8 (March 1, 2027), except for Public Law 120-7, except 120-7', '120-8not7 (March 1, 2027)')).phase).toBe('selected');
  });
  it('requires the exact current and prior official URLs', () => {
    expect(select(prior, current, CURRENT + '?fake')).toEqual({phase:'held',reason:'request-source'});
    expect(select(prior, current, CURRENT, 'https://example.test/priorreleasepoints.html')).toEqual({phase:'held',reason:'request-source'});
  });
  it('does not change the old selection when current reciprocal metadata href is wrong', () => {
    const bad = current.replace(priorLink, '<a href="https://example.test/priorreleasepoints.html">Prior Release Points</a>');
    expect(diagnoseExactOlrcListing(bytes(bad), CURRENT, KEY).phase).toBe('selected');
    hold(prior, 'current-reciprocal-held', bad);
  });
  it('rejects changed or hidden current designation, missing reciprocal and wrong edition', () => {
    hold(prior, 'current-listing-held', current.replace('Public Law 120-12, except for', 'Public Law 120-13, except for'));
    hold(prior, 'current-listing-held', current.replace('<h2>Current Release Point</h2>', '<h2 hidden>Current Release Point</h2>'));
    hold(prior, 'current-reciprocal-held', current.replace(/<p class="releasepointdescription">Information.*?<\/p>/, ''));
  });
  it('rejects wrong directive href and competing directive', () => {
    hold(prior.replace(currentLink, '<a href="https://elsewhere.test/download.html">Download</a>'), 'prior-directive-held');
    hold(prior.replace(directive, directive + directive), 'prior-directive-held');
    hold(prior.replace(directive, directive.replace('<p ', '<p hidden ')), 'prior-directive-held');
  });
  it('rejects an explicit current edition advertised by the prior index', () => {
    hold(prior.replace(newest, row(KEY, 'Public Law 120-12not11 (March 12, 2027), affecting titles 1, 2.')), 'prior-current-advertised');
  });
  it('rejects older-date order, duplicate key, same-day ambiguity and contradictory law order', () => {
    hold(prior.replace(newest + older, older + newest), 'prior-order-held');
    hold(prior.replace(newest + older, newest + newest), 'prior-entry-held');
    hold(prior.replace('March 1, 2027', 'March 8, 2027'), 'prior-order-held');
    hold(prior.replace('120-8not7.html', '120-11not7.html').replace('Public Law 120-8 (', 'Public Law 120-11 ('), 'prior-order-held');
  });
  it('rejects inconsistent excluded editions in link, named, redundant and visible key', () => {
    hold(prior.replace(', except 120-7, affecting', ', except 120-6, affecting'), 'prior-entry-held');
    hold(prior.replace('120-8not7.html', '120-8not6.html'), 'prior-entry-held');
    hold(prior.replace('Public Law 120-8 (', 'Public Law 120-9 ('), 'prior-entry-held');
    hold(prior.replace('except for Public Law 120-7', 'except for Public Law 119-7'), 'prior-entry-held');
  });
  it('rejects cross-origin, encoded alias, traversal and fragment entry hrefs', () => {
    for (const url of ['https://evil.test/download/120-10.html', 'download/%31%32%30-10.html', 'download/x/../120-10.html', 'download/120-10.html#x']) {
      hold(prior.replace('download/120-10.html', url), 'prior-entry-held');
    }
  });
  it('rejects hidden, nested, unclassified and competing advertised rows', () => {
    hold(prior.replace(newest, newest.replace('<li ', '<li hidden ')), 'prior-entry-held');
    hold(prior.replace(newest, newest.replace('<a ', '<a inert ')), 'prior-entry-held');
    hold(prior.replace(newest, newest.replace('class="releasepoint" href', 'href')), 'prior-entry-held');
    hold(prior.replace('</ul>', '</ul><a class="releasepoint" href="download/120-9.html">Public Law 120-9 (March 2, 2027), affecting title 1.</a>'), 'prior-entry-held');
    hold(prior.replace('</ul>', '</ul><div hidden><ul>' + row(KEY, 'Public Law 120-12not11 (March 12, 2027), affecting title 1.') + '</ul></div>'), 'prior-entry-held');
  });
  it('holds unclassified browser-resolved current aliases outside native prior rows', () => {
    for (const href of ['download\\120-12not11.html', 'download\\120-12not11.html?other=1',
      'download\\120-12not11.html#section', 'download/120-12not11.html?other=1', 'download/120-12not11.html#section']) {
      hold(prior.replace('</ul>', '</ul><a href="' + href + '">Other page</a>'), 'prior-entry-held');
    }
  });
  it('rejects ambiguous native geometry, no rows, stray text and competing nested heading', () => {
    hold(prior.replace('<ul class="releasepoints">','<div><ul class="releasepoints">').replace('</ul>','</ul></div>'), 'prior-geometry-held');
    hold(prior.replace(newest + older, ''), 'prior-entry-held');
    hold(prior.replace(newest, 'unclassified release' + newest), 'prior-entry-held');
    hold(prior.replace(directive, '<div><h2>Another section</h2></div>' + directive), 'prior-geometry-held');
  });
  it('rejects native base changes, malformed parser input and duplicate prior headings', () => {
    hold(prior.replace('<head>', '<head><base href="https://evil.test/">'), 'prior-input-held');
    hold(prior.replace('href="download/120-10.html"', 'href="download/120-10.html" href="download/120-11.html"'), 'prior-input-held');
    hold(prior.replace('<h2>Prior Release Points</h2>', '<h2>Prior Release Points</h2><h2>Prior Release Points</h2>'), 'prior-geometry-held');
  });
  it('inert template text cannot establish the directive or a prior list', () => {
    hold(prior.replace(directive, '<template>' + directive + '</template>'), 'prior-directive-held');
    hold(prior.replace('<ul class="releasepoints">' + newest + older + '</ul>', '<template><ul class="releasepoints">' + newest + older + '</ul></template>'), 'prior-geometry-held');
  });
});
