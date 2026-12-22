/** Candidate-only USLM Notes. No default renderer or release admission dependency. */
import { createHash } from 'node:crypto';
import { XMLParser, XMLValidator } from 'fast-xml-parser';

const NS = 'http://xml.house.gov/schemas/uslm/1.0';
const ID = /^id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const DIGEST = /^[0-9a-f]{64}$/;
const LIMIT = 2 * 1024 * 1024;
const MAX_NODES = 65_536;
const MAX_DEPTH = 48;
const DECLARATION = '<?xml version="1.0" encoding="UTF-8"?>';
const INERT_OLRC_STYLESHEET = '<?xml-stylesheet type="text/css" href="usctitle.css"?>';

type Obj = Record<string, unknown>;
type Element = { children: unknown[]; attrs: Record<string, string> };
type LiteralNoteRun =
  | { kind: 'text'; text: string }
  | { kind: 'date'; iso: string; text: string }
  | { kind: 'locator'; locator: string; text: string };
export type CandidateNoteRun = LiteralNoteRun
  | { kind: 'quote'; origin: string; children: LiteralNoteRun[] };
export type CandidateNote = {
  id: string;
  topic: 'derivation' | 'editorialNotes' | 'amendments' | 'statutoryNotes' | 'effectiveDateOfAmendment' | 'effectiveDate';
  publisherRole: 'crossHeading' | null;
  heading: { level: 3 | 4; text: string; strong: boolean };
  paragraph: CandidateNoteRun[] | null;
};
export type CandidateNotes = {
  owner: string; identifier: string; edition: string; memberSha256: string;
  chapterIdentifier: string; chapterId: string; wrapper: string; notes: CandidateNote[];
};
/** Evidence comes from a separately reviewed publisher-source oracle, not this projector. */
export type CandidateNotesProof = {
  owner: string; identifier: string; edition: string; memberSha256: string;
  chapterIdentifier: string; chapterId: string; projectionSha256: string;
};

function documentEnvelope(xml: string): string {
  let body = xml.startsWith(DECLARATION) ? xml.slice(DECLARATION.length).trimStart() : xml.trimStart();
  // The pinned OLRC file's single known stylesheet declaration is inert metadata:
  // do not send any processing instruction to the parser or output.
  if (xml.startsWith(DECLARATION) && body.startsWith(INERT_OLRC_STYLESHEET)) {
    body = body.slice(INERT_OLRC_STYLESHEET.length).trimStart();
  }
  need(/^<uscDoc(?:\s|>)/.test(body) && /<\/uscDoc>\s*$/.test(body)
    && !body.includes('<?') && !/<!DOCTYPE|<!ENTITY/i.test(body), 'invalid sole USLM root envelope');
  return body;
}

function noSourceIdCollision(roots: unknown[], wanted: readonly string[], strictAliases: boolean | 'notes-wrapper' = false): void {
  const counts = new Map(wanted.map((value) => [value, 0]));
  const pending: { node: unknown; depth: number }[] = roots.map((node) => ({ node, depth: 1 }));
  let seen = 0;
  while (pending.length) {
    const { node, depth } = pending.pop()!;
    need(++seen <= MAX_NODES && depth <= MAX_DEPTH, 'publisher AST traversal bound');
    const item = obj(node);
    if (strictAliases) {
      for (const key of Object.keys(item)) {
        if (key.split(':').at(-1)?.toLowerCase() === 'notes')
          need(key === 'notes' && depth === (strictAliases === 'notes-wrapper' ? 1 : 2), 'folded or nested ACT-only Notes alias');
      }
    }
    if (item[':@'] !== undefined) {
      for (const [key, value] of Object.entries(obj(item[':@']))) {
        if (strictAliases && /^@_(?:[^:]+:)?id$/i.test(key)) {
          need(key === '@_id', 'folded or qualified ACT-only ID alias');
          if (typeof value === 'string') {
            const folded = value.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '').toLowerCase();
            need(!counts.has(folded) || value === folded, 'folded or padded ACT-only ID value');
          }
        }
        if (typeof value !== 'string' || !/^@_(?:[^:]+:)?id$/.test(key) || !counts.has(value)) continue;
        const old = counts.get(value)!;
        need(old === 0, 'duplicate projected publisher ID anywhere in document');
        counts.set(value, old + 1);
      }
    }
    for (const [key, children] of Object.entries(item)) {
      if (key === ':@' || !Array.isArray(children)) continue;
      need(pending.length + seen + children.length <= MAX_NODES, 'publisher AST traversal bound');
      for (const child of children) pending.push({ node: child, depth: depth + 1 });
    }
  }
  need([...counts.values()].every((count) => count === 1), 'missing projected publisher ID');
}

function need(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}
function obj(value: unknown): Obj {
  need(value !== null && typeof value === 'object' && !Array.isArray(value), 'invalid preserve-order node');
  return value as Obj;
}
function exactKeys(input: object, keys: readonly string[]): boolean {
  const actual = Object.keys(input);
  return actual.length === keys.length && keys.every((key) => Object.hasOwn(input, key));
}
function element(value: unknown, tag: string): Element {
  const node = obj(value);
  need(exactKeys(node, Object.hasOwn(node, ':@') ? [tag, ':@'] : [tag]), 'unexpected editorial element');
  const children = node[tag];
  need(Array.isArray(children), 'invalid editorial children');
  const attrs = node[':@'] === undefined ? {} : obj(node[':@']);
  need(Object.values(attrs).every((x) => typeof x === 'string'), 'invalid editorial attribute value');
  return { children, attrs: attrs as Record<string, string> };
}
function find(nodes: unknown[], tag: string): Element[] {
  return nodes.filter((node) => Object.hasOwn(obj(node), tag)).map((node) => element(node, tag));
}
function only<T>(nodes: T[], what: string): T {
  need(nodes.length === 1, 'expected unique ' + what);
  return nodes[0]!;
}
function structural(nodes: unknown[], onlyXmlWhitespace = false): unknown[] {
  return nodes.filter((node) => {
    const v = obj(node);
    if (!Object.hasOwn(v, '#text')) return true;
    need(exactKeys(v, ['#text']) && typeof v['#text'] === 'string' && (onlyXmlWhitespace ? /^[ \t\r\n]*$/.test(v['#text']) : !v['#text'].trim()), 'unexpected mixed structural text');
    return false;
  });
}
function literal(nodes: unknown[]): string {
  const value = obj(only(nodes, 'source literal'));
  need(exactKeys(value, ['#text']) && typeof value['#text'] === 'string' && value['#text'].length > 0, 'unsupported inline literal');
  return value['#text'];
}
function attr(el: Element, allowed: Record<string, string>): void {
  need(exactKeys(el.attrs, Object.keys(allowed)) && Object.entries(allowed).every(([k, v]) => el.attrs[k] === v),
    'unsupported editorial attributes, role or provenance');
}
function shell(el: Element, allowed: readonly string[], sourceStyle?: string): void {
  need(Object.keys(el.attrs).every((key) => allowed.includes(key)), 'unsupported source owner shell attribute');
  need(el.attrs['@_style'] === undefined || el.attrs['@_style'] === sourceStyle, 'unsupported source owner shell style');
}
function id(el: Element): string {
  const value = el.attrs['@_id'] ?? '';
  need(ID.test(value), 'invalid publisher editorial ID');
  return value;
}
function digest(v: Uint8Array | string): string {
  return createHash('sha256').update(v).digest('hex');
}
function locateDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(v);
  return !Number.isNaN(d.valueOf()) && d.toISOString().slice(0, 10) === v;
}

function inline(p: Element, derivation: boolean): CandidateNoteRun[] {
  attr(p, { '@_class': 'indent0', '@_style': '-uslm-lc:I21' });
  const lane: string[] = [];
  const runs: CandidateNoteRun[] = [];
  for (const node of p.children) {
    const v = obj(node);
    if (Object.hasOwn(v, '#text')) {
      runs.push({ kind: 'text', text: literal([v]) });
    } else if (Object.hasOwn(v, 'date')) {
      const leaf = element(v, 'date'), iso = leaf.attrs['@_date'] ?? '';
      attr(leaf, { '@_date': iso });
      need(locateDate(iso), 'invalid printed note date');
      lane.push('date');
      runs.push({ kind: 'date', iso, text: literal(leaf.children) });
    } else {
      const leaf = element(v, 'ref'), locator = leaf.attrs['@_href'] ?? '';
      attr(leaf, { '@_href': locator });
      const role = /^\/us\/act\/\d{4}-\d{2}-\d{2}\/ch\d+\/s\d+$/.test(locator) ? 'act'
        : /^\/us\/stat\/\d+\/\d+$/.test(locator) ? 'stat'
        : /^\/us\/pl\/\d+\/\d+\/s\d+$/.test(locator) ? 'pl'
        : /^\/us\/usc\/t\d+\/s\d+[a-z]?$/.test(locator) ? 'usc' : '';
      need(role, 'unsupported inert locator class');
      lane.push(role);
      runs.push({ kind: 'locator', locator, text: literal(leaf.children) });
    }
  }
  const pattern = lane.join(',');
  need(derivation ? pattern === 'act,stat' : pattern === 'date,pl,usc' || pattern === 'date,date,pl,usc',
    'unsupported source note run order');
  return runs;
}

function sourceDate(node: unknown): LiteralNoteRun & { kind: 'date' } {
  const leaf = element(node, 'date'), iso = leaf.attrs['@_date'] ?? '';
  attr(leaf, { '@_date': iso });
  need(locateDate(iso), 'invalid printed note date');
  return { kind: 'date', iso, text: literal(leaf.children) };
}

function sourceLocator(node: unknown, family: 'pl' | 'stat' | 'usc' | 'pl-law'): LiteralNoteRun & { kind: 'locator' } {
  const leaf = element(node, 'ref'), locator = leaf.attrs['@_href'] ?? '';
  attr(leaf, { '@_href': locator });
  const pattern = {
    'pl-law': /^\/us\/pl\/\d+\/\d+$/,
    pl: /^\/us\/pl\/\d+\/\d+\/s\d+$/,
    stat: /^\/us\/stat\/\d+\/\d+$/,
    usc: /^\/us\/usc\/t\d+\/s\d+[a-z]?$/,
  }[family];
  need(pattern.test(locator), 'unsupported quoted note inert locator class');
  return { kind: 'locator', locator, text: literal(leaf.children) };
}

/** Separate classless Effective Date atom shape; established styled paragraph profiles are unchanged. */
function inlineEditorialQuote(p: Element): CandidateNoteRun[] {
  attr(p, {});
  const parts = p.children;
  need(parts.length === 8 || parts.length === 10, 'unsupported classless quoted note lane');
  const [publication, firstComma, signed, secondComma, statute, lead, quoteNode, tail, endDate, endTail] = parts;
  const publicationRun = sourceLocator(publication, 'pl');
  need(literal([firstComma]) === ', ' && literal([secondComma]) === ', '
    && literal([lead]) === ', provided that: ', 'unexpected quoted note lead punctuation');
  const q = element(quoteNode, 'quotedContent'), origin = q.attrs['@_origin'];
  need(origin === publicationRun.locator, 'quoted note origin must equal preceding native publication locator');
  attr(q, { '@_origin': origin });
  need(q.children.length <= 5, 'bounded authored inline quotation');
  const nested: LiteralNoteRun[] = [];
  const grammar: string[] = [];
  for (const raw of q.children) {
    const part = obj(raw);
    if (Object.hasOwn(part, '#text')) {
      nested.push({ kind: 'text', text: literal([raw]) });
    } else if (Object.hasOwn(part, 'date')) {
      grammar.push('date'); nested.push(sourceDate(raw));
    } else {
      grammar.push('ref'); nested.push(sourceLocator(raw, 'usc'));
    }
  }
  const first = nested[0], last = nested.at(-1);
  need((grammar.join(',') === '' || grammar.join(',') === 'date' || grammar.join(',') === 'ref,date')
    && first?.kind === 'text' && last?.kind === 'text'
    && first.text.startsWith('“') && last.text.endsWith('”'), 'unsupported authored inline quotation');
  const outside = literal([tail]);
  const result: CandidateNoteRun[] = [publicationRun, { kind: 'text', text: ', ' }, sourceDate(signed),
    { kind: 'text', text: ', ' }, sourceLocator(statute, 'stat'), { kind: 'text', text: ', provided that: ' },
    { kind: 'quote', origin, children: nested }, { kind: 'text', text: outside }];
  if (parts.length === 8) {
    need(/^[ \t\r\n]+$/.test(outside), 'unsupported outside-quote tail without effective date');
  } else {
    need(outside.trim() && literal([endTail]) === '.', 'invalid outside-quote effective date lane');
    result.push(sourceDate(endDate), { kind: 'text', text: '.' });
  }
  return result;
}

function amendmentRuns(p: Element, mode: 'amendments' | 'effectiveDateOfAmendment'): LiteralNoteRun[] {
  attr(p, { '@_class': 'indent0', '@_style': '-uslm-lc:I21' });
  const expected: readonly ('pl-law' | 'pl' | 'usc' | 'date')[] =
    mode === 'amendments' ? ['pl-law'] : ['pl-law', 'date', 'pl', 'usc'];
  const runs: LiteralNoteRun[] = [];
  let i = 0;
  for (const raw of p.children) {
    if (Object.hasOwn(obj(raw), '#text')) { runs.push({ kind: 'text', text: literal([raw]) }); continue; }
    const role = expected[i++];
    need(role, 'unexpected ordered amendment source atom');
    if (role === 'date') runs.push(sourceDate(raw));
    else {
      const ref = sourceLocator(raw, role);
      if (role === 'pl') {
        const law = runs.find((run) => run.kind === 'locator');
        need(law?.kind === 'locator' && ref.locator.startsWith(law.locator + '/s'), 'amendment section belongs to another source law');
      }
      runs.push(ref);
    }
  }
  need(i === expected.length, 'missing ordered amendment source atom');
  return runs;
}

function actOnlyDerivation(p: Element): LiteralNoteRun[] {
  attr(p, { '@_class': 'indent0', '@_style': '-uslm-lc:I21' });
  need(p.children.length === 2, 'unsupported ACT-only Derivation runs');
  const el = element(p.children[0], 'ref'), href = el.attrs['@_href'] ?? '';
  attr(el, { '@_href': href });
  const match = /^\/us\/act\/(\d{4}-\d{2}-\d{2})\/ch[1-9][0-9]*\/s[1-9][0-9]*$/u.exec(href);
  need(match?.[0] === href && !match[1]?.startsWith('0000-') && locateDate(match[1] ?? ''), 'unsupported ACT-only Derivation locator');
  const tail = literal([p.children[1]]);
  need(/[^ \t\r\n]/.test(tail), 'missing ACT-only Derivation tail');
  const display = literal(el.children);
  need(/[^ \t\r\n]/.test(display), 'missing ACT-only Derivation display');
  return [{ kind: 'locator', locator: href, text: display }, { kind: 'text', text: tail }];
}

function note(item: unknown, topic: CandidateNote['topic'], onlyXmlWhitespace: boolean, actOnly = false): CandidateNote {
  const el = element(item, 'note'), noteId = id(el);
  const cross = topic === 'statutoryNotes' || topic === 'editorialNotes';
  const nested = cross ? { '@_role': 'crossHeading' } : {};
  attr(el, { '@_id': noteId, '@_topic': topic, '@_style': '-uslm-lc:I74', ...nested });
  const parts = structural(el.children, onlyXmlWhitespace);
  need(parts.length === (cross ? 1 : 2), 'unsupported source note block count');
  const h = element(parts[0], 'heading');
  attr(h, { '@_class': cross ? 'centered' : 'centered smallCaps' });
  const bold = cross ? element(only(h.children, 'cross heading emphasis'), 'b') : h;
  if (cross) attr(bold, {});
  const p = cross ? undefined : element(parts[1], 'p');
  const quoted = p && onlyXmlWhitespace && topic === 'effectiveDate' && Object.keys(p.attrs).length === 0;
  return {
    id: noteId, topic, publisherRole: cross ? 'crossHeading' : null,
    heading: { level: cross || topic === 'derivation' ? 3 : 4, text: literal(bold.children), strong: cross },
    paragraph: p ? quoted ? inlineEditorialQuote(p)
      : topic === 'amendments' || topic === 'effectiveDateOfAmendment' ? amendmentRuns(p, topic)
      : actOnly ? actOnlyDerivation(p) : inline(p, topic === 'derivation') : null,
  };
}

/** Variant v1: digest of ordered field construction and literal text, with no HTML concatenation. */
export function candidateNotesProjectionSha256(value: CandidateNotes): string {
  return digest(JSON.stringify(value));
}

/** Do not use a namespace-stripping legacy parser at this source boundary. */
export function projectCandidateNotes(raw: Uint8Array, proof: CandidateNotesProof): CandidateNotes {
  need(raw.byteLength > 0 && raw.byteLength <= LIMIT && DIGEST.test(proof.memberSha256)
    && DIGEST.test(proof.projectionSha256) && digest(raw) === proof.memberSha256, 'untrusted source member');
  need(ID.test(proof.owner) && /^\/us\/usc\/t\d+\/s\d+[a-z]?$/.test(proof.identifier)
    && /^PL \d+-\d+$/.test(proof.edition), 'invalid owner/edition proof');
  const titleIdentifier = proof.identifier.slice(0, proof.identifier.lastIndexOf('/s'));
  need(ID.test(proof.chapterId) && proof.chapterIdentifier.startsWith(titleIdentifier + '/')
    && /^ch[0-9]+[A-Za-z]?$/.test(proof.chapterIdentifier.slice(titleIdentifier.length + 1)),
  'invalid independent title/chapter proof');
  const xml = documentEnvelope(new TextDecoder('utf-8', { fatal: true }).decode(raw));
  need(XMLValidator.validate(xml) === true, 'unapproved source XML');
  const parsed: unknown = new XMLParser({
    ignoreAttributes: false, attributeNamePrefix: '@_', preserveOrder: true, trimValues: false,
    parseTagValue: false, removeNSPrefix: false, processEntities: { maxEntityCount: 128 },
  }).parse(xml);
  need(Array.isArray(parsed), 'invalid publisher document');
  const doc = element(only(parsed, 'sole USLM source root'), 'uscDoc');
  need(doc.attrs['@_xmlns'] === NS, 'foreign USLM namespace');
  shell(doc, ['@_xmlns', '@_xmlns:xsi', '@_xmlns:dc', '@_xmlns:dcterms', '@_xml:lang', '@_identifier', '@_xsi:schemaLocation']);
  need(doc.attrs['@_identifier'] === titleIdentifier, 'wrong publisher document title');
  const meta = only(find(doc.children, 'meta'), 'publisher metadata');
  const epoch = only(find(meta.children, 'docPublicationName'), 'publisher edition');
  shell(meta, []);
  shell(epoch, []);
  need(literal(epoch.children) === 'Online@' + proof.edition.slice(3), 'foreign or wrong source edition');
  const main = only(find(doc.children, 'main'), 'publisher main');
  const title = only(find(main.children, 'title'), 'publisher title');
  shell(main, []);
  shell(title, ['@_id', '@_identifier']);
  need(title.attrs['@_identifier'] === titleIdentifier, 'wrong physical source title');
  const matches: Element[] = [];
  for (const chapter of find(title.children, 'chapter')) {
    for (const section of find(chapter.children, 'section')) {
      if (section.attrs['@_id'] !== proof.owner && section.attrs['@_identifier'] !== proof.identifier) continue;
      shell(chapter, ['@_id', '@_identifier', '@_style'], '-uslm-lc:I81');
      shell(section, ['@_id', '@_identifier', '@_style'], '-uslm-lc:I80');
      need(chapter.attrs['@_identifier'] === proof.chapterIdentifier && chapter.attrs['@_id'] === proof.chapterId,
        'wrong physical source chapter');
      need(section.attrs['@_id'] === proof.owner && section.attrs['@_identifier'] === proof.identifier,
      'wrong or ambiguous publisher owner');
      matches.push(section);
    }
  }
  const section = only(matches, 'candidate section owner');
  const {wrapper:wrapperId,notes}=projectOrderedNotesChildren(section.children, false);
  noSourceIdCollision(parsed, [proof.owner, proof.chapterId, wrapperId, ...notes.map((n) => n.id)]);
  const result = {
    owner: proof.owner, identifier: proof.identifier, edition: proof.edition, memberSha256: proof.memberSha256,
    chapterIdentifier: proof.chapterIdentifier, chapterId: proof.chapterId, wrapper: wrapperId, notes,
  };
  need(candidateNotesProjectionSha256(result) === proof.projectionSha256, 'independent literal note witness mismatch');
  return result;
}

/** Structural projection only; never grants source or renderer admission. */
export function projectOrderedNotesChildren(nodes: unknown[], onlyXmlWhitespace = true): Pick<CandidateNotes, 'wrapper' | 'notes'> {
  need(!nodes.some((child) => Object.keys(obj(child)).some((key) => key.endsWith(':notes'))),
    'foreign Notes wrapper');
  const wrapper = only(find(nodes, 'notes'), 'candidate source Notes wrapper');
  const wrapperId = id(wrapper);
  attr(wrapper, { '@_type': 'uscNote', '@_id': wrapperId });
  const children = structural(wrapper.children, onlyXmlWhitespace);
  need(children.length === 1 || children.length === 2, 'unsupported candidate note wrapper count');
  const notes = children.length === 1 ? [note(children[0], 'derivation', onlyXmlWhitespace)]
    : [note(children[0], 'statutoryNotes', onlyXmlWhitespace), note(children[1], 'effectiveDate', onlyXmlWhitespace)];
  need(new Set([wrapperId, ...notes.map((n) => n.id)]).size === notes.length + 1, 'duplicate publisher editorial ID');
  return {wrapper:wrapperId,notes};
}


/** Opt-in structural model only; caller must independently authenticate owner and source. */
export function projectActOnlyDerivationNotes(detachedOwner: unknown): Pick<CandidateNotes, 'wrapper' | 'notes'> {
  boundEditorialCodification(detachedOwner);
  const owner = element(detachedOwner, 'section');
  const identifier = owner.attrs['@_identifier'] ?? '';
  const style = owner.attrs['@_style'];
  need(/^\/us\/usc\/t[1-9][0-9]*\/s[1-9][0-9]*[a-z]?$/u.exec(identifier)?.[0] === identifier &&
    (style === undefined || style === '-uslm-lc:I80'), 'unsupported ACT-only section shell');
  attr(owner, { '@_id': id(owner), '@_identifier': identifier, ...(style === undefined ? {} : { '@_style': style }) });
  need(!owner.children.some(child => Object.keys(obj(child)).some(key => key.toLowerCase().endsWith(':notes') || key !== 'notes' && key.toLowerCase() === 'notes')),
    'foreign ACT-only Notes wrapper');
  const wrapper = only(owner.children.filter(child => Object.hasOwn(obj(child), 'notes')),
    'ACT-only Notes wrapper');
  const result = projectActOnlyDerivationNotesWrapper(wrapper);
  const ids = [id(owner), result.wrapper, ...result.notes.map(block => block.id)];
  need(new Set(ids).size === ids.length, 'duplicate ACT-only Notes ID');
  noSourceIdCollision([detachedOwner], ids, true);
  return result;
}

/** Private neutral-wrapper codec; external evidence must bind owner/ancestry. */
export function projectActOnlyDerivationNotesWrapper(raw: unknown): Pick<CandidateNotes, 'wrapper' | 'notes'> {
  boundEditorialCodification(raw);
  const wrapper = element(raw, 'notes'), wid = id(wrapper);
  attr(wrapper, { '@_type': 'uscNote', '@_id': wid });
  const block = note(only(structural(wrapper.children, true), 'ACT-only Derivation'), 'derivation', true, true);
  need(/[^ \t\r\n]/.test(block.heading.text), 'missing ACT-only Derivation heading');
  need(wid !== block.id, 'duplicate ACT-only Notes ID');
  noSourceIdCollision([raw], [wid, block.id], 'notes-wrapper');
  return { wrapper: wid, notes: [block] };
}

// Opt-in exact ordered source wrappers. Caller must bind the observed frame and
// wrapper slot to an independently pinned owner; this is not source admission.
type ShortTitleNote = Omit<CandidateNote, 'topic' | 'paragraph'> & {
  topic: 'shortTitleOfAmendment'; paragraph: CandidateNoteRun[];
};
const GROUPED_ROSTERS = {
  'derivation-statutory-short-title-v1': ['derivation', 'statutoryNotes', 'shortTitleOfAmendment'],
  'derivation-mixed-effective-amendment-v1': [
    'derivation', 'editorialNotes', 'amendments', 'statutoryNotes', 'effectiveDateOfAmendment',
  ],
} as const;
type GroupedNotesProfile = keyof typeof GROUPED_ROSTERS;
type GroupedNote = CandidateNote | ShortTitleNote;

const GROUPED_LOCATOR = {
  act: /^\/us\/act\/(\d{4}-\d{2}-\d{2})\/ch[1-9][0-9]{0,7}\/s[1-9][0-9]{0,7}$/,
  stat: /^\/us\/stat\/[1-9][0-9]{0,7}\/[1-9][0-9]{0,7}$/,
  pl: /^\/us\/pl\/[1-9][0-9]{0,2}\/[1-9][0-9]{0,6}\/s[1-9][0-9]{0,7}$/,
  'pl-law': /^\/us\/pl\/[1-9][0-9]{0,2}\/[1-9][0-9]{0,6}$/,
  usc: /^\/us\/usc\/t[1-9][0-9]{0,2}\/s[1-9][0-9]{0,7}[a-z]?$/,
};
type GroupedAtom = keyof typeof GROUPED_LOCATOR | 'date' | 'text';

function groupedRuns(runs: CandidateNoteRun[] | null, grammar: readonly GroupedAtom[]): void {
  need(runs !== null && runs.length === grammar.length, 'unsupported grouped Notes atom geometry');
  for (const [i, role] of grammar.entries()) {
    const run = runs[i]!;
    need(run.kind !== 'quote' && /[^ \t\r\n]/.test(run.text), 'unsupported grouped Notes literal');
    if (role === 'text') {
      need(run.kind === 'text', 'misplaced grouped Notes text');
    } else if (role === 'date') {
      need(run.kind === 'date' && !run.iso.startsWith('0000-'), 'invalid grouped Notes date');
    } else {
      need(run.kind === 'locator', 'misplaced grouped Notes locator');
      const match = GROUPED_LOCATOR[role].exec(run.locator);
      need(match?.[0] === run.locator, 'unsupported grouped Notes locator');
      if (role === 'act') need(match[1] && !match[1].startsWith('0000-') && locateDate(match[1]),
        'invalid grouped Derivation Act date');
    }
  }
}

function shortTitleOfAmendment(raw: unknown): ShortTitleNote {
  const item = element(raw, 'note'), noteId = id(item);
  attr(item, { '@_id': noteId, '@_topic': 'shortTitleOfAmendment', '@_style': '-uslm-lc:I74' });
  const blocks = structural(item.children, true);
  need(blocks.length === 2, 'unsupported Short Title source blocks');
  const heading = element(blocks[0], 'heading'), p = element(blocks[1], 'p');
  attr(heading, { '@_class': 'centered smallCaps' });
  attr(p, {});
  need(p.children.length === 8, 'unsupported Short Title quoted paragraph geometry');
  const [pub, comma, day, separator, stat, lead, quote, after] = p.children;
  const law = sourceLocator(pub, 'pl');
  const before: LiteralNoteRun[] = [law, { kind: 'text', text: literal([comma]) }, sourceDate(day),
    { kind: 'text', text: literal([separator]) }, sourceLocator(stat, 'stat'),
    { kind: 'text', text: literal([lead]) }];
  groupedRuns(before, ['pl', 'text', 'date', 'text', 'stat', 'text']);
  const q = element(quote, 'quotedContent');
  attr(q, { '@_origin': law.locator });
  need(q.children.length === 3, 'unsupported Short Title nested quotation');
  const [first, cite, last] = q.children;
  const open = literal([first]), close = literal([last]), tail = literal([after]);
  const inside: LiteralNoteRun[] = [{ kind: 'text', text: open }, sourceLocator(cite, 'usc'),
    { kind: 'text', text: close }];
  groupedRuns(inside, ['text', 'usc', 'text']);
  need(open.startsWith('“') && close.endsWith('”') && /^[ \t\r\n]+$/.test(tail),
    'unproved Short Title quotation boundary');
  return { id: noteId, topic: 'shortTitleOfAmendment', publisherRole: null,
    heading: { level: 4, text: literal(heading.children), strong: false },
    paragraph: [...before, { kind: 'quote', origin: law.locator, children: inside }, { kind: 'text', text: tail }] };
}

/** Candidate shape only: one preserved native wrapper with one reviewed ordered group sequence. */
export function projectGroupedNotesWrapper(raw: unknown, profile: GroupedNotesProfile):
  { wrapper: string; notes: GroupedNote[] } {
  need(Object.hasOwn(GROUPED_ROSTERS, profile), 'unknown grouped Notes profile');
  boundEditorialCodification(raw);
  const wrapper = element(raw, 'notes'), wid = id(wrapper);
  attr(wrapper, { '@_type': 'uscNote', '@_id': wid });
  const blocks = structural(wrapper.children, true), expected = GROUPED_ROSTERS[profile];
  need(blocks.length === expected.length, 'unsupported grouped Notes source wrapper count');
  const notes = expected.map((topic, i) => topic === 'shortTitleOfAmendment'
    ? shortTitleOfAmendment(blocks[i]) : note(blocks[i], topic, true));
  need(notes.every(group => /[^ \t\r\n]/.test(group.heading.text)), 'missing grouped Notes heading');
  groupedRuns(notes[0]!.paragraph, ['act', 'text', 'stat', 'text']);
  if (profile === 'derivation-mixed-effective-amendment-v1') {
    const amendment = notes[2]!.paragraph, effective = notes[4]!.paragraph;
    groupedRuns(amendment, ['text', 'pl-law', 'text']);
    groupedRuns(effective, ['text', 'pl-law', 'text', 'date', 'text', 'pl', 'text', 'usc', 'text']);
    const law = amendment?.[1], other = effective?.[1];
    need(law?.kind === 'locator' && other?.kind === 'locator' && law.locator === other.locator,
      'grouped amendment source laws differ');
    // amendmentRuns already checks the later section belongs to the preceding PL law.
  }
  const ids = [wid, ...notes.map(group => group.id)];
  need(new Set(ids).size === ids.length, 'duplicate grouped Notes source ID');
  noSourceIdCollision([raw], ids, 'notes-wrapper');
  return { wrapper: wid, notes };
}

type ParagraphNote = Omit<CandidateNote, 'topic' | 'paragraph'> & {
  topic: CandidateNote['topic'] | 'codification';
  paragraphs: CandidateNoteRun[][];
};
type ParagraphNotes = { wrapper: string; notes: ParagraphNote[] };

function citedEditorialParagraph(item: unknown, bounded = false): LiteralNoteRun[] {
  const p = element(item, 'p');
  attr(p, { '@_class': 'indent0', '@_style': '-uslm-lc:I21' });
  const [before, citation, after] = p.children;
  need(p.children.length === 3, 'unsupported editorial cited paragraph');
  if (bounded) {
    const target = element(citation, 'ref').attrs['@_href'];
    need(typeof target === 'string'
      && /^\/us\/usc\/t[1-9][0-9]{0,2}\/s[1-9][0-9]{0,7}[a-z]?$/.exec(target)?.[0] === target,
    'unreviewed Codification USC locator');
  }
  return [{ kind: 'text', text: literal([before]) }, sourceLocator(citation, 'usc'),
    { kind: 'text', text: literal([after]) }];
}

function codificationActStatPairs(item: unknown): LiteralNoteRun[] {
  const p = element(item, 'p');
  attr(p, { '@_class': 'indent0', '@_style': '-uslm-lc:I21' });
  need(p.children.length === 5 || p.children.length === 9, 'unsupported bounded Codification Act/Stat pair count');
  const out: LiteralNoteRun[] = [{ kind: 'text', text: literal([p.children[0]]) }];
  for (let i = 1; i < p.children.length; i += 4) {
    const act = element(p.children[i], 'ref');
    const locator = act.attrs['@_href'] ?? '';
    attr(act, { '@_href': locator });
    const match = /^\/us\/act\/(\d{4}-\d{2}-\d{2})\/ch[1-9][0-9]{0,7}\/s[1-9][0-9]{0,7}$/.exec(locator);
    need(match && match[0] === locator && locateDate(match[1]!), 'unreviewed Codification Act locator');
    const stat = sourceLocator(p.children[i + 2], 'stat');
    need(/^\/us\/stat\/[1-9][0-9]{0,7}\/[1-9][0-9]{0,7}$/.exec(stat.locator)?.[0] === stat.locator,
      'unreviewed Codification Stat locator');
    out.push({ kind: 'locator', locator, text: literal(act.children) },
      { kind: 'text', text: literal([p.children[i + 1]]) }, stat,
      { kind: 'text', text: literal([p.children[i + 3]]) });
  }
  return out;
}

function multiEditorialPart(item: unknown, topic: 'codification' | 'amendments', orderedActPairs = false): ParagraphNote {
  const el = element(item, 'note'), noteId = id(el);
  attr(el, { '@_id': noteId, '@_topic': topic, '@_style': topic === 'codification' ? '-uslm-lc:I76' : '-uslm-lc:I74' });
  const parts = structural(el.children, true);
  if (orderedActPairs) need(topic === 'codification' && (parts.length === 3 || parts.length === 4),
    'unsupported bounded Act/Stat Codification paragraph count');
  else need(parts.length === 3, 'unsupported two-paragraph editorial note');
  const h = element(parts[0], 'heading');
  attr(h, { '@_class': 'centered smallCaps' });
  const paragraphs = topic === 'codification'
    ? [...(orderedActPairs ? parts.slice(1, -1).map(codificationActStatPairs) : [inline(element(parts[1], 'p'), true)]),
      citedEditorialParagraph(parts.at(-1), orderedActPairs)]
    : parts.slice(1).map((p) => amendmentRuns(element(p, 'p'), 'amendments'));
  return { id: noteId, topic, publisherRole: null,
    heading: { level: 4, text: literal(h.children), strong: false }, paragraphs };
}

function paragraphGroup(n: CandidateNote): ParagraphNote {
  const { paragraph, ...fields } = n;
  return { ...fields, paragraphs: paragraph === null ? [] : [paragraph] };
}

function isCodificationXmlText(value: string): boolean {
  // for...of coalesces valid surrogate pairs; a lone surrogate remains
  // in the excluded range U+D800–U+DFFF.
  for (const character of value) {
    const point = character.codePointAt(0)!;
    if (point === 0x09 || point === 0x0a || point === 0x0d
      || (point >= 0x20 && point <= 0xd7ff)
      || (point >= 0xe000 && point <= 0xfffd)
      || (point >= 0x10000 && point <= 0x10ffff)) continue;
    return false;
  }
  return true;
}

/** A small detached-owner profile, deliberately independent of full-title caps.
 * AST is inert preserve-order data from the source decoder, not an arbitrary JS object API.
 */
function boundEditorialCodification(detached: unknown): void {
  let nodes = 0, total = 0;
  function boundedText(v: unknown, limit: number) {
    need(typeof v === 'string' && v.length <= limit && isCodificationXmlText(v),
      'bounded Codification source text');
    const width = Buffer.byteLength(v);
    total += width;
    need(width <= limit && total <= 64 * 1024, 'bounded Codification source text');
  }
  function visit(value: unknown, level: number): void {
    need(++nodes <= 1024 && level <= 20, 'bounded Codification source tree');
    const item = obj(value);
    let keys = 0, role = false;
    for (const key in item) {
      if (!Object.hasOwn(item, key)) continue;
      need(++keys <= 2 && key.length <= 64, 'bounded Codification source tree');
      if (key === ':@') {
        const attrs = obj(item[key]);
        let count = 0;
        for (const k in attrs) {
          if (!Object.hasOwn(attrs, k)) continue;
          need(++count <= 16 && k.length <= 64, 'bounded Codification source attributes');
          boundedText(attrs[k], k === '@_href' || k.endsWith(':href') ? 160 : 512);
        }
      } else {
        need(!role, 'bounded Codification source tree');
        role = true;
        const children = item[key];
        if (key === '#text') boundedText(children, 8192);
        else {
          need(Array.isArray(children) && children.length <= (level === 0 ? 64 : 128),
            'bounded Codification source child roster');
          for (const child of children) visit(child, level + 1);
        }
      }
    }
    need(role, 'bounded Codification source tree');
  }
  visit(detached, 0);
}

type EditorialCodificationWitness = Readonly<{
  owner: string; identifier: string; wrapper: string; editorial: string; codification: string; projectionSha256: string;
}>;

/** Candidate-only structural codec for an already source-verified detached owner.
 * The caller must hold publisher-member/edition and owner-placement evidence;
 * a projection witness alone does not grant route, rendering, or release authority.
 */
export function projectOrderedEditorialCodificationNotes(
  detachedOwner: unknown, proof: EditorialCodificationWitness,
): ParagraphNotes {
  const ids = [proof.owner, proof.wrapper, proof.editorial, proof.codification];
  need(exactKeys(proof, ['owner', 'identifier', 'wrapper', 'editorial', 'codification', 'projectionSha256'])
    && ids.every(value => typeof value === 'string' && ID.exec(value)?.[0] === value)
    && new Set(ids).size === ids.length && typeof proof.projectionSha256 === 'string'
    && DIGEST.exec(proof.projectionSha256)?.[0] === proof.projectionSha256
    && typeof proof.identifier === 'string'
    && /^\/us\/usc\/t[1-9][0-9]{0,2}\/s[1-9][0-9]{0,7}[a-z]?$/.exec(proof.identifier)?.[0] === proof.identifier,
  'invalid independent editorial Codification Notes scope');
  boundEditorialCodification(detachedOwner);
  const owner = element(detachedOwner, 'section');
  need(owner.attrs['@_id'] === proof.owner && owner.attrs['@_identifier'] === proof.identifier,
    'independent editorial Codification owner differs');
  need(!owner.children.some(child => Object.keys(obj(child)).some(key => key.endsWith(':notes'))),
    'foreign editorial Codification Notes wrapper');
  const wrapper = only(find(owner.children, 'notes'), 'editorial Codification Notes wrapper');
  attr(wrapper, { '@_id': proof.wrapper, '@_type': 'uscNote' });
  const blocks = structural(wrapper.children, true);
  need(blocks.length === 2, 'unsupported editorial Codification Notes wrapper count');
  const editorial = paragraphGroup(note(blocks[0], 'editorialNotes', true));
  const codification = multiEditorialPart(blocks[1], 'codification', true);
  need(editorial.id === proof.editorial && codification.id === proof.codification,
    'independent editorial Codification note identities differ');
  noSourceIdCollision([detachedOwner], ids);
  const result = { wrapper: proof.wrapper, notes: [editorial, codification] };
  need(digest(JSON.stringify(result)) === proof.projectionSha256,
    'independent editorial Codification Notes projection differs');
  return result;
}

function projectEditorialParagraphs(nodes: unknown[]): ParagraphNotes {
  need(!nodes.some((child) => Object.keys(obj(child)).some((key) => key.endsWith(':notes'))),
    'foreign editorial paragraph Notes wrapper');
  const wrapper = only(find(nodes, 'notes'), 'candidate editorial paragraph Notes wrapper');
  const wrapperId = id(wrapper);
  attr(wrapper, { '@_type': 'uscNote', '@_id': wrapperId });
  const blocks = structural(wrapper.children, true);
  need(blocks.length === 5, 'unsupported editorial paragraph Notes wrapper count');
  const editorial = paragraphGroup(note(blocks[0], 'editorialNotes', true));
  const codification = multiEditorialPart(blocks[1], 'codification');
  const amendments = multiEditorialPart(blocks[2], 'amendments');
  const statutory = paragraphGroup(note(blocks[3], 'statutoryNotes', true));
  const effective = paragraphGroup(note(blocks[4], 'effectiveDateOfAmendment', true));
  const laws = amendments.paragraphs.map((p) => p.find((run) => run.kind === 'locator')?.locator);
  const effectiveLaw = effective.paragraphs[0]?.find((run) => run.kind === 'locator')?.locator;
  need(new Set(laws).size === laws.length && !!effectiveLaw && laws.includes(effectiveLaw),
    'Effective Date of Amendment must cite exactly one native amendment law');
  const notes = [editorial, codification, amendments, statutory, effective];
  need(new Set([wrapperId, ...notes.map((n) => n.id)]).size === notes.length + 1,
    'duplicate publisher editorial paragraph Notes ID');
  return { wrapper: wrapperId, notes };
}

// The existing mixed profile stays unchanged. The paragraph shape is opt-in,
// structural evidence only; it is not an owner, renderer, or release grant.
export function projectMixedOrderedNotesChildren(nodes: unknown[]): Pick<CandidateNotes, 'wrapper' | 'notes'>;
export function projectMixedOrderedNotesChildren(nodes: unknown[], profile: 'editorial-paragraphs-v1'): ParagraphNotes;
export function projectMixedOrderedNotesChildren(nodes: unknown[], profile?: 'editorial-paragraphs-v1'):
  Pick<CandidateNotes, 'wrapper' | 'notes'> | ParagraphNotes {
  if (profile === 'editorial-paragraphs-v1') return projectEditorialParagraphs(nodes);
  need(profile === undefined, 'unsupported mixed Notes profile');
  need(!nodes.some((child) => Object.keys(obj(child)).some((key) => key.endsWith(':notes'))),
    'foreign mixed Notes wrapper');
  const wrapper = only(find(nodes, 'notes'), 'candidate mixed Notes wrapper');
  const wrapperId = id(wrapper);
  attr(wrapper, { '@_type': 'uscNote', '@_id': wrapperId });
  const children = structural(wrapper.children, true);
  const topics = ['editorialNotes', 'amendments', 'statutoryNotes', 'effectiveDateOfAmendment', 'effectiveDate'] as const;
  need(children.length === topics.length, 'unsupported candidate mixed Notes wrapper count');
  const notes = topics.map((topic, i) => note(children[i], topic, true));
  const amend = notes[1]?.paragraph?.find((run) => run.kind === 'locator');
  const effective = notes[3]?.paragraph?.find((run) => run.kind === 'locator');
  need(amend?.kind === 'locator' && effective?.kind === 'locator' && amend.locator === effective.locator,
    'Amendments and Effective Date of Amendment cite different source laws');
  need(new Set([wrapperId, ...notes.map((part) => part.id)]).size === notes.length + 1, 'duplicate publisher mixed Notes ID');
  return {wrapper:wrapperId,notes};
}

type ReferencesInTextNote = Omit<CandidateNote, 'topic' | 'paragraph'> & {
  topic: 'referencesInText';
  paragraph: LiteralNoteRun[];
};
type EditorialReferencesNotes = {
  wrapper: string;
  notes: [CandidateNote, ReferencesInTextNote];
};

/** Opt-in structural Notes projection, not a source or renderer admission grant. */
export function projectOrderedEditorialReferencesNotesChildren(nodes: unknown[]): EditorialReferencesNotes {
  need(!nodes.some((child) => Object.keys(obj(child)).some((key) => key.endsWith(':notes'))),
    'foreign Notes wrapper');
  const wrapper = only(find(nodes, 'notes'), 'candidate source Notes wrapper');
  const wrapperId = id(wrapper);
  attr(wrapper, { '@_type': 'uscNote', '@_id': wrapperId });
  const blocks = structural(wrapper.children, true);
  need(blocks.length === 2, 'unexpected Editorial Notes and References in Text order');
  const editorial = note(blocks[0], 'editorialNotes', true);
  const references = element(blocks[1], 'note');
  const refId = id(references);
  attr(references, { '@_id': refId, '@_topic': 'referencesInText', '@_style': '-uslm-lc:I75' });
  need(new Set([wrapperId, editorial.id, refId]).size === 3, 'duplicate publisher editorial ID');
  const parts = structural(references.children, true);
  need(parts.length === 2, 'unexpected References in Text block count');
  const h = element(parts[0], 'heading');
  attr(h, { '@_class': 'centered smallCaps' });
  const p = element(parts[1], 'p');
  attr(p, { '@_class': 'indent0', '@_style': '-uslm-lc:I21' });
  const body = p.children;
  need(body.length === 11, 'unexpected References in Text inline roles');
  const pl = element(body[3], 'ref');
  const publicLaw = pl.attrs['@_href'] ?? '';
  attr(pl, { '@_href': publicLaw });
  need(/^\/us\/pl\/[1-9]\d*\/[1-9]\d*\/s[1-9]\d*\/[a-z]$/.test(publicLaw),
    'unsupported References in Text public law subdivision locator');
  const paragraph: LiteralNoteRun[] = [
    { kind: 'text', text: literal([body[0]]) }, sourceLocator(body[1], 'usc'),
    { kind: 'text', text: literal([body[2]]) }, { kind: 'locator', locator: publicLaw, text: literal(pl.children) },
    { kind: 'text', text: literal([body[4]]) }, sourceDate(body[5]),
    { kind: 'text', text: literal([body[6]]) }, sourceLocator(body[7], 'stat'),
    { kind: 'text', text: literal([body[8]]) }, sourceLocator(body[9], 'usc'),
    { kind: 'text', text: literal([body[10]]) },
  ];
  return { wrapper: wrapperId, notes: [editorial, { id: refId, topic: 'referencesInText',
    publisherRole: null, heading: { level: 4, text: literal(h.children), strong: false }, paragraph }] };
}

export type TwoReferenceNotesProfile = 'codification-two-usc-v1' | 'amendments-pllaw-usc-v1';

function strictTwoReferenceParagraph(item: unknown, first: 'usc' | 'pl-law'): LiteralNoteRun[] {
  const p = element(item, 'p');
  attr(p, { '@_class': 'indent0', '@_style': '-uslm-lc:I21' });
  need(p.children.length === 5, 'expected one original paragraph with two ordered references');
  const readText = (raw: unknown[]): string => {
    const v = literal(raw);
    need([...v].some(ch => !' \t\r\n'.includes(ch)) && Buffer.byteLength(v) <= 1024,
      'bounded authored two-reference Notes literal');
    return v;
  };
  const prose = (item: unknown): LiteralNoteRun => ({ kind: 'text', text: readText([item]) });
  function citation(raw: unknown, family: 'usc' | 'pl-law'): LiteralNoteRun {
    const leaf = element(raw, 'ref');
    const href = leaf.attrs['@_href'] ?? '';
    attr(leaf, { '@_href': href });
    const pattern = family === 'usc' ? /^\/us\/usc\/t[1-9][0-9]{0,2}\/s[1-9][0-9]{0,7}[a-z]?$/u
      : /^\/us\/pl\/[1-9][0-9]{0,2}\/[1-9][0-9]{0,6}$/u;
    need(pattern.exec(href)?.[0] === href, 'unsupported exact inert two-reference Notes locator');
    return { kind: 'locator', locator: href, text: readText(leaf.children) };
  }
  return [prose(p.children[0]), citation(p.children[1], first), prose(p.children[2]),
    citation(p.children[3], 'usc'), prose(p.children[4])];
}

/** Opt-in structural codec only. No owner, source custody, or renderer admission. */
export function projectOrderedTwoReferenceNotesChildren(nodes: unknown[], profile: TwoReferenceNotesProfile): ParagraphNotes {
  need(profile === 'codification-two-usc-v1' || profile === 'amendments-pllaw-usc-v1',
    'unsupported ordered two-reference Notes profile');
  need(Array.isArray(nodes) && nodes.length > 0 && nodes.length <= 64,
    'bounded ordered two-reference Notes sibling count');
  let original: unknown;
  for (const child of nodes) {
    const item = obj(child);
    let count = 0;
    for (const key in item) {
      if (!Object.hasOwn(item, key)) continue;
      need(++count <= 2 && key.length <= 64, 'bounded ordered two-reference Notes sibling keys');
      need(!key.endsWith(':notes'), 'foreign ordered two-reference Notes wrapper');
      if (key === 'notes') {
        need(original === undefined, 'expected unique original ordered two-reference Notes');
        original = item;
      }
    }
  }
  need(original !== undefined, 'expected unique original ordered two-reference Notes');
  boundEditorialCodification(original);
  const wrapper = element(original, 'notes'), wrapperId = id(wrapper);
  attr(wrapper, { '@_id': wrapperId, '@_type': 'uscNote' });
  const groups = structural(wrapper.children, true);
  need(groups.length === 2, 'unsupported ordered two-reference Notes wrapper count');
  const editorial = paragraphGroup(note(groups[0], 'editorialNotes', true));
  const topic = profile === 'codification-two-usc-v1' ? 'codification' : 'amendments';
  const group = element(groups[1], 'note'), groupId = id(group);
  attr(group, { '@_id': groupId, '@_topic': topic, '@_style': topic === 'codification' ? '-uslm-lc:I76' : '-uslm-lc:I74' });
  const parts = structural(group.children, true);
  need(parts.length === 2, 'unsupported ordered two-reference Notes group count');
  const h = element(parts[0], 'heading');
  attr(h, { '@_class': 'centered smallCaps' });
  const ids = [wrapperId, editorial.id, groupId];
  need(ids.every(x => ID.exec(x)?.[0] === x) && new Set(ids).size === ids.length,
    'duplicate or malformed ordered two-reference Notes identity');
  const paragraph = strictTwoReferenceParagraph(parts[1], topic === 'codification' ? 'usc' : 'pl-law');
  return { wrapper: wrapperId, notes: [editorial, { id: groupId, topic, publisherRole: null,
    heading: { level: 4, text: literal(h.children), strong: false }, paragraphs: [paragraph] }] };
}
/** Bounded private structural codec, not an owner, renderer, or release grant. */
export function projectDatedEditorialNotes(detachedOwner: unknown) {
  boundEditorialCodification(detachedOwner);
  const owner = element(detachedOwner, 'section');
  need(!owner.children.some(child => Object.keys(obj(child)).some(key => key.endsWith(':notes'))),
    'foreign dated editorial Notes wrapper');
  const wrapper = only(find(owner.children, 'notes'), 'dated editorial Notes wrapper');
  const wrapperId = id(wrapper);
  attr(wrapper, { '@_id': wrapperId, '@_type': 'uscNote' });
  const blocks = structural(wrapper.children, true);
  need(blocks.length === 3 || blocks.length === 4, 'unsupported dated editorial Notes order');
  const derivation = note(blocks[0], 'derivation', true);
  const editorial = note(blocks[1], 'editorialNotes', true);
  function datedBlock(raw: unknown, topic: 'referencesInText' | 'amendments') {
    const block = element(raw, 'note'), blockId = id(block);
    attr(block, { '@_id': blockId, '@_topic': topic,
      '@_style': topic === 'referencesInText' ? '-uslm-lc:I75' : '-uslm-lc:I74' });
    const parts = structural(block.children, true);
    need(parts.length === 2, 'unsupported dated editorial block');
    const heading = element(parts[0], 'heading');
    attr(heading, { '@_class': 'centered smallCaps' });
    const p = element(parts[1], 'p');
    attr(p, { '@_class': 'indent0', '@_style': '-uslm-lc:I21' });
    let dates = 0;
    const paragraph: LiteralNoteRun[] = topic === 'referencesInText'
      ? [{ kind: 'text', text: literal(p.children) }]
      : p.children.map(rawRun => {
        if (Object.hasOwn(obj(rawRun), '#text')) return { kind: 'text', text: literal([rawRun]) };
        dates++;
        return sourceDate(rawRun);
      });
    if (topic === 'amendments') {
      const expectedDates = blocks.length === 4 ? 1 : 2;
      need(dates === expectedDates && paragraph.length === 2 * expectedDates + 1 &&
        paragraph.every((run, i) => i % 2 === 1 ? run.kind === 'date'
          : run.kind === 'text' && /[^ \t\r\n]/.test(run.text)),
      'unsupported dated amendment text/date sequence');
    }
    return { id: blockId, topic, publisherRole: null,
      heading: { level: 4 as const, text: literal(heading.children), strong: false }, paragraph };
  }
  const references = blocks.length === 4 ? datedBlock(blocks[2], 'referencesInText') : null;
  const amendment = datedBlock(blocks[blocks.length - 1], 'amendments');
  const notes = references ? [derivation, editorial, references, amendment] : [derivation, editorial, amendment];
  const ids = [id(owner), wrapperId, ...notes.map(part => part.id)];
  need(new Set(ids).size === ids.length, 'duplicate dated editorial Notes ID');
  noSourceIdCollision([detachedOwner], ids);
  return { wrapper: wrapperId, notes };
}
