import { createHash } from 'node:crypto';
import { err, ok, type Result } from '@civic-source/types';
import { buildSectionPath, generateSectionBody, SectionStatusSchema, type SectionStatus } from './markdown-generator.js';
import { parseUslmXml } from './parser.js';
import { assertOwnerNamespaces, OWNED_CONTAINERS, OWNED_EDITORIAL } from './owned-namespace.js';
import { extractTextFromNodes, findElements, getElementName } from './xml-utils.js';

type Element = ReturnType<typeof findElements>[number];
type SourceOwner = {
  identifier: string;
  publisherId: string;
  chapterIdentifier: string | null;
  label: string;
  status: SectionStatus;
  statusEvidence: 'publisher-attribute' | 'unmarked';
};
type NoticeOwner = SourceOwner & { kind: 'range' | 'list'; members: string[] };
export type OwnedTitle = {
  provenance: OwnedTitleOptions;
  sections: OwnedSection[];
  notices: Array<{ owner: NoticeOwner; bodyMarkdown: string }>;
};
export type OwnedSection = { owner: SourceOwner; bodyMarkdown: string } & (
  { routeState: 'chapter'; path: string } | { routeState: 'chapterless'; path: null }
);
export type OwnedTitleOptions = { title: string; release: string; generatedAt: string; sourceSha256: string };

const TOKEN = '[0-9][A-Za-z0-9]*(?:[-–][A-Za-z0-9]+)*';
const COORDINATE = new RegExp(`^${TOKEN}$`);
const RANGE = new RegExp(`^(${TOKEN})\\.\\.\\.(${TOKEN})$`);
const ANCESTRY = new Map([
  ['subtitle', 'st'], ['part', 'pt'], ['subpart', 'spt'], ['subchapter', 'sch'], ['division', 'div'],
]);

function one(children: unknown[], name: string): Element {
  const matches = findElements(children, name);
  if (matches.length !== 1 || !matches[0]) throw new Error(`Expected one publisher ${name}`);
  return matches[0];
}

function sourceTitle(xml: string, options: OwnedTitleOptions, candidate?: CandidateAncestry, typedOwner?: string): Element {
  if (!/^[1-9][0-9]*[a-z]?$/.test(options.title) || !/^PL [0-9]+-[0-9]+(?:not[0-9]+)*$/.test(options.release)) {
    throw new Error('Expected exact title and release coordinates');
  }
  if (new Date(options.generatedAt).toISOString() !== options.generatedAt) throw new Error('Expected fixed generation timestamp');
  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml)) throw new Error('DTD and entity declarations are prohibited');
  if (createHash('sha256').update(xml).digest('hex') !== options.sourceSha256) throw new Error('Pinned source digest mismatch');
  assertOwnerNamespaces(xml, typedOwner);
  const parsed = parseUslmXml(xml);
  if (!parsed.ok) throw parsed.error;
  const doc = one(parsed.value.root, 'uscDoc');
  const publication = one(one(doc.children, 'meta').children, 'docPublicationName');
  if (extractTextFromNodes(publication.children) !== `Online@${options.release.slice(3)}`) throw new Error('Publisher release mismatch');
  const main = one(doc.children, 'main');
  const title = one(main.children, 'title');
  if (title.attrs['@_identifier'] !== `/us/usc/t${options.title}` || one(title.children, 'num').attrs['@_value'] !== options.title) {
    throw new Error('Publisher title mismatch');
  }
  if (candidate) {
    for (const authenticated of [doc, main, title]) trackCandidateObject(authenticated, candidate, false);
  }
  return title;
}

function sectionOwner(el: Element, title: string, chapter: Chapter | null): SourceOwner {
  const identifier = el.attrs['@_identifier'] ?? '';
  const publisherId = el.attrs['@_id'] ?? '';
  const label = one(el.children, 'num').attrs['@_value'] ?? '';
  const stated = el.attrs['@_status'];
  const status = SectionStatusSchema.safeParse(stated ?? 'active');
  if (!identifier.startsWith(`${title}/s`) || !label || !publisherId || !status.success) {
    throw new Error(`Unsupported publisher owner or status: ${identifier}`);
  }
  return { identifier, publisherId, label, status: status.data, chapterIdentifier: chapter?.identifier ?? null,
    statusEvidence: stated === undefined ? 'unmarked' : 'publisher-attribute' };
}

function group(owner: SourceOwner, prefix: string): NoticeOwner {
  if (owner.status === 'active') throw new Error(`Active grouped or unsupported owner: ${owner.identifier}`);
  const suffix = owner.identifier.slice(prefix.length);
  const span = RANGE.exec(suffix);
  if (span?.[1] && span[2] && [`${span[1]} to ${span[2]}`, `${span[1]} through ${span[2]}`].includes(owner.label)) {
    return { ...owner, kind: 'range', members: [span[1], span[2]] };
  }
  const ids = owner.identifier.split(' ');
  const members = ids.map((id) => id.startsWith(prefix) ? id.slice(prefix.length) : '');
  if (members.length > 1 && members.every((label) => COORDINATE.test(label))
      && new Set(members).size === members.length && members.join(', ') === owner.label) {
    return { ...owner, kind: 'list', members };
  }
  throw new Error(`Unsupported grouped publisher coordinate: ${owner.identifier}`);
}

type Chapter = { identifier: string; number: string };
type Ancestor = readonly [role: string, identifier: string, publisherId: string];
type Context = { parent: string; chapter: Chapter | null; ancestors?: readonly Ancestor[] };
type CandidateAncestry = {
  ids: Set<string>; groupingIds: Set<string>;
  coordinates: Set<string>; groupingCoordinates: Set<string>;
};

function trackCandidateObject(element: Element, index: CandidateAncestry, grouping: boolean): void {
  const id = element.attrs['@_id'];
  const coordinate = element.attrs['@_identifier'];
  if (id) {
    if (index.ids.has(id) && (grouping || index.groupingIds.has(id))) {
      throw new Error(`Duplicate publisher grouping ID: ${id}`);
    }
    index.ids.add(id);
    if (grouping) index.groupingIds.add(id);
  }
  if (coordinate) {
    if (index.coordinates.has(coordinate) && (grouping || index.groupingCoordinates.has(coordinate))) {
      throw new Error(`Duplicate publisher grouping coordinate: ${coordinate}`);
    }
    index.coordinates.add(coordinate);
    if (grouping) index.groupingCoordinates.add(coordinate);
  }
}
type SourceEntry = { element: Element; chapter: Chapter | null; ancestors?: readonly Ancestor[] };
type TitleState = Omit<OwnedTitle, 'provenance'> & { ids: Set<string>; destinations: Set<string>; noticesSeen: Set<string> };

const GROUP_LEVEL_CHILDREN = new Set(['heading', 'section', 'part']);
const PUBLISHER_GROUP_ID = /^id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function candidateGrouping(kind: string, element: Element, ctx: Context): Context | undefined {
  const identifier = element.attrs['@_identifier'];
  if (kind === 'level') {
    const clean = element.children.every(node => {
      const role = getElementName(node);
      return role ? GROUP_LEVEL_CHILDREN.has(role) : !extractTextFromNodes([node]).trim();
    });
    if (!ctx.chapter || identifier !== undefined || element.attrs['@_status'] !== undefined
        || !PUBLISHER_GROUP_ID.test(element.attrs['@_id'] ?? '') || !clean
        || !extractTextFromNodes(one(element.children, 'heading').children).trim()) {
      throw new Error('Unsupported publisher heading-only level');
    }
    // It groups display, not citation coordinates or chapter identity.
    return ctx;
  }
  if (kind === 'division' && identifier?.startsWith(`${ctx.parent}/d`) && !identifier.startsWith(`${ctx.parent}/div`)) {
    const coordinate = one(element.children, 'num').attrs['@_value'] ?? '';
    if (!ctx.chapter || element.attrs['@_status'] !== undefined
        || !/^[A-Za-z0-9][A-Za-z0-9–-]*$/.test(coordinate)
        || !PUBLISHER_GROUP_ID.test(element.attrs['@_id'] ?? '')
        || identifier !== `${ctx.parent}/d${coordinate}`) {
      throw new Error(`Publisher division coordinate mismatch: ${identifier}`);
    }
    return { ...ctx, parent: identifier };
  }
  return undefined;
}

function containerContext(kind: string, element: Element, ctx: Context, candidate?: CandidateAncestry): Context {
  if (candidate) {
    const qualified = candidateGrouping(kind, element, ctx);
    trackCandidateObject(element, candidate, qualified !== undefined);
    if (qualified) return qualified;
  }
  const identifier = element.attrs['@_identifier'] ?? '';
  if (kind === 'chapter') {
    const number = one(element.children, 'num').attrs['@_value'] ?? '';
    if (!COORDINATE.test(number) || identifier !== `${ctx.parent}/ch${number}`) throw new Error(`Publisher chapter mismatch: ${identifier}`);
    return { parent: identifier, chapter: { identifier, number } };
  }
  const segment = ANCESTRY.get(kind);
  const prefix = `${ctx.parent}/${segment ?? ''}`;
  if (!identifier.startsWith(prefix) || identifier === prefix || !/^[A-Za-z0-9–-]+$/.test(identifier.slice(prefix.length))) {
    throw new Error(`Unsupported publisher ancestry: ${identifier}`);
  }
  return { ...ctx, parent: identifier };
}

function* sections(nodes: unknown[], ctx: Context, candidate?: CandidateAncestry): Generator<SourceEntry> {
  for (const node of nodes) {
    const kind = getElementName(node);
    if (!kind || OWNED_EDITORIAL.has(kind)) continue;
    const el = findElements([node], kind)[0];
    if (!el) continue;
    if (kind === 'section') {
      if (candidate) trackCandidateObject(el, candidate, false);
      yield { element: el, chapter: ctx.chapter, ...(ctx.ancestors ? { ancestors: ctx.ancestors } : {}) };
    } else if (OWNED_CONTAINERS.has(kind)) {
      const next = containerContext(kind, el, ctx, candidate);
      if (ctx.ancestors) next.ancestors = [...ctx.ancestors,
        [kind, el.attrs['@_identifier'] ?? '', el.attrs['@_id'] ?? '']];
      yield* sections(el.children, next, candidate);
    }
  }
}

function entryToOutput(entry: SourceEntry, title: string, options: OwnedTitleOptions, state: TitleState): void {
  const owner = sectionOwner(entry.element, title, entry.chapter);
  if (state.ids.has(owner.publisherId)) throw new Error(`Duplicate publisher id: ${owner.publisherId}`);
  state.ids.add(owner.publisherId);
  const prefix = `${title}/s`;
  const label = owner.identifier.slice(prefix.length);
  if (!COORDINATE.test(label) || label !== owner.label) {
    const grouped = group(owner, prefix);
    const noticeKey = JSON.stringify([grouped.chapterIdentifier, grouped.identifier]);
    if (state.noticesSeen.has(noticeKey)) throw new Error(`Duplicate notice identity: ${grouped.identifier}`);
    state.noticesSeen.add(noticeKey);
    state.notices.push({ owner: grouped, bodyMarkdown: generateSectionBody(entry.element.children) });
    return;
  }
  const bodyMarkdown = generateSectionBody(entry.element.children);
  if (!entry.chapter) {
    state.sections.push({ owner, path: null, routeState: 'chapterless', bodyMarkdown });
    return;
  }
  const chapter = entry.chapter.number.replaceAll('–', '-');
  const path = buildSectionPath(options.title, chapter, label.replaceAll('–', '-'));
  const routeKey = path.toLowerCase();
  if (state.destinations.has(routeKey)) throw new Error(`Duplicate statute destination: ${path}`);
  state.destinations.add(routeKey);
  state.sections.push({ owner, path, routeState: 'chapter', bodyMarkdown });
}

/** Compile admitted owners separately from editorial groups. Does not publish data. */
export function compileOwnedTitle(xml: string, options: OwnedTitleOptions): Result<OwnedTitle> {
  return compile(xml, options);
}

/** Dormant, explicit route-ancestry experiment; not source fidelity or publication admission. */
export function compileOwnedTitleCandidateAncestry(
  xml: string,
  options: OwnedTitleOptions,
): Result<OwnedTitle & { candidateOnly: true; releaseEligible: false }> {
  const result = compile(xml, options, {
    ids: new Set(), groupingIds: new Set(), coordinates: new Set(), groupingCoordinates: new Set(),
  });
  return result.ok ? ok({ ...result.value, candidateOnly: true, releaseEligible: false }) : result;
}

function compile(xml: string, options: OwnedTitleOptions, candidate?: CandidateAncestry): Result<OwnedTitle> {
  try {
    const title = sourceTitle(xml, options, candidate);
    const identifier = `/us/usc/t${options.title}`;
    const state: TitleState = { ids: new Set(), destinations: new Set(), noticesSeen: new Set(), sections: [], notices: [] };
    for (const entry of sections(title.children, { parent: identifier, chapter: null }, candidate)) entryToOutput(entry, identifier, options, state);
    if (state.ids.size === 0) throw new Error('Publisher title has no admitted sections or notices');
    return ok({ provenance: { ...options }, sections: state.sections, notices: state.notices });
  } catch (error: unknown) {
    return err(error instanceof Error ? error : new Error(String(error)));
  }
}

/** Bounded dormant admission trace against an independently sealed v1 inventory.
 * Three expected SHA-256 pins come from trusted caller context: source XML,
 * publisher inventory, and (optionally) a typed notice receipt bound to both.
 * A receipt corroborates one owner/model, not edition or publication authority.
 * Identity is not source fidelity, rendering approval, or publication authority.
 */
export type OwnedTitleAdmissionTrace = {
  candidateOnly: true;
  releaseEligible: false;
  title: string;
  release: string;
  sourceSha256: string;
  manifestSha256: string;
  typedNotice?: TypedNotice;
  records: Array<{
    publisherId: string;
    identifier: string;
    state: 'identity-only' | 'held' | 'typed-notice-only';
    reason: 'typed-grouped-disposition-required' | 'typed-nonoperative-disposition-required' | 'chapterless-routing-required' | null;
  }>;
};

const TRACE_MAX_BYTES = 2 * 1024 * 1024; // deliberate small-title profile only
const TRACE_MAX_INVENTORY_BYTES = 128 * 1024;
const TRACE_MAX_OWNERS = 256;
const SHA256 = /^[a-f0-9]{64}$/;

function exactObject(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)
      || Object.keys(value).sort().join('\0') !== [...keys].sort().join('\0')) {
    throw new Error('Unsupported exact publisher inventory object');
  }
  return value as Record<string, unknown>;
}

function checkTraceIds(title: Element): void {
  const ids = new Set<string>();
  const stack = [{ element: title, depth: 1 }];
  let count = 0;
  while (stack.length) {
    const next = stack.pop();
    if (!next) break;
    const { element, depth } = next;
    count += element.children.length;
    if (count > 100_000 || depth > 64) throw new Error('Bounded trace source-tree limit');
    const id = element.attrs['@_id'];
    if (id) {
      if (ids.has(id)) throw new Error(`Duplicate publisher UUID in complete title: ${id}`);
      ids.add(id);
    }
    for (const node of element.children) {
      const kind = getElementName(node);
      if (!kind) continue;
      const child = findElements([node], kind)[0];
      if (!child) throw new Error('Unexpected publisher tree token');
      stack.push({ element: child, depth: depth + 1 });
    }
  }
}

const TRACE_FIELDS = ['publisherId', 'identifier', 'chapterIdentifier', 'label', 'sourceStatus',
  'disposition', 'members', 'path'] as const;

export function traceOwnedTitleAdmission(
  xml: string,
  options: OwnedTitleOptions,
  independentInventory: string,
  expectedManifestSha256: string,
  independentlyIssuedNotice?: { json: string; sha256: string },
): Result<OwnedTitleAdmissionTrace> {
  try {
    if (Buffer.byteLength(xml) > TRACE_MAX_BYTES || Buffer.byteLength(independentInventory) > TRACE_MAX_INVENTORY_BYTES) {
      throw new Error('Bounded title-admission byte limit');
    }
    if (!SHA256.test(expectedManifestSha256)
        || createHash('sha256').update(independentInventory).digest('hex') !== expectedManifestSha256) {
      throw new Error('Independent publisher inventory digest mismatch');
    }
    const manifest = exactObject(JSON.parse(independentInventory) as unknown,
      ['schema', 'title', 'release', 'sourceSha256', 'records']);
    if (manifest.schema !== 'usct.publisher-owner-inventory/v1' || manifest.title !== options.title
        || manifest.release !== options.release || manifest.sourceSha256 !== options.sourceSha256
        || !Array.isArray(manifest.records) || !manifest.records.length || manifest.records.length > TRACE_MAX_OWNERS) {
      throw new Error('Independent publisher inventory scope mismatch');
    }
    const noticeReceipt = independentlyIssuedNotice ? readNoticeReceipt(independentlyIssuedNotice, options.sourceSha256, expectedManifestSha256) : undefined;
    let typedNotice: TypedNotice | undefined;
    const title = sourceTitle(xml, options, undefined, noticeReceipt?.owner);
    checkTraceIds(title);
    const identifier = `/us/usc/t${options.title}`;
    const prefix = `${identifier}/s`;
    const records: OwnedTitleAdmissionTrace['records'] = [];
    const paths = new Set<string>();
    const atomic = new Set<string>();
    const ancestry: Context = { parent: identifier, chapter: null };
    if (noticeReceipt) ancestry.ancestors = [['title', identifier, title.attrs['@_id'] ?? '']];
    for (const entry of sections(title.children, ancestry)) {
      const source = sectionOwner(entry.element, identifier, entry.chapter);
      const index = records.length;
      if (index >= manifest.records.length) throw new Error('Additional publisher owner outside manifest');
      const expected = exactObject(manifest.records[index], TRACE_FIELDS);
      const label = source.identifier.slice(prefix.length);
      const grouped = COORDINATE.test(label) && label === source.label ? null : group(source, prefix);
      const chapter = entry.chapter?.number.replaceAll('–', '-');
      // Recompute only to compare the preexisting external inventory; never output a route.
      const path = !grouped && chapter ? buildSectionPath(options.title, chapter, label.replaceAll('–', '-')) : null;
      const disposition = grouped?.kind ?? (chapter ? 'chapter' : 'chapterless');
      const members = grouped?.members ?? null;
      const actual = {
        publisherId: source.publisherId, identifier: source.identifier, chapterIdentifier: source.chapterIdentifier,
        label: source.label, sourceStatus: source.statusEvidence === 'unmarked' ? null : source.status,
        disposition, members, path,
      };
      if (TRACE_FIELDS.some((key) => JSON.stringify(actual[key]) !== JSON.stringify(expected[key]))) {
        throw new Error(`Independent manifest owner identity or role mismatch at ordinal ${index}`);
      }
      const atomicKey = JSON.stringify([source.chapterIdentifier, source.identifier]);
      if (atomic.has(atomicKey)) throw new Error('Duplicate atomic owner identity');
      atomic.add(atomicKey);
      if (path) {
        const key = path.toLowerCase();
        if (paths.has(key)) throw new Error('Duplicate ordinary destination in title trace');
        paths.add(key);
      }
      const reason = grouped ? 'typed-grouped-disposition-required' : source.status !== 'active'
        ? 'typed-nonoperative-disposition-required' : path ? null : 'chapterless-routing-required';
      if (noticeReceipt?.owner === source.publisherId) {
        if (grouped?.kind !== 'list' || grouped.status !== 'repealed' || grouped.members.length !== 2) {
          throw new Error('Unsupported typed notice disposition');
        }
        typedNotice = qualifyTypedNotice(entry, grouped, noticeReceipt);
        records.push({ publisherId: source.publisherId, identifier: source.identifier, state: 'typed-notice-only', reason: null });
      } else {
        records.push({ publisherId: source.publisherId, identifier: source.identifier, state: reason ? 'held' : 'identity-only', reason });
      }
    }
    if (records.length !== manifest.records.length) throw new Error('Missing publisher owner in manifest reconciliation');
    if (noticeReceipt && !typedNotice) throw new Error('Independently reviewed notice owner missing');
    return ok({ candidateOnly: true, releaseEligible: false, title: options.title, release: options.release,
      sourceSha256: options.sourceSha256, manifestSha256: expectedManifestSha256, records,
      ...(typedNotice ? { typedNotice } : {}) });
  } catch (error: unknown) {
    return err(error instanceof Error ? error : new Error(String(error)));
  }
}

type NoticeAtom =
  | { kind: 'text'; text: string }
  | { kind: 'date'; date: string; text: string }
  | { kind: 'inert-locator'; locator: string; text: string };
type TypedNotice = {
  owner: string;
  identifier: string;
  status: 'repealed';
  ancestors: readonly Ancestor[];
  number: NoticeAtom[];
  heading: NoticeAtom[];
  wrapper: string;
  notes: Array<{ id: string; topic: 'removalDescription'; runs: NoticeAtom[] }>;
  searchEligible: false;
};
type NoticeReceipt = { owner: string; ancestors: unknown; modelSha256: string };

function readNoticeReceipt(
  receipt: { json: string; sha256: string },
  sourceSha256: string,
  publisherInventorySha256: string,
): NoticeReceipt {
  if (Buffer.byteLength(receipt.json) > 8192 || !SHA256.test(receipt.sha256)
      || createHash('sha256').update(receipt.json).digest('hex') !== receipt.sha256) {
    throw new Error('Independent typed notice receipt digest mismatch');
  }
  const r = exactObject(JSON.parse(receipt.json) as unknown, ['owner', 'ancestors', 'modelSha256', 'sourceSha256', 'publisherInventorySha256']);
  if (r.sourceSha256 !== sourceSha256 || r.publisherInventorySha256 !== publisherInventorySha256) {
    throw new Error('Typed notice receipt source or inventory binding mismatch');
  }
  if (typeof r.owner !== 'string' || !PUBLISHER_GROUP_ID.test(r.owner) || !Array.isArray(r.ancestors)
      || r.ancestors.length < 2 || r.ancestors.length > 8 || typeof r.modelSha256 !== 'string'
      || !SHA256.test(r.modelSha256)) throw new Error('Independent typed notice receipt invalid');
  return { owner: r.owner, ancestors: r.ancestors, modelSha256: r.modelSha256 };
}

function directNoticeChildren(node: Element): string[] {
  const tags: string[] = [];
  for (const c of node.children) {
    const kind = getElementName(c);
    if (kind) tags.push(kind);
    else if ((textToken(c) ?? '\u0000').trim()) throw new Error('Unclassified notice block mixed content');
  }
  return tags;
}

function textToken(node: unknown): string | undefined {
  if (node !== null && typeof node === 'object' && Object.keys(node).length === 1 && '#text' in node
      && typeof node['#text'] === 'string') return node['#text'];
  return undefined;
}

function noticeAtoms(node: Element, roles: readonly string[]): NoticeAtom[] {
  if (node.children.length > 40) throw new Error('Bounded notice atom count');
  const observed: string[] = [];
  const parts: NoticeAtom[] = [];
  for (const n of node.children) {
    const text = textToken(n);
    if (text !== undefined) {
      if (text) parts.push({ kind: 'text', text });
      continue;
    }
    const kind = getElementName(n);
    const leaf = kind ? findElements([n], kind)[0] : undefined;
    if (!leaf || !kind || leaf.children.length !== 1 || Object.keys(leaf.attrs).length !== 1) {
      throw new Error('Unsupported notice inline atom');
    }
    const leafText = textToken(leaf.children[0]);
    if (!leafText?.trim()) throw new Error('Empty notice inline atom');
    observed.push(kind);
    const locator = leaf.attrs['@_href'];
    const date = leaf.attrs['@_date'];
    if (kind === 'ref' && locator && /^\/us\/[A-Za-z0-9./-]{1,192}$/.test(locator)
        && !locator.slice(1).split('/').some(part => !part || part === '..' || part === '.')) {
      parts.push({ kind: 'inert-locator', locator, text: leafText });
    } else if (kind === 'date' && date && /^\d{4}-\d{2}-\d{2}$/.test(date)
        && !Number.isNaN(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date) {
      parts.push({ kind: 'date', date, text: leafText });
    } else throw new Error('Incompatible notice inline atom');
  }
  if (observed.join(',') !== roles.join(',')) throw new Error('Unexpected notice inline role order');
  return parts;
}

function qualifyTypedNotice(entry: SourceEntry, owner: NoticeOwner, receipt: NoticeReceipt): TypedNotice {
  const ancestors = entry.ancestors;
  if (!ancestors || ancestors.some(row => !PUBLISHER_GROUP_ID.test(row[2]))
      || JSON.stringify(ancestors) !== JSON.stringify(receipt.ancestors)) {
    throw new Error('Independent complete notice ancestry mismatch');
  }
  if (directNoticeChildren(entry.element).join(',') !== 'num,heading,notes') {
    throw new Error('Unsupported typed notice direct body');
  }
  const wrapper = one(entry.element.children, 'notes');
  const id = wrapper.attrs['@_id'] ?? '';
  if (!PUBLISHER_GROUP_ID.test(id) || wrapper.attrs['@_type'] !== 'uscNote'
      || directNoticeChildren(wrapper).join(',') !== 'note,note') throw new Error('Unsupported typed notice wrapper');
  const notes = findElements(wrapper.children, 'note').map(note => {
    const id = note.attrs['@_id'] ?? '';
    if (!PUBLISHER_GROUP_ID.test(id) || note.attrs['@_topic'] !== 'removalDescription'
        || note.attrs['@_role'] !== undefined || directNoticeChildren(note).join(',') !== 'p') {
      throw new Error('Unsupported typed removal note');
    }
    return { id, topic: 'removalDescription' as const, runs: noticeAtoms(one(note.children, 'p'), ['ref', 'ref']) };
  });
  const model: TypedNotice = {
    owner: owner.publisherId, identifier: owner.identifier, status: 'repealed', ancestors,
    number: noticeAtoms(one(entry.element.children, 'num'), []),
    heading: noticeAtoms(one(entry.element.children, 'heading'), ['ref', 'date', 'ref']),
    wrapper: id, notes, searchEligible: false,
  };
  if (createHash('sha256').update(JSON.stringify(model)).digest('hex') !== receipt.modelSha256) {
    throw new Error('Independent exact typed notice atoms mismatch');
  }
  return model;
}
