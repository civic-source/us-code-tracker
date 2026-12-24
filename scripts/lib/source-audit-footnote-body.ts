import { projectReviewedContentFootnote, projectReviewedParagraphFootnote, projectReviewedPlainParagraphFootnote } from '../../packages/transformer/src/candidate-inline-content-footnote.js';
import { generateSectionBody, findElements, getElementName } from '@civic-source/transformer';
import { assertLiteralProse } from '../../packages/transformer/src/direct-prose-run.js';

type Element = ReturnType<typeof findElements>[number];
type Placement = Parameters<typeof projectReviewedContentFootnote>[1];
type Profile = 'direct-content' | 'paragraph-date-stat' | 'paragraph-plain';
const NOTES = '\n## Notes\n';

function replaceParent(children: unknown[], path: readonly number[], transform: (nodes: unknown[]) => unknown[]): unknown[] {
  if (!path.length) return transform(children);
  let ordinal = -1, found = false;
  const projected = children.map(node => {
    const tag = getElementName(node);
    if (!tag) return node;
    if (++ordinal !== path[0]) return node;
    const el = findElements([node], tag)[0];
    if (!el) throw new Error('Invalid admitted footnote source slot');
    found = true;
    return { ...(node as Record<string,unknown>), [tag]: replaceParent(el.children, path.slice(1), transform) };
  });
  if (!found) throw new Error('Missing admitted footnote source slot');
  return projected;
}

function notesSplit(body: string, required: boolean): [string,string] {
  const at = body.indexOf(NOTES);
  if (at < 0 && !required) return [body, ''];
  if (at < 0 || body.lastIndexOf(NOTES) !== at) throw new Error('Ambiguous source-owned footnote Notes lane');
  return [body.slice(0,at),body.slice(at)];
}

/**
 * Current diagnostic candidate body for one independently placed native pair.
 * Keep the unmodified Notes lane except the paired definition's explicit link.
 * No source proof, public route, or renderer admission is issued here.
 */
export function generateReviewedSinglePairFootnoteBody(owner: Element, placement: Placement, profile: Profile) {
  if (profile !== 'direct-content' && profile !== 'paragraph-date-stat' && profile !== 'paragraph-plain') throw new Error('Unknown footnote profile');
  const model = profile === 'direct-content'
    ? projectReviewedContentFootnote(owner, placement) : profile === 'paragraph-plain'
      ? projectReviewedPlainParagraphFootnote(owner, placement) : projectReviewedParagraphFootnote(owner, placement);
  const { id, marker, text } = model.definition;
  assertLiteralProse(text.trim());
  const original = generateSectionBody(owner.children);
  const sentinel = 'CIVICREVIEWNOTE-'+id+'-TOKEN';
  if (original.includes(sentinel)) throw new Error('Footnote marker collides with original source body');
  function pair(nodes: unknown[], prefix: boolean): unknown[] {
    const elements = nodes.map((node,index)=>({tag:getElementName(node),index})).filter(x=>x.tag);
    if (elements[0]?.tag !== 'ref' || elements[1]?.tag !== 'note') throw new Error('Admitted footnote pair source slot changed');
    const ri=elements[0].index,ni=elements[1].index;
    // Exact validated native slots only. All other authored literal and
    // nested date/ref siblings are carried through without reconstruction.
    return nodes.flatMap((node,index)=>{
      if (prefix && index===ri) return [{'#text': '['+marker+'](#civic-fn-'+id+')'}];
      if (index===ni) {
        if (prefix) return [];
        return [{...(node as Record<string,unknown>),note:[{'#text':sentinel}]}];
      }
      return [node];
    });
  }
  const prefix = notesSplit(generateSectionBody(replaceParent(owner.children,placement.contentPath,n=>pair(n,true))),false)[0];
  const suffix = notesSplit(generateSectionBody(replaceParent(owner.children,placement.contentPath,n=>pair(n,false))),true)[1];
  const lines = suffix.split('\n');
  const at = lines.indexOf(sentinel);
  if (at<0 || lines.lastIndexOf(sentinel)!==at || suffix.split(sentinel).length!==2) {
    throw new Error('Footnote definition is absent or not unique in original Notes lane');
  }
  lines[at]='\n['+marker+'](#civic-fnref-'+id+') '+text.trim()+'\n';
  return { body:prefix+lines.join('\n'), model, edge:{id,marker,count:1}, candidateOnly:true as const, releaseEligible:false as const };
}
