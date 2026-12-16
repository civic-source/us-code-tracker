import { extractTextFromNodes, findElements, getElementName } from './xml-utils.js';

export type EditorialSignatureWitness = readonly { notePublisherId: string; signatures: readonly string[] }[];
type Element = ReturnType<typeof findElements>[number];
function element(node: unknown, name: string): Element {
  const el = findElements([node], name)[0];
  if (!el) throw new Error('Unsupported editorial signature node');
  return el;
}

function plainName(signature: Element): string {
  const kids = signature.children.filter(node => getElementName(node) || extractTextFromNodes([node]));
  const name = kids.length === 1 ? findElements(kids, 'name')[0] : undefined;
  if (Object.keys(signature.attrs).length || !name || Object.keys(name.attrs).length ||
      name.children.some(node => getElementName(node))) throw new Error('Unsupported editorial signature shape');
  const text = extractTextFromNodes(name.children);
  if (!text || /[<>\[\]*_`\\]/.test(text)) throw new Error('Unsupported editorial signature text');
  return text;
}

function projectNote(node: unknown, evidence: Map<string, readonly string[]>): unknown {
  const note = element(node, 'note');
  const id = note.attrs['@_id'];
  const expected = id ? evidence.get(id) : undefined;
  const signatures = findElements(note.children, 'signature');
  if (!signatures.length) {
    if (expected) throw new Error('Missing editorial signature evidence in source note');
    return node;
  }
  if (!id || !expected || note.attrs['@_topic'] !== 'executiveMemo' ||
      !same(signatures.map(plainName), expected)) throw new Error('Editorial signature ownership or witness mismatch');
  evidence.delete(id);
  return { ...(node as Record<string, unknown>), note: note.children.filter(x => getElementName(x) !== 'signature') };
}

function same(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((word,index)=>word===right[index]);
}

function editorialSignatureDepth(nodes: unknown[], editorial = false, depth = 0): number {
  if (depth > 64) throw new Error('Unsupported editorial source nesting');
  let found = 0;
  for (const raw of nodes) {
    const tag = getElementName(raw);
    if (!tag) continue;
    if (tag === 'signature' && editorial) found++;
    const el = element(raw,tag);
    found += editorialSignatureDepth(el.children, editorial || tag === 'notes' || tag === 'note',depth + 1);
  }
  return found;
}

/** Preview only: remove independently attested editorial signature fallbacks from the operative scan.
 * The unmodified complete source is still used for notes, credit and normal legal text.
 */
export function editorialSignatureFallbackInput(children: unknown[], witness: EditorialSignatureWitness): unknown[] {
  const hasSignatures = editorialSignatureDepth(children);
  if (!hasSignatures && !witness.length) return children;
  const evidence = new Map(witness.map(item => [item.notePublisherId,item.signatures]));
  if (evidence.size !== witness.length || hasSignatures !== witness.reduce((n,item)=>n+item.signatures.length,0)) {
    throw new Error('Editorial signature witness count mismatch');
  }
  const filtered = children.map(raw => {
    if (getElementName(raw) !== 'notes') return raw;
    const wrapper = element(raw,'notes');
    return { ...(raw as Record<string,unknown>), notes: wrapper.children.map(node =>
      getElementName(node) === 'note' ? projectNote(node,evidence) : node) };
  });
  if (evidence.size || editorialSignatureDepth(filtered)) throw new Error('Unqualified editorial signature ancestry');
  return filtered;
}
