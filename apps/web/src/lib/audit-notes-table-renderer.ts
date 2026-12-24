import { createHash } from 'node:crypto';
import { unified } from '@astrojs/markdown-remark';
import rehypeSanitize from 'rehype-sanitize';
import sourceCreditLinks from './source-credit-links.js';
import subsectionAnchors from './subsection-anchors.js';
import type { NotesTableBody, NotesTablePlan, TableNode } from '../../../../scripts/lib/source-audit-notes-tables.js';

/** Same closed punctuation mode as the current reader's #695 profile, but
 * this private aggregate table pipeline has its own explicit scope. Omission
 * retains the existing legacy Markdown behavior. */
export const LITERAL_CANDIDATE_TABLE_PROFILE = 'publisher-literal-punctuation/v1' as const;
export type LiteralCandidateTableProfile = typeof LITERAL_CANDIDATE_TABLE_PROFILE;

interface TreeNode { type:string;tagName?:string;value?:string;properties?:Record<string,unknown>;children?:TreeNode[] }
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const id=/^id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const allowed=new Set(['table','colgroup','col','thead','tbody','tr','th','td','p','span','i']);
const map:Record<string,string>={'data-editorial-note':'dataEditorialNote','data-source-table':'dataSourceTable',
  'data-source-role':'dataSourceRole','data-source-locator-sha256':'dataSourceLocatorSha256','data-source-variant':'dataSourceVariant','colspan':'colSpan'};
function need(ok:unknown):asserts ok {if(!ok)throw new Error('Reviewed Notes table rendering held');}
function exact(x:object,keys:string[]){return Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));}
function safeHast(node:TableNode,state:{n:number},depth=0):TreeNode{
  need(node&&typeof node==='object'&&depth<=8&&++state.n<=512);
  if('text' in node){
    need(exact(node,['text'])&&typeof node.text==='string'&&Buffer.byteLength(node.text)<=4096);
    return {type:'text',value:node.text};
  }
  need(exact(node,['tag','attrs','children'])&&allowed.has(node.tag)&&node.attrs&&Array.isArray(node.children));
  const props:Record<string,unknown>={};
  for(const [key,value] of Object.entries(node.attrs)){
    const ok=key==='data-editorial-note'||key==='data-source-table' ? node.tag==='table'&&id.test(value)
      : key==='data-source-role' ? node.tag==='span'&&value==='inert-citation'
      : key==='data-source-locator-sha256' ? node.tag==='span'&&/^[a-f0-9]{64}$/.test(value)
      : key==='data-source-variant' ? (node.tag==='p'&&value==='leaders'||node.tag==='span'&&['small-caps','date'].includes(value))
      : key==='colspan' ? node.tag==='th'&&(value==='2'||value==='3') : false;
    need(ok&&Object.hasOwn(map,key));props[map[key]!] = key==='colspan'?Number(value):value;
  }
  if(node.tag==='table')need(exact(node.attrs,['data-editorial-note','data-source-table']));
  if(node.attrs['data-source-role']||node.attrs['data-source-locator-sha256'])need(exact(node.attrs,['data-source-role','data-source-locator-sha256']));
  return {type:'element',tagName:node.tag,properties:props,children:node.children.map(child=>safeHast(child,state,depth+1))};
}

/** Actual standalone Markdown pipeline, but only the private reviewed audit
 * table adapter supplies closed semantic HAST after normal sanitization.
 * Raw publisher HTML and arbitrary source attributes never enter HAST. */
export async function renderReviewedNotesTables(candidate:NotesTableBody, plan:NotesTablePlan, typography?:LiteralCandidateTableProfile):Promise<string>{
  need(typography===undefined||typography===LITERAL_CANDIDATE_TABLE_PROFILE);
  need(candidate.tables.length===plan.tables.length&&candidate.tables.length>=1&&candidate.tables.length<=2);
  const replacements=new Map<string,TreeNode>();
  for(const [i,t] of candidate.tables.entries()){
    const scope=plan.tables[i]!;
    need(t.marker==='CIVIC-NOTES-TABLE-'+scope.tableId+'-TOKEN'&&!replacements.has(t.marker)&&
      candidate.body.split(t.marker).length===2&&hash(JSON.stringify(t.node))===scope.modelSha256&&
      'tag' in t.node&&t.node.tag==='table'&&t.node.attrs['data-source-table']===scope.tableId&&t.node.attrs['data-editorial-note']===scope.noteId);
    replacements.set(t.marker,safeHast(t.node,{n:0}));
  }
  function insertTables(){
    return (root:TreeNode)=>{
      need(Array.isArray(root.children));
      let notes=false;const seen=new Set<string>();
      root.children=root.children.map(node=>{
        if(node.type!=='element')return node;
        if(node.tagName==='h2'&&node.children?.length===1&&node.children[0]?.type==='text'){
          if(node.children[0].value==='Notes')notes=true;
          else if(node.children[0].value==='Source Credit')notes=false;
        }
        if(node.tagName!=='p'||node.children?.length!==1||node.children[0]?.type!=='text')return node;
        const marker=node.children[0]!.value;
        if(typeof marker!=='string')return node;
        const replacement=replacements.get(marker);
        if(!replacement)return node;
        need(notes&&!seen.has(marker));seen.add(marker);return replacement;
      });
      need(seen.size===replacements.size);
    };
  }
  const md=unified({...(typography===LITERAL_CANDIDATE_TABLE_PROFILE ? {smartypants:false} : {}),rehypePlugins:[rehypeSanitize,sourceCreditLinks,subsectionAnchors,insertTables]});
  const html=(await (await md.createRenderer({})).render(candidate.body)).code;
  need(!html.includes('CIVIC-NOTES-TABLE-')&&Buffer.byteLength(html)<=16*1024*1024);
  return html;
}
