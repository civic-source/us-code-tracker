interface Node {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: Node[];
}
export interface FootnoteEdge { id: string; marker: string; count: number }
interface Edge { link: Node; block: Node }
const REF = /^#civic-fn-([A-Za-z][A-Za-z0-9_-]{0,95})$/;
const NOTE_ID = /^[A-Za-z][A-Za-z0-9_-]{0,95}$/;
function visit(node: Node, accept: (n: Node) => void) {
  accept(node);
  for (const child of node.children ?? []) visit(child, accept);
}
function label(link: Node): string | undefined {
  return link.children?.length === 1 && link.children[0]?.type === 'text' ? link.children[0].value : undefined;
}
function headingText(node: Node): string {
  return node.value ?? node.children?.map(headingText).join('') ?? '';
}
function reservedFragment(href: string): boolean {
  const reserved = (value: string) => value.startsWith('#civic-fn-') || value.startsWith('#civic-fnref-');
  if (!href.startsWith('#')) return false;
  if (!href.includes('%')) return reserved(href);
  let decoded: string;
  try { decoded = decodeURIComponent(href); } catch { return reserved(href); }
  if (decoded !== href && reserved(decoded)) throw new Error('Source footnote fragment must be written literally');
  return reserved(href);
}
function add(map: Map<string, Edge[]>, id: string, edge: Edge) {
  const values = map.get(id) ?? [];
  values.push(edge);
  map.set(id, values);
}
function refId(id: string, occurrence: number) {
  return `civic-fnref-${id}${occurrence === 1 ? '' : `--occ-${occurrence}`}`;
}
function indexExpected(expected: readonly FootnoteEdge[]) {
  const ids = new Set<string>();
  const reverse = new Map<string, string>();
  for (const { id, count, marker } of expected) {
    if (!Number.isSafeInteger(count) || count < 1 || count > 200 || !NOTE_ID.test(id)
        || !/^\d{1,6}$/.test(marker) || ids.has(id)) throw new Error('Invalid source footnote proof');
    ids.add(id);
    for (let i = 1; i <= count; i++) {
      const key = '#' + refId(id, i);
      if (reverse.has(key)) throw new Error('Reference ID collision');
      reverse.set(key, id);
    }
  }
  return { ids, reverse };
}
function collect(tree: Node, expected: ReturnType<typeof indexExpected>) {
  let lane: 'operative' | 'notes' | 'editorial' = 'operative';
  let seenNotes = false;
  const from = new Map<string, Edge[]>();
  const to = new Map<string, Edge[]>();
  const reserved = new Set<string>();
  for (const block of tree.children ?? []) {
    if (/^h[1-6]$/.test(block.tagName ?? '')) {
      const title = headingText(block).trim().toLowerCase();
      if (block.tagName === 'h2' && title === 'notes' && !seenNotes) {
        lane = 'notes';
        seenNotes = true;
      } else if (title === 'source credit' || lane !== 'operative') {
        lane = 'editorial';
      }
    }
    visit(block, link => {
      const idAttr = link.properties?.id;
      if (typeof idAttr === 'string') reserved.add(idAttr);
      const href = link.properties?.href;
      if (link.tagName !== 'a' || typeof href !== 'string' || !reservedFragment(href)) return;
      if (href.startsWith('#civic-fn-')) {
        const id = REF.exec(href)?.[1];
        if (!id || !expected.ids.has(id) || lane !== 'operative') throw new Error('Undeclared footnote reference');
        add(from, id, { link, block });
      } else if (href.startsWith('#civic-fnref-')) {
        const id = expected.reverse.get(href);
        if (!id || lane !== 'notes' || block.tagName !== 'p' || !block.children?.includes(link))
          throw new Error('Undeclared footnote return');
        add(to, id, { link, block });
      }
    });
  }
  return { from, to, reserved };
}
export function bindSourceFootnoteLinks(expected: readonly FootnoteEdge[]) {
  const contract = indexExpected(expected);
  return (tree: Node) => {
    const { from, to, reserved } = collect(tree, contract);
    for (const { id, count, marker } of expected) {
      const refs = from.get(id);
      const targets = to.get(id);
      const note = targets?.[0]?.block;
      const noteId = `civic-fn-${id}`;
      if (refs?.length !== count || targets?.length !== count || !note || reserved.has(noteId)
          || note.children?.[0] !== targets[0]?.link) throw new Error('Invalid footnote definition');
      note.properties = { ...note.properties, id: noteId, role: 'doc-footnote' };
      for (let i = 0; i < count; i++) {
        const occurrence = i + 1;
        const own = refId(id, occurrence);
        const ref = refs[i]!.link;
        const { link, block } = targets[i]!;
        if (reserved.has(own) || label(ref) !== marker || block !== note
            || link.properties?.href !== '#' + own || label(link) !== (i === 0 ? marker : `↩ ${occurrence}`))
          throw new Error('Incorrect footnote edge or marker');
        ref.properties = { ...ref.properties, id: own, role: 'doc-noteref' };
        link.properties = { ...link.properties, role: 'doc-backlink',
          ariaLabel: count === 1 ? `Back to reference ${marker}` : `Back to reference ${occurrence} of note ${marker}` };
      }
    }
  };
}


/** An admitted empty proof cannot authorize reserved source-footnote fragments. */
export function rejectUnboundFootnoteLinks() {
  return (tree: Node) => {
    visit(tree, (node) => {
      const href = node.properties?.href;
      if (node.tagName === 'a' && typeof href === 'string'
          && reservedFragment(href)) {
        throw new Error('Source footnote link has no admitted publisher proof');
      }
    });
  };
}
