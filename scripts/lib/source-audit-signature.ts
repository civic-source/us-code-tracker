import { extractTextFromNodes, findElements, generateSectionBody, getElementName } from '@civic-source/transformer';

const NOTES = '\n## Notes\n';
const xmlWhitespace = /^[ \t\r\n]*$/;
type Element = ReturnType<typeof findElements>[number];
function element(node: unknown, name: string): Element {
  const value = findElements([node], name)[0];
  if (!value) throw new Error('Unsupported signature node');
  return value;
}
function onlyElements(children: unknown[]): unknown[] {
  return children.filter(node => getElementName(node) || !xmlWhitespace.test(extractTextFromNodes([node])));
}

/** The audit candidate can remove one native editorial fallback from the operative
 * projection only. Independent XML/DOM checks, not this producer, decide fidelity. */
export function aggregateSignatureBody(children: unknown[]): string | undefined {
  let found = 0;
  function visit(nodes: unknown[], depth: number): void {
    if (depth > 64) throw new Error('Unsupported signature nesting');
    for (const node of nodes) {
      const name = getElementName(node);
      if (!name) continue;
      if (name === 'signature') found++;
      visit(element(node, name).children, depth + 1);
    }
  }
  try {
    visit(children, 0);
    if (found !== 1) return;
    const wrappers = findElements(children, 'notes');
    if (wrappers.length !== 1) return;
    const wrapper = wrappers[0]!;
    const notes = findElements(wrapper.children, 'note').filter(note => findElements(note.children, 'signature').length);
    if (notes.length !== 1) return;
    const note = notes[0]!;
    if (Object.keys(note.attrs).sort().join(',') !== '@_id,@_style,@_topic' ||
        note.attrs['@_topic'] !== 'executiveOrder' || note.attrs['@_style'] !== '-uslm-lc:I86' ||
        !/^[A-Za-z0-9_-]{1,96}$/.test(note.attrs['@_id'] ?? '')) return;
    const signature = findElements(note.children, 'signature')[0]!;
    const parts = onlyElements(signature.children);
    if (Object.keys(signature.attrs).length || parts.length !== 1 || getElementName(parts[0]) !== 'name') return;
    const name = element(parts[0], 'name');
    const literal = extractTextFromNodes(name.children);
    if (Object.keys(name.attrs).length || name.children.some(node => getElementName(node)) ||
        xmlWhitespace.test(literal) || /[<>[\]*_`\\]/.test(literal)) return;

    const filtered = children.map(raw => getElementName(raw) !== 'notes' ? raw : {
      ...(raw as Record<string, unknown>),
      notes: wrapper.children.map(node => {
        if (getElementName(node) !== 'note') return node;
        const item = element(node, 'note');
        if (item.attrs['@_id'] !== note.attrs['@_id']) return node;
        if (item.children !== note.children) throw new Error('Ambiguous signature note');
        return { ...(node as Record<string, unknown>), note: item.children.filter(child => getElementName(child) !== 'signature') };
      })
    });
    const original = generateSectionBody(children);
    const prefix = generateSectionBody(filtered);
    const at = original.indexOf(NOTES), split = prefix.indexOf(NOTES);
    if (at < 0 || split < 0 || original.indexOf(NOTES, at + NOTES.length) !== -1 ||
        prefix.indexOf(NOTES, split + NOTES.length) !== -1) return;
    return prefix.slice(0, split) + original.slice(at);
  } catch {
    // Unknown shapes retain the existing diagnostic mismatch.
    return;
  }
}
