import type { NotesTablePlan } from './source-audit-notes-tables.js';
import { auditSha, auditJson } from './source-audit-io.js';
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const id=(x:unknown):x is string=>typeof x==='string'&&/^id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(x);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
export function auditNotesTable(value:unknown,owner?:string):NotesTablePlan {
  if(!obj(value)||!exact(value,['ownerIdentifier','publisherId','tables'])||typeof value.ownerIdentifier!=='string'||
    !/^\/us\/usc\/t[1-9][0-9]?\/s[1-9][0-9]*[a-z]?$/.test(value.ownerIdentifier)||
    (owner!==undefined&&owner!==value.ownerIdentifier)||!id(value.publisherId)||!Array.isArray(value.tables)||
    value.tables.length<1||value.tables.length>2)throw new Error('Invalid independent Notes table scope');
  const ids=new Set([value.publisherId]);const wrappers=new Map<string,number>();let prior:number[]|undefined;
  for(const table of value.tables){
    if(!obj(table)||!exact(table,['wrapperId','noteId','tableId','path','modelSha256'])||
      !id(table.wrapperId)||!id(table.noteId)||!id(table.tableId)||!digest(table.modelSha256)||
      !Array.isArray(table.path)||table.path.length!==3||table.path[2]!==0||
      !table.path.every(slot=>Number.isSafeInteger(slot)&&slot>=0&&slot<=511))throw new Error('Invalid independent Notes table row');
    if(wrappers.has(table.wrapperId)){
      if(wrappers.get(table.wrapperId)!==table.path[0])throw new Error('Inconsistent Notes wrapper position');
    }else{
      if(ids.has(table.wrapperId))throw new Error('Duplicate Notes table identity');
      wrappers.set(table.wrapperId,table.path[0]);ids.add(table.wrapperId);
    }
    for(const key of [table.noteId,table.tableId]){
      if(ids.has(key))throw new Error('Duplicate Notes table identity');ids.add(key);
    }
    if(prior&&(prior[0]!>table.path[0]||prior[0]===table.path[0]&&prior[1]!>=table.path[1]))throw new Error('Unordered Notes tables');
    prior=table.path;
  }
  return value as unknown as NotesTablePlan;
}
export function notesTablePlan(raw:Buffer,pin:string,scope:{sourceSha:string;edition:string;owners:string[]}):Map<string,NotesTablePlan>{
  if(!raw.length||raw.length>128*1024||auditSha(raw)!==pin)throw new Error('Audit table plan pin mismatch');
  const text=new TextDecoder('utf-8',{fatal:true}).decode(raw),value:unknown=JSON.parse(text);
  if(!obj(value)||auditJson(value)!==text||!exact(value,['schemaVersion','sourceSha','edition','rows'])||
    value.schemaVersion!=='usct.audit-notes-table-plan/v1'||value.sourceSha!==scope.sourceSha||value.edition!==scope.edition||
    !Array.isArray(value.rows)||!value.rows.length||value.rows.length>scope.owners.length)throw new Error('Audit table plan scope mismatch');
  const out=new Map<string,NotesTablePlan>();
  for(const item of value.rows){const row=auditNotesTable(item);
    if(!scope.owners.includes(row.ownerIdentifier)||out.has(row.ownerIdentifier))throw new Error('Duplicate or unselected table owner');
    out.set(row.ownerIdentifier,row);
  }
  return out;
}
