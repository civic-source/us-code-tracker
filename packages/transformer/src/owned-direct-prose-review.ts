import { createHash } from 'node:crypto';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { err, ok, type Result } from '@civic-source/types';
import { compileOwnedTitle, type OwnedTitleOptions } from './owned-title.js';
import { getAttributes, getElementName } from './xml-utils.js';
import { generateOwnedSectionBody } from './review-direct-prose-adapter.js';
import { parseUslmXml } from './parser.js';

const USLM = 'http://xml.house.gov/schemas/uslm/1.0';
const LIST = new Set(['subsection', 'paragraph', 'subparagraph', 'clause', 'subclause']);
const SECTION_SPINE = new Set(['uscDoc','main','title','chapter','division','level','part','subchapter','subdivision','subpart','subtitle','section']);
const LOCATOR = /^\/\*(?:\/\*\[[1-9][0-9]{0,7}\]){1,32}$/;
type Evidence = {
  options: OwnedTitleOptions;
  section: { identifier: string; id: string; locator: string; };
  run: { identifier: string; id: string; locator: string; paragraphCount: number; };
};
type Output = { status: 'rendered-for-independent-review'; bodyMarkdown: string; baselineBodySha256: string;
  bodySha256: string; projectedNoteIds: string[]; };
type Node = { name: string; children: unknown[]; attrs: Record<string, string> };
const element = (value: unknown): Node | undefined => {
  const name = getElementName(value);
  if (!name || name.startsWith('?') || name.startsWith('#')) return;
  const children = (value as Record<string, unknown>)[name];
  if (Array.isArray(children)) return { name, children, attrs: getAttributes(value) };
};
const elements = (nodes: unknown[]): Node[] => nodes.map(element).filter((node): node is Node => !!node);
const hash = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');

function resolve(nodes: unknown[], locator: string, kinds: (depth: number) => ReadonlySet<string>, requireNamespace = true): Node {
  if (!LOCATOR.test(locator)) throw new Error('Invalid source locator');
  const indices = [1, ...Array.from(locator.matchAll(/\[(\d+)\]/g), match => Number(match[1]))];
  let scope: string | undefined;
  let node: Node | undefined;
  for (const [depth, index] of indices.entries()) {
    node = elements(nodes)[index - 1];
    if (!node || !kinds(depth).has(node.name)) throw new Error('Unsupported source owner ancestry');
    scope = node.attrs['@_xmlns'] ?? scope;
    if (requireNamespace && scope !== USLM) throw new Error('Expected publisher namespace for scoped source owner');
    assertPlainIdentity(node);
    nodes = node.children;
  }
  return node!;
}

function assertPlainIdentity(node: Node): void {
  if (Object.keys(node.attrs).some(key => /^@_[^:]+:(?:(?:id|idref|identifier|class|type|value|status))$/.test(key))) {
    throw new Error('Unexpected qualified source identity');
  }
}

function assertRunNamespace(node: Node, depth = 0): void {
  if (depth > 64 || node.name.includes(':') || (node.attrs['@_xmlns'] !== undefined && node.attrs['@_xmlns'] !== USLM)) {
    throw new Error('Unsupported namespace in scoped direct prose');
  }
  assertPlainIdentity(node);
  for (const child of elements(node.children)) assertRunNamespace(child, depth + 1);
}

function operativeRunCount(nodes: unknown[], depth = 0): number {
  if (depth > 21) throw new Error('Unsupported scoped owner depth');
  const children = elements(nodes);
  const chapeaux = children.filter(node => /(?:^|:)chapeau$/.test(node.name)).length;
  let count = Number(chapeaux > 1);
  for (const child of children) if (LIST.has(child.name.split(':').at(-1)!)) {
    count += operativeRunCount(child.children, depth + 1);
  }
  return count;
}

function assertUniqueDocumentIds(document: unknown[], ids: ReadonlySet<string>): void {
  const seen = new Set<string>();
  const stack = [document];
  for (let nodes = stack.pop(); nodes; nodes = stack.pop()) {
    for (const node of elements(nodes)) {
      for (const [key, id] of Object.entries(node.attrs)) {
        if (!/^@_(?:[^:]+:)?id$/.test(key) || !ids.has(id)) continue;
        if (key !== '@_id' || seen.has(id)) throw new Error('Duplicate or qualified projected source ID');
        seen.add(id);
      }
      stack.push(node.children);
    }
  }
  if (seen.size !== ids.size) throw new Error('Missing projected source ID');
}

/** Dormant one-owner proof experiment. Output is never an admission or publication receipt. */
export function renderDirectProseOwnerForReview(
  member: Uint8Array, evidence: Evidence, pinnedEvidenceSha256: string,
): Result<Output> {
  try {
    if (!/^[a-f0-9]{64}$/.test(pinnedEvidenceSha256) || hash(JSON.stringify(evidence)) !== pinnedEvidenceSha256) {
      throw new Error('Scoped evidence digest mismatch');
    }
    if (member.byteLength > 128 * 1024 * 1024 || hash(member) !== evidence.options.sourceSha256) {
      throw new Error('Scoped member digest or size mismatch');
    }
    const xml = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(member);
    if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml) || XMLValidator.validate(xml) !== true) throw new Error('Malformed or unsupported scoped XML');
    if (!Object.hasOwn(evidence.run, 'identifier') || typeof evidence.run.identifier !== 'string'
        || !evidence.run.identifier.trim()) throw new Error('Scoped run identifier is missing or invalid');
    if (!evidence.run.locator.startsWith(evidence.section.locator + '/')
        || !Number.isSafeInteger(evidence.run.paragraphCount) || evidence.run.paragraphCount < 2) {
      throw new Error('Scoped witness must name a repeated run within the section');
    }
    const raw: unknown = new XMLParser({ preserveOrder: true, ignoreAttributes: false, removeNSPrefix: false, processEntities: false }).parse(xml);
    if (!Array.isArray(raw)) throw new Error('Expected publisher document');
    const rawSection = resolve(raw, evidence.section.locator, () => SECTION_SPINE);
    const sectionDepth = Array.from(evidence.section.locator.matchAll(/\[/g)).length;
    const rawRun = resolve(raw, evidence.run.locator, depth => depth <= sectionDepth ? SECTION_SPINE : LIST);
    if (rawSection.name !== 'section' || rawSection.attrs['@_identifier'] !== evidence.section.identifier
        || rawSection.attrs['@_id'] !== evidence.section.id
        || !rawRun.attrs['@_id'] || rawRun.attrs['@_id'] !== evidence.run.id
        || !rawRun.attrs['@_identifier'] || rawRun.attrs['@_identifier'] !== evidence.run.identifier
        || operativeRunCount(rawSection.children) !== 1
        || elements(rawRun.children).filter(node => node.name === 'chapeau').length !== evidence.run.paragraphCount) {
      throw new Error('Scoped publisher owner or repeated-run roster mismatch');
    }
    assertRunNamespace(rawRun);
    const baseline = compileOwnedTitle(xml, evidence.options);
    if (!baseline.ok) throw baseline.error;
    const matching = baseline.value.sections.filter(row => row.owner.identifier === evidence.section.identifier
      && row.owner.publisherId === evidence.section.id);
    if (matching.length !== 1) throw new Error('Scoped section did not match the canonical owner roster');
    const decoded = parseUslmXml(xml);
    if (!decoded.ok) throw decoded.error;
    const section = resolve(decoded.value.root, evidence.section.locator, () => SECTION_SPINE, false);
    if (section.attrs['@_id'] !== rawSection.attrs['@_id']) throw new Error('Scoped renderer owner drift');
    const noteIds = new Set<string>();
    const bodyMarkdown = generateOwnedSectionBody(section.children, noteIds);
    assertUniqueDocumentIds(raw, new Set([evidence.section.id, evidence.run.id, ...noteIds]));
    if (!matching[0] || matching[0].bodyMarkdown === bodyMarkdown) throw new Error('Scoped render did not change candidate bytes');
    return ok({ status:'rendered-for-independent-review', bodyMarkdown, bodySha256:hash(bodyMarkdown),
      baselineBodySha256:hash(matching[0].bodyMarkdown), projectedNoteIds:[...noteIds] });
  } catch (error: unknown) {
    return err(error instanceof Error ? error : new Error(String(error)));
  }
}
