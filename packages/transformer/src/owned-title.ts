import { decodeDetachedOwner } from './owned-owner-frame.js';
import { admitTwoPublicationCredit } from './candidate-two-publication-credit.js';
import { createHash } from 'node:crypto';
import { checkEditorialQuoteAuthority, projectEditorialQuoteOwner, type QuoteOwnerProjection, type QuoteTitleAuthority } from './owned-editorial-quotes.js';
import { err, ok, type Result } from '@civic-source/types';
import { buildSectionPath, generateSectionBody, SectionStatusSchema, type SectionStatus } from './markdown-generator.js';
import { projectMixedOrderedNotesChildren, projectOrderedNotesChildren, type CandidateNotes } from './candidate-typed-notes.js';
import { parseUslmXml } from './parser.js';
import { assertOwnerNamespaces, compositeOwnerDirectRoles, OWNED_CONTAINERS, OWNED_EDITORIAL, type TypedOwnerNamespaceScope } from './owned-namespace.js';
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

function sourceTitle(xml: string, options: OwnedTitleOptions, candidate?: CandidateAncestry,
  typedScope?: TypedOwnerNamespaceScope): Element {
  if (!/^[1-9][0-9]*[a-z]?$/.test(options.title) || !/^PL [0-9]+-[0-9]+(?:not[0-9]+)*$/.test(options.release)) {
    throw new Error('Expected exact title and release coordinates');
  }
  if (new Date(options.generatedAt).toISOString() !== options.generatedAt) throw new Error('Expected fixed generation timestamp');
  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml)) throw new Error('DTD and entity declarations are prohibited');
  if (createHash('sha256').update(xml).digest('hex') !== options.sourceSha256) throw new Error('Pinned source digest mismatch');
  assertOwnerNamespaces(xml, typedScope);
  const parsed = parseUslmXml(xml);
  if (!parsed.ok) throw parsed.error;
  const doc = one(parsed.value.root, 'uscDoc');
  if (typedScope?.profile === 'complete-ordered-notes') checkTraceIds(doc);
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

/**
 * Observes direct publisher editorial role slots after sourceTitle authenticates the pinned
 * document. Ordinals count all direct elements, not text, comments, or processing instructions.
 * This is neither a Notes projection nor a claim of owner or cross-edition equivalence.
 */
export function observeOwnedTitleDirectEditorialRoles(xml: string, options: OwnedTitleOptions): Result<{
  candidateOnly: true;
  releaseEligible: false;
  title: string;
  release: string;
  sourceSha256: string;
  roles: Array<{ elementOrdinal: number; role: 'note' | 'notes' }>;
}> {
  try {
    if (Buffer.byteLength(xml) > TRACE_MAX_BYTES) throw new Error('Bounded title-admission byte limit');
    const title = sourceTitle(xml, options);
    const roles: Array<{ elementOrdinal: number; role: 'note' | 'notes' }> = [];
    let elementOrdinal = 0;
    for (const node of title.children) {
      const name = getElementName(node);
      if (!name || name.startsWith('#') || name.startsWith('?')) continue;
      if (name === 'note' || name === 'notes') {
        if (roles.length >= 1024) throw new Error('Bounded direct editorial role limit');
        roles.push({ elementOrdinal, role: name });
      }
      elementOrdinal += 1;
    }
    return ok({ candidateOnly: true, releaseEligible: false, title: options.title, release: options.release,
      sourceSha256: options.sourceSha256, roles });
  } catch (error: unknown) {
    return err(error instanceof Error ? error : new Error(String(error)));
  }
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

// Pure placement shared by the recovered whole-title compile and the checked
// inventory join. A SourceEntry still only comes from the authenticated walk.
function sourceEntryPlacement(owner: SourceOwner, chapter: Chapter | null, title: string, titleNumber: string) {
  const prefix = `${title}/s`;
  const label = owner.identifier.slice(prefix.length);
  const grouped = COORDINATE.test(label) && label === owner.label ? null : group(owner, prefix);
  const chapterNumber = chapter?.number.replaceAll('–', '-');
  const path = !grouped && chapterNumber
    ? buildSectionPath(titleNumber, chapterNumber, label.replaceAll('–', '-')) : null;
  return { grouped, path, disposition: grouped?.kind ?? (chapterNumber ? 'chapter' : 'chapterless') };
}

function entryToOutput(entry: SourceEntry, title: string, options: OwnedTitleOptions, state: TitleState): void {
  const owner = sectionOwner(entry.element, title, entry.chapter);
  if (state.ids.has(owner.publisherId)) throw new Error(`Duplicate publisher id: ${owner.publisherId}`);
  state.ids.add(owner.publisherId);
  const { grouped, path } = sourceEntryPlacement(owner, entry.chapter, title, options.title);
  if (grouped) {
    const noticeKey = JSON.stringify([grouped.chapterIdentifier, grouped.identifier]);
    if (state.noticesSeen.has(noticeKey)) throw new Error(`Duplicate notice identity: ${grouped.identifier}`);
    state.noticesSeen.add(noticeKey);
    state.notices.push({ owner: grouped, bodyMarkdown: generateSectionBody(entry.element.children) });
    return;
  }
  const bodyMarkdown = generateSectionBody(entry.element.children);
  if (path === null) {
    state.sections.push({ owner, path: null, routeState: 'chapterless', bodyMarkdown });
    return;
  }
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
  compositeOwner?: CompositeOwner;
  typedNotice?: TypedNotice;
  typedOperatives?: TypedOperative[];
  typedEditorialQuotes?: QuoteOwnerProjection[];
  orderedNotes?: Array<{ publisherId: string; status: 'complete'; document: CompleteNotes } | { publisherId: string; status: 'held'; reason: 'no-independent-complete-wrapper-proof' }>;

  records: Array<{
    publisherId: string;
    identifier: string;
    state: 'identity-only' | 'held' | 'typed-notice-only' | 'typed-operative-only';
    reason: 'typed-grouped-disposition-required' | 'typed-nonoperative-disposition-required' | 'chapterless-routing-required' | null;
  }>;
};

const COMPOSITE_MAX_BYTES = 24 * 1024;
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

export type EditorialTitleTraceProfile =
  | { profile: 'partial-editorial-quotes' | 'partial-inline-editorial-reference-quotes'; receipt: QuoteTitleAuthority }
  | { profile: 'complete-ordered-notes'; receipt: QuoteTitleAuthority };
type CompositeOwnerTraceOption = {
  profile: 'private-composite-owner-v1';
  receiptJson: string;
  /** Separately held by trusted caller, never read from receiptJson. */
  expectedReceiptSha256: string;
};
type ReadTraceProfile = EditorialTitleTraceProfile
  | { profile: 'private-composite-owner-v1'; receipt: QuoteTitleAuthority };

function readEditorialTitleTraceProfile(value: unknown): ReadTraceProfile {
  if (value === null || typeof value !== 'object') throw new Error('Invalid typed editorial profile');
  if (!Object.hasOwn(value, 'profile')) {
    // Preserve #497's existing seventh-argument receipt form without adding another positional flag.
    return { profile: 'partial-editorial-quotes', receipt: requireEditorialReceipt(value) };
  }
  if ('profile' in value && value.profile === 'private-composite-owner-v1') {
    const c = exactObject(value, ['profile', 'receiptJson', 'expectedReceiptSha256']);
    if (typeof c.receiptJson !== 'string' || typeof c.expectedReceiptSha256 !== 'string') {
      throw new Error('Invalid detached composite authority scalars');
    }
    return { profile: 'private-composite-owner-v1', receipt: {json:c.receiptJson, sha256:c.expectedReceiptSha256} };
  }
  const pair = exactObject(value, ['profile', 'receipt']);
  if (pair.profile !== 'partial-editorial-quotes' && pair.profile !== 'partial-inline-editorial-reference-quotes' && pair.profile !== 'complete-ordered-notes') {
    throw new Error('Unknown typed editorial profile');
  }
  return { profile: pair.profile, receipt: requireEditorialReceipt(pair.receipt) };
}

function requireEditorialReceipt(value: unknown): QuoteTitleAuthority {
  const pair = exactObject(value, ['json', 'sha256']);
  if (typeof pair.json !== 'string' || typeof pair.sha256 !== 'string') {
    throw new Error('Invalid typed editorial receipt scalars');
  }
  return { json: pair.json, sha256: pair.sha256 };
}

/**
 * Candidate trace only, not issuer authentication. An external caller MUST independently pin the
 * raw operative-receipt SHA-256 before passing the pair here. The new optional receipt uses the
 * exact compact UTF-8 JSON.stringify representation (no BOM, indentation or trailing newline);
 * model hashes use the field insertion order in qualifyTypedOperative and original array order.
 * Existing inventory and notice receipt byte formats are unchanged. The editorial slot accepts
 * one explicit tagged profile (or the existing partial-quote receipt); no mode authenticates its issuer.
 */
export function traceOwnedTitleAdmission(
  xml: string,
  options: OwnedTitleOptions,
  independentInventory: string,
  expectedManifestSha256: string,
  independentlyIssuedNotice?: { json: string; sha256: string },
  independentlyIssuedOperatives?: { json: string; sha256: string },
  editorialOption?: QuoteTitleAuthority | EditorialTitleTraceProfile | CompositeOwnerTraceOption,
  ...unexpected: never[]
): Result<OwnedTitleAdmissionTrace> {
  try {
    if (unexpected.length || [independentlyIssuedNotice, independentlyIssuedOperatives, editorialOption]
      .filter((value) => value !== undefined).length > 1) throw new Error('Separate typed candidate decisions required');
    const editorial = editorialOption === undefined ? undefined : readEditorialTitleTraceProfile(editorialOption);
    const inlineEditorialQuotes = editorial?.profile === 'partial-inline-editorial-reference-quotes';
    const independentlyIssuedEditorialQuotes = editorial?.profile === 'partial-editorial-quotes'
      || editorial?.profile === 'partial-inline-editorial-reference-quotes' ? editorial.receipt : undefined;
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
    const operativeReceipts = independentlyIssuedOperatives ?
      readOperativeReceipts(independentlyIssuedOperatives, options.sourceSha256, expectedManifestSha256) : undefined;
    const notePins = editorial?.profile === 'complete-ordered-notes' ? readOrderedNotesPins(editorial.receipt,
      options, expectedManifestSha256) : undefined;
    const composite = editorial?.profile === 'private-composite-owner-v1'
      ? readCompositeOwnerExpected(editorial.receipt, options, expectedManifestSha256) : undefined;
    let compositeOwner: CompositeOwner | undefined;
    const orderedNotes: NonNullable<OwnedTitleAdmissionTrace['orderedNotes']> = [];
    let completeNotesCount = 0;
    const typedEditorialQuotes: QuoteOwnerProjection[] = [];
    const typedOperatives: TypedOperative[] = [];
    let typedNotice: TypedNotice | undefined;
    const scope: TypedOwnerNamespaceScope | undefined = composite ? { profile: 'private-composite-owner-v1', owner: composite.owner,
      ...(composite.nativeForest ? { nativeForest: composite.nativeForest.profile } : {}) }
      : noticeReceipt ? { profile: 'notice', owner: noticeReceipt.owner }
      : operativeReceipts ? { profile: 'operative', owners: new Set(operativeReceipts.keys()) }
      : notePins ? { profile: 'complete-ordered-notes', owners: new Set(notePins.keys()) }
      : independentlyIssuedEditorialQuotes ? { profile: 'partial-editorial-quotes' } : undefined;
    const title = sourceTitle(xml, options, undefined, scope);
    if (!notePins) checkTraceIds(title);
    const identifier = `/us/usc/t${options.title}`;
    const records: OwnedTitleAdmissionTrace['records'] = [];
    const paths = new Set<string>();
    const atomic = new Set<string>();
    const ancestry: Context = { parent: identifier, chapter: null };
    if (noticeReceipt || operativeReceipts || notePins || composite) ancestry.ancestors = [['title', identifier, title.attrs['@_id'] ?? '']];
    for (const entry of sections(title.children, ancestry)) {
      const source = sectionOwner(entry.element, identifier, entry.chapter);
      const index = records.length;
      if (index >= manifest.records.length) throw new Error('Additional publisher owner outside manifest');
      const expected = exactObject(manifest.records[index], TRACE_FIELDS);
      // Recompute only to compare the preexisting external inventory; never output a route.
      const { grouped, path, disposition } = sourceEntryPlacement(source, entry.chapter, identifier, options.title);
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
      if (independentlyIssuedEditorialQuotes) {
        const identity = { owner: source.publisherId, identifier: source.identifier, chapter: source.chapterIdentifier };
        typedEditorialQuotes.push(reason || source.statusEvidence !== 'unmarked' ? { ...identity, occurrences: [] }
          : projectEditorialQuoteOwner(entry.element, identity, inlineEditorialQuotes));
      }
      if (notePins) {
        const expectedNotes = notePins.get(source.publisherId);
        if (!expectedNotes) orderedNotes.push({ publisherId: source.publisherId, status: 'held', reason: 'no-independent-complete-wrapper-proof' });
        else {
          if (reason || source.statusEvidence !== 'unmarked' || !entry.chapter) throw new Error('Unsupported ordered Notes owner');
          const document = qualifyOrderedNotes(entry, source, options, expectedNotes);
          completeNotesCount += 1;
          orderedNotes.push({ publisherId: source.publisherId, status: 'complete', document });
        }
      }
      if (composite?.owner === source.publisherId) {
        if (reason || source.statusEvidence !== 'unmarked') throw new Error('Unsupported composite owner disposition');
        compositeOwner = qualifyCompositeOwner(entry, source, options, path, composite);
      }
      const operative = operativeReceipts?.get(source.publisherId);
      if (operative) {
        if (reason || source.statusEvidence !== 'unmarked' || !entry.chapter) {
          throw new Error('Unsupported typed operative owner disposition');
        }
        const model = qualifyTypedOperative(entry, source, operative);
        typedOperatives.push(model);
        records.push({ publisherId: source.publisherId, identifier: source.identifier, state: 'typed-operative-only', reason: null });
      } else if (noticeReceipt?.owner === source.publisherId) {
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
    if (composite && (!compositeOwner || Buffer.byteLength(JSON.stringify(compositeOwner)) > COMPOSITE_MAX_BYTES)) {
      throw new Error('Missing or oversized independently reviewed composite owner');
    }
    if (independentlyIssuedEditorialQuotes) checkEditorialQuoteAuthority(independentlyIssuedEditorialQuotes,
      options.sourceSha256, expectedManifestSha256, options.release, typedEditorialQuotes, inlineEditorialQuotes);
    if (notePins && (completeNotesCount !== notePins.size
        || Buffer.byteLength(JSON.stringify(orderedNotes)) > 128 * 1024)) {
      throw new Error('Missing independently reviewed Notes owner or bounded Notes result');
    }
    if (noticeReceipt && !typedNotice) throw new Error('Independently reviewed notice owner missing');
    if (operativeReceipts && typedOperatives.length !== operativeReceipts.size) {
      throw new Error('Independently reviewed operative owner missing');
    }
    if (operativeReceipts && Buffer.byteLength(JSON.stringify(typedOperatives)) > 128 * 1024) throw new Error('Bounded typed operative result');
    return ok({ candidateOnly: true, releaseEligible: false, title: options.title, release: options.release,
      sourceSha256: options.sourceSha256, manifestSha256: expectedManifestSha256, records,
      ...(compositeOwner ? { compositeOwner } : {}),
      ...(notePins ? { orderedNotes } : {}),
      ...(typedNotice ? { typedNotice } : {}),
      ...(operativeReceipts ? { typedOperatives } : {}),
      ...(independentlyIssuedEditorialQuotes ? { typedEditorialQuotes } : {}) });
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

type TypedOperative = {
  owner: string; identifier: string; ancestors: readonly Ancestor[];
  number: string; heading: string; paragraph: string; creditOwner: string;
  credit: NoticeAtom[]; searchEligible: false;
};
type OperativeReceipt = { owner: string; identifier: string; ancestors: unknown[]; modelSha256: string };

function readOperativeReceipts(receipt: { json: string; sha256: string }, sourceSha256: string,
  publisherInventorySha256: string): ReadonlyMap<string, OperativeReceipt> {
  if (Buffer.byteLength(receipt.json) > 24 * 1024 || !SHA256.test(receipt.sha256)
      || createHash('sha256').update(receipt.json).digest('hex') !== receipt.sha256) {
    throw new Error('Independent typed operative receipt digest mismatch');
  }
  const decoded: unknown = JSON.parse(receipt.json);
  // New opt-in receipt bytes only: compact ECMAScript JSON.stringify form, not the legacy inventory contract.
  // Exact round-trip rejects repeated keys (even equal-valued ones) without adding a second JSON parser.
  if (JSON.stringify(decoded) !== receipt.json) throw new Error('Expected compact duplicate-free typed operative receipt');
  const r = exactObject(decoded, ['sourceSha256', 'publisherInventorySha256', 'owners']);
  if (r.sourceSha256 !== sourceSha256 || r.publisherInventorySha256 !== publisherInventorySha256
      || !Array.isArray(r.owners) || r.owners.length < 1 || r.owners.length > 22) {
    throw new Error('Typed operative receipt source, inventory or scope mismatch');
  }
  const out = new Map<string, OperativeReceipt>();
  for (const row of r.owners) {
    const o = exactObject(row, ['owner','identifier','ancestors','modelSha256']);
    if (typeof o.owner !== 'string' || !PUBLISHER_GROUP_ID.test(o.owner) || out.has(o.owner)
        || typeof o.identifier !== 'string' || !/^\/us\/usc\/t[1-9][0-9]*\/s[0-9A-Za-z-]+$/.test(o.identifier)
        || !Array.isArray(o.ancestors) || o.ancestors.length < 2 || o.ancestors.length > 8
        || typeof o.modelSha256 !== 'string' || !SHA256.test(o.modelSha256)) {
      throw new Error('Malformed independent operative owner receipt');
    }
    out.set(o.owner, { owner: o.owner, identifier: o.identifier, ancestors: o.ancestors, modelSha256: o.modelSha256 });
  }
  return out;
}

function roleText(el: Element, max: number): string {
  const t = el.children.length === 1 ? textToken(el.children[0]) : undefined;
  if (!t?.trim() || Buffer.byteLength(t) > max || Array.from(t).some(c => {
    const n = c.charCodeAt(0);
    return n <= 8 || n === 11 || n === 12 || (n >= 14 && n <= 31) || n === 127;
  })) {
    throw new Error('Unsupported literal operative text');
  }
  return t;
}

function qualifyTypedOperative(entry: SourceEntry, owner: SourceOwner, receipt: OperativeReceipt): TypedOperative {
  const ancestors = entry.ancestors;
  if (!ancestors || owner.identifier !== receipt.identifier || ancestors.some(row => !PUBLISHER_GROUP_ID.test(row[2]))
      || JSON.stringify(ancestors) !== JSON.stringify(receipt.ancestors)) {
    throw new Error('Independent exact operative ancestry or identity mismatch');
  }
  const e = entry.element;
  if (directNoticeChildren(e).join(',') !== 'num,heading,content,sourceCredit') throw new Error('Unsupported operative direct body');
  const number = one(e.children,'num'), heading = one(e.children,'heading'), body = one(e.children,'content');
  const credit = one(e.children,'sourceCredit'), paragraph = one(body.children,'p');
  const id = credit.attrs['@_id'] ?? '';
  if (Object.keys(number.attrs).join() !== '@_value' || number.attrs['@_value'] !== owner.label ||
      Object.keys(heading.attrs).length || Object.keys(body.attrs).length || directNoticeChildren(body).join() !== 'p'
      || Object.keys(paragraph.attrs).sort().join() !== '@_class,@_style'
      || paragraph.attrs['@_class'] !== 'indent0' || paragraph.attrs['@_style'] !== '-uslm-lc:I11'
      || Object.keys(credit.attrs).join() !== '@_id' || !PUBLISHER_GROUP_ID.test(id)) {
    throw new Error('Unsupported exact operative source paragraph or credit envelope');
  }
  const roles = credit.children.flatMap(c => { const role = getElementName(c); return role ? [role] : []; });
  const dated = roles.join() === 'ref,date,ref';
  if (!dated && roles.join() !== 'ref,ref') throw new Error('Unsupported ordered operative Source Credit');
  const atoms = noticeAtoms(credit, roles);
  if (atoms.some(atom => Buffer.byteLength(atom.text) > 512)) throw new Error('Bounded Source Credit atom bytes');
  const a = atoms[0], first = atoms[1], comma = atoms[2], last = dated ? atoms[5] : atoms[3];
  const end = dated ? atoms[6] : atoms[4];
  if (atoms.length !== (dated ? 7 : 5) || a?.kind !== 'text' ||
      (a.text !== '(' && !(dated && a.text === '(Added ')) || comma?.kind !== 'text' || comma.text !== ', ' ||
      end?.kind !== 'text' || end.text !== '.)' || first?.kind !== 'inert-locator' ||
      !first.locator.startsWith(dated ? '/us/pl/' : '/us/act/') ||
      last?.kind !== 'inert-locator' || !last.locator.startsWith('/us/stat/') ||
      (dated && (atoms[3]?.kind !== 'date' || atoms[4]?.kind !== 'text' || atoms[4]?.text !== ', '))) {
    throw new Error('Unsupported Source Credit roles or original punctuation');
  }
  const model: TypedOperative = { owner: owner.publisherId, identifier: owner.identifier, ancestors,
    number: roleText(number, 128), heading: roleText(heading, 512), paragraph: roleText(paragraph, 8192),
    creditOwner:id, credit:atoms, searchEligible:false };
  if (createHash('sha256').update(JSON.stringify(model)).digest('hex') !== receipt.modelSha256) {
    throw new Error('Independent exact operative model digest mismatch');
  }
  return model;
}


type NativeOperativeInline = 'date' | 'ref';
type NativeNumberedBodyRole = 'plain' | 'date';
type SmallCapsNumberedBodyRole = 'plain' | 'ref';
type CompositeNativeForest =
  | { profile: 'ordered-two-subsections-v1'; publisherIds: [string, string] }
  | { profile: 'ordered-two-subsections-inline-v1'; publisherIds: [string, string]; inlineRoles: [NativeOperativeInline, NativeOperativeInline] }
  | { profile: 'dated-heading-chapeau-numbered-v1'; publisherIds: [string, string]; paragraphRoles: [NativeNumberedBodyRole, NativeNumberedBodyRole] }
  | { profile: 'smallcaps-lettered-subsections-v1'; publisherIds: [string, string] }
  | { profile: 'smallcaps-numbered-chapeau-v1'; publisherIds: [string, string, string, string];
      paragraphRoles: [SmallCapsNumberedBodyRole, SmallCapsNumberedBodyRole, SmallCapsNumberedBodyRole, SmallCapsNumberedBodyRole] };
type CompositeNativeNode = {
  attrs: Record<string, string>; children: CompositeNativeNode[]; position: number[];
  qname: string; tail: string | null; text: string | null;
};
type CompositeOperative = NoticeAtom[] | { profile: CompositeNativeForest['profile']; roots: CompositeNativeNode[] };

type CompositeExpected = {
  owner: string; identifier: string; ancestors: unknown[]; path: string;
  operativeSha256: string; creditSha256: string; notesSha256: string;
  nativeForest?: CompositeNativeForest;
  mixed?: { profile: 'two-publication-mixed-notes-v1'; creditArtifactSha256: string; expectedNotesLaneSha256: string };
};
type CompositeOwner = {
  profile: 'private-composite-owner-v1'; owner: string; identifier: string; path: string;
  operative: CompositeOperative; credit: { id: string; atoms: NoticeAtom[] }; notes: CompleteNotes;
  candidateOnly: true; releaseEligible: false; stageEligible: false;
  mixed?: CompositeExpected['mixed'];
};

function readCompositeOwnerExpected(pair: QuoteTitleAuthority, options: OwnedTitleOptions, inventory: string): CompositeExpected {
  if (Buffer.byteLength(pair.json) > 8192 || !SHA256.test(pair.sha256)
      || createHash('sha256').update(pair.json).digest('hex') !== pair.sha256) {
    throw new Error('Independent composite owner receipt differs');
  }
  const parsed: unknown = JSON.parse(pair.json);
  if (JSON.stringify(parsed) !== pair.json) throw new Error('Invalid canonical composite owner receipt');
  const hasMixed = parsed !== null && typeof parsed === 'object' && Object.hasOwn(parsed, 'mixed');
  const hasForest = parsed !== null && typeof parsed === 'object' && Object.hasOwn(parsed, 'nativeForest');
  if (hasMixed && hasForest) throw new Error('Separate typed composite role extensions required');
  const r = exactObject(parsed, ['schema','edition','sourceSha256','inventorySha256','owner','identifier','ancestors','path',
    'operativeSha256','creditSha256','notesSha256', ...(hasMixed ? ['mixed'] : []), ...(hasForest ? ['nativeForest'] : [])]);
  let nativeForest: CompositeNativeForest | undefined;
  if (hasForest) {
    const profile = r.nativeForest !== null && typeof r.nativeForest === 'object' && 'profile' in r.nativeForest
      ? r.nativeForest.profile : undefined;
    const inline = profile === 'ordered-two-subsections-inline-v1';
    const numbered = profile === 'dated-heading-chapeau-numbered-v1';
    const capsNumbered = profile === 'smallcaps-numbered-chapeau-v1';
    const capsLettered = profile === 'smallcaps-lettered-subsections-v1';
    const v = exactObject(r.nativeForest, ['profile','publisherIds',
      ...(inline ? ['inlineRoles'] : (numbered || capsNumbered) ? ['paragraphRoles'] : [])]);
    const ids = v.publisherIds;
    const validId = (id: unknown): id is string => typeof id === 'string' && completeNoteId.test(id) && id !== r.owner;
    if ((!inline && !numbered && !capsNumbered && !capsLettered && profile !== 'ordered-two-subsections-v1')
        || !Array.isArray(ids) || ids.length !== (capsNumbered ? 4 : 2) || new Set(ids).size !== ids.length
        || !validId(ids[0]) || !validId(ids[1])) {
      throw new Error('Unsupported independently pinned native subsection identities');
    }
    if (inline) {
      const roles = v.inlineRoles;
      const isRole = (v: unknown): v is NativeOperativeInline => v === 'date' || v === 'ref';
      if (!Array.isArray(roles) || roles.length !== 2 || !isRole(roles[0]) || !isRole(roles[1])) {
        throw new Error('Unsupported independently pinned native subsection inline roles');
      }
      nativeForest = { profile: 'ordered-two-subsections-inline-v1', publisherIds: [ids[0], ids[1]],
        inlineRoles: [roles[0], roles[1]] };
    } else if (numbered) {
      const roles = v.paragraphRoles;
      const isRole = (v: unknown): v is NativeNumberedBodyRole => v === 'plain' || v === 'date';
      if (!Array.isArray(roles) || roles.length !== 2 || !isRole(roles[0]) || !isRole(roles[1]) || roles[0] === roles[1]) {
        throw new Error('Unsupported independently pinned native numbered paragraph roles');
      }
      nativeForest = { profile: 'dated-heading-chapeau-numbered-v1', publisherIds: [ids[0], ids[1]],
        paragraphRoles: [roles[0], roles[1]] };
    } else if (capsNumbered) {
      const roles = v.paragraphRoles;
      const isRole = (v: unknown): v is SmallCapsNumberedBodyRole => v === 'plain' || v === 'ref';
      if (!validId(ids[2]) || !validId(ids[3]) || !Array.isArray(roles) || roles.length !== 4
          || !isRole(roles[0]) || !isRole(roles[1]) || !isRole(roles[2]) || !isRole(roles[3])
          || roles.filter(role => role === 'ref').length !== 1) {
        throw new Error('Unsupported independently pinned smallcaps numbered paragraph roles');
      }
      nativeForest = { profile: 'smallcaps-numbered-chapeau-v1', publisherIds: [ids[0], ids[1], ids[2], ids[3]],
        paragraphRoles: [roles[0], roles[1], roles[2], roles[3]] };
    } else nativeForest = { profile: capsLettered ? 'smallcaps-lettered-subsections-v1' : 'ordered-two-subsections-v1',
      publisherIds: [ids[0], ids[1]] };
  }
  let mixed: CompositeExpected['mixed'];
  if (hasMixed) {
    const m = exactObject(r.mixed, ['profile','creditArtifactSha256','expectedNotesLaneSha256']);
    if (m.profile !== 'two-publication-mixed-notes-v1'
        || typeof m.creditArtifactSha256 !== 'string' || !SHA256.test(m.creditArtifactSha256)
        || typeof m.expectedNotesLaneSha256 !== 'string' || !SHA256.test(m.expectedNotesLaneSha256)) {
      throw new Error('Unsupported independent mixed source role pins');
    }
    mixed = {profile:m.profile, creditArtifactSha256:m.creditArtifactSha256, expectedNotesLaneSha256:m.expectedNotesLaneSha256};
  }
  const { owner, identifier, ancestors, path, operativeSha256, creditSha256, notesSha256 } = r;
  if (r.schema !== 'usct.private-composite-owner-v1' || r.edition !== options.release
      || r.sourceSha256 !== options.sourceSha256 || r.inventorySha256 !== inventory
      || typeof owner !== 'string' || !completeNoteId.test(owner)
      || typeof identifier !== 'string' || !/^\/us\/usc\/t[1-9][0-9]*\/s[1-9][0-9]*$/.test(identifier)
      || !Array.isArray(ancestors) || ancestors.length !== 2
      || typeof path !== 'string' || !/^statutes\/title-[1-9][0-9]*\/chapter-[1-9][0-9]*\/section-[1-9][0-9]*\.md$/.test(path)
      || typeof operativeSha256 !== 'string' || !SHA256.test(operativeSha256)
      || typeof creditSha256 !== 'string' || !SHA256.test(creditSha256)
      || typeof notesSha256 !== 'string' || !SHA256.test(notesSha256)) {
    throw new Error('Unsupported composite receipt scope');
  }
  return { owner, identifier, ancestors, path, operativeSha256, creditSha256, notesSha256,
    ...(mixed ? {mixed} : {}), ...(nativeForest ? {nativeForest} : {}) };
}


// Existing sourceTitle owns parsing/namespace authentication. This projection never reparses XML.
function compositeNativeForest(root: Element, identifier: string, expected: CompositeNativeForest): CompositeNativeNode[] {
  const uslm = '{http://xml.house.gov/schemas/uslm/1.0}';
  const xmlSpace = /^[\t\r\n ]*$/;
  const lex = (tokens: readonly unknown[], onlySpace: boolean): string | null => {
    if (tokens.length === 0) return null;
    const values = tokens.map(textToken);
    if (values.some(value => value === undefined)) throw new Error('Unexpected native subsection lexical token');
    const text = values.join('');
    if (Buffer.byteLength(text) > 8192 || (onlySpace && !xmlSpace.test(text))) {
      throw new Error('Unexpected native subsection structural text');
    }
    return text;
  };
  const slots = (element: Element, onlySpace = true) => {
    const children = element.children;
    const edges = children.flatMap((child, index) => {
      const tag = getElementName(child);
      return tag ? [{tag,index,el:one([child],tag)}] : [];
    });
    const lead = lex(children.slice(0, edges[0]?.index), onlySpace);
    const items = edges.map((edge,i) => ({...edge,
      tail:lex(children.slice(edge.index + 1, edges[i + 1]?.index), onlySpace)}));
    return {lead,items};
  };
  const attributes = (el: Element, expectedKeys: string): Record<string, string> => {
    const keys = Object.keys(el.attrs).sort();
    if (keys.join(',') !== expectedKeys) throw new Error('Unexpected native subsection source attributes');
    return Object.fromEntries(keys.map(k => [k.slice(2), el.attrs[k]!]));
  };
  const inlineContent = (element: Element, role: NativeOperativeInline, position: number[], trailing: boolean) => {
    const inline = slots(element, false);
    const leaf = inline.items[0];
    if (inline.items.length !== 1 || !leaf || leaf.tag !== role || !inline.lead?.trim()
        || (trailing ? !leaf.tail : leaf.tail !== null)) {
      throw new Error('Native subsection inline role or lexical placement differs');
    }
    const atoms = noticeAtoms(element, [role]);
    const [prefix, atom, suffix] = atoms;
    if (atoms.length !== (trailing ? 3 : 2) || prefix?.kind !== 'text' || prefix.text !== inline.lead
        || (trailing && (suffix?.kind !== 'text' || suffix.text !== leaf.tail)) || !atom || atom.kind === 'text'
        || Buffer.byteLength(atom.text) > 8192) {
      throw new Error('Native subsection inline atom or literal tail differs');
    }
    if (atom.kind === 'inert-locator' && !/^\/us\/usc\/t[1-9][0-9]*\/s[1-9][0-9]*[a-z]?$/.test(atom.locator)) {
      throw new Error('Unsupported native subsection inert locator');
    }
    const child: CompositeNativeNode = {
      attrs: atom.kind === 'date' ? {date:atom.date} : {href:atom.locator},
      children:[], position:[...position,0], qname:uslm+role, tail:leaf.tail, text:atom.text,
    };
    return {text:inline.lead, children:[child]};
  };
  const scope = slots(root);
  const dated = expected.profile === 'dated-heading-chapeau-numbered-v1';
  const capsNumbered = expected.profile === 'smallcaps-numbered-chapeau-v1';
  const caps = capsNumbered || expected.profile === 'smallcaps-lettered-subsections-v1';
  const numbered = dated || capsNumbered;
  const smallCapsHeading = (element: Element, slot: number, tail: string | null): CompositeNativeNode => {
    const headingAttrs = attributes(element,'');
    const heading = slots(element,false);
    const leaf = heading.items[0];
    if (heading.lead !== ' ' || tail !== null || heading.items.length !== 1 || !leaf
        || leaf.tag !== 'inline' || leaf.tail !== '.—') {
      throw new Error('Unsupported native smallcaps heading placement or literal tails');
    }
    const attrs = attributes(leaf.el,'@_class');
    const text = lex(leaf.el.children,false);
    if (attrs.class !== 'small-caps' || !text?.trim()) throw new Error('Unsupported native smallcaps heading class or label');
    return {attrs:headingAttrs,children:[{attrs,children:[],position:[slot,1,0],qname:uslm+'inline',tail:leaf.tail,text}],
      position:[slot,1],qname:uslm+'heading',tail,text:heading.lead};
  };
  const branches = (capsNumbered ? ['1','2','3','4'] : dated ? ['1','2'] : ['a','b']).map((label,i) => {
    const slot = (numbered ? 3 : 2)+i;
    const kind = numbered ? 'paragraph' : 'subsection';
    const edge = scope.items[slot];
    if (!edge || edge.tag !== kind) throw new Error('Expected ordered native subsection source placement');
    const a = attributes(edge.el, '@_class,@_id,@_identifier,@_style');
    if (a.id !== expected.publisherIds[i] || a.identifier !== identifier + '/' + label
        || a.class !== (numbered ? 'indent1' : 'indent0') || a.style !== (numbered ? '-uslm-lc:I12' : '-uslm-lc:I11')) {
      throw new Error('Native subsection identity or numbered position differs');
    }
    const branch = slots(edge.el);
    const num = branch.items[0];
    const heading = caps ? branch.items[1] : undefined;
    const bodySlot = caps ? 2 : 1;
    const body = branch.items[bodySlot];
    if (branch.items.length !== bodySlot + 1 || !num || !body || num.tag !== 'num' || body.tag !== 'content'
        || (caps && heading?.tag !== 'heading')) {
      throw new Error(caps ? 'Native smallcaps branch requires ordered num, heading and content'
        : 'Native subsection requires ordered num and content');
    }
    const numAttrs = attributes(num.el, '@_value');
    const numText = lex(num.el.children, false);
    const bodyAttrs = attributes(body.el, '');
    const inlineRole = expected.profile === 'ordered-two-subsections-inline-v1' ? expected.inlineRoles[i]
      : dated && expected.paragraphRoles[i] === 'date' ? 'date'
      : capsNumbered && expected.paragraphRoles[i] === 'ref' ? 'ref' : undefined;
    const bodyValue = inlineRole
      ? inlineContent(body.el,inlineRole,[slot,bodySlot],true)
      : {text:lex(body.el.children,false),children:[]};
    if (numAttrs.value !== label || numText !== '(' + label + ')' || !bodyValue.text?.trim()) {
      throw new Error('Native subsection original label or body differs');
    }
    return {
      attrs:a, children:[
        {attrs:numAttrs,children:[],position:[slot,0],qname:uslm+'num',tail:num.tail,text:numText},
        ...(heading ? [smallCapsHeading(heading.el,slot,heading.tail)] : []),
        {attrs:bodyAttrs,children:bodyValue.children,position:[slot,bodySlot],qname:uslm+'content',tail:body.tail,text:bodyValue.text},
      ], position:[slot],qname:uslm+kind,tail:edge.tail,text:branch.lead,
    };
  });
  if (!numbered && !caps) return branches;
  const heading = scope.items[1];
  const chapeau = scope.items[2];
  if (!heading || heading.tag !== 'heading') throw new Error('Expected native owner heading');
  const headingAttrs = attributes(heading.el,'');
  const headingBody = dated ? inlineContent(heading.el,'date',[1],false)
    : {text:lex(heading.el.children,false),children:[]};
  if (!headingBody.text?.trim()) throw new Error('Expected original native owner heading literal');
  const top = {attrs:headingAttrs,children:headingBody.children,position:[1],qname:uslm+'heading',tail:heading.tail,text:headingBody.text};
  if (!numbered) return [top,...branches];
  if (!chapeau || chapeau.tag !== 'chapeau') throw new Error('Expected original native chapeau');
  const chapeauAttrs = attributes(chapeau.el,'@_class,@_style');
  if (chapeauAttrs.class !== 'indent0' || chapeauAttrs.style !== '-uslm-lc:I11') {
    throw new Error('Unexpected native chapeau source attributes');
  }
  const chapeauBody = dated ? inlineContent(chapeau.el,'date',[2],true)
    : {text:lex(chapeau.el.children,false),children:[]};
  if (!chapeauBody.text?.trim()) throw new Error('Expected original native chapeau literal');
  return [
    top,
    {attrs:chapeauAttrs,children:chapeauBody.children,position:[2],qname:uslm+'chapeau',tail:chapeau.tail,text:chapeauBody.text},
    ...branches,
  ];
}

function projectPlainCompositeOperative(element: SourceEntry['element']) {
  const content = one(element.children, 'content');
  const paragraph = one(content.children, 'p');
  if (Object.keys(content.attrs).length || directNoticeChildren(content).join() !== 'p'
      || Object.keys(paragraph.attrs).sort().join() !== '@_class,@_style'
      || paragraph.attrs['@_class'] !== 'indent0' || paragraph.attrs['@_style'] !== '-uslm-lc:I11') {
    throw new Error('Unsupported composite source role envelope');
  }
  const operativeRoles = paragraph.children.flatMap(c => {
    const kind = getElementName(c);
    return kind ? [kind] : [];
  }).join();
  if (operativeRoles !== '' && operativeRoles !== 'date' && operativeRoles !== 'ref') {
    throw new Error('Unsupported composite operative inline role');
  }
  const operative = noticeAtoms(paragraph, operativeRoles === '' ? [] : [operativeRoles]);
  const inline = operative[1];
  const exactInline = operativeRoles === 'date' ? inline?.kind === 'date'
    : inline?.kind === 'inert-locator' && /^\/us\/usc\/t[1-9][0-9]*\/s[1-9][0-9]*[a-z]?$/.test(inline.locator);
  const exactOperative = (operativeRoles === ''
    ? operative.length === 1 && operative[0]?.kind === 'text' && operative[0].text.trim().length > 0
    : operative.length === 3 && operative[0]?.kind === 'text' && exactInline && operative[2]?.kind === 'text')
    && !operative.some(atom => Buffer.byteLength(atom.text) > 8192);
  return { operative, exactOperative };
}

function qualifyCompositeOwner(entry: SourceEntry, owner: SourceOwner, options: OwnedTitleOptions,
  path: string | null, expected: CompositeExpected): CompositeOwner {
  const forest = expected.nativeForest;
  const required = compositeOwnerDirectRoles(forest?.profile);
  if (path !== expected.path || owner.identifier !== expected.identifier || owner.publisherId !== expected.owner
      || JSON.stringify(entry.ancestors) !== JSON.stringify(expected.ancestors)
      || directNoticeChildren(entry.element).join() !== required) {
    throw new Error('Composite owner identity or direct roles differ');
  }
  const creditNode = one(entry.element.children, 'sourceCredit');
  const id = creditNode.attrs['@_id'] ?? '';
  if (Object.keys(creditNode.attrs).join() !== '@_id' || !completeNoteId.test(id)) {
    throw new Error('Unsupported composite source role envelope');
  }
  let operative: CompositeOperative;
  let exactOperative: boolean;
  if (forest) {
    operative = { profile: forest.profile, roots: compositeNativeForest(entry.element, owner.identifier, forest) };
    exactOperative = true;
  } else {
    ({ operative, exactOperative } = projectPlainCompositeOperative(entry.element));
  }
  const credit = { id, atoms: noticeAtoms(creditNode, expected.mixed
    ? ['ref','date','ref','ref','date','ref'] : ['ref','date','ref']) };
  if (expected.mixed) {
    const identity = {owner:owner.publisherId, identifier:owner.identifier, memberSha256:options.sourceSha256, creditId:id};
    const runs = credit.atoms.map(atom => atom.kind === 'date'
      ? {kind:'date', iso:atom.date, text:atom.text}
      : atom.kind === 'inert-locator' ? {kind:'locator', locator:atom.locator, text:atom.text} : atom);
    admitTwoPublicationCredit(Buffer.from(JSON.stringify({...identity,runs})), {
      ...identity, atomArtifactSha256:expected.mixed.creditArtifactSha256,
    });
  }
  if (!exactOperative
      || credit.atoms.length !== (expected.mixed ? 13 : 7) || credit.atoms.some(atom => Buffer.byteLength(atom.text) > 512)
      || orderedNotesDigest(JSON.stringify(Array.isArray(operative) ? operative : operative.roots)) !== expected.operativeSha256
      || orderedNotesDigest(JSON.stringify(credit)) !== expected.creditSha256) {
    throw new Error('Independent composite operative or Credit roles differ');
  }
  const notes = qualifyOrderedNotes(entry, owner, options, expected.notesSha256, expected.mixed !== undefined);
  return { profile:'private-composite-owner-v1', owner: owner.publisherId, identifier: owner.identifier, path,
    operative, credit, notes, ...(expected.mixed ? {mixed:expected.mixed} : {}),
    candidateOnly: true, releaseEligible: false, stageEligible: false };
}

type CompleteNotes = CandidateNotes & {titleId: string; wrapperSlot: number};
const completeNoteId = /^id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const orderedNotesDigest = (input: string): string => createHash('sha256').update(input).digest('hex');

function readOrderedNotesPins(receipt: { json: string; sha256: string },
  options: OwnedTitleOptions, inventorySha256: string): Map<string, string> {
  if (typeof receipt.json !== 'string' || typeof receipt.sha256 !== 'string'
      || Buffer.byteLength(receipt.json) > 32 * 1024 || !SHA256.test(receipt.sha256)
      || orderedNotesDigest(receipt.json) !== receipt.sha256) throw new Error('Independent ordered Notes receipt mismatch');
  const raw = JSON.parse(receipt.json) as unknown;
  if (JSON.stringify(raw) !== receipt.json) throw new Error('Expected compact duplicate-free ordered Notes receipt');
  const v = exactObject(raw, ['schema', 'memberSha256', 'inventorySha256', 'title', 'edition', 'owners']);
  if (v.schema !== 'usct.owned-complete-ordered-notes/v1' || v.memberSha256 !== options.sourceSha256
      || v.inventorySha256 !== inventorySha256 || v.title !== options.title || v.edition !== options.release
      || !Array.isArray(v.owners) || !v.owners.length || v.owners.length > TRACE_MAX_OWNERS) {
    throw new Error('Invalid independent ordered Notes receipt scope');
  }
  const entries = new Map<string,string>();
  for (const row of v.owners as unknown[]) {
    const e = exactObject(row, ['owner', 'projectionSha256']);
    if (typeof e.owner !== 'string' || !completeNoteId.test(e.owner) || entries.has(e.owner)
        || typeof e.projectionSha256 !== 'string' || !SHA256.test(e.projectionSha256)) {
      throw new Error('Invalid or duplicate independent ordered Notes owner');
    }
    entries.set(e.owner, e.projectionSha256);
  }
  return entries;
}

function qualifyOrderedNotes(entry: SourceEntry, source: SourceOwner, options: OwnedTitleOptions,
  expectedProjection: string, mixed = false): CompleteNotes {
  const [title, chapter, ...extra] = entry.ancestors ?? [];
  if (!title || !chapter || extra.length || title[0] !== 'title' || chapter[0] !== 'chapter'
      || !completeNoteId.test(title[2]) || !completeNoteId.test(chapter[2]) || chapter[1] !== source.chapterIdentifier) {
    throw new Error('Ordered Notes require authenticated direct title/chapter ancestry');
  }
  const nodes = entry.element.children;
  const wrapperSlot = nodes.filter((node) => Boolean(getElementName(node))).findIndex((node) => getElementName(node) === 'notes');
  const { wrapper, notes } = mixed ? projectMixedOrderedNotesChildren(nodes) : projectOrderedNotesChildren(nodes);
  const document = { owner: source.publisherId, identifier: source.identifier, edition: options.release,
    memberSha256: options.sourceSha256, chapterIdentifier: chapter[1], chapterId: chapter[2], wrapper, notes,
    titleId: title[2], wrapperSlot };
  if (orderedNotesDigest(JSON.stringify(document)) !== expectedProjection) throw new Error('Independent complete Notes projection mismatch');
  return document;
}

// Private extension; no barrel or default call site.
type FrameScope = {
  edition:string; member:string; memberBytes:number; sourceSha256:string;
  inventorySha256:string; frameBatchSha256:string; frameBytes:number; frameSha256:string;
  batchOrdinal:number; physicalChapterChildOrdinal:number;
  owner:string; identifier:string; ancestors:NonNullable<SourceEntry['ancestors']>;
  title:string; chapterNumber:string; path:string; generatedAt:string;
};
type FrameHold = {schema:'usct.private-frame-hold/v1'; held:boolean; candidateOnly:true; releaseEligible:false};
function requireDetached(ok:unknown): asserts ok {
  if (!ok) throw new Error('Unbound detached source frame');
}
function projectDetachedCurrentOwner(
  raw:string, scope:FrameScope, permit:QuoteTitleAuthority, permitPin:string,
  roleReceipt:QuoteTitleAuthority, rolePin:string,
  hold:QuoteTitleAuthority|undefined, holdPin:string, row: Record<string, unknown>,
):CompositeOwner {
  const digest=(s:string)=>createHash('sha256').update(s,'utf8').digest('hex');
  const pinned=(value:QuoteTitleAuthority|undefined, pin:string, max:number) =>
    !!value && SHA256.test(pin) && value.sha256===pin &&
    Buffer.byteLength(value.json)<=max && digest(value.json)===pin;
  requireDetached(pinned(permit,permitPin,4096) && pinned(roleReceipt,rolePin,8192) &&
    pinned(hold,holdPin,2048) && hold);
  const holdExpected:FrameHold & {owner:string;edition:string;memberSha256:string;inventorySha256:string} = {
    schema:'usct.private-frame-hold/v1',held:false,candidateOnly:true,releaseEligible:false,
    owner:scope.owner,edition:scope.edition,memberSha256:scope.sourceSha256,inventorySha256:scope.inventorySha256,
  };
  requireDetached(hold.json===JSON.stringify(holdExpected));
  requireDetached(permit.json===JSON.stringify({
    schema:'usct.private-source-owner-frame-authorization/v2',edition:scope.edition,member:scope.member,
    memberBytes:scope.memberBytes,sourceSha256:scope.sourceSha256,inventorySha256:scope.inventorySha256,
    frameSchema:'usct.private-owner-frame-test/v1',frameBatchSha256:scope.frameBatchSha256,
    frameBytes:scope.frameBytes,frameSha256:scope.frameSha256,batchOrdinal:scope.batchOrdinal,
    physicalChapterChildOrdinal:scope.physicalChapterChildOrdinal,owner:scope.owner,identifier:scope.identifier,
    ancestors:scope.ancestors,title:scope.title,chapterNumber:scope.chapterNumber,path:scope.path,generatedAt:scope.generatedAt,
    role:'ordinary',roleReceiptSha256:rolePin,holdReceiptSha256:holdPin,candidateOnly:true,releaseEligible:false,
  }));
  requireDetached(Number.isSafeInteger(scope.batchOrdinal) && scope.batchOrdinal>=0
    && Number.isSafeInteger(scope.physicalChapterChildOrdinal) && scope.physicalChapterChildOrdinal>=0
    && SHA256.test(scope.frameBatchSha256) && Buffer.byteLength(raw)===scope.frameBytes
    && scope.frameBytes>0 && scope.frameBytes<=4*1024*1024 && digest(raw)===scope.frameSha256);
  const [title,chapter]=scope.ancestors;
  requireDetached(scope.ancestors.length===2 && title?.[0]==='title' && chapter?.[0]==='chapter');
  const opts={title:scope.title,release:scope.edition,generatedAt:scope.generatedAt,sourceSha256:scope.sourceSha256};
  const expected=readCompositeOwnerExpected(roleReceipt,opts,scope.inventorySha256);
  requireDetached(expected.owner===scope.owner && expected.identifier===scope.identifier &&
    expected.path===scope.path && JSON.stringify(expected.ancestors)===JSON.stringify(scope.ancestors));
  const element=decodeDetachedOwner(raw,scope);
  const entry:SourceEntry={element,chapter:{identifier:chapter[1],number:scope.chapterNumber},ancestors:scope.ancestors};
  const owner=sectionOwner(entry.element,title[1],entry.chapter);
  requireDetached(owner.publisherId === scope.owner && owner.identifier === scope.identifier
    && owner.statusEvidence === 'unmarked' && owner.status === 'active');
  const { grouped, path, disposition } = sourceEntryPlacement(owner, entry.chapter, title[1], opts.title);
  const actual = { publisherId: owner.publisherId, identifier: owner.identifier, chapterIdentifier: owner.chapterIdentifier,
    label: owner.label, sourceStatus: null, disposition, members: grouped?.members ?? null, path };
  if (grouped || !path || disposition !== 'chapter'
      || TRACE_FIELDS.some(key => JSON.stringify(actual[key]) !== JSON.stringify(row[key]))) {
    throw new Error('Detached manifest owner identity or role mismatch');
  }
  const output = qualifyCompositeOwner(entry, owner, opts, path, expected);
  if (Buffer.byteLength(JSON.stringify(output)) > COMPOSITE_MAX_BYTES) {
    throw new Error('Oversized independently reviewed composite owner');
  }
  return output;
}


/** Offline evidence replay only. This internal module is not a package-barrel
 * export or a production issuer. The expected authorization hash must come
 * from separately trusted custody, never from the request or data directory.
 */
export function replayReviewedOwnerFrameBatch(
  request: Readonly<{
    authorizationJson: string;
    inventoryJson: string;
    receiptJson: string;
    frames: readonly Readonly<{
      raw: string; permit: QuoteTitleAuthority; role: QuoteTitleAuthority; hold: QuoteTitleAuthority;
    }>[];
  }>,
  expectedAuthorizationSha256: string,
): Result<{
  candidateOnly: true; stageEligible: false; releaseEligible: false;
  sourceSha256: string; inventorySha256: string; frameBatchSha256: string;
  records: CompositeOwner[];
}> {
  try {
    const digest = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
    const canonical = (value: string, max: number, pin: string): unknown => {
      requireDetached(Buffer.byteLength(value) <= max && SHA256.test(pin) && digest(value) === pin);
      const parsed: unknown = JSON.parse(value);
      requireDetached(JSON.stringify(parsed) === value);
      return parsed;
    };
    const auth = exactObject(canonical(request.authorizationJson, 32 * 1024, expectedAuthorizationSha256),
      ['schema','candidateOnly','stageEligible','releaseEligible','rows']);
    requireDetached(auth.schema === 'usct.offline-owner-frame-replay/v1' && auth.candidateOnly === true
      && auth.stageEligible === false && auth.releaseEligible === false
      && Array.isArray(auth.rows) && auth.rows.length > 0 && auth.rows.length <= 4
      && Array.isArray(request.frames) && request.frames.length === auth.rows.length);
    const grants = (auth.rows as unknown[]).map(row => {
      const grant = exactObject(row, ['scope','permitPin','rolePin','holdPin']);
      const scope = exactObject(grant.scope, ['edition','member','memberBytes','sourceSha256','inventorySha256',
        'frameBatchSha256','frameBytes','frameSha256','batchOrdinal','physicalChapterChildOrdinal','owner','identifier',
        'ancestors','title','chapterNumber','path','generatedAt']);
      for (const value of [grant.permitPin, grant.rolePin, grant.holdPin, scope.sourceSha256,
        scope.inventorySha256, scope.frameBatchSha256, scope.frameSha256]) {
        requireDetached(typeof value === 'string' && SHA256.test(value));
      }
      requireDetached(typeof scope.edition === 'string' && typeof scope.title === 'string'
        && /^(?:[1-9]|[1-4][0-9]|5[0-24])$/.test(scope.title)
        && scope.member === `usc${scope.title.padStart(2, '0')}.xml`
        && typeof scope.memberBytes === 'number' && Number.isSafeInteger(scope.memberBytes)
        && scope.memberBytes > 0 && scope.memberBytes <= TRACE_MAX_BYTES
        && typeof scope.owner === 'string' && completeNoteId.test(scope.owner)
        && typeof scope.chapterNumber === 'string' && /^[1-9][0-9]*$/.test(scope.chapterNumber)
        && typeof scope.identifier === 'string' && typeof scope.path === 'string' && typeof scope.generatedAt === 'string'
        && Array.isArray(scope.ancestors) && scope.ancestors.length === 2
        && scope.ancestors.every(a => Array.isArray(a) && a.length === 3 && a.every(s => typeof s === 'string')));
      return { scope: scope as FrameScope, permitPin: grant.permitPin as string,
        rolePin: grant.rolePin as string, holdPin: grant.holdPin as string };
    });
    const root = grants[0]!.scope;
    const receipt = exactObject(canonical(request.receiptJson, 4096, root.frameBatchSha256),
      ['frameSha256','memberBytes','memberSha256','schema']);
    requireDetached(receipt.schema === 'usct.private-owner-frame-test/v1' && receipt.memberBytes === root.memberBytes
      && receipt.memberSha256 === root.sourceSha256 && JSON.stringify(receipt.frameSha256)
      === JSON.stringify(grants.map(({scope}) => scope.frameSha256)));
    const inventory = exactObject(canonical(request.inventoryJson, TRACE_MAX_INVENTORY_BYTES, root.inventorySha256),
      ['schema','title','release','sourceSha256','records']);
    requireDetached(inventory.schema === 'usct.publisher-owner-inventory/v1' && inventory.title === root.title
      && inventory.release === root.edition && inventory.sourceSha256 === root.sourceSha256
      && Array.isArray(inventory.records) && inventory.records.length <= TRACE_MAX_OWNERS);
    const roster = inventory.records as unknown[];
    const rosterKeys = new Set<string>();
    const rosterIds = new Set<string>();
    const selectedRows = new Map<string, Record<string, unknown>>();
    for (const raw of roster) {
      const row = exactObject(raw, TRACE_FIELDS);
      requireDetached(typeof row.publisherId === 'string' && typeof row.identifier === 'string'
        && !rosterIds.has(row.publisherId) && !rosterKeys.has(row.identifier));
      rosterIds.add(row.publisherId);
      rosterKeys.add(row.identifier);
      selectedRows.set(row.publisherId, row);
    }
    const seen = new Set<string>();
    const frames = request.frames;
    for (const [i, {scope}] of grants.entries()) {
      requireDetached(scope.batchOrdinal === i && scope.sourceSha256 === root.sourceSha256
        && scope.inventorySha256 === root.inventorySha256 && scope.frameBatchSha256 === root.frameBatchSha256
        && scope.title === root.title && scope.member === root.member && scope.memberBytes === root.memberBytes
        && scope.edition === root.edition && scope.generatedAt === root.generatedAt
        && frames[i] !== undefined);
      const [title, chapter] = scope.ancestors;
      requireDetached(title?.[0] === 'title' && title[1] === `/us/usc/t${scope.title}`
        && title[2] === root.ancestors[0]?.[2] && completeNoteId.test(title[2])
        && chapter?.[0] === 'chapter' && chapter[1] === `${title[1]}/ch${scope.chapterNumber}`
        && completeNoteId.test(chapter[2]));
      const row = selectedRows.get(scope.owner);
      requireDetached(row && row.identifier === scope.identifier && row.chapterIdentifier === chapter[1]
        && row.sourceStatus === null && row.disposition === 'chapter' && row.members === null && row.path === scope.path);
      for (const key of [`id:${scope.owner}`, `citation:${scope.identifier}`, `path:${scope.path}`,
        `slot:${chapter[1]}:${scope.physicalChapterChildOrdinal}`, `frame:${scope.frameSha256}`]) {
        requireDetached(!seen.has(key));
        seen.add(key);
      }
    }
    let frameBytes = 0;
    for (const input of frames) {
      frameBytes += Buffer.byteLength(input.raw);
      requireDetached(frameBytes <= 8 * 1024 * 1024);
    }
    const records = grants.map(({scope, permitPin, rolePin, holdPin}, i) => {
      const input = frames[i]!;
      const row = selectedRows.get(scope.owner);
      requireDetached(row);
      return projectDetachedCurrentOwner(input.raw, scope, input.permit, permitPin, input.role, rolePin, input.hold, holdPin, row);
    });
    return ok({ candidateOnly: true, stageEligible: false, releaseEligible: false, sourceSha256: root.sourceSha256,
      inventorySha256: root.inventorySha256, frameBatchSha256: root.frameBatchSha256, records });
  } catch (cause: unknown) {
    return err(cause instanceof Error ? cause : new Error('Detached frame replay refused'));
  }
}

/** Closed selected-cohort diagnostic. The exact pins are previously reviewed source
 * and independent role observations, not generated by this request. This does
 * not authenticate a fresh member stream, issue route authority, or claim Notes/Credit.
 * Kept separate from the legacy two-ancestor small-title replay. */
export function replayReviewedSelectedOrdinaryCohort(
  request: Readonly<{quotaRaw:string;rosterRaw:string;frameRaw:string;operativeOracleRaw:string}>,
  expected: Readonly<{quotaSha256:string;rosterSha256:string;frameSha256:string;
    operativeOracleSha256:string;ordinal:number;physicalSlot:number}>,
) {
  try {
    const decode = (raw:string, hash:string, cap:number, finalLf=false): unknown => {
      requireDetached(typeof raw==='string' && Buffer.byteLength(raw)>0 && Buffer.byteLength(raw)<=cap
        && SHA256.test(hash) && orderedNotesDigest(raw)===hash);
      const parsed:unknown=JSON.parse(raw);
      requireDetached(JSON.stringify(parsed)+(finalLf?'\n':'')===raw);
      return parsed;
    };
    const q=exactObject(decode(request.quotaRaw,expected.quotaSha256,64*1024),
      ['schema','profile','candidateOnly','releaseEligible','edition','member','memberBytes','memberSha256',
       'memberCrc32','archiveBytes','archiveEntries','archiveSha256','aggregate','envelope','subtrees',
       'namespaces','maxDepth','maxAttrs','maxAttributeChars','rosterSha256']);
    const r=exactObject(decode(request.rosterRaw,expected.rosterSha256,32*1024),
      ['edition','member','memberBytes','memberSha256','candidateOnly','releaseEligible',
       'completeDirectCohort','scope','records','excludedEditorialOwnerlike']);
    requireDetached(q.schema==='usct.detached-native-structural-meter/v1'
      && q.profile==='title-direct-or-minimal-native-recursive-split'
      && q.rosterSha256===expected.rosterSha256 && q.candidateOnly===true && r.candidateOnly===true
      && q.releaseEligible===false && r.releaseEligible===false && r.completeDirectCohort===true
      && q.edition===r.edition && q.member===r.member && q.memberBytes===r.memberBytes
      && q.memberSha256===r.memberSha256 && typeof q.memberSha256==='string' && SHA256.test(q.memberSha256)
      && typeof q.edition==='string' && /^PL [1-9][0-9]{0,2}-[1-9][0-9]{0,4}(?:not[1-9][0-9]{0,4}(?:and[1-9][0-9]{0,4})*)?$/.test(q.edition)
      && typeof q.memberBytes==='number' && Number.isSafeInteger(q.memberBytes)
      && q.memberBytes>TRACE_MAX_BYTES && q.memberBytes<=128*1024*1024
      && Array.isArray(r.scope) && r.scope.length===3 && Array.isArray(r.records)
      && r.records.length>0 && r.records.length<=128 && Number.isSafeInteger(expected.ordinal)
      && expected.ordinal>=0 && expected.ordinal<r.records.length
      && Number.isSafeInteger(expected.physicalSlot) && expected.physicalSlot>=0);
    const ancestors=r.scope as NonNullable<SourceEntry['ancestors']>;
    requireDetached(ancestors.every(a=>Array.isArray(a)&&a.length===3 && a.every(v=>typeof v==='string')
      && completeNoteId.test(a[2])));
    const [title,chapter,subchapter]=ancestors;
    requireDetached(title?.[0]==='title' && chapter?.[0]==='chapter' && subchapter?.[0]==='subchapter');
    const t=/^\/us\/usc\/t([1-9][0-9]?)$/.exec(title[1])?.[1];
    const ch=/\/ch([1-9][0-9]*)$/.exec(chapter[1])?.[1];
    requireDetached(t && ch && q.member===`usc${t.padStart(2,'0')}.xml`
      && chapter[1]===title[1]+'/ch'+ch && subchapter[1].startsWith(chapter[1]+'/sch'));
    const ids=new Set<string>(), identifiers=new Set<string>();
    let prior=-1;
    const records=(r.records as unknown[]).map(raw=>{
      const row=exactObject(raw,['publisherId','identifier','slot','sourceStatus','label','directRoles',
        'disposition','path','groupMembers']);
      const {publisherId,identifier,slot,sourceStatus,label,directRoles,disposition,path,groupMembers}=row;
      requireDetached(typeof publisherId==='string' && completeNoteId.test(publisherId)
        && typeof identifier==='string' && identifier.startsWith(title[1]+'/s')
        && typeof slot==='number' && Number.isSafeInteger(slot) && slot>prior
        && !ids.has(publisherId) && !identifiers.has(identifier)
        && (sourceStatus===null||sourceStatus==='omitted'||sourceStatus==='repealed'));
      prior=slot; ids.add(publisherId); identifiers.add(identifier);
      return {publisherId,identifier,slot,sourceStatus,label,directRoles,disposition,path,groupMembers};
    });
    const row=records[expected.ordinal]!;
    requireDetached(row.slot===expected.physicalSlot && row.sourceStatus===null
      && row.disposition==='chapter' && row.groupMembers===null);
    decode(request.frameRaw,expected.frameSha256,4*1024*1024);
    const element=decodeDetachedOwner(request.frameRaw,{batchOrdinal:expected.ordinal,ancestors});
    const chapterContext={identifier:chapter[1],number:ch};
    const owner=sectionOwner(element,title[1],chapterContext);
    const {grouped,path,disposition}=sourceEntryPlacement(owner,chapterContext,title[1],t);
    requireDetached(owner.publisherId===row.publisherId && owner.identifier===row.identifier
      && owner.statusEvidence==='unmarked' && owner.status==='active' && !grouped
      && owner.label===row.label && path===row.path && disposition===row.disposition
      && JSON.stringify(directNoticeChildren(element))===JSON.stringify(row.directRoles)
      && directNoticeChildren(element).join()===compositeOwnerDirectRoles(undefined));
    const {operative,exactOperative}=projectPlainCompositeOperative(element);
    const authored={num:roleText(one(element.children,'num'),512),
      heading:roleText(one(element.children,'heading'),2048),paragraphs:[operative]};
    const independent=exactObject(decode(request.operativeOracleRaw,expected.operativeOracleSha256,16*1024,true),
      ['owner','identifier','ancestors','operative','credit','notes','candidateOnly','stageEligible','releaseEligible']);
    requireDetached(exactOperative && independent.candidateOnly===true && independent.stageEligible===false
      && independent.releaseEligible===false && independent.owner===row.publisherId
      && independent.identifier===row.identifier && JSON.stringify(independent.ancestors)===JSON.stringify(ancestors));
    const literal=exactObject(independent.operative,['num','heading','paragraphs']);
    // No compare or emission of its Credit/Notes data. Their preserved bytes
    // are only part of the external oracle's immutable raw fixture scope.
    requireDetached(authored.num===literal.num && authored.heading===literal.heading
      && JSON.stringify(authored.paragraphs)===JSON.stringify(literal.paragraphs));
    return ok({candidateOnly:true as const,releaseEligible:false as const,stageEligible:false as const,
      edition:q.edition, memberSha256:q.memberSha256, rosterSha256:expected.rosterSha256,
      records:records.map(({publisherId,identifier,slot,sourceStatus},order)=>{
        const identity={publisherId,identifier,slot,sourceStatus};
        return order===expected.ordinal ? {...identity,state:'operative-only' as const,operative:authored}
          : {...identity,state:'held' as const,reason:sourceStatus===null?'no-reviewed-operative-frame':'publisher-source-status'};
      })});
  } catch(cause:unknown) {
    return err(cause instanceof Error ? cause : new Error('Detached selected ordinary cohort refused'));
  }
}
