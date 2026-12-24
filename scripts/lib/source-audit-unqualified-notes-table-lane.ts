import { detectUnsupportedStructures, extractStructuredTables, findElements, formatTableMarkdown, generateSectionBody, getElementName } from '@civic-source/transformer';

type Element = ReturnType<typeof findElements>[number];
export interface UnqualifiedNotesTableRole {
  ownerIdentifier:string; publisherId:string;
  wrapperId:string; noteId:string; tableId:string;
  path:readonly [number,number,number];
}
const id=/^id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
function need(ok:unknown):asserts ok {if(!ok)throw new Error('Unqualified Notes table lane projection held');}
function exactAttrs(attrs:Element['attrs'],keys:string[]):boolean{return Object.keys(attrs).length===keys.length&&keys.every(k=>Object.hasOwn(attrs,k));}
function elements(children:unknown[]):unknown[]{return children.filter(n=>getElementName(n)!==null);}
function at(children:unknown[],i:number,tag:string):Element {
  need(Number.isSafeInteger(i)&&i>=0&&i<=511);
  const n=elements(children)[i];need(getElementName(n)===tag);
  const e=findElements([n],tag)[0];need(e);return e;
}
function replace(children:unknown[],i:number,tag:string,edit:(e:Element)=>unknown):unknown[]{
  let n=-1,seen=false;
  const result=children.map(raw=>{
    if(getElementName(raw)===null||++n!==i)return raw;
    need(getElementName(raw)===tag);
    const e=findElements([raw],tag)[0];need(e);seen=true;return edit(e);
  });
  need(seen);return result;
}
function split(body:string):[string,string]{
  const notes='\n## Notes\n', credit='\n## Source Credit\n';
  const n=body.indexOf(notes);need(n>=0&&body.lastIndexOf(notes)===n);
  const c=body.indexOf(credit);need(c===-1||(c<n&&body.lastIndexOf(credit)===c));
  const pos=c===-1?n:c;
  return [body.slice(0,pos),body.slice(pos)];
}

/** Candidate-only text diagnostic. Caller must independently authenticate the
 * native namespace/owner/path role against the same original source. This
 * stripped-parser helper never issues native role, table model, or release
 * evidence. The original source is retained for the independent witness,
 * whose table-structure hold MUST remain. Not a default projection. */
export function projectUnqualifiedNotesTableLane(owner:Element, role:UnqualifiedNotesTableRole):string{
  need(/^\/us\/usc\/t[1-9][0-9]?\/s[0-9]+[A-Za-z]*$/.test(role.ownerIdentifier)
    && owner.attrs['@_identifier']===role.ownerIdentifier&&owner.attrs['@_id']===role.publisherId);
  const ids=[role.publisherId,role.wrapperId,role.noteId,role.tableId];
  need(ids.every(v=>id.test(v))&&new Set(ids).size===4
    &&Array.isArray(role.path)&&role.path.length===3&&role.path[2]===0);
  const [wi,ni,ti]=role.path;
  const wrapper=at(owner.children,wi,'notes');
  const note=at(wrapper.children,ni,'note');
  const table=at(note.children,ti,'table');
  const wrapperRoles=elements(wrapper.children).map(getElementName),noteRoles=elements(note.children).map(getElementName);
  need(exactAttrs(wrapper.attrs,['@_id','@_type'])&&wrapper.attrs['@_id']===role.wrapperId&&wrapper.attrs['@_type']==='uscNote'
    &&wrapperRoles.length>=1&&wrapperRoles.length<=32&&wrapperRoles.every(tag=>tag==='note')
    &&exactAttrs(note.attrs,['@_id','@_topic'])&&note.attrs['@_id']===role.noteId&&note.attrs['@_topic']==='historicalAndRevision'
    &&noteRoles[0]==='table'&&noteRoles.slice(1).every(tag=>tag==='p')
    &&exactAttrs(table.attrs,['@_class','@_id','@_style','@_width'])&&table.attrs['@_id']===role.tableId&&table.attrs['@_class']==='HNR'&&table.attrs['@_width']==='50%'&&typeof table.attrs['@_style']==='string');
  const tables=extractStructuredTables(owner.children);
  need(tables.length===1&&detectUnsupportedStructures(owner.children).every(f=>f.fallbackText.length===0));
  const duplicate=formatTableMarkdown(tables[0]!);
  need(duplicate.length>0);
  const original=generateSectionBody(owner.children);
  const updated=replace(owner.children,wi,'notes',w=>({notes:replace(w.children,ni,'note',n=>({
    note:replace(n.children,ti,'table',t=>({p:t.children})),':@':n.attrs
  })),':@':w.attrs}));
  const projected=generateSectionBody(updated);
  const [oldPrefix,oldTail]=split(original), [newPrefix,newTail]=split(projected);
  // The source credit and Notes projection must be byte-identical. Only one
  // exact generated fallback, at the end of the operative prefix, may drop.
  const old=oldPrefix.trimEnd(), next=newPrefix.trimEnd();
  need(oldTail===newTail&&old.endsWith(duplicate)
    &&old.slice(0,-duplicate.length).trimEnd()===next
    &&next.length>0&&old.indexOf(duplicate)===old.lastIndexOf(duplicate));
  return projected;
}

export const UNQUALIFIED_NOTES_FALLBACK_PROFILE='source-owned-unqualified-notes-fallback/v1' as const;
export interface UnqualifiedNotesFallbackProjection { profile:typeof UNQUALIFIED_NOTES_FALLBACK_PROFILE; originalBodySha256:string; projectedBodySha256:string }
export function auditUnqualifiedNotesRole(value:unknown,ownerIdentifier:string):UnqualifiedNotesTableRole {
  need(value!==null&&typeof value==='object'&&!Array.isArray(value));
  const v=value as Record<string,unknown>;
  need(Object.keys(v).length===6&&['ownerIdentifier','publisherId','wrapperId','noteId','tableId','path'].every(k=>Object.hasOwn(v,k))&&v.ownerIdentifier===ownerIdentifier&&
    /^\/us\/usc\/t[1-9][0-9]?\/s[0-9]+[A-Za-z]*$/.test(ownerIdentifier));
  const ids=[v.publisherId,v.wrapperId,v.noteId,v.tableId];
  need(ids.every(x=>typeof x==='string'&&id.test(x))&&new Set(ids).size===4&&Array.isArray(v.path)&&v.path.length===3&&v.path[2]===0&&v.path.every(x=>Number.isSafeInteger(x)&&x>=0&&x<=511));
  return v as unknown as UnqualifiedNotesTableRole;
}
