import { createHash } from 'node:crypto';
import { type IUsCodeFetcher, type ReleasePoint, type Result, ok, err } from '@civic-source/types';
import {
  type Logger,
  createLogger,
  fetchWithRetry as sharedFetchWithRetry,
  normalizeUscTitle,
} from '@civic-source/shared';
import {
  OLRC_DOWNLOAD_PAGE,
  OLRC_LEGACY_DOWNLOAD_PAGE,
  OLRC_PRIOR_RELEASE_POINTS_PAGE,
  OLRC_LEGACY_PRIOR_RELEASE_POINTS_PAGE,
  MAX_DOWNLOAD_BYTES,
  titleXmlUrl,
} from './constants.js';
import { HashStore } from './hash-store.js';
import { FetcherMetrics } from './metrics.js';

const MONTH_INDEX: Record<string, number> = {
  january: 0,
  february: 1,
  march: 2,
  april: 3,
  may: 4,
  june: 5,
  july: 6,
  august: 7,
  september: 8,
  october: 9,
  november: 10,
  december: 11,
};

/** Compute SHA-256 hex digest of a buffer */
export function sha256(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

/**
 * Inspect a response's Content-Length header and reject up-front if it
 * advertises a body larger than MAX_DOWNLOAD_BYTES. This is the primary guard
 * against runner OOM: it avoids ever reading an oversized body into memory.
 */
export function exceedsContentLengthLimit(response: Response): boolean {
  const header = response.headers.get('content-length');
  if (header === null) return false;
  const declared = Number(header);
  if (!Number.isFinite(declared)) return false;
  return declared > MAX_DOWNLOAD_BYTES;
}

/**
 * Read a response body into a Buffer, enforcing a hard byte cap.
 *
 * Streams the body and cancels immediately if the running total exceeds
 * `maxBytes`, preventing chunked or untruthful-Content-Length OOMs.
 */
export async function readBytesCapped(
  response: Response,
  maxBytes: number = MAX_DOWNLOAD_BYTES
): Promise<Buffer | null> {
  const body = response.body;
  if (body === null) {
    const buffer = Buffer.from(await response.arrayBuffer());
    return buffer.length > maxBytes ? null : buffer;
  }

  const reader = body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value === undefined) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks);
}

/**
 * Read an HTML response body as a UTF-8 string, enforcing a hard byte cap.
 * Concatenates first before UTF-8 decoding so split multi-byte characters stay intact.
 */
export async function readBodyCapped(
  response: Response,
  maxBytes: number = MAX_DOWNLOAD_BYTES
): Promise<string | null> {
  const bytes = await readBytesCapped(response, maxBytes);
  return bytes === null ? null : bytes.toString('utf-8');
}

/** Fetch with exponential backoff retry via `@civic-source/shared`. */
export async function fetchWithRetry(
  url: string,
  logger: Logger
): Promise<Result<Response>> {
  return sharedFetchWithRetry(url, { logger });
}

/** Format validated calendar components into `YYYY-MM-DDT00:00:00.000Z`. */
function toIsoMidnightUtc(year: number, monthIndex: number, day: number): string | undefined {
  const dt = new Date(Date.UTC(year, monthIndex, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== monthIndex ||
    dt.getUTCDate() !== day
  ) {
    return undefined;
  }
  const yyyy = String(year).padStart(4, '0');
  const mm = String(monthIndex + 1).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T00:00:00.000Z`;
}

/**
 * Parse an OLRC release date in either legacy numeric form (`MM/DD/YYYY`)
 * or Nov-2026 prose form (`Month D, YYYY`) into UTC ISO 8601 midnight.
 */
export function parseOlrcDateToIso(raw: string): string | undefined {
  const trimmed = raw.trim();
  const numericMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed);
  if (numericMatch?.[1] && numericMatch[2] && numericMatch[3]) {
    const month = Number(numericMatch[1]);
    const day = Number(numericMatch[2]);
    const year = Number(numericMatch[3]);
    return toIsoMidnightUtc(year, month - 1, day);
  }

  const proseMatch = /^([A-Za-z]{3,12})\s+(\d{1,2}),\s*(\d{4})$/.exec(trimmed);
  if (proseMatch?.[1] && proseMatch[2] && proseMatch[3]) {
    const monthIndex = MONTH_INDEX[proseMatch[1].toLowerCase()];
    if (monthIndex === undefined) return undefined;
    const day = Number(proseMatch[2]);
    const year = Number(proseMatch[3]);
    return toIsoMidnightUtc(year, monthIndex, day);
  }

  return undefined;
}

export interface ParsedPriorReleasePoint {
  publicLaw: string;
  congress: string;
  law: string;
  dateET: string;
  path: string;
}

/** Compare prior release points chronologically (oldest first, exclusions before full). */
function compareParsedPriorReleasePoints(
  a: ParsedPriorReleasePoint,
  b: ParsedPriorReleasePoint
): number {
  const byDate = a.dateET.localeCompare(b.dateET);
  if (byDate !== 0) return byDate;
  if (a.law.includes('not') && !b.law.includes('not')) return -1;
  if (!a.law.includes('not') && b.law.includes('not')) return 1;
  return a.law.localeCompare(b.law);
}

/**
 * Parse prior release points HTML across both current Nov-2026 static format
 * (`download/{congress}-{law}.html` + `Month D, YYYY`) and legacy `.htm` format
 * (`/download/releasepoints/us/pl/{congress}/{law}/usc-rp@...htm` + `MM/DD/YYYY`).
 * Uses bounded quantifiers to avoid polynomial ReDoS backtracking.
 */
export function parsePriorReleasePoints(html: string): ParsedPriorReleasePoint[] {
  const results: ParsedPriorReleasePoint[] = [];
  const seenKeys = new Set<string>();

  // 1. Legacy format:
  // <a class="releasepoint" href="/download/releasepoints/us/pl/119/73not60/usc-rp@119-73not60.htm">
  //   Public Law 119-73 (01/23/2026)</a>
  const legacyPattern =
    /href="(\/download\/releasepoints\/us\/pl\/(\d{2,3})\/([^"/]{1,40})\/usc-rp@[^"/]{1,60}\.htm)"[^>]{0,200}>\s*Public\s+Law\s+(\d{2,3}-\d+)\s*\(([^()]{4,40})\)/g;
  let match: RegExpExecArray | null;
  while ((match = legacyPattern.exec(html)) !== null) {
    const path = match[1];
    const congress = match[2];
    const law = match[3]?.toLowerCase();
    const publicLawNum = match[4];
    const isoDate = match[5] ? parseOlrcDateToIso(match[5]) : undefined;
    if (!path || !congress || !law || !publicLawNum || !isoDate) continue;

    const key = `${congress}-${law}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    results.push({
      publicLaw: `PL ${publicLawNum}`,
      congress,
      law,
      dateET: isoDate,
      path,
    });
  }

  // 2. New Nov-2026 format:
  // <a class="releasepoint" href="download/119-138.html">Public Law 119-138 (November 3, 2026), affecting titles 21, 22.</a>
  // <a class="releasepoint" href="download/119-102not101.html">Public Law 119-102not101 (July 12, 2026), except 119-101...</a>
  const modernPattern =
    /href="(?:\/?download\/)?(\d{2,3})-([0-9a-zA-Z]{1,40})\.html"[^>]{0,200}>\s*Public\s+Law\s+(\d{2,3})-([0-9a-zA-Z]{1,40})\s*\(([^()]{4,40})\)/gi;
  while ((match = modernPattern.exec(html)) !== null) {
    const congress = match[1];
    const law = match[2]?.toLowerCase();
    const textCongress = match[3];
    const textLaw = match[4]?.toLowerCase();
    const isoDate = match[5] ? parseOlrcDateToIso(match[5]) : undefined;
    if (!congress || !law || !textCongress || !textLaw || !isoDate) continue;
    if (!/^\d+(?:not\d+(?:and\d+)*)?$/.test(law)) continue;

    const key = `${congress}-${law}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    results.push({
      publicLaw: `PL ${textCongress}-${textLaw}`,
      congress,
      law,
      dateET: isoDate,
      path: `/download/releasepoints/us/pl/${congress}/${law}/`,
    });
  }

  results.sort(compareParsedPriorReleasePoints);
  return results;
}

// The exclusion lane is deliberately fail-closed. This is not a generic HTML
// parser or authority derived from a match inside arbitrary publisher text.
const EXCLUDED_CURRENT_HINT =
  /releasepoints\/us\/pl\/[0-9]{2,3}\/[0-9]{1,5}not|Public\s+Law\s+[0-9]{2,3}-[0-9]{1,5}not[0-9]|All files are current through Public Law [0-9]{2,3}-[0-9]{1,5}[^<]{0,150}\bexcept\b/i;
const VOID = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '));
const INERT = new Set(['script','style','title','textarea','template','noscript','xmp','iframe','noembed','noframes','plaintext']);
type ScopedTag = { name: string; attrs: Record<string,string>; start: number; openEnd: number; end: number; closed: boolean; parent: ScopedTag|null };

function exclusionTags(html: string): {tags: ScopedTag[]; runs: {start:number;end:number;parent:ScopedTag|null}[]; fault: number|null} {
  const stack: ScopedTag[] = [], tags: ScopedTag[] = [];
  const runs: {start:number;end:number;parent:ScopedTag|null}[] = [];
  let cursor = 0;
  const bad = () => ({tags, runs, fault: cursor});
  if (html.length > 2 * 1024 * 1024) return bad();
  // Quoted attributes cannot open another element; skip comments as complete
  // tokens, never expose their h3/a strings. Inert subtrees are unsupported
  // in this small modern profile except explicitly skipped raw-text nodes.
  const token = /<(\/?)([a-z][a-z0-9:-]*)/iy;
  const attr = /[\t\r\n ]+([a-z_:][a-z0-9_.:-]*)(?:[\t\r\n ]*=[\t\r\n ]*(?:"([^"]*)"|'([^']*)'|([^\t\r\n <>"'\x60=]+)))?/iy;
  while (cursor < html.length) {
    const start = html.indexOf('<', cursor);
    if (start!==cursor) runs.push({start:cursor,end:start<0?html.length:start,parent:stack.at(-1)??null});
    if (start < 0) break;
    cursor = start;
    if (html.startsWith('<!--', start)) {
      const end = html.indexOf('-->', start + 4);
      if (end < 0) return bad();
      cursor = end + 3;
      continue;
    }
    if (html.slice(start,start+15).toLowerCase() === '<!doctype html>') {
      cursor = start + 15;
      continue;
    }
    token.lastIndex = start;
    const m = token.exec(html);
    if (!m?.[2]) return bad();
    const name = m[2].toLowerCase();
    const attrs: Record<string,string> = Object.create(null);
    cursor = token.lastIndex;
    attr.lastIndex = cursor;
    let field: RegExpExecArray | null;
    while (!m[1] && (field = attr.exec(html))) {
      const key = field[1]?.toLowerCase();
      if (!key || Object.hasOwn(attrs,key) || attr.lastIndex - start > 8192) return bad();
      attrs[key] = field[2] ?? field[3] ?? field[4] ?? '';
      cursor = attr.lastIndex;
    }
    while (/^[\t\r\n ]$/.test(html[cursor] ?? '')) cursor++;
    const selfClosed = html.startsWith('/>',cursor);
    if (!selfClosed && html[cursor] !== '>') return bad();
    cursor += selfClosed ? 2 : 1;
    if (m[1]) {
      const top = stack.pop();
      if (!top || top.name !== name || selfClosed) return bad();
      top.end = start;
      top.closed = true;
      continue;
    }
    const foreign = name==='svg'||name==='math'||stack.some(t=>t.name==='svg'||t.name==='math');
    if (selfClosed && !VOID.has(name) && !foreign) return bad();
    if (INERT.has(name)) {
      // Containers such as details/template/svg are parsed structurally and
      // excluded as evidence by the closed ancestry check below.
      if (!['script','style','title','textarea','xmp','iframe','noembed','noframes'].includes(name)) {
        if (name === 'plaintext') return bad();
      } else {
        const close = new RegExp('</' + name + '[\\t\\r\\n ]*>','ig');
        close.lastIndex = cursor;
        if (!close.exec(html)) return bad();
        cursor = close.lastIndex;
        continue;
      }
    }
    const parent = stack[stack.length - 1] ?? null;
    const tag = { name, attrs, start, openEnd: cursor, end: cursor, closed: selfClosed || VOID.has(name), parent };
    if (tags.length >= 30_000 || stack.length >= 64) return bad();
    tags.push(tag);
    if (!tag.closed) stack.push(tag);
  }
  if (stack.length) return bad();
  return {tags, runs, fault:null};
}

type ExclusionCurrent =
  | {kind:'ordinary'; current?: CurrentReleaseInfo; points?: ReleasePoint[]}
  | {kind:'excluded'; current: CurrentReleaseInfo; points: ReleasePoint[]}
  | {kind:'unbound'};

const CURRENT_ANCESTORS = new Set(
  'html body main section article div table tbody thead tfoot tr td th ul ol li'.split(' '),
);
const ZIP_HREF = /^(?:https:\/\/uscode\.house\.gov\/download\/|\/?download\/|\/?)releasepoints\/us\/pl\/([0-9]{2,3})\/([0-9]{1,5}(?:not[0-9]{1,5}(?:and[0-9]{1,5})*)?)\/xml_usc(All|[0-9]{1,3}[aA]?)(?:@|%40)([0-9]{2,3})-([0-9]{1,5}(?:not[0-9]{1,5}(?:and[0-9]{1,5})*)?)\.zip$/;
const FIRST_PARTY_ZIP_PREFIX = /^(?:https:\/\/uscode\.house\.gov\/download\/|\/?download\/|\/?)releasepoints\/us\/pl\//;

function permittedCurrentTag(tag: ScopedTag): boolean {
  for (let t: ScopedTag|null = tag; t; t=t.parent) {
    if ((t!==tag && !CURRENT_ANCESTORS.has(t.name)) ||
        Object.hasOwn(t.attrs,'hidden') || Object.hasOwn(t.attrs,'inert') ||
        Object.hasOwn(t.attrs,'style') || t.attrs['aria-hidden']?.toLowerCase()==='true') return false;
  }
  return true;
}

const INLINE_TEXT = new Set('span strong b em i small u mark abbr'.split(' '));

// Recognition only: decode once, never interpret decoded characters as tags,
// and never use this lossy text as a release/date/identity authority.
function recognitionText(raw: string): string {
  return raw.replace(/&(?:nbsp|amp|#(?:x[0-9a-f]{1,6}|[0-9]{1,7}));/gi, entity => {
    if (entity.toLowerCase()==='&nbsp;') return ' ';
    if (entity.toLowerCase()==='&amp;') return '&';
    const hex = entity[2]?.toLowerCase()==='x';
    const n = Number.parseInt(entity.slice(hex?3:2,-1),hex?16:10);
    return n<=0x10ffff ? String.fromCodePoint(n) : entity;
  });
}

function visibleNonInlineParent(tag: ScopedTag|null): ScopedTag|null {
  for (let t=tag; t; t=t.parent) {
    if (Object.hasOwn(t.attrs,'hidden') || Object.hasOwn(t.attrs,'inert') ||
        Object.hasOwn(t.attrs,'style') || t.attrs['aria-hidden']?.toLowerCase()==='true') return null;
    if (!INLINE_TEXT.has(t.name)) return permittedCurrentTag(t) ? t : null;
  }
  return null;
}

function currentExclusionScope(html: string): ExclusionCurrent {
  // Discover the structural current marker before considering legacy parsing.
  // Raw hints only suppress fallback; they cannot select a release.
  const {tags,runs,fault} = exclusionTags(html);
  // A partial/over-budget scan cannot establish either publisher profile.
  if (fault!==null) return {kind:'unbound'};
  const chunks = new Map<ScopedTag,string[]>();
  for (const run of runs) {
    const owner = visibleNonInlineParent(run.parent);
    if (!owner) continue;
    const parts = chunks.get(owner) ?? [];
    parts.push(html.slice(run.start,run.end));
    chunks.set(owner,parts);
  }
  const visible = (t: ScopedTag) => recognitionText(chunks.get(t)?.join('') ?? '').replace(/\s+/g,' ').trim();
  const plain = (t: ScopedTag) => t.closed ? html.slice(t.openEnd,t.end).trim() : '';
  const candidates = tags.filter(t => /^h[1-6]$/.test(t.name) && /^Current Release Point$/i.test(visible(t)));
  if (candidates.some(t => t.name!=='h2' || plain(t)!=='Current Release Point')) return {kind:'unbound'};
  const h2 = candidates[0];
  const exclusionLike = (value: string) => /\bexcept\b|[0-9]not[0-9]/i.test(value);
  if (!h2) {
    const visibleTags = tags.filter(permittedCurrentTag);
    const roles = visibleTags.filter(t => t.attrs.class?.split(/\s+/).some(c =>
      c==='releasepointinformation' || c==='releasepointdescription'));
    const modernPublisher = visibleTags.some(t => t.attrs.class?.split(/\s+/).some(c =>
      c==='uscitemlist' || c==='uscxmlresources' || c==='itemcurrency'));
    const roleTags = new Set(roles);
    const visibleExclusion = visibleTags.some(t => {
      const value = visible(t);
      return exclusionLike(value) && (roleTags.has(t)
        || /(?:Public\s+Law|\bPL)\s+[0-9]+-[0-9]+(?:not[0-9]+)?/i.test(value));
    });
    // Preserve the known bare legacy header (and optional plain sibling
    // description), but never let modern or ambiguous publisher markup fall
    // through to an unscoped date/ZIP regex.
    const legacy = roles[0];
    const desc = roles[1];
    const knownLegacyRoles = roles.length===0 || (roles.length<=2 && legacy?.name==='h3'
      && legacy.attrs.class==='releasepointinformation'
      && /^Public Law [1-9][0-9]{1,2}-[1-9][0-9]{0,4}(?: \([^<>()&]{4,40}\))?$/.test(plain(legacy))
      && (!desc || (desc.parent===legacy.parent && desc.name==='p' && desc.attrs.class==='releasepointdescription'
        && /^All files are current through Public Law [1-9][0-9]{1,2}-[1-9][0-9]{0,4} \([^<>()&]{4,40}\)\.$/.test(plain(desc)))));
    if (modernPublisher || visibleExclusion || !knownLegacyRoles) return {kind:'unbound'};
    // Raw hints alone (e.g. comments and inert text) cannot select a release.
    return EXCLUDED_CURRENT_HINT.test(html) ? {kind:'ordinary',points:[]} : {kind:'ordinary'};
  }
  if (candidates.length!==1) return {kind:'unbound'};
  const next = tags.find(t => t.start>h2.end && t.parent===h2.parent && t.name==='h2' && permittedCurrentTag(t));
  const end = next?.start ?? (h2.parent?.closed ? h2.parent.end : html.length);
  const active = tags.filter(t => t.start>h2.end && t.start<end && permittedCurrentTag(t));
  const hs = active.filter(t => t.parent===h2.parent && t.name==='h3' && t.attrs.class==='releasepointinformation');
  const descriptions = active.filter(t => t.parent===h2.parent && t.name==='p' && t.attrs.class==='releasepointdescription');
  const information = descriptions.filter(t => /^Information about the currency of United States Code titles is available on the <a href=(["'])\/?currency\.html\1>Currency<\/a> page\. Files for prior release points are available on the <a href=(["'])\/?priorreleasepoints\.html\2>Prior Release Points<\/a> page\.$/.test(plain(t)));
  const ds = descriptions.filter(t => !information.includes(t));
  // Repeated display badges in the official title rows cannot supply release identity.
  const rowCurrency = active.filter(t => t.name==='div' && t.attrs.class==='itemcurrency'
    && t.parent?.name==='div' && t.parent.attrs.class==='uscitem'
    && t.parent.parent?.name==='div' && t.parent.parent.attrs.class==='uscitemlist'
    && t.parent.parent.parent===h2.parent);
  const firstArchive = active.find(t => t.name==='a' && FIRST_PARTY_ZIP_PREFIX.test(t.attrs.href ?? ''));
  const directProse = h2.parent && recognitionText(runs.filter(r => r.start>h2.end &&
    r.end<=(firstArchive?.start ?? end) && visibleNonInlineParent(r.parent)===h2.parent)
    .map(r => html.slice(r.start,r.end)).join(''));
  if (directProse && exclusionLike(directProse)) return {kind:'unbound'};
  if (active.some(t => !hs.includes(t) && !descriptions.includes(t) && !rowCurrency.includes(t) &&
      (t.attrs.class?.split(/\s+/).includes('releasepointdescription') ||
       /All files are current through Public Law/i.test(visible(t)) ||
       (t.name!=='a' && exclusionLike(visible(t)))))) return {kind:'unbound'};
  const hinted = [...hs,...ds].some(t => exclusionLike(visible(t))) ||
    active.some(t => t.name==='a' && FIRST_PARTY_ZIP_PREFIX.test(t.attrs.href ?? '') &&
      /[0-9]not[0-9]/i.test(t.attrs.href ?? ''));
  const header = hs[0], desc = ds[0];
  if (hs.length!==1 || ds.length>1 || information.length>1 || !header || (desc && header.start>=desc.start)
      || information.some(t => !desc || t.start<=desc.end || t.start>=(firstArchive?.start ?? end)))
    return {kind:'unbound'};
  const modernHeading = /^Public Law ([1-9][0-9]{1,2})-([1-9][0-9]{0,4}), except for Public Law ([1-9][0-9]{1,2})-([1-9][0-9]{0,4})$/.exec(plain(header));
  const heading = modernHeading
    ? [modernHeading[0], modernHeading[1], modernHeading[2], modernHeading[4]]
    : /^Public Law ([1-9][0-9]{1,2})-([1-9][0-9]{0,4})(?:not([1-9][0-9]{0,4}))?(?: \(([^<>()&]{4,40})\))?$/.exec(plain(header));
  if (!heading || (modernHeading && modernHeading[1]!==modernHeading[3])) return {kind:'unbound'};
  const rawDescription = desc ? plain(desc) : '';
  const publisherDescription = /^Each update of the United States Code is a release point\. This page provides downloadable files for the current release point\. (All files are current through Public Law [^<>&]+?\.) Titles in <b>bold<\/b> have been changed since the last release point\.$/.exec(rawDescription);
  const descriptionText = publisherDescription?.[1] ?? rawDescription;
  if (!hinted) {
    if (rowCurrency.some(t => exclusionLike(visible(t)))) return {kind:'unbound'};
    // If present, an ordinary description must be complete, plain and agree
    // with the heading. Wrapped/encoded exception text cannot downgrade.
    const ordinary = desc && /^All files are current through Public Law ([1-9][0-9]{1,2})-([1-9][0-9]{0,4}) \(([^<>()&]{4,40})\)\.$/.exec(descriptionText);
    if (desc && (!ordinary || ordinary[1]!==heading[1] || ordinary[2]!==heading[2]))
      return {kind:'unbound'};
    const headingDate = heading[4] && parseOlrcDateToIso(heading[4]);
    const ordinaryDate = ordinary?.[3] && parseOlrcDateToIso(ordinary[3]);
    if ((heading[4] && !headingDate) || (ordinary && !ordinaryDate) ||
        (headingDate && ordinaryDate && headingDate!==ordinaryDate)) return {kind:'unbound'};
    const dateET = headingDate || ordinaryDate;
    if (!dateET || !heading[1] || !heading[2]) return {kind:'unbound'};
    const current = {congress:heading[1],law:heading[2],publicLaw:'PL '+heading[1]+'-'+heading[2],dateET};
    return {kind:'ordinary',current,points:scopedReleasePoints(active,current,false)??[]};
  }
  if (!h2.parent?.closed || !desc) return {kind:'unbound'};
  // Representative, deliberately closed one-exclusion phrasing.
  const description = /^All files are current through Public Law ([1-9][0-9]{1,2})-([1-9][0-9]{0,4}) \(([^<>()]{4,40})\), except for (?:Public Law|PL) ([1-9][0-9]{1,2})-([1-9][0-9]{0,4})\.$/.exec(descriptionText);
  if (!description) return {kind:'unbound'};
  const [,congress,baseLaw,printedDate,excludedCongress,excluded] = description;
  if (!congress || !baseLaw || !printedDate || !excluded) return {kind:'unbound'};
  const dateET = parseOlrcDateToIso(printedDate);
  if (!dateET || congress!==excludedCongress || heading[1]!==congress || heading[2]!==baseLaw ||
      (heading[3]!==undefined && heading[3]!==excluded) ||
      (heading[4]!==undefined && parseOlrcDateToIso(heading[4])!==dateET) || Number(excluded)>=Number(baseLaw)) return {kind:'unbound'};
  const display = congress + '-' + baseLaw + ', except ' + congress + '-' + excluded;
  if (rowCurrency.some(t => exclusionLike(visible(t)) && (t.start<=desc.end || plain(t)!==display)))
    return {kind:'unbound'};
  const law = baseLaw + 'not' + excluded;
  const current = {congress,law,dateET,publicLaw:'PL '+congress+'-'+law};
  const points = scopedReleasePoints(active,current,true,desc.end);
  return points ? {kind:'excluded',current,points} : {kind:'unbound'};
}

function scopedReleasePoints(
  active: ScopedTag[], current: CurrentReleaseInfo, exactExclusion: boolean, after=0,
): ReleasePoint[] | undefined {
  const {congress,law,dateET,publicLaw} = current;
  const points = new Map<string,ReleasePoint>();
  let archive: string | undefined;
  for (const x of active) {
    const href = x.attrs.href;
    if (x.name!=='a' || !href || !href.includes('/xml_usc')) continue;
    const z = ZIP_HREF.exec(href);
    const rawTitle = z?.[3];
    if (x.start<after || !z || !rawTitle || z[1]!==congress || z[2]!==law ||
        z[4]!==congress || z[5]!==law) {
      if (exactExclusion) return;
      continue;
    }
    // Use only the validated segments. Both allowed publisher spellings of @
    // produce the same first-party URL without decoding a filename.
    const uslmUrl = 'https://uscode.house.gov/download/releasepoints/us/pl/'+congress+'/'+law+
      '/xml_usc'+rawTitle+'@'+congress+'-'+law+'.zip';
    if (rawTitle==='All') {
      if (archive && archive!==uslmUrl) return;
      archive=uslmUrl;
      continue;
    }
    const key = normalizeUscTitle(rawTitle);
    if (!key) return;
    const old = points.get(key);
    if (old && old.uslmUrl!==uslmUrl) return;
    points.set(key,{title:rawTitle,publicLaw,...(exactExclusion?{releaseSegment:congress+'/'+law}:{}),
      dateET,uslmUrl,sha256Hash:'0'.repeat(64)});
  }
  if (exactExclusion && (!archive || !points.size)) return;
  if (!exactExclusion) return [...points.values()];
  return [...points.entries()].sort(([a],[b]) =>
    Number.parseInt(a,10) - Number.parseInt(b,10) || (a<b ? -1 : a>b ? 1 : 0)).map(([,value])=>value);
}

export interface CurrentReleaseInfo {
  publicLaw: string;
  congress: string;
  law: string;
  dateET: string;
}

/**
 * Parse the current release point from the main OLRC download page header
 * across legacy numeric dates (`MM/DD/YYYY`) and Nov-2026 prose dates (`Month D, YYYY`).
 */
export function parseCurrentRelease(html: string): CurrentReleaseInfo | undefined {
  const scope = currentExclusionScope(html);
  if (scope.kind==='unbound') return;
  if (scope.current || scope.points) return scope.current;
  const ordinary = parseLegacyCurrentRelease(html);
  return ordinary?.law.includes('not') ? undefined : ordinary;
}

function parseLegacyCurrentRelease(html: string): CurrentReleaseInfo | undefined {
  const datedPattern =
    /Public\s+Law\s+(\d{2,3})-(\d+(?:not\d+(?:and\d+)*)?)\s*\(([^()]{4,40})\)/gi;
  let match: RegExpExecArray | null;
  while ((match = datedPattern.exec(html)) !== null) {
    const congress = match[1];
    const law = match[2]?.toLowerCase();
    const isoDate = match[3] ? parseOlrcDateToIso(match[3]) : undefined;
    if (congress && law && isoDate) {
      return {
        publicLaw: `PL ${congress}-${law}`,
        congress,
        law,
        dateET: isoDate,
      };
    }
  }

  const headerOnlyPattern =
    /<h3[^>]{0,120}class="releasepointinformation"[^>]{0,120}>\s*Public\s+Law\s+(\d{2,3})-(\d+(?:not\d+(?:and\d+)*)?)\s*<\/h3>/i;
  const headerMatch = headerOnlyPattern.exec(html);
  if (headerMatch?.[1] && headerMatch[2]) {
    const congress = headerMatch[1];
    const law = headerMatch[2].toLowerCase();
    return {
      publicLaw: `PL ${congress}-${law}`,
      congress,
      law,
      dateET: '',
    };
  }

  return undefined;
}

/**
 * Parse release point title-level ZIP links from the OLRC download page HTML.
 * Reconstructs every `uslmUrl` canonically on `uscode.house.gov` via `titleXmlUrl`.
 */
export function parseReleasePoints(html: string): ReleasePoint[] {
  const scope = currentExclusionScope(html);
  if (scope.kind==='unbound') return [];
  if (scope.points) return scope.points;
  const results: ReleasePoint[] = [];
  const currentRelease = parseCurrentRelease(html);

  const linkPattern =
    /href="(?:\/?download\/)?releasepoints\/us\/pl\/(\d+)\/([^/"]+)\/xml_usc[^"/]+\.zip"/g;
  let match: RegExpExecArray | null;

  const titlePattern = /xml_usc(\d+[a-zA-Z]?)@/;
  const seen = new Set<string>();

  while ((match = linkPattern.exec(html)) !== null) {
    const congress = match[1];
    const law = match[2];
    if (!congress || !law || /not/i.test(law)) continue;

    const titleMatch = titlePattern.exec(match[0]);
    if (!titleMatch) continue;

    const title = titleMatch[1];
    if (!title || seen.has(title)) continue;
    seen.add(title);

    let fullUrl: string;
    try {
      fullUrl = titleXmlUrl(congress, law, title);
    } catch {
      continue;
    }

    results.push({
      title,
      publicLaw: currentRelease?.publicLaw ?? '',
      dateET: currentRelease && currentRelease.dateET ? currentRelease.dateET : new Date().toISOString(),
      uslmUrl: fullUrl,
      sha256Hash: '0'.repeat(64),
    });
  }
  return results;
}

/** True only when `fetchWithRetry` surfaced an upstream HTTP 404 error. */
function isHttp404Error(error: Error): boolean {
  return /^HTTP 404(?:\b|:)/.test(error.message);
}

/**
 * OLRC US Code fetcher implementation.
 * Downloads XML release points with hash-based caching, dual-format HTML parsing,
 * and 404-only fallback from modern `.html` endpoints to legacy `.shtml`/`.htm` endpoints.
 */
export class OlrcFetcher implements IUsCodeFetcher {
  private readonly logger: Logger;
  private readonly hashStore: HashStore;
  readonly metrics: FetcherMetrics;

  constructor(options?: { logger?: Logger; hashStore?: HashStore; metrics?: FetcherMetrics }) {
    this.logger = options?.logger ?? createLogger('OlrcFetcher');
    this.hashStore = options?.hashStore ?? new HashStore();
    this.metrics = options?.metrics ?? new FetcherMetrics();
  }

  /**
   * Fetch an OLRC HTML index page, falling back to `legacyUrl` strictly when
   * `primaryUrl` returns HTTP 404 (so 5xx/timeout/SSRF outages still fail loudly).
   */
  private async fetchPageWith404Fallback(
    primaryUrl: string,
    legacyUrl: string,
    label: string
  ): Promise<Result<string>> {
    let responseRes = await fetchWithRetry(primaryUrl, this.logger);
    if (!responseRes.ok) {
      if (!isHttp404Error(responseRes.error)) {
        return responseRes;
      }
      this.logger.warn(`Primary OLRC ${label} returned HTTP 404; falling back to legacy URL`, {
        primaryUrl,
        legacyUrl,
      });
      responseRes = await fetchWithRetry(legacyUrl, this.logger);
      if (!responseRes.ok) {
        return responseRes;
      }
    }

    if (exceedsContentLengthLimit(responseRes.value)) {
      return err(new Error('Download exceeds size limit'));
    }

    const html = await readBodyCapped(responseRes.value);
    if (html === null) {
      return err(new Error('Download exceeds size limit'));
    }
    return ok(html);
  }

  /** List available release points from the current download page, optionally filtered by title. */
  async listReleasePoints(title?: string): Promise<Result<ReleasePoint[]>> {
    this.logger.info('Fetching release points', { title });
    const timer = this.logger.startTimer('listReleasePoints');

    const htmlResult = await this.fetchPageWith404Fallback(
      OLRC_DOWNLOAD_PAGE,
      OLRC_LEGACY_DOWNLOAD_PAGE,
      'download page'
    );
    if (!htmlResult.ok) {
      timer();
      return htmlResult;
    }

    let points = parseReleasePoints(htmlResult.value);
    if (points.length === 0 && currentExclusionScope(htmlResult.value).kind==='unbound') {
      timer();
      return err(new Error('Unbound current exclusion release identity'));
    }
    this.metrics.recordDiscovered(points.length);

    if (title !== undefined) {
      const targetNorm = normalizeUscTitle(title) ?? title;
      points = points.filter((p) => {
        const entryNorm = normalizeUscTitle(p.title) ?? p.title;
        return p.title === title || entryNorm === targetNorm;
      });
    }

    timer();
    this.logger.info('Found release points', { count: points.length });
    return ok(points);
  }

  /**
   * List historical release points from the prior release points page plus
   * the current release point, returned oldest first.
   */
  async listHistoricalReleasePoints(): Promise<Result<ParsedPriorReleasePoint[]>> {
    this.logger.info('Fetching historical release points index');
    const timer = this.logger.startTimer('listHistoricalReleasePoints');

    const priorHtmlRes = await this.fetchPageWith404Fallback(
      OLRC_PRIOR_RELEASE_POINTS_PAGE,
      OLRC_LEGACY_PRIOR_RELEASE_POINTS_PAGE,
      'prior release points page'
    );
    if (!priorHtmlRes.ok) {
      timer();
      return priorHtmlRes;
    }

    const historicalPoints = parsePriorReleasePoints(priorHtmlRes.value);
    this.metrics.recordDiscovered(historicalPoints.length);

    const currentHtmlRes = await this.fetchPageWith404Fallback(
      OLRC_DOWNLOAD_PAGE,
      OLRC_LEGACY_DOWNLOAD_PAGE,
      'download page'
    );
    if (currentHtmlRes.ok) {
      const current = parseCurrentRelease(currentHtmlRes.value);
      if (!current && currentExclusionScope(currentHtmlRes.value).kind==='unbound') {
        timer();
        return err(new Error('Unbound current exclusion release identity'));
      }
      if (current) {
        const alreadyIncluded = historicalPoints.some(
          (p) => p.congress === current.congress && p.law === current.law
        );
        if (!alreadyIncluded) {
          historicalPoints.push({
            publicLaw: current.publicLaw,
            congress: current.congress,
            law: current.law,
            dateET: current.dateET,
            path: `/download/releasepoints/us/pl/${current.congress}/${current.law}/`,
          });
          historicalPoints.sort(compareParsedPriorReleasePoints);
        }
      }
    }

    timer();
    this.logger.info('Found historical release points', { count: historicalPoints.length });
    return ok(historicalPoints);
  }

  /** Download and extract XML for a release point with hash-based caching. */
  async fetchXml(releasePoint: ReleasePoint): Promise<Result<string>> {
    this.logger.info('Fetching XML', { title: releasePoint.title, url: releasePoint.uslmUrl });
    const timer = this.logger.startTimer('fetchXml');
    const startMs = performance.now();

    const result = await fetchWithRetry(releasePoint.uslmUrl, this.logger);
    if (!result.ok) {
      const durationMs = performance.now() - startMs;
      this.metrics.recordDuration(durationMs);
      this.metrics.recordError('network');
      timer();
      return result;
    }

    if (exceedsContentLengthLimit(result.value)) {
      const durationMs = performance.now() - startMs;
      this.metrics.recordDuration(durationMs);
      this.metrics.recordError('network');
      timer();
      return err(new Error('Download exceeds size limit'));
    }

    const buffer = await readBytesCapped(result.value);
    if (buffer === null) {
      const durationMs = performance.now() - startMs;
      this.metrics.recordDuration(durationMs);
      this.metrics.recordError('network');
      timer();
      return err(new Error('Download exceeds size limit'));
    }

    const hash = sha256(buffer);
    const hashKey = `xml:${releasePoint.title}:${releasePoint.uslmUrl}`;

    const changed = await this.hashStore.hasChanged(hashKey, hash);
    if (!changed) {
      this.logger.info('Content unchanged, skipping', { title: releasePoint.title, hash });
      const durationMs = performance.now() - startMs;
      this.metrics.recordDuration(durationMs);
      this.metrics.recordSkipped();
      timer();
      return ok('');
    }

    if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
      const durationMs = performance.now() - startMs;
      this.metrics.recordDuration(durationMs);
      this.metrics.recordError('non-zip');
      timer();
      return err(new Error('Downloaded content is not a valid ZIP file'));
    }

    await this.hashStore.setHash(hashKey, hash);
    const durationMs = performance.now() - startMs;
    this.metrics.recordDuration(durationMs);
    this.metrics.recordDownloaded();
    timer();

    return ok(buffer.toString('base64'));
  }
}
