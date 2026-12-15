import { extractTextFromNodes, findElements, getAttributes, getElementName, normalizedSourceText } from './xml-utils.js';

const CONTAINERS = new Set(['p', 'content', 'chapeau', 'heading', 'continuation']);
const ID = /^[A-Za-z][A-Za-z0-9_-]{0,95}$/;
const MARKER = /^[0-9]{1,6}$/;
const NO_INLINE = new Set(['notes', 'note', 'sourceCredit', 'quotedContent', 'section']);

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
  const num = findElements(element?.children ?? [], 'num')[0];
  const marker = normalizedSourceText(num?.children ?? []);
  const body = normalizedSourceText((element?.children ?? []).filter(n => getElementName(n) !== 'num'));
  if (!ID.test(id) || !MARKER.test(marker) || !body || !element || !markerRef
      || element.children.some(n => getElementName(n) !== null && getElementName(n) !== 'num')
      || findElements(element.children, 'num').length !== 1
      || markerRef.attrs['@_class'] !== 'footnoteRef' || markerRef.attrs['@_idref'] !== id
      || normalizedSourceText(markerRef.children) !== marker) {
    throw new Error('Inline footnote is not a qualified source pair');
  }
  return { id, marker, body };
}

interface RefTokens { marker: string; count: number }
function project(nodes: unknown[], parent: string, notes: Map<string, NoteToken>,
                 refs: Map<string, RefTokens>, isTopLevelNum = false): unknown[] {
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
      if (hasSpacer) out.pop();
      continue;
    }
    const children = object[name];
    out.push(Array.isArray(children) && !NO_INLINE.has(name)
      ? { ...object, [name]: project(children, name, notes, refs, parent === '' && name === 'num') } : node);
  }
  return out;
}

export function projectInlineFootnotes(owner: unknown[]): { operative: unknown[]; editorial: string[] } | undefined {
  const notes = new Map<string, NoteToken>();
  const refs = new Map<string, RefTokens>();
  const operative = project(owner, '', notes, refs);
  if (refs.size !== notes.size || [...refs].some(([id, ref]) => notes.get(id)?.marker !== ref.marker)) throw new Error('Unpaired inline footnote');
  if (!notes.size) return;
  const editorial: string[] = [];
  function collect(nodes: unknown[]): void {
    for (const n of nodes) {
      const name = getElementName(n);
      const obj = record(n);
      if (!name || !obj || !Array.isArray(obj[name])) continue;
      const children = obj[name] as unknown[];
      if (name !== 'note') {
        collect(children);
        continue;
      }
      const token = notes.get(getAttributes(n)['@_id'] ?? '');
      if (token && getAttributes(n)['@_type'] === 'footnote') {
        const literal = token.body.replace(/[!-/:-@[-`{-~]/g, c => `&#${c.charCodeAt(0)};`);
        const count = refs.get(token.id)?.count ?? 0;
        const returns = Array.from({ length: count - 1 }, (_, i) =>
          `[↩ ${i + 2}](#civic-fnref-${token.id}--occ-${i + 2})`).join(' ');
        editorial.push(`[${token.marker}](#civic-fnref-${token.id}) ${literal}${returns ? ' ' + returns : ''}`);
      } else {
        const text = extractTextFromNodes(children).trim();
        if (text) editorial.push(text);
      }
    }
  }
  collect(owner);
  return { operative, editorial };
}
