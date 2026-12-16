import { extractTextFromNodes, findElements, getElementName } from './xml-utils.js';

const LIST_ROLES = new Set(['subsection', 'paragraph', 'subparagraph', 'clause', 'subclause']);
const FOOTNOTE_ID = /^[A-Za-z][A-Za-z0-9_-]{0,95}$/;
const NOTE_MARKER = /^[0-9]{1,6}$/;

export interface PendingNote { definition: string; sourceChildren: unknown[] }

// Narrow by design: only normalized plain source prose and one leading currency amount.
// Everything that could become markup, GFM autolinks or typography is held for review.
export function assertLiteralProse(text: string): void {
  const prose = text.replace(/^\$[0-9]+(?:,[0-9]{3})*(?= )/, '');
  if (!/^[\p{L}\p{M}\p{N} .,;:()’“”§–—-]*$/u.test(prose)
      || /(?:--|\.\.\.|www\.)/i.test(prose) || /^(?:-(?:\s|$)|[0-9]{1,9}[.)](?:\s|$))/.test(prose)) {
    throw new Error('Repeated direct prose has unsupported literal Markdown characters');
  }
}

function role(node: unknown): string {
  return getElementName(node) ?? (extractTextFromNodes([node]).trim() ? '#text' : '');
}

function element(node: unknown, name: string) {
  const result = findElements([node], name)[0];
  if (!result) throw new Error(`Missing source ${name} group`);
  return result;
}

function repeatedParagraph(nodes: unknown[], notes: Map<string, PendingNote>): string {
  const projected: unknown[] = [];
  for (let index = 0; index < nodes.length; index++) {
    const node = nodes[index];
    const name = role(node);
    if (name === '#text' || name === '') {
      assertLiteralProse(extractTextFromNodes([node]));
      projected.push(node);
      continue;
    }
    if (name !== 'ref') throw new Error('Repeated direct prose has unsupported inline structure');
    const markerRef = element(node, 'ref');
    const id = markerRef.attrs['@_idref'] ?? '';
    const marker = extractTextFromNodes(markerRef.children).trim();
    const following = nodes[index + 1];
    const spacer = following !== undefined && role(following) === '' ? 1 : 0;
    const sourceNote = element(nodes[index + 1 + spacer], 'note');
    const attrs = sourceNote.attrs;
    if (markerRef.attrs['@_class'] !== 'footnoteRef' || !FOOTNOTE_ID.test(id) || !NOTE_MARKER.test(marker) ||
        attrs['@_type'] !== 'footnote' || attrs['@_id'] !== id || notes.has(id) ||
        Object.keys(attrs).length !== 2 || Object.keys(markerRef.attrs).length !== 2 ||
        markerRef.children.some((child) => getElementName(child) !== null)) {
      throw new Error('Repeated direct prose has an unqualified inline note pair');
    }
    const tokens = sourceNote.children.filter((child) => role(child) !== '');
    const number = element(tokens[0], 'num');
    const prose = tokens.slice(1);
    if (extractTextFromNodes(number.children).trim() !== marker || Object.keys(number.attrs).length !== 0 ||
        number.children.some(child => getElementName(child) !== null) || prose.some((child) => role(child) !== '#text')) {
      throw new Error('Repeated direct prose has unsupported footnote content');
    }
    const noteText = extractTextFromNodes(prose).trim();
    if (!noteText) throw new Error('Repeated direct prose contains an empty footnote');
    assertLiteralProse(noteText);
    projected.push({ '#text': `[${marker}](#civic-fn-${id})` });
    notes.set(id, { definition: `[${marker}](#civic-fnref-${id}) ${noteText}`, sourceChildren: sourceNote.children });
    index += 1 + spacer;
  }
  const text = extractTextFromNodes(projected);
  assertLiteralProse(extractTextFromNodes(nodes.filter(node => !getElementName(node))));
  if (!text) throw new Error('Repeated direct prose contains an empty source paragraph');
  return text;
}

export function repeatedDirectParagraphs(children: unknown[], notes: Map<string, PendingNote>): string[] | undefined {
  const groups = findElements(children, 'chapeau');
  if (groups.length < 2) return;
  const roles = children.map(role).filter(Boolean);
  const lead = roles.indexOf('chapeau');
  if (lead !== 1 || roles[0] !== 'num' || roles.slice(lead, lead + groups.length).some((name) => name !== 'chapeau')) {
    throw new Error('Repeated direct prose does not begin under one numbered owner');
  }
  const successors = children.filter((node) => role(node) !== '').slice(lead + groups.length);
  for (const node of successors) {
    const name = role(node);
    if (name === 'continuation') {
      const children = element(node, name).children;
      if (children.some((child) => getElementName(child) !== null)) {
        throw new Error('Repeated direct prose has unsupported continuation structure');
      }
      assertLiteralProse(extractTextFromNodes(children));
    } else if (!LIST_ROLES.has(name)) throw new Error(`Repeated direct prose has unsupported successor: ${name}`);
  }
  return groups.map((group) => repeatedParagraph(group.children, notes));
}
