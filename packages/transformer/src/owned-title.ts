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

function sourceTitle(xml: string, options: OwnedTitleOptions, candidate?: CandidateAncestry): Element {
  if (!/^[1-9][0-9]*[a-z]?$/.test(options.title) || !/^PL [0-9]+-[0-9]+(?:not[0-9]+)*$/.test(options.release)) {
    throw new Error('Expected exact title and release coordinates');
  }
  if (new Date(options.generatedAt).toISOString() !== options.generatedAt) throw new Error('Expected fixed generation timestamp');
  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml)) throw new Error('DTD and entity declarations are prohibited');
  if (createHash('sha256').update(xml).digest('hex') !== options.sourceSha256) throw new Error('Pinned source digest mismatch');
  assertOwnerNamespaces(xml);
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
type Context = { parent: string; chapter: Chapter | null };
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
type SourceEntry = { element: Element; chapter: Chapter | null };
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
      yield { element: el, chapter: ctx.chapter };
    } else if (OWNED_CONTAINERS.has(kind)) {
      yield* sections(el.children, containerContext(kind, el, ctx, candidate), candidate);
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
