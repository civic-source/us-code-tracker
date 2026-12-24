import { createHash } from 'node:crypto';
import { parse, type DefaultTreeAdapterTypes as Html } from 'parse5';
import { OLRC_DOWNLOAD_PAGE, OLRC_LEGACY_DOWNLOAD_PAGE } from './constants.js';
import { parseOlrcDateToIso } from './fetcher.js';

const MAX_LISTING = 2 * 1024 * 1024;
const HTML_NS = 'http://www.w3.org/1999/xhtml';
const INLINE = new Set('span strong b em i small u mark abbr'.split(' '));
// Supported native listing structure, not a CSS/JS visibility model. Dialogs,
// embedded/media fallback, controls and unknown elements contribute no authority.
const LISTING_ELEMENTS = new Set([
  ...INLINE, ...('html body main article section header div details summary p h1 h2 h3 h4 h5 h6 ' +
    'a ul ol li dl dt dd table caption thead tbody tfoot tr th td').split(' '),
]);
const KEY = /^([1-9][0-9]{1,2})-([1-9][0-9]{0,4})(?:not([1-9][0-9]{0,4}(?:and[1-9][0-9]{0,4}){0,7}))?$/;
const BASE_LAW = '[1-9][0-9]{1,2}-[1-9][0-9]{0,4}';
const EXCEPT = '(?:, except for ((?:Public Law|PL) ' + BASE_LAW + '(?: and (?:Public Law|PL) ' + BASE_LAW + '){0,7}))?';
const HEADING = new RegExp('^Public Law (' + BASE_LAW + ')(?: \\(([^()]{4,40})\\))?' + EXCEPT + '$');
const CURRENCY = new RegExp('^All files are current through Public Law (' + BASE_LAW + ') \\(([^()]{4,40})\\)' + EXCEPT + '\\.$');
const PREFIX = 'Each update of the United States Code is a release point. This page provides downloadable files for the current release point. ';
const SUFFIX = ' Titles in bold have been changed since the last release point.';
const URL_PREFIX = 'https://uscode.house.gov/download/releasepoints/us/pl/';
const ADVERTISED_ARCHIVE = /^(?:https:\/\/uscode\.house\.gov\/download\/|\/download\/|download\/|)releasepoints\/us\/pl\/[1-9][0-9]{1,2}\/[0-9a-z-]+\/(?:xml|htm|pcc|pdf)_usc(?:All|[0-9]{1,3}[A-Za-z]?)(?:@|%40)[0-9a-z-]+\.zip$/;
const ARCHIVE_PATH = /^\/download\/releasepoints\/us\/pl\/([1-9][0-9]{1,2})\/([^/]+)\/(xml|htm|pcc|pdf)_usc(All|[0-9]{1,3}[A-Za-z]?)(?:@|%40)([^/]+)\.zip$/;

const COMPANION_LABELS = new Map([['htm', '[XHTML]'], ['pcc', '[PCC]'], ['pdf', '[PDF]']]);

type Element = Html.Element;

export interface ExactListingSelection {
  schema: 'usct.olrc-exact-listing-selection/v1';
  edition: string;
  sourceUrl: string;
  listingSha256: string;
  dateET: string;
  aggregateUrl: string;
  titleLinks: { title: string; url: string }[];
  corpusAuthority: false;
}

function element(node: Html.Node): node is Element {
  return 'tagName' in node;
}

function attr(node: Element, name: string): string | undefined {
  return node.attrs.find(a => a.name === name && !a.namespace)?.value;
}

function eligibleElement(node: Element): boolean {
  // A collapsed or named/mutually exclusive disclosure has no static
  // listing authority, including its summary.
  return node.namespaceURI === HTML_NS && LISTING_ELEMENTS.has(node.tagName) &&
    !['style', 'hidden', 'inert'].some(k => attr(node, k) !== undefined) &&
    attr(node, 'aria-hidden')?.toLowerCase().trim() !== 'true' &&
    (node.tagName !== 'details' || (attr(node, 'open') !== undefined && attr(node, 'name') === undefined));
}

function sectionBoundary(node: Element): boolean {
  return node.tagName === 'h1' || node.tagName === 'h2';
}

function classHas(node: Element, value: string): boolean {
  return attr(node, 'class')?.split(/[\t\n\f\r ]+/).includes(value) ?? false;
}

function numberedTitleMarker(node: Element, display: string): boolean {
  const tokens = attr(node, 'class')?.split(/[\t\n\f\r ]+/).filter(Boolean);
  const kind = tokens?.[0];
  return tokens?.length === 1 && (kind === 'usctitle' || kind === 'usctitlechanged') &&
    inlineText(node, 0, true)?.startsWith(display) === true;
}

function nativeCompanionRow(links: Element, sectionParent: Element, stem: string): boolean {
  const item = links.parentNode;
  if (!item || !element(item) || item.tagName !== 'div' || !eligibleElement(item) ||
      !classHas(item, 'uscitem')) return false;
  const list = item.parentNode;
  if (!list || !element(list) || list.tagName !== 'div' || !eligibleElement(list) ||
      !classHas(list, 'uscitemlist') || list.parentNode !== sectionParent) return false;
  const kids = item.childNodes.filter(element);
  const marker = kids[0];
  const currency = kids[1];
  if (kids.length !== 3 || !marker || !currency || kids[2] !== links ||
      marker.tagName !== 'div' || currency.tagName !== 'div' || !eligibleElement(marker) ||
      !eligibleElement(currency) || !classHas(currency, 'itemcurrency')) return false;
  if (stem === 'All') {
    return classHas(marker, 'usctitle') && attr(marker, 'id') === 'alltitles' &&
      inlineText(marker) === 'All titles in the format selected compressed into a zip archive.' &&
      inlineText(currency) === '';
  }
  if (attr(marker, 'id') === 'alltitles' || !inlineText(currency)) return false;
  const number = /^([0-9]{1,3})([aA]?)$/.exec(stem);
  if (!number?.[1]) return false;
  const display = String(Number(number[1])) + ' - ';
  if (!number[2]) {
    return numberedTitleMarker(marker, display);
  }
  if (!classHas(marker, 'usctitleappendix') || inlineText(marker) !== 'Appendix') return false;
  const siblings = list.childNodes.filter(element);
  const previous = siblings[siblings.indexOf(item) - 1];
  const title = previous?.childNodes.filter(element)[0];
  return !!previous && previous.tagName === 'div' && eligibleElement(previous) &&
    classHas(previous, 'uscitem') && !!title && title.tagName === 'div' &&
    numberedTitleMarker(title, display);
}

function inlineText(node: Element, depth = 0, allowLinks = false): string | undefined {
  if (!eligibleElement(node) || depth > 12) return;
  let out = '';
  for (const child of node.childNodes) {
    if ('value' in child) out += child.value;
    else if (element(child) && (INLINE.has(child.tagName) || (allowLinks && child.tagName === 'a'))) {
      const text = inlineText(child, depth + 1, allowLinks);
      if (text === undefined) return;
      out += text;
    } else if (child.nodeName !== '#comment') return;
    if (out.length > 4096) return;
  }
  return depth ? out : out.replace(/[\t\n\f\r \u00a0]+/g, ' ').trim();
}

function releaseKey(input: string): { base: string; congress: string; law: string } | undefined {
  const m = KEY.exec(input);
  if (m?.[0] !== input || !m[1] || !m[2]) return;
  const [congress, through, ignored] = [m[1], m[2], m[3]];
  let previous = 0;
  for (const value of ignored?.split('and') ?? []) {
    if (Number(value) <= previous || Number(value) >= Number(through)) return;
    previous = Number(value);
  }
  return { base: congress + '-' + through, congress, law: through + (ignored ? 'not' + ignored : '') };
}

function keyFromProse(base: string, ignored?: string): string | undefined {
  const congress = base.split('-')[0];
  const exclusions = [];
  for (const law of ignored?.split(' and ') ?? []) {
    const m = /^(?:Public Law|PL) ([1-9][0-9]{1,2})-([1-9][0-9]{0,4})$/.exec(law);
    if (m?.[0] !== law || m[1] !== congress) return;
    exclusions.push(m[2]);
  }
  const key = base + (exclusions.length ? 'not' + exclusions.join('and') : '');
  return releaseKey(key) ? key : undefined;
}

export type ExactListingRejection =
  | 'request-edition' | 'request-source' | 'input-size' | 'input-encoding'
  | 'html-duplicate-attribute' | 'html-token-syntax' | 'html-tree-syntax' | 'html-other'
  | 'dom-budget' | 'document-base' | 'section-heading' | 'section-geometry'
  | 'release-heading' | 'currency-description' | 'edition-disagreement'
  | 'archive-format' | 'archive-position' | 'archive-url'
  | 'companion-label' | 'companion-duplicate' | 'companion-row'
  | 'xml-identity' | 'xml-duplicate-or-cap' | 'xml-incomplete';

export type ExactListingDiagnostic =
  | { phase: 'selected'; selection: ExactListingSelection }
  | { phase: 'held'; reason: ExactListingRejection };

function reject(reason: ExactListingRejection): ExactListingDiagnostic {
  return { phase: 'held', reason };
}

function htmlErrorClass(code: string): ExactListingRejection {
  switch (code) {
    case 'duplicate-attribute': return 'html-duplicate-attribute';
    case 'end-tag-without-matching-open-element':
    case 'closing-of-element-with-open-child-elements':
    case 'open-elements-left-after-eof':
    case 'misplaced-start-tag-for-head-element':
    case 'abandoned-head-element-child':
      return 'html-tree-syntax';
    case 'unexpected-null-character':
    case 'unexpected-character-in-attribute-name':
    case 'unexpected-character-in-unquoted-attribute-value':
    case 'missing-attribute-value':
    case 'missing-whitespace-between-attributes':
    case 'unexpected-solidus-in-tag':
    case 'eof-in-tag':
      return 'html-token-syntax';
    default: return 'html-other';
  }
}

/**
 * Match only the supported current Downloads section. This is bounded discovery
 * of advertised links, not retrieval, XML/ZIP verification, or roster admission.
 * Pass the exact response bytes and final allowed listing URL; no I/O occurs here.
 */
export function selectExactOlrcListing(
  raw: Uint8Array, sourceUrl: string, requestedEdition: string,
): ExactListingSelection | undefined {
  const result = diagnoseExactOlrcListing(raw, sourceUrl, requestedEdition);
  return result.phase === 'selected' ? result.selection : undefined;
}

/** Same one-pass selector; reports one finite phase, never parser error details. */
export function diagnoseExactOlrcListing(
  raw: Uint8Array, sourceUrl: string, requestedEdition: string,
): ExactListingDiagnostic {
  const request = releaseKey(requestedEdition);
  if (!request) return reject('request-edition');
  if (![OLRC_DOWNLOAD_PAGE, OLRC_LEGACY_DOWNLOAD_PAGE].includes(sourceUrl)) return reject('request-source');
  if (raw.byteLength === 0 || raw.byteLength > MAX_LISTING) return reject('input-size');
  let source: string;
  try { source = new TextDecoder('utf-8', { fatal: true }).decode(raw); } catch { return reject('input-encoding'); }
  if (source.includes('\0')) return reject('input-encoding');
  const state: { html?: ExactListingRejection } = {};
  const doc = parse(source, {
    onParseError(error) {
      if (error.code !== 'missing-doctype') state.html ??= htmlErrorClass(error.code);
    },
  });
  if (state.html) return reject(state.html);
  // A native base changes document-relative link resolution even in a hidden
  // subtree. Scan the bounded DOM for it separately from heading eligibility.
  // parse5 puts template content outside childNodes and raw text is not markup.
  const headings: Element[] = [];
  const queue: [Html.Node, number, boolean][] = [[doc, 0, true]];
  let budget = 30_000;
  while (queue.length) {
    const item = queue.pop();
    if (!item || item[1] > 48 || --budget < 0) return reject('dom-budget');
    const [node, depth, eligibleAncestor] = item;
    let eligible = eligibleAncestor;
    if (element(node)) {
      if (node.namespaceURI === HTML_NS && node.tagName === 'base' && attr(node, 'href') !== undefined) return reject('document-base');
      eligible = eligibleAncestor && eligibleElement(node);
      if (eligible && /^h[1-6]$/.test(node.tagName) && inlineText(node) === 'Current Release Point') headings.push(node);
    }
    if ('childNodes' in node) for (const child of node.childNodes) queue.push([child, depth + 1, eligible]);
  }
  const heading = headings[0];
  const parent = heading?.parentNode;
  if (headings.length !== 1 || !heading || heading.tagName !== 'h2' || !parent || !element(parent)) return reject('section-heading');
  const siblings = parent.childNodes;
  const start = siblings.indexOf(heading);
  const after = siblings.slice(start + 1);
  const end = after.findIndex(n => element(n) && sectionBoundary(n) && eligibleElement(n));
  const section = end === -1 ? after : after.slice(0, end);
  const scoped = section.flatMap((entry, position) => {
    const rows: Html.Node[] = [entry];
    const found: { node: Element; position: number }[] = [];
    while (rows.length) {
      const node = rows.pop();
      if (!node || !element(node) || !eligibleElement(node)) continue;
      found.push({ node, position });
      rows.push(...node.childNodes);
    }
    return found;
  });
  // Peer/higher headings may delimit a section only as siblings in this
  // supported layout. A nested boundary makes ownership of the links ambiguous.
  if (scoped.some(({ node }) => sectionBoundary(node))) return reject('section-geometry');
  const declarations = scoped.map(({ node }) => node).filter(n => classHas(n, 'releasepointinformation'));
  const descriptions = scoped.map(({ node }) => node).filter(n => classHas(n, 'releasepointdescription'));
  if (declarations.length !== 1 || declarations[0]?.tagName !== 'h3' ||
      declarations[0].parentNode !== parent || descriptions.some(n => n.parentNode !== parent)) return reject('section-geometry');
  const header = HEADING.exec(inlineText(declarations[0]) ?? '');
  if (!header?.[1]) return reject('release-heading');
  if (header[1] !== request.base) return reject('edition-disagreement');
  const currencies = descriptions.flatMap(n => {
    const text = n.tagName === 'p' ? inlineText(n) ?? '' : '';
    const scoped = text.startsWith(PREFIX) && text.endsWith(SUFFIX) ? text.slice(PREFIX.length, -SUFFIX.length) : text;
    const matched = CURRENCY.exec(scoped);
    return matched ? [{ n, matched }] : [];
  });
  const currency = currencies[0];
  if (!currency || currencies.length !== 1 || section.indexOf(currency.n) <= section.indexOf(declarations[0])) return reject('currency-description');
  // Don't ignore an extra malformed competing declaration of currency.
  const information = descriptions.filter(n => n !== currency.n);
  if (information.length > 1 || information.some(n => n.tagName !== 'p' || inlineText(n, 0, true) !==
      'Information about the currency of United States Code titles is available on the Currency page. ' +
      'Files for prior release points are available on the Prior Release Points page.')) return reject('currency-description');
  const [, base, date, excluded] = currency.matched;
  const parsedDate = date && parseOlrcDateToIso(date);
  if (!base || !parsedDate || keyFromProse(base, excluded) !== requestedEdition ||
      (header[2] !== undefined && parseOlrcDateToIso(header[2]) !== parsedDate) ||
      (header[3] !== undefined && keyFromProse(header[1], header[3]) !== requestedEdition)) return reject('edition-disagreement');
  const currencyIndex = section.indexOf(currency.n);
  const links = new Map<string, string>();
  let aggregateUrl: string | undefined;
  const xmlPeer = new Map<Element, Map<string, boolean>>();
  const companions = new Map<Element, Map<string, string>>();
  for (const { node, position } of scoped) {
    if (node.tagName !== 'a') continue;
    const href = attr(node, 'href');
    if (!href || !/xml_usc|releasepoints\/us\/pl\/.*\.zip/i.test(href)) continue;
    if (ADVERTISED_ARCHIVE.exec(href)?.[0] !== href) return reject('archive-format');
    if (position <= currencyIndex) return reject('archive-position');
    // Resolve exactly as the browser, then require the resolved publisher path.
    // Do not repair a wrong relative directory based on the requested edition.
    const resolved = new URL(href, sourceUrl);
    const m = ARCHIVE_PATH.exec(resolved.pathname);
    const format = m?.[3];
    const title = m?.[4];
    if (resolved.origin !== 'https://uscode.house.gov' || m?.[0] !== resolved.pathname || !format || !title ||
        m[1] !== request.congress || m[2] !== request.law || m[5] !== requestedEdition) return reject('archive-url');
    const url = URL_PREFIX + request.congress + '/' + request.law + '/' + format + '_usc' + title + '@' + requestedEdition + '.zip';
    if (resolved.href !== url && resolved.href !== url.replace('@', '%40')) return reject('archive-url');
    const direct = node.parentNode;
    const row = direct && element(direct) && direct.tagName === 'div' &&
      classHas(direct, 'itemdownloadlinks') ? direct : undefined;
    if (format !== 'xml') {
      if (!row) return reject('companion-row');
      if (inlineText(node) !== COMPANION_LABELS.get(format)) return reject('companion-label');
      const formats = companions.get(row) ?? new Map<string, string>();
      if (formats.has(format)) return reject('companion-duplicate');
      formats.set(format, title);
      companions.set(row, formats);
      continue;
    }
    if (row) {
      const titles = xmlPeer.get(row) ?? new Map<string, boolean>();
      titles.set(title, inlineText(node) === '[XML]');
      xmlPeer.set(row, titles);
    }
    if (title === 'All') {
      if (aggregateUrl) return reject('xml-duplicate-or-cap');
      aggregateUrl = url;
      continue;
    }
    const n = /^([0-9]{1,3})([a-zA-Z]?)$/.exec(title);
    if (!n?.[1] || Number(n[1]) < 1 || Number(n[1]) > 999) return reject('xml-identity');
    const key = String(Number(n[1])) + (n[2]?.toLowerCase() ?? '');
    if (links.has(key) || links.size >= 128) return reject('xml-duplicate-or-cap');
    links.set(key, url);
  }
  // Ignore only native sidecars that share exactly one XML peer in the same
  // direct row. DOM traversal order must not affect these joins.
  for (const [row, formats] of companions) {
    const peer = xmlPeer.get(row);
    if (peer?.size !== 1 || [...formats.values()].some(title =>
      peer.get(title) !== true || !nativeCompanionRow(row, parent, title))) return reject('companion-row');
  }
  if (!aggregateUrl || links.size === 0) return reject('xml-incomplete');
  const titleLinks = [...links.entries()].sort(([a], [b]) =>
    Number.parseInt(a, 10) - Number.parseInt(b, 10) || (a < b ? -1 : a > b ? 1 : 0)).map(([title, url]) => ({ title, url }));
  return { phase: 'selected', selection: { schema: 'usct.olrc-exact-listing-selection/v1', edition: requestedEdition, sourceUrl,
    listingSha256: createHash('sha256').update(raw).digest('hex'), dateET: parsedDate, aggregateUrl, titleLinks, corpusAuthority: false } };
}

/** Opt-in metadata evidence only: publisher designates the current Downloads
 * page separately from the advertised prior index. Not a roster/corpus grant.
 * Supports the observed native modern index layout; unfamiliar layouts hold.
 */
const CURRENT_INDEX_URL = 'https://uscode.house.gov/download.html';
const PRIOR_INDEX_URL = 'https://uscode.house.gov/priorreleasepoints.html';
const PRIOR_DIRECTIVE = 'Each update of the United States Code is a release point. Downloadable files for the current release point are available on the main Download page.';
const CURRENT_RECIPROCAL = 'Information about the currency of United States Code titles is available on the Currency page. Files for prior release points are available on the Prior Release Points page.';
const PRIOR_LINK = /^\/download\/([1-9][0-9]{1,2}-[1-9][0-9]{0,4}(?:not[1-9][0-9]{0,4}(?:and[1-9][0-9]{0,4}){0,7})?)\.html$/;
const PRIOR_LABEL = new RegExp('^Public Law (' + BASE_LAW + '(?:not[1-9][0-9]{0,4}(?:and[1-9][0-9]{0,4}){0,7})?) \\(([^()]{4,40})\\)(.*)$');
const PRIOR_TAIL = new RegExp('^(?:, except for ((?:Public Law|PL) ' + BASE_LAW +
  '(?: and (?:Public Law|PL) ' + BASE_LAW + '){0,7}))?(?:, except (' + BASE_LAW +
  '(?: and ' + BASE_LAW + '){0,7}))?, affecting (title|titles) ([1-9][0-9]{0,2}(?:, [1-9][0-9]{0,2}){0,63})\\.$');

export interface PublisherCurrentOnlyEvidence {
  schema: 'usct.olrc-publisher-current-only/v1';
  state: 'publisher-current-only';
  edition: string;
  dateET: string;
  currentSourceUrl: string;
  currentListingSha256: string;
  priorSourceUrl: string;
  priorListingSha256: string;
  advertisedPrior: { edition: string; dateET: string; url: string }[];
  corpusAuthority: false;
  releaseAuthority: false;
}
export type PublisherCurrentOnlyDiagnostic =
  | { phase: 'selected'; evidence: PublisherCurrentOnlyEvidence }
  | { phase: 'held'; reason: 'request-source' | 'current-listing-held' | 'prior-input-held' |
    'current-reciprocal-held' | 'prior-geometry-held' | 'prior-directive-held' |
    'prior-entry-held' | 'prior-current-advertised' | 'prior-order-held' };

function currentOnlyHeld(reason: Extract<PublisherCurrentOnlyDiagnostic, { phase: 'held' }>['reason']): PublisherCurrentOnlyDiagnostic {
  return { phase: 'held', reason };
}

// Same bounded parse5/DOM eligibility rules as the existing exact selector.
// This extra parse only inspects the reciprocal metadata links; it does not
// change the current selection API, fetch anything, or examine XML.
function nativeIndex(raw: Uint8Array): { all: Element[]; visible: Set<Element> } | undefined {
  if (raw.byteLength === 0 || raw.byteLength > MAX_LISTING) return;
  let source: string;
  try { source = new TextDecoder('utf-8', { fatal: true }).decode(raw); } catch { return; }
  if (source.includes('\0')) return;
  let invalid = false;
  const doc = parse(source, { onParseError(e) { if (e.code !== 'missing-doctype') invalid = true; } });
  if (invalid) return;
  const all: Element[] = [];
  const visible = new Set<Element>();
  const queue: [Html.Node, number, boolean][] = [[doc, 0, true]];
  let budget = 30_000;
  while (queue.length) {
    const item = queue.pop();
    if (!item || item[1] > 48 || --budget < 0) return;
    const [node, depth, ancestor] = item;
    let eligible = ancestor;
    if (element(node)) {
      if (node.namespaceURI === HTML_NS && node.tagName === 'base' && attr(node, 'href') !== undefined) return;
      eligible = ancestor && eligibleElement(node);
      all.push(node);
      if (eligible) visible.add(node);
    }
    if ('childNodes' in node) for (const child of node.childNodes) queue.push([child, depth + 1, eligible]);
  }
  return { all, visible };
}

function nativeSection(index: NonNullable<ReturnType<typeof nativeIndex>>, title: string): { parent: Element; entries: Html.Node[] } | undefined {
  const heads = index.all.filter(n => index.visible.has(n) && /^h[1-6]$/.test(n.tagName) && inlineText(n) === title);
  const head = heads[0];
  const parent = head?.parentNode;
  if (heads.length !== 1 || !head || head.tagName !== 'h2' || !parent || !element(parent)) return;
  const after = parent.childNodes.slice(parent.childNodes.indexOf(head) + 1);
  const end = after.findIndex(n => element(n) && sectionBoundary(n) && index.visible.has(n));
  return { parent, entries: end === -1 ? after : after.slice(0, end) };
}

function nativeDescendants(entries: Html.Node[]): Element[] {
  const out: Element[] = [];
  const stack = [...entries];
  while (stack.length) {
    const n = stack.pop();
    if (!n || !element(n)) continue;
    out.push(n);
    stack.push(...n.childNodes);
  }
  return out;
}

function exactIndexHref(node: Element, source: string, target: string): boolean {
  const path = new URL(target).pathname;
  const href = attr(node, 'href');
  if (href !== target && href !== path && href !== path.slice(1)) return false;
  return new URL(href, source).href === target;
}

function reciprocalCurrent(raw: Uint8Array): boolean {
  const index = nativeIndex(raw);
  if (!index) return false;
  const section = nativeSection(index, 'Current Release Point');
  if (!section) return false;
  const descriptions = section.entries.filter(element).filter(n => classHas(n, 'releasepointdescription'));
  const matches = descriptions.filter(n => n.tagName === 'p' && index.visible.has(n) && inlineText(n, 0, true) === CURRENT_RECIPROCAL);
  const p = matches[0];
  if (matches.length !== 1 || !p) return false;
  const links = nativeDescendants(p.childNodes).filter(n => n.tagName === 'a');
  return links.length === 2 && links.every(n => index.visible.has(n)) &&
    links.filter(n => inlineText(n) === 'Currency' && exactIndexHref(n, CURRENT_INDEX_URL, 'https://uscode.house.gov/currency.html')).length === 1 &&
    links.filter(n => inlineText(n) === 'Prior Release Points' && exactIndexHref(n, CURRENT_INDEX_URL, PRIOR_INDEX_URL)).length === 1;
}

// Detection only: aliases that resolve to prior paths must hold outside
// the native roster, but never become accepted native entry URLs.
function possiblyPriorHref(href: string | undefined): boolean {
  if (!href) return false;
  if (/(?:^|\/)download\/\d{2,3}-|releasepoints\/us\/pl\//.test(href)) return true;
  try {
    const url = new URL(href, PRIOR_INDEX_URL);
    return url.origin === 'https://uscode.house.gov' && PRIOR_LINK.test(url.pathname);
  } catch { return false; }
}

function priorEntry(node: Element): PublisherCurrentOnlyEvidence['advertisedPrior'][number] | undefined {
  const href = attr(node, 'href');
  if (!href) return;
  let url: URL;
  try { url = new URL(href, PRIOR_INDEX_URL); } catch { return; }
  const path = PRIOR_LINK.exec(url.pathname);
  const edition = path?.[1];
  const key = edition && releaseKey(edition);
  if (!edition || !key || url.origin !== 'https://uscode.house.gov' ||
      !exactIndexHref(node, PRIOR_INDEX_URL, 'https://uscode.house.gov/download/' + edition + '.html')) return;
  const label = PRIOR_LABEL.exec(inlineText(node) ?? '');
  const labelKey = label?.[1];
  const prose = labelKey && releaseKey(labelKey);
  const dateET = label?.[2] && parseOlrcDateToIso(label[2]);
  const tail = label?.[3] && PRIOR_TAIL.exec(label[3]);
  if (!labelKey || !prose || prose.base !== key.base || !dateET || !tail?.[3] || !tail[4]) return;
  const titles = tail[4].split(', ');
  if (new Set(titles).size !== titles.length || (tail[3] === 'title') !== (titles.length === 1)) return;
  // Historical publisher prose can redundantly repeat the same exception in
  // two explicit forms. Accept only exact agreement, never discard a conflict.
  const declared = [];
  if (labelKey !== prose.base) declared.push(labelKey);
  if (tail[1]) declared.push(keyFromProse(prose.base, tail[1]));
  if (tail[2]) declared.push(keyFromProse(prose.base, tail[2].split(' and ').map(x => 'Public Law ' + x).join(' and ')));
  if (declared.length ? declared.some(x => x !== edition) : edition !== prose.base) return;
  return { edition, dateET, url: url.href };
}

export function diagnosePublisherCurrentOnly(
  currentRaw: Uint8Array, currentSourceUrl: string,
  priorRaw: Uint8Array, priorSourceUrl: string, requestedEdition: string,
): PublisherCurrentOnlyDiagnostic {
  if (currentSourceUrl !== CURRENT_INDEX_URL || priorSourceUrl !== PRIOR_INDEX_URL) return currentOnlyHeld('request-source');
  const current = diagnoseExactOlrcListing(currentRaw, currentSourceUrl, requestedEdition);
  if (current.phase !== 'selected') return currentOnlyHeld('current-listing-held');
  if (!reciprocalCurrent(currentRaw)) return currentOnlyHeld('current-reciprocal-held');
  const index = nativeIndex(priorRaw);
  if (!index) return currentOnlyHeld('prior-input-held');
  const section = nativeSection(index, 'Prior Release Points');
  const parent = section?.parent;
  const wrapper = parent?.parentNode;
  if (!section || !parent || parent.tagName !== 'div' || attr(parent, 'id') !== 'content-width' ||
      !wrapper || !element(wrapper) || wrapper.tagName !== 'div' || !classHas(wrapper, 'page_content_internal')) return currentOnlyHeld('prior-geometry-held');
  const native = nativeDescendants(section.entries);
  if (native.some(n => sectionBoundary(n))) return currentOnlyHeld('prior-geometry-held');
  const descriptions = native.filter(n => classHas(n, 'releasepointdescription'));
  const directive = descriptions[0];
  if (descriptions.length !== 1 || !directive || directive.tagName !== 'p' || directive.parentNode !== parent ||
      !index.visible.has(directive) || inlineText(directive, 0, true) !== PRIOR_DIRECTIVE) return currentOnlyHeld('prior-directive-held');
  const directiveLinks = nativeDescendants(directive.childNodes).filter(n => n.tagName === 'a');
  const download = directiveLinks[0];
  if (directiveLinks.length !== 1 || !download || !index.visible.has(download) ||
      inlineText(download) !== 'Download' || !exactIndexHref(download, PRIOR_INDEX_URL, CURRENT_INDEX_URL)) return currentOnlyHeld('prior-directive-held');
  const lists = native.filter(n => classHas(n, 'releasepoints'));
  const list = lists[0];
  if (lists.length !== 1 || !list || list.tagName !== 'ul' || list.parentNode !== parent || !index.visible.has(list) ||
      section.entries.indexOf(list) <= section.entries.indexOf(directive)) return currentOnlyHeld('prior-geometry-held');
  const rows = list.childNodes.filter(element);
  if (rows.length === 0 || rows.length > 256 || list.childNodes.some(n => 'value' in n && !!n.value.trim())) return currentOnlyHeld('prior-entry-held');
  const accepted = new Set<Element>();
  const advertisedPrior: PublisherCurrentOnlyEvidence['advertisedPrior'] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (row.tagName !== 'li' || !classHas(row, 'releasepoint') || !index.visible.has(row)) return currentOnlyHeld('prior-entry-held');
    const kids = row.childNodes.filter(element);
    const link = kids[0];
    if (kids.length !== 1 || !link || link.tagName !== 'a' || !classHas(link, 'releasepoint') ||
        !index.visible.has(link) || row.childNodes.some(n => 'value' in n && !!n.value.trim())) return currentOnlyHeld('prior-entry-held');
    const entry = priorEntry(link);
    if (!entry || seen.has(entry.edition)) return currentOnlyHeld('prior-entry-held');
    if (entry.edition === requestedEdition) return currentOnlyHeld('prior-current-advertised');
    const last = advertisedPrior[advertisedPrior.length - 1];
    // This observed profile is strictly newest-first by day. Equal-day
    // editions require a separately reviewed ordering profile, not inference.
    const priorKey = releaseKey(entry.edition);
    const previousKey = releaseKey(last?.edition ?? requestedEdition);
    if (!priorKey || !previousKey || entry.dateET >= current.selection.dateET || (last && entry.dateET >= last.dateET) ||
        Number(priorKey.congress) > Number(previousKey.congress) || (priorKey.congress === previousKey.congress &&
          Number(priorKey.base.split('-')[1]) >= Number(previousKey.base.split('-')[1]))) return currentOnlyHeld('prior-order-held');
    seen.add(entry.edition);
    accepted.add(row);accepted.add(link);
    advertisedPrior.push(entry);
  }
  // A hidden, misplaced or unclassified competing native release link is
  // ambiguous for this applicability profile; never use it as absence proof.
  if (index.all.some(n => !accepted.has(n) && (classHas(n, 'releasepoint') ||
      n.tagName === 'a' && (possiblyPriorHref(attr(n, 'href')) ||
        /^Public Law [1-9]/.test(inlineText(n) ?? ''))))) return currentOnlyHeld('prior-entry-held');
  return { phase: 'selected', evidence: {
    schema: 'usct.olrc-publisher-current-only/v1', state: 'publisher-current-only', edition: requestedEdition,
    dateET: current.selection.dateET, currentSourceUrl, currentListingSha256: current.selection.listingSha256,
    priorSourceUrl, priorListingSha256: createHash('sha256').update(priorRaw).digest('hex'), advertisedPrior,
    corpusAuthority: false, releaseAuthority: false,
  } };
}
