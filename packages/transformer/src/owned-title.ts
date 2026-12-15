import { createHash } from 'node:crypto';
import { err, ok, type Result } from '@civic-source/types';
import { buildSectionPath, generateSectionBody, SectionStatusSchema, type SectionStatus } from './markdown-generator.js';
import { parseUslmXml } from './parser.js';
import { assertOwnerNamespaces, OWNED_CONTAINERS } from './owned-namespace.js';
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
const NON_STRUCTURAL = new Set(['num', 'heading', 'subheading', 'note', 'notes', 'sourceCredit', 'toc']);
const ANCESTRY = new Map([
  ['subtitle', 'st'], ['part', 'pt'], ['subpart', 'spt'], ['subchapter', 'sch'], ['division', 'div'],
]);

function one(children: unknown[], name: string): Element {
  const matches = findElements(children, name);
  if (matches.length !== 1 || !matches[0]) throw new Error(`Expected one publisher ${name}`);
  return matches[0];
}

function sourceTitle(xml: string, options: OwnedTitleOptions): Element {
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
  const title = one(one(doc.children, 'main').children, 'title');
  if (title.attrs['@_identifier'] !== `/us/usc/t${options.title}` || one(title.children, 'num').attrs['@_value'] !== options.title) {
    throw new Error('Publisher title mismatch');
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
type SourceEntry = { element: Element; chapter: Chapter | null };
type TitleState = Omit<OwnedTitle, 'provenance'> & { ids: Set<string>; destinations: Set<string>; noticesSeen: Set<string> };

function containerContext(kind: string, element: Element, ctx: Context): Context {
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

function containsSection(nodes: unknown[]): boolean {
  return nodes.some((node) => {
    const name = getElementName(node);
    return name === 'section' || (name !== null && containsSection(childrenFor(node, name)));
  });
}

function childrenFor(node: unknown, kind: string): unknown[] {
  const candidate = (node as Record<string, unknown>)[kind];
  return Array.isArray(candidate) ? candidate : [];
}

function* sections(nodes: unknown[], ctx: Context): Generator<SourceEntry> {
  for (const node of nodes) {
    const kind = getElementName(node);
    if (!kind || NON_STRUCTURAL.has(kind)) continue;
    const el = findElements([node], kind)[0];
    if (!el) continue;
    if (kind === 'section') yield { element: el, chapter: ctx.chapter };
    else if (OWNED_CONTAINERS.has(kind)) yield* sections(el.children, containerContext(kind, el, ctx));
    else if (containsSection(el.children)) throw new Error(`Unsupported section container: ${kind}`);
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
  try {
    const title = sourceTitle(xml, options);
    const identifier = `/us/usc/t${options.title}`;
    const state: TitleState = { ids: new Set(), destinations: new Set(), noticesSeen: new Set(), sections: [], notices: [] };
    for (const entry of sections(title.children, { parent: identifier, chapter: null })) entryToOutput(entry, identifier, options, state);
    if (state.ids.size === 0) throw new Error('Publisher title has no admitted sections or notices');
    return ok({ provenance: { ...options }, sections: state.sections, notices: state.notices });
  } catch (error: unknown) {
    return err(error instanceof Error ? error : new Error(String(error)));
  }
}
