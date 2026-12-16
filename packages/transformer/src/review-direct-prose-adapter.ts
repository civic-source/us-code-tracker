import { repeatedDirectParagraphs, type PendingNote } from './direct-prose-run.js';
import { generateSectionBody } from './markdown-generator.js';
import { findNoteElements } from './rich-structure.js';
import { findElements, getElementName } from './xml-utils.js';

const lists = new Set(['subsection','paragraph','subparagraph','clause','subclause']);

export function generateOwnedSectionBody(section: unknown[], ids: Set<string>): string {
  const notes = new Map<string, PendingNote>();
  const index = new Map<string,string>();
  const baseline = generateSectionBody(section);
  function project(children: unknown[], depth: number): unknown[] {
    if (depth > 21) throw new Error('Candidate source projection exceeds bounded depth');
    const lead = repeatedDirectParagraphs(children, notes);
    const added = new Map<unknown[], [string, PendingNote]>();
    for (const [id,note] of notes) {
      if (index.has(id)) continue;
      const marker = 'CIVICREVIEWNOTE-'+id+'-TOKEN';
      if (baseline.includes(marker)) throw new Error('Candidate note sentinel collides with original body');
      index.set(id, marker);
      added.set(note.sourceChildren,[id,note]);
    }
    let pos = 0;
    return children.flatMap(node => {
      const tag = getElementName(node);
      if (!tag) return [node];
      const e = findElements([node],tag)[0];
      if (!e) throw new Error('Unsupported candidate projection node');
      const shape = node as Record<string, unknown>;
      if (lead && tag === 'chapeau') {
        const text = lead[pos++];
        if (!text) throw new Error('Scoped source run drift');
        const projected: unknown[] = [{continuation:[{'#text':text}]}];
        for (const source of findElements(e.children,'note')) {
          const match = added.get(source.children);
          if (!match) throw new Error('Unbound footnote in candidate continuation');
          projected.push({note:[{'#text':index.get(match[0])}], ':@':source.attrs});
        }
        return projected;
      }
      if (lists.has(tag)) return [{...shape,[tag]:project(e.children,depth+1)}];
      return [node];
    });
  }
  // Section-root chapeaux are not part of the qualified numbered-run grammar.
  if (findElements(section,'chapeau').length > 1) throw new Error('Unsupported section-root run');
  const projected = section.map(node => {
    const tag = getElementName(node);
    if (!tag || !lists.has(tag)) return node;
    const e = findElements([node],tag)[0]!;
    return {...(node as Record<string,unknown>),[tag]:project(e.children,1)};
  });
  const sourceNotes = findNoteElements(section);
  const rendered = generateSectionBody(projected);
  const lines = rendered.split('\n');
  const notesHeading = lines.lastIndexOf('## Notes');
  for (const [id, note] of notes) {
    const matched = sourceNotes.filter(n => n.attrs['@_type'] === 'footnote' && n.attrs['@_id'] === id);
    if (matched.length !== 1 || matched[0]?.children !== note.sourceChildren) {
      throw new Error('Projected footnote definition is missing, duplicated, or not the same source node');
    }
    const marker = index.get(id)!;
    const found = lines.indexOf(marker);
    if (notesHeading < 0 || found <= notesHeading || lines.lastIndexOf(marker) !== found
        || rendered.split(marker).length !== 2) {
      throw new Error('Projected footnote definition is missing or outside its Notes lane');
    }
    lines[found] = '\n'+note.definition+'\n';
    ids.add(id);
  }
  return lines.join('\n');
}
