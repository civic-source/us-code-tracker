import { renderEditorialCitations } from './editorial-citations.js';
import { findElements, getAttributes, getElementName, normalizedSourceText } from './xml-utils.js';

const CONTAINERS = new Set(['p', 'content', 'chapeau', 'heading', 'continuation']);
const ID = /^[A-Za-z][A-Za-z0-9_-]{0,95}$/;
const MARKER = /^[0-9]{1,6}$/;
const NO_INLINE = new Set(['sourceCredit', 'quotedContent', 'section']);

interface NoteToken { id: string; marker: string; body: string }
type NodeObject = Record<string, unknown>;

function record(node: unknown): NodeObject | undefined {
  return node !== null && typeof node === 'object' && !Array.isArray(node)
    ? node as NodeObject : undefined;
}

function pair(note: NodeObject, before: unknown): NoteToken {
  const id = getAttributes(note)['@_id'] ?? '';
  const markerRef = findElements([before], 'ref')[0];
  const element = findElements([note], 'note')[0];
  const first = element?.children.find(node => getElementName(node) !== null || normalizedSourceText([node]));
  if (getElementName(first) !== 'num') throw new Error('Inline footnote marker must start its source definition');
  const num = findElements(element?.children ?? [], 'num')[0];
  const marker = normalizedSourceText(num?.children ?? []);
  const contents = (element?.children ?? []).filter(n => getElementName(n) !== 'num');
  const body = renderEditorialCitations(contents);
  if (!ID.test(id) || !MARKER.test(marker) || !body || !element || !markerRef
      || contents.some(n => getElementName(n) !== null && getElementName(n) !== 'ref')
      || findElements(element.children, 'num').length !== 1
      || markerRef.attrs['@_class'] !== 'footnoteRef' || markerRef.attrs['@_idref'] !== id
      || normalizedSourceText(markerRef.children) !== marker) {
    throw new Error('Inline footnote is not a qualified source pair');
  }
  return { id, marker, body };
}

interface RefTokens { marker: string; count: number }
type EditorialEvent = { kind: 'ordinary'; body: string } | { kind: 'footnote'; token: NoteToken };
type Projection = { notes: Map<string, NoteToken>; refs: Map<string, RefTokens>; editorial: EditorialEvent[] };

function ordinaryNote(nodes: unknown[], state: Projection): void {
  const body = renderEditorialCitations(nodes);
  if (body) state.editorial.push({ kind: 'ordinary', body });
}

function editorialWrapper(children: unknown[], state: Projection): void {
  for (const node of children) {
    const name = getElementName(node);
    if (!name && !normalizedSourceText([node])) continue;
    const item = findElements([node], 'note')[0];
    if (!item || item.attrs['@_type'] === 'footnote') throw new Error('Unsupported note lane structure');
    ordinaryNote(item.children, state);
  }
}

function project(nodes: unknown[], parent: string, state: Projection, isTopLevelNum = false): unknown[] {
  const { notes, refs } = state;
  const out: unknown[] = [];
  for (const [index, node] of nodes.entries()) {
    const object = record(node);
    const name = getElementName(node);
    if (!object || !name) {
      out.push(node);
      continue;
    }
    if (name === 'ref' && getAttributes(node)['@_class'] === 'footnoteRef') {
      const id = getAttributes(node)['@_idref'] ?? '';
      const marker = normalizedSourceText(findElements([node], 'ref')[0]?.children ?? []);
      const previous = refs.get(id);
      if ((!CONTAINERS.has(parent) && !isTopLevelNum) || !ID.test(id) || !MARKER.test(marker)
          || (previous && previous.marker !== marker)) throw new Error('Unqualified inline footnote reference');
      refs.set(id, { marker, count: (previous?.count ?? 0) + 1 });
      out.push({ '#text': `[${marker}](#civic-fn-${id})` });
      continue;
    }
    if (name === 'note' && getAttributes(node)['@_type'] === 'footnote') {
      const last = record(nodes[index - 1]);
      const hasSpacer = last && '#text' in last && !String(last['#text']).trim();
      const token = pair(object, nodes[index - (hasSpacer ? 2 : 1)]);
      if ((!CONTAINERS.has(parent) && !isTopLevelNum) || notes.has(token.id)) throw new Error('Unqualified inline footnote owner');
      notes.set(token.id, token);
      state.editorial.push({ kind: 'footnote', token });
      if (hasSpacer) out.pop();
      continue;
    }
    const children = object[name];
    if (Array.isArray(children) && name === 'note') {
      ordinaryNote(children, state);
      continue;
    }
    if (Array.isArray(children) && name === 'notes') {
      editorialWrapper(children, state);
      continue;
    }
    out.push(Array.isArray(children) && !NO_INLINE.has(name)
      ? { ...object, [name]: project(children, name, state, parent === '' && name === 'num') } : node);
  }
  return out;
}

function pairDefinition(token: NoteToken, count: number): string {
  const returns = Array.from({ length: count - 1 }, (_, i) =>
    `[↩ ${i + 2}](#civic-fnref-${token.id}--occ-${i + 2})`).join(' ');
  return `[${token.marker}](#civic-fnref-${token.id}) ${token.body}${returns ? ' ' + returns : ''}`;
}

export function projectInlineFootnotes(owner: unknown[]): { operative: unknown[]; editorial: string[] } {
  const state: Projection = { notes: new Map(), refs: new Map(), editorial: [] };
  const operative = project(owner, '', state);
  const { notes, refs } = state;
  if (refs.size !== notes.size || [...refs].some(([id, ref]) => notes.get(id)?.marker !== ref.marker)) throw new Error('Unpaired inline footnote');
  const editorial = state.editorial.map(event => {
    if (event.kind === 'ordinary') return event.body;
    return pairDefinition(event.token, refs.get(event.token.id)!.count);
  });
  return { operative, editorial };
}
