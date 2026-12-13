import { MAX_NESTING_DEPTH, USLM_ELEMENTS } from './constants.js';
import { findElements, getElementName, normalizedSourceText } from './xml-utils.js';

export const NUMBERED_LIST_MARKER = /^\([a-zA-Z0-9]+\)$/;

const INLINE_TAGS: ReadonlySet<string> = new Set(['ref', 'inline', 'i', 'b', 'sup', 'sub', 'term', 'date']);

function isText(node: unknown, whitespaceOnly = false): boolean {
  return !!node && typeof node === 'object' && '#text' in node
    && (!whitespaceOnly || !String(node['#text']).trim());
}

function isInline(nodes: unknown[], depth = 0): boolean {
  return depth <= MAX_NESTING_DEPTH && nodes.every(node => {
    if (isText(node)) return true;
    const tag = getElementName(node);
    if (!tag || !INLINE_TAGS.has(tag)) return false;
    const child = findElements([node], tag)[0];
    return !!child && isInline(child.children, depth + 1);
  });
}

/** Admit numbered, inline-only leaves; preserve unfamiliar item shapes through fallback. */
export function numberedLeafItem(children: unknown[]): { marker: string; text: string } | null {
  const elements = children.filter(node => !isText(node, true));
  if (elements.length !== 2) return null;
  const num = findElements([elements[0]], USLM_ELEMENTS.num)[0];
  const content = findElements([elements[1]], USLM_ELEMENTS.content)[0];
  if (!num || !content || !isInline(num.children) || !isInline(content.children)) return null;
  const marker = normalizedSourceText(num.children);
  const text = escapeLiteralMarkdown(normalizedSourceText(content.children));
  return NUMBERED_LIST_MARKER.test(marker) && text ? { marker, text } : null;
}

/** Character references are decoded as text, not reparsed as Markdown or HTML. */
function escapeLiteralMarkdown(text: string): string {
  return text.replace(/[!-/:-@[-`{-~]/g, char => `&#${char.charCodeAt(0)};`);
}
