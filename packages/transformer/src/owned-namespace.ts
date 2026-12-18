import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { findElements, getElementName } from './xml-utils.js';

const USLM = 'http://xml.house.gov/schemas/uslm/1.0';
const IDENTITY_ATTRIBUTES = new Set(['identifier', 'id', 'value', 'status']);
export const OWNED_CONTAINERS: ReadonlySet<string> = new Set([
  'chapter', 'division', 'level', 'part', 'subchapter', 'subdivision', 'subpart', 'subtitle',
]);
export const OWNED_EDITORIAL: ReadonlySet<string> = new Set([
  'num', 'heading', 'subheading', 'note', 'notes', 'sourceCredit', 'toc',
]);
const DOCUMENT = new Set(['uscDoc']);
const DOC_CHILDREN = new Set(['meta', 'main']);
const PUBLICATION = new Set(['docPublicationName']);
const TITLES = new Set(['title']);
const NUMBER = new Set(['num']);
const OWNERS = new Set([...OWNED_CONTAINERS, ...OWNED_EDITORIAL, 'section']);

type Scope = ReadonlyMap<string, string>;
type Element = ReturnType<typeof findElements>[number];

function splitQName(name: string): [string, string] {
  const at = name.indexOf(':');
  return at < 0 ? ['', name] : [name.slice(0, at), name.slice(at + 1)];
}

function elementScope(parent: Scope, attrs: Element['attrs']): Scope {
  let scope: Map<string, string> | undefined;
  for (const [key, uri] of Object.entries(attrs)) {
    if (key !== '@_xmlns' && !key.startsWith('@_xmlns:')) continue;
    scope ??= new Map(parent);
    scope.set(key === '@_xmlns' ? '' : key.slice(8), uri);
  }
  return scope ?? parent;
}

function checkAttributes(attrs: Element['attrs']): void {
  for (const name of Object.keys(attrs)) {
    const [prefix, local] = splitQName(name.slice(2));
    if (prefix && prefix !== 'xmlns' && IDENTITY_ATTRIBUTES.has(local)) {
      throw new Error(`Qualified publisher identity attribute is unsupported: ${prefix}:${local}`);
    }
  }
}

function expectedChildren(role: string): ReadonlySet<string> | null {
  if (role === 'uscDoc') return DOC_CHILDREN;
  if (role === 'meta') return PUBLICATION;
  if (role === 'main') return TITLES;
  if (role === 'section') return NUMBER;
  if (role === 'title' || OWNED_CONTAINERS.has(role)) return OWNERS;
  return null;
}

function hasPublisherShapedSection(nodes: unknown[]): boolean {
  for (const node of nodes) {
    const name = getElementName(node);
    if (!name) continue;
    if (splitQName(name)[1] === 'section') return true;
    const element = findElements([node], name)[0];
    if (element && hasPublisherShapedSection(element.children)) return true;
  }
  return false;
}

const OPERATIVE_TYPED = new Set(['num', 'heading', 'content', 'p', 'sourceCredit', 'ref', 'date']);
const COMPOSITE_FOREST_TYPED = new Set([...OPERATIVE_TYPED, 'subsection']);
const COMPOSITE_NUMBERED_TYPED = new Set([...OPERATIVE_TYPED, 'chapeau', 'paragraph']);
const NUMBERED_SMALLCAPS_TYPED = new Set([...COMPOSITE_NUMBERED_TYPED, 'inline']);
const LETTERED_SMALLCAPS_TYPED = new Set([...COMPOSITE_FOREST_TYPED, 'inline']);
const NOTICE_TYPED = new Set(['num', 'heading', 'notes', 'note', 'p', 'ref', 'date']);

function validateTypedNoticeNamespace(nodes: unknown[], parent: Scope, depth = 0, profile = NOTICE_TYPED): void {
  if (depth > 8) throw new Error('Typed notice namespace depth bound');
  for (const node of nodes) {
    const name = getElementName(node);
    if (!name) continue;
    const [prefix, local] = splitQName(name);
    const element = findElements([node], name)[0];
    if (!element) throw new Error('Unsupported typed notice tree token');
    const scope = elementScope(parent, element.attrs);
    if (scope.get(prefix) !== USLM || !profile.has(local)) {
      throw new Error('Unsupported expanded name inside typed notice');
    }
    for (const key of Object.keys(element.attrs)) {
      const [prefix] = splitQName(key.slice(2));
      if (prefix && prefix !== 'xmlns') throw new Error('Qualified typed notice attribute');
    }
    validateTypedNoticeNamespace(element.children, scope, depth + 1, profile);
  }
}


const ORDERED_NOTES_TYPED = new Set(['notes', 'note', 'heading', 'b', 'p', 'ref', 'date', 'quotedContent']);
export type TypedOwnerNamespaceScope =
  | { profile: 'notice'; owner: string }
  | { profile: 'private-composite-owner-v1'; owner: string; nativeForest?: 'ordered-two-subsections-v1' | 'ordered-two-subsections-inline-v1' | 'dated-heading-chapeau-numbered-v1' | 'smallcaps-numbered-chapeau-v1' | 'smallcaps-lettered-subsections-v1' }
  | { profile: 'operative' | 'complete-ordered-notes'; owners: ReadonlySet<string> }
  | { profile: 'partial-editorial-quotes' };
export function compositeOwnerDirectRoles(profile: Extract<TypedOwnerNamespaceScope, {profile:'private-composite-owner-v1'}>['nativeForest']): string {
  switch (profile) {
    case 'dated-heading-chapeau-numbered-v1':
      return 'num,heading,chapeau,paragraph,paragraph,sourceCredit,notes';
    case 'smallcaps-numbered-chapeau-v1':
      return 'num,heading,chapeau,paragraph,paragraph,paragraph,paragraph,sourceCredit,notes';
    default:
      return profile ? 'num,heading,subsection,subsection,sourceCredit,notes' : 'num,heading,content,sourceCredit,notes';
  }
}

const EDITORIAL_QUOTE_TYPED = new Set(['ref', 'date', 'quotedContent', 'inline', 'paragraph', 'num', 'content']);

function editorialQuoteNamespaces(section: Element, parent: Scope): void {
  function children(node: Element, role?: string) {
    return node.children.flatMap(n => {
      const name = getElementName(n);
      if (!name || role && splitQName(name)[1] !== role) return [];
      return findElements([n], name).map(element => ({ name, element }));
    });
  }
  function edge(node: {name: string; element: Element}, s: Scope): Scope {
    const next = elementScope(s, node.element.attrs);
    if (next.get(splitQName(node.name)[0]) !== USLM) throw new Error('Unsupported expanded name inside typed editorial quote');
    checkAttributes(node.element.attrs);
    return next;
  }
  for (const wrapping of children(section, 'notes')) {
    for (const note of children(wrapping.element, 'note')) {
      for (const p of children(note.element, 'p')) {
        for (const quote of children(p.element, 'quotedContent')) {
          const order = children(quote.element).map(n => splitQName(n.name)[1]).join(',');
          if (order !== 'inline,paragraph' && order !== 'inline,paragraph,paragraph,paragraph') continue;
          const noteScope = edge(note, edge(wrapping, parent));
          const paraScope = edge(p, noteScope);
          validateTypedNoticeNamespace(p.element.children, paraScope, 0, EDITORIAL_QUOTE_TYPED);
          for (const h of children(note.element, 'heading')) {
            validateTypedNoticeNamespace(h.element.children, edge(h, noteScope), 0, EDITORIAL_QUOTE_TYPED);
          }
        }
      }
    }
  }
}

function scan(nodes: unknown[], parent: Scope, accepted: ReadonlySet<string>, typed?: TypedOwnerNamespaceScope): void {
  for (const node of nodes) {
    const name = getElementName(node);
    if (!name) continue;
    const [prefix, local] = splitQName(name);
    const element = findElements([node], name)[0];
    if (!element) continue;
    if (!accepted.has(local)) {
      if (accepted !== NUMBER && (local === 'section' || hasPublisherShapedSection(element.children))) {
        throw new Error(`Unsupported section container: ${name}`);
      }
      continue;
    }
    const scope = elementScope(parent, element.attrs);
    if (scope.get(prefix) !== USLM) throw new Error(`Expected USLM namespace for ${local}`);
    checkAttributes(element.attrs);
    if (local === 'section' && typed) {
      const owner = element.attrs['@_id'] ?? '';
      switch (typed.profile) {
        case 'notice':
          if (owner === typed.owner) validateTypedNoticeNamespace(element.children, scope);
          break;
        case 'operative':
          if (typed.owners.has(owner)) validateTypedNoticeNamespace(element.children, scope, 0, OPERATIVE_TYPED);
          break;
        case 'private-composite-owner-v1':
          if (owner === typed.owner) {
            const direct = element.children.filter((child) => getElementName(child));
            const forest = typed.nativeForest !== undefined;
            const numbered = typed.nativeForest === 'dated-heading-chapeau-numbered-v1';
            const capsNumbered = typed.nativeForest === 'smallcaps-numbered-chapeau-v1';
            const capsLettered = typed.nativeForest === 'smallcaps-lettered-subsections-v1';
            const order = compositeOwnerDirectRoles(typed.nativeForest);
            if (direct.map((child) => splitQName(getElementName(child) ?? '')[1]).join(',') !== order) {
              throw new Error('Unexpected direct composite owner roles');
            }
            const notesSlot = direct.length - 1;
            const roles = capsNumbered ? NUMBERED_SMALLCAPS_TYPED : capsLettered ? LETTERED_SMALLCAPS_TYPED
              : numbered ? COMPOSITE_NUMBERED_TYPED : forest ? COMPOSITE_FOREST_TYPED : OPERATIVE_TYPED;
            validateTypedNoticeNamespace(direct.slice(0, notesSlot), scope, 0, roles);
            validateTypedNoticeNamespace(direct.slice(notesSlot), scope, 0, ORDERED_NOTES_TYPED);
          }
          break;
        case 'partial-editorial-quotes':
          editorialQuoteNamespaces(element, scope);
          break;
        case 'complete-ordered-notes':
          if (typed.owners.has(owner)) {
            const wrappers = element.children.filter((child) => splitQName(getElementName(child) ?? '')[1] === 'notes');
            validateTypedNoticeNamespace(wrappers, scope, 0, ORDERED_NOTES_TYPED);
          }
          break;
      }
    }
    const childRoles = expectedChildren(local);
    if (childRoles) scan(element.children, scope, childRoles, typed);
  }
}

/** Check expanded names of the owner spine before using the legacy prefix-stripped body renderer. */
export function assertOwnerNamespaces(xml: string, typed?: TypedOwnerNamespaceScope): void {
  const validity = XMLValidator.validate(xml);
  if (validity !== true) throw new Error('Publisher XML is not well formed');
  const parser = new XMLParser({ preserveOrder: true, ignoreAttributes: false, removeNSPrefix: false, processEntities: false });
  const nodes: unknown = parser.parse(xml);
  if (!Array.isArray(nodes)) throw new Error('Expected publisher XML element sequence');
  if ((typed?.profile === 'complete-ordered-notes' || typed?.profile === 'private-composite-owner-v1') && nodes.filter((node) => {
    const name = getElementName(node);
    return name && !name.startsWith('?');
  }).length !== 1) throw new Error('Expected one USLM source root for ordered Notes');
  scan(nodes, new Map(), DOCUMENT, typed);
}
