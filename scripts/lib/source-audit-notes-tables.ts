import { createHash } from 'node:crypto';
import { findElements, generateSectionBody, getElementName } from '@civic-source/transformer';

export type TableNode = { text: string } | { tag: string; attrs: Record<string,string>; children: TableNode[] };
type Element = ReturnType<typeof findElements>[number];
export interface NotesTableScope {
  wrapperId: string; noteId: string; tableId: string; path: [number,number,0]; modelSha256: string;
}
export interface NotesTablePlan { ownerIdentifier: string; publisherId: string; tables: NotesTableScope[] }
export interface NotesTableBody { body: string; tables: ReadonlyArray<{marker:string; node:TableNode}> }

const hash = (x: string) => createHash('sha256').update(x).digest('hex');
const id = /^id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const ws = /^[\t\r\n ]*$/;
const markerPrefix = 'CIVIC-NOTES-TABLE-';
const twoColumnLayout='c2,L2,tp7,s10,xls80,xs80';
// Exact inert publisher layout token -> required native column count.
const layoutColumns = new Map<string,2|3>([
  [twoColumnLayout,2],
  ['c2,L1,tp7,s10,xs94,tp7,s10,xs94',2],
  ['c3,L2,tp7,s10,xls80,xs80,tp7,s10,xls80,xs80',3],
  ['c3,L2,tp7,s10,xls64,xs90,tp7,s10,xls64,xs90',3],
  ['c3,L2,tp7,p6,7/8,xs42,r42,r75,tp7,p6,7/8,xs42,r42,r75',3],
]);
const allowed: Record<string,string[]> = {
  table:['class','id','style','width'], colgroup:[], col:['style'], thead:[], tbody:['style'],
  tr:['class','style'], th:['colspan','style'], td:['style'], p:['class','style'],
  i:[], span:['class','style'], a:['href'],
};
const cssKeys:Record<string,string[]> = {
  table:['border-collapse','border-bottom','-uslm-lc'], col:['width','min-width','max-width'],
  tbody:['font-size','line-height'], tr:['font-size','border-bottom','border-top','-uslm-lc'],
  th:['width','min-width','max-width','text-align','vertical-align','border-left','border-right'],
  td:['text-align','vertical-align','border-left','border-right','padding-left','padding-right'],
  p:['text-align','text-indent','padding-left','margin-top','margin-bottom'], span:['font-variant'],
};
const pt = /^(?:[0-9]{1,3})(?:\.[0-9]{1,3})?pt$/;
function need(ok:unknown): asserts ok { if (!ok) throw new Error('Reviewed Notes table held'); }
function exact(o:Record<string,unknown>,keys:string[]) {
  return Object.keys(o).length===keys.length && keys.every(k=>Object.hasOwn(o,k));
}
function css(tag:string, raw:string|undefined): Map<string,string> {
  const values=new Map<string,string>();
  if(raw===undefined)return values;
  need(raw.length<=384);
  for(const token of raw.split(';')) {
    if(!token.trim())continue;
    const [k,v,...rest]=token.trim().split(':').map(s=>s.trim());
    need(k && v && !rest.length && cssKeys[tag]?.includes(k) && !values.has(k));
    const good = k==='border-collapse' ? v==='collapse' : k.startsWith('border-') ? v==='1px solid black'
      : k==='-uslm-lc' ? (tag==='table'?layoutColumns.has(v):['I95','I01','I22','h1'].includes(v))
      : k==='text-align' ? ['left','right','center'].includes(v) : k==='vertical-align' ? ['top','middle'].includes(v)
      : k==='text-indent' ? v==='-1em' : k==='font-variant' ? v==='small-caps'
      : k.startsWith('margin-') ? v==='0em' : k.startsWith('padding-') ? v==='1em'||pt.test(v) : pt.test(v);
    need(good);values.set(k,v);
  }
  return values;
}
function element(raw:unknown,tag:string):Element {
  const e=findElements([raw],tag)[0];need(e);return e;
}
function elementNodes(children:unknown[]):unknown[] {return children.filter(n=>getElementName(n));}
function roleRoster(children:unknown[]):string[] {return elementNodes(children).map(n=>getElementName(n)!);}
function layout(children:unknown[]):boolean {
  return children.every(n=>getElementName(n)||ws.test(text(n)));
}
function text(raw:unknown):string {
  need(raw!==null&&typeof raw==='object'&&!Array.isArray(raw)&&Object.keys(raw).length===1&&Object.hasOwn(raw,'#text'));
  const s=(raw as Record<string,unknown>)['#text'];need(typeof s==='string'&&Buffer.byteLength(s)<=4096&&Buffer.from(s).toString('utf8')===s);
  return s;
}
function rawAttrs(e:Element, tag:string):Record<string,string>{
  need(Object.hasOwn(allowed,tag));
  const attrs:Record<string,string>={};
  for(const [k,v] of Object.entries(e.attrs)){
    need(k.startsWith('@_')&&allowed[tag]!.includes(k.slice(2))&&typeof v==='string'&&Buffer.byteLength(v)<=384);
    attrs[k.slice(2)]=v;
  }
  return attrs;
}

function model(raw:unknown,tag:string,state:{nodes:number;bytes:number},depth=0,columns:2|3=3):TableNode{
  need(depth<=8&&++state.nodes<=256);
  const e=element(raw,tag), a=rawAttrs(e,tag), style=css(tag,a.style), roles=roleRoster(e.children);
  state.bytes+=Buffer.byteLength(JSON.stringify(a));need(state.bytes<=32*1024);
  if(tag==='table'){
    need(exact(a,['class','id','style','width'])&&a.class==='HNR'&&id.test(a.id!)&&a.width==='50%'&&style.has('-uslm-lc')&&roles.join()==='colgroup,thead,tbody');
    columns=layoutColumns.get(style.get('-uslm-lc')!)!;
  }
  else if(tag==='colgroup')need(roles.length===columns&&roles.every(r=>r==='col'));
  else if(tag==='col')need(!roles.length);
  else if(tag==='thead'){
    need(roles.length>=2&&roles.length<=(columns===2?2:3)&&roles.every(r=>r==='tr'));
    const rr=elementNodes(e.children).map(n=>element(n,'tr'));
    for(const [i,row] of rr.entries()){
      const cells=elementNodes(row.children);
      if(i<rr.length-1)need(cells.length===1&&getElementName(cells[0])==='th'&&element(cells[0],'th').attrs['@_colspan']===String(columns));
      else {
        need(cells.length===columns&&cells.every(n=>getElementName(n)==='th'&&!Object.hasOwn(element(n,'th').attrs,'@_colspan')));
        for(const [column,cell] of cells.entries()){
          const paragraphs=roleRoster(element(cell,'th').children).join();
          need(paragraphs==='p'||(columns===3&&rr.length===2&&column===0&&paragraphs==='p,p'));
        }
      }
    }
  }else if(tag==='tbody')need(roles.length>=1&&roles.length<=(columns===2?1:12)&&roles.every(r=>r==='tr')&&elementNodes(e.children).every(n=>roleRoster(element(n,'tr').children).join()===Array(columns).fill('td').join()));
  else if(tag==='tr'){need(['th',Array(columns).fill('th').join(),Array(columns).fill('td').join()].includes(roles.join()));need(a.class===undefined||['title','header'].includes(a.class));}
  else if(tag==='th')need((roles.join()==='p'&&(a.colspan===undefined||a.colspan===String(columns)))||(columns===3&&roles.join()==='p,p'&&a.colspan===undefined));
  else if(tag==='td')need(roles.length<=16&&roles.every(r=>r==='p'));
  else if(tag==='p'){need(roles.length<=16&&roles.every(r=>['i','span','a'].includes(r)));need(!a.class||a.class==='leaders');}
  else if(tag==='span'){need(!roles.length&&(!a.class||a.class==='date')&&!(a.class&&a.style));}
  else if(tag==='i')need(!roles.length);
  else if(tag==='a')need(!roles.length&&typeof a.href==='string'&&a.href.length<=160&&/^\/us\/(?:act|stat|pl|usc)(?:\/[A-Za-z0-9][A-Za-z0-9-]*){1,10}$/.test(a.href));
  else need(false);

  const inline=['p','i','span','a'].includes(tag);
  if(!inline)need(layout(e.children));
  const attrs:Record<string,string>={};
  if(tag==='th'&&a.colspan)attrs.colspan=a.colspan;
  if(tag==='a'){attrs['data-source-role']='inert-citation';attrs['data-source-locator-sha256']=hash(a.href!);}
  if(tag==='span'&&style.has('font-variant'))attrs['data-source-variant']='small-caps';
  if(tag==='span'&&a.class==='date')attrs['data-source-variant']='date';
  if(tag==='p'&&a.class==='leaders')attrs['data-source-variant']='leaders';
  const children:TableNode[]=[];
  for(const child of e.children){
    const role=getElementName(child);
    if(role)children.push(model(child,role,state,depth+1,columns));
    else if(inline){
      const value=text(child);state.bytes+=Buffer.byteLength(value);need(state.bytes<=32*1024);
      const previous=children.at(-1);
      if(previous&&'text' in previous)previous.text+=value;else if(value)children.push({text:value});
    }
  }
  return {tag:tag==='a'?'span':tag,attrs,children};
}
function at(children:unknown[],index:number):unknown {
  need(Number.isSafeInteger(index)&&index>=0&&index<=511);const n=elementNodes(children)[index];need(n);return n;
}
function replaceAt(children:unknown[],path:readonly number[],replacement:unknown):unknown[]{
  let ordinal=-1;let found=false;
  const result=children.map(node=>{
    const tag=getElementName(node);if(!tag||++ordinal!==path[0])return node;
    found=true;
    if(path.length===1)return replacement;
    return {...(node as Record<string,unknown>),[tag]:replaceAt(element(node,tag).children,path.slice(1),replacement)};
  });need(found);return result;
}
function counts(children:unknown[],depth=0):number {
  need(depth<=64);let n=0;
  for(const node of children){const tag=getElementName(node);if(!tag)continue;n+=Number(tag==='table')+counts(element(node,tag).children,depth+1);}
  return n;
}
export function generateReviewedNotesTableBody(owner:Element, plan:NotesTablePlan,
  projectBody: (children:unknown[])=>string = generateSectionBody):NotesTableBody {
  need(exact(plan as unknown as Record<string,unknown>,['ownerIdentifier','publisherId','tables'])&&
    /^\/us\/usc\/t[1-9][0-9]?\/s[1-9][0-9]*[a-z]?$/.test(plan.ownerIdentifier)&&id.test(plan.publisherId)&&
    owner.attrs['@_identifier']===plan.ownerIdentifier&&owner.attrs['@_id']===plan.publisherId&&
    Array.isArray(plan.tables)&&plan.tables.length>=1&&plan.tables.length<=2&&counts(owner.children)===plan.tables.length);
  const original=generateSectionBody(owner.children);need(!original.includes(markerPrefix));
  let updated=owner.children;
  const output: Array<{marker:string;node:TableNode}>=[];
  const used=new Set<string>();
  for(const scope of plan.tables){
    need(exact(scope as unknown as Record<string,unknown>,['wrapperId','noteId','tableId','path','modelSha256'])&&
      [scope.wrapperId,scope.noteId,scope.tableId].every(v=>id.test(v))&&new Set([plan.publisherId,scope.wrapperId,scope.noteId,scope.tableId]).size===4&&
      /^[a-f0-9]{64}$/.test(scope.modelSha256)&&Array.isArray(scope.path)&&scope.path.length===3&&scope.path[2]===0&&!used.has(scope.tableId));
    used.add(scope.tableId);
    const wrapper=element(at(owner.children,scope.path[0]),'notes');
    need(exact(wrapper.attrs,['@_id','@_type'])&&wrapper.attrs['@_id']===scope.wrapperId&&wrapper.attrs['@_type']==='uscNote'&&roleRoster(wrapper.children).length<=32&&roleRoster(wrapper.children).every(r=>r==='note')&&layout(wrapper.children));
    const note=element(at(wrapper.children,scope.path[1]),'note');
    need(exact(note.attrs,['@_id','@_topic'])&&note.attrs['@_id']===scope.noteId&&note.attrs['@_topic']==='historicalAndRevision'&&
      roleRoster(note.children)[0]==='table'&&roleRoster(note.children).slice(1).every(r=>r==='p')&&layout(note.children));
    const raw=at(note.children,0);
    need(element(raw,'table').attrs['@_id']===scope.tableId);
    const twoColumn=layoutColumns.get(css('table',element(raw,'table').attrs['@_style'] as string|undefined).get('-uslm-lc')??'')===2;
    need(!twoColumn||plan.tables.length===1);
    const node=model(raw,'table',{nodes:0,bytes:0});
    need('tag' in node);
    node.attrs={'data-editorial-note':scope.noteId,'data-source-table':scope.tableId};
    need(hash(JSON.stringify(node))===scope.modelSha256);
    const marker=markerPrefix+scope.tableId+'-TOKEN';
    updated=replaceAt(updated,scope.path,{'#text':marker});output.push({marker,node});
  }
  let body=projectBody(updated);
  const notes=body.indexOf('\n## Notes\n');need(notes>=0&&body.lastIndexOf('\n## Notes\n')===notes);
  for(const {marker} of output){
    const pos=body.indexOf(marker);
    need(pos>notes&&pos===body.lastIndexOf(marker));
    body=body.slice(0,pos)+'\n\n'+marker+'\n\n'+body.slice(pos+marker.length);
  }
  return {body,tables:output};
}
