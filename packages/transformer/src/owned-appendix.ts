import { createHash } from 'node:crypto';
import { XMLParser, XMLValidator } from 'fast-xml-parser';

const USLM = 'http://xml.house.gov/schemas/uslm/1.0';
const DC = 'http://purl.org/dc/elements/1.1/';
const DCTERMS = 'http://purl.org/dc/terms/';
type XmlNode = Record<string, unknown>;
type Element = { name: string; children: XmlNode[]; attributes: Record<string, string> };

type AppendixPublicationIdentity = `Online@${number}-${number}`
  | `Online@${number}-${number}not${number}`
  | `Online@${number}-${number}not${number}and${string}`;

export interface AppendixNoticePin {
  edition: AppendixPublicationIdentity;
  memberName: 'usc50A.xml';
  memberSha256: string;
  memberBytes: number;
}

export interface AppendixNoticeCandidate {
  schema: 'usct.appendix-candidate/v1';
  scope: '50a-document-notice-only';
  releaseEligible: false;
  source: AppendixNoticePin & { documentNumber: '50a' };
  records: readonly [{
    kind: 'document-notice';
    number: string;
    heading: string;
    paragraphs: readonly [string, string];
  }];
}

function elements(nodes: XmlNode[]): Element[] {
  return nodes.flatMap(node => Object.entries(node).flatMap(([name, children]) => {
    if (name === ':@') return [];
    if (name === '#text' && typeof children === 'string' && !children.trim()) return [];
    if (!Array.isArray(children)) throw new Error('Unexpected mixed appendix structure');
    return [{ name, children: children as XmlNode[], attributes: (node[':@'] ?? {}) as Element['attributes'] }];
  }));
}

function shape(nodes: XmlNode[], names: string[]): Element[] {
  const found = elements(nodes);
  if (found.length !== names.length || found.some((el, index) => el.name !== names[index])) {
    throw new Error(`Unexpected appendix structure; expected ${names.join(', ')}`);
  }
  return found;
}

function one(elements: Element[], name: string): Element {
  const found = elements.filter(el => el.name === name);
  if (found.length !== 1 || !found[0]) throw new Error(`Expected one publisher ${name}`);
  return found[0];
}

function plain(element: Element): string {
  const content = element.children[0]?.['#text'];
  if (element.children.length !== 1 || typeof content !== 'string' || !content.trim()) {
    throw new Error(`Expected plain publisher ${element.name}`);
  }
  return content;
}

function validateAttributes(element: Element, root = false): void {
  for (const attr of Object.keys(element.attributes)) {
    if (!root && /^@_xmlns(?::|$)/.test(attr)) {
      throw new Error('Appendix namespace redeclaration is unsupported');
    }
    if (/^@_(?:[^:]+:)?(?:id|identifier)$/.test(attr)) {
      throw new Error('Title 50 Appendix notice must have no publisher owner ID');
    }
    if (/^@_[^:]+:(?:value|type|topic|status)$/.test(attr)) {
      throw new Error('Qualified appendix identity attribute is unsupported');
    }
  }
  for (const node of element.children) {
    if ('#text' in node) continue;
    for (const child of elements([node])) validateAttributes(child);
  }
}

/** Nonpublishing projection of the exact notice-only appendix shape. The caller supplies an independent source pin. */
export function projectOwnedAppendixNotice(source: Uint8Array, pin: AppendixNoticePin): AppendixNoticeCandidate {
  if (pin.memberName !== 'usc50A.xml'
      || !/^Online@[1-9]\d{0,2}-[1-9]\d{0,4}(?:not[1-9]\d{0,4}(?:and[1-9]\d{0,4})*)?$/.test(pin.edition)
      || !Number.isSafeInteger(pin.memberBytes) || pin.memberBytes < 1 || pin.memberBytes > 64 * 1024
      || pin.memberBytes !== source.byteLength || !/^[a-f0-9]{64}$/.test(pin.memberSha256)
      || createHash('sha256').update(source).digest('hex') !== pin.memberSha256) {
    throw new Error('Appendix source pin does not match supplied bytes');
  }
  const xml = new TextDecoder('utf-8', { fatal: true }).decode(source);
  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml) || XMLValidator.validate(xml) !== true) {
    throw new Error('Appendix XML must be well formed without DTD or entities');
  }
  const parser = new XMLParser({
    preserveOrder: true, ignoreAttributes: false, parseTagValue: false, trimValues: false,
    ignoreDeclaration: true, ignorePiTags: true,
  });
  const root = one(shape(parser.parse(xml) as XmlNode[], ['uscDoc']), 'uscDoc');
  if (root.attributes['@_xmlns'] !== USLM || root.attributes['@_xmlns:dc'] !== DC
      || root.attributes['@_xmlns:dcterms'] !== DCTERMS) {
    throw new Error('Expected the publisher USLM and Dublin Core namespaces');
  }
  validateAttributes(root, true);
  const document = shape(root.children, ['meta', 'appendix']);
  const metadata = shape(one(document, 'meta').children, [
    'dc:title', 'dc:type', 'docNumber', 'docPublicationName', 'property', 'dc:publisher', 'dcterms:created', 'dc:creator',
  ]);
  for (const field of metadata) plain(field);
  if (plain(one(metadata, 'dc:title')) !== 'Title 50 Appendix'
      || plain(one(metadata, 'dc:type')) !== 'USCTitleAppendix'
      || plain(one(metadata, 'dc:publisher')) !== 'OLRC'
      || plain(one(metadata, 'docNumber')) !== '50a'
      || plain(one(metadata, 'docPublicationName')) !== pin.edition
      || one(metadata, 'property').attributes['@_role'] !== 'is-positive-law'
      || plain(one(metadata, 'property')) !== 'no') {
    throw new Error('Appendix publisher metadata disagrees with the pinned document');
  }
  const parts = shape(one(document, 'appendix').children, ['num', 'heading', 'note', 'notes']);
  const number = one(parts, 'num');
  const note = one(parts, 'note');
  const editorial = one(parts, 'notes');
  if (number.attributes['@_value'] !== '50a' || note.attributes['@_topic'] !== 'miscellaneous'
      || editorial.attributes['@_type'] !== 'uscNote') {
    throw new Error('Unexpected appendix notice identity or kind');
  }
  const printed = one(shape(note.children, ['p']), 'p');
  const editorialNote = one(shape(editorial.children, ['note']), 'note');
  if (editorialNote.attributes['@_topic'] !== 'miscellaneous') {
    throw new Error('Unexpected appendix editorial notice identity or kind');
  }
  const disposition = one(shape(editorialNote.children, ['p']), 'p');
  return {
    schema: 'usct.appendix-candidate/v1', scope: '50a-document-notice-only', releaseEligible: false,
    source: { edition: pin.edition, memberName: 'usc50A.xml', memberBytes: pin.memberBytes,
      memberSha256: pin.memberSha256, documentNumber: '50a' },
    records: [{ kind: 'document-notice', number: plain(number), heading: plain(one(parts, 'heading')),
      paragraphs: [plain(printed), plain(disposition)] }],
  };
}
