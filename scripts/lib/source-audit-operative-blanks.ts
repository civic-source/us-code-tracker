/** Candidate-only opt-in, independently pinned native operative form blank.
 * No global Markdown escaping, no public/default compiler change.
 */
import { createHash } from 'node:crypto';
import { extractTextFromNodes, findElements, generateSectionBody, getElementName } from '@civic-source/transformer';
import { auditJson, auditSha } from './source-audit-io.js';

type Element = ReturnType<typeof findElements>[number];
export interface OperativeBlankScope {
  ownerIdentifier: string;
  publisherId: string;
  path: number[]; // source element ordinals, not rendered Markdown offsets
  textSha256: string; // exact UTF-8 source plaintext atom
  blankWidths: number[]; // independently pinned ordered native underscore runs
}
const STRUCTURAL = new Set(['subsection','paragraph','subparagraph','clause','subclause']);
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
function need(ok:unknown): asserts ok { if(!ok)throw new Error('Reviewed operative form blank held'); }
function exact(value:object,keys:string[]){return Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));}
function elements(nodes:unknown[]){return nodes.filter(n=>getElementName(n)!==null);}
function child(nodes:unknown[],index:number){
  need(Number.isSafeInteger(index)&&index>=0&&index<=511);
  const raw=elements(nodes)[index];need(raw);
  const name=getElementName(raw);need(name);
  const parsed=findElements([raw],name)[0];need(parsed);
  return {raw,name,parsed};
}
function replace(nodes:unknown[],path:number[],value:unknown):unknown[]{
  let i=-1,found=false;
  const out=nodes.map(node=>{
    const name=getElementName(node);if(!name||++i!==path[0])return node;
    found=true;
    if(path.length===1)return value;
    const el=findElements([node],name)[0];need(el);
    return {...(node as Record<string,unknown>),[name]:replace(el.children,path.slice(1),value)};
  });
  need(found);return out;
}

/** Detached inventory and producer plan shape: independent source owns the values. */
export function auditOperativeBlankScope(value:unknown,ownerIdentifier?:string):OperativeBlankScope{
  need(value!==null&&typeof value==='object'&&!Array.isArray(value));
  const scope=value as OperativeBlankScope;
  need(exact(scope,['ownerIdentifier','publisherId','path','textSha256','blankWidths'])&&
    typeof scope.ownerIdentifier==='string'&&typeof scope.publisherId==='string'&&typeof scope.textSha256==='string'&&
    /^\/us\/usc\/t[1-9][0-9]?\/s[1-9][0-9]*[a-z]?$/.test(scope.ownerIdentifier)&&
    /^id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(scope.publisherId)&&
    (ownerIdentifier===undefined||scope.ownerIdentifier===ownerIdentifier)&&
    /^[a-f0-9]{64}$/.test(scope.textSha256)&&Array.isArray(scope.path)&&scope.path.length>=1&&scope.path.length<=7&&
    scope.path.every(i=>Number.isSafeInteger(i)&&i>=0&&i<=511)&&
    Array.isArray(scope.blankWidths)&&scope.blankWidths.length>=1&&scope.blankWidths.length<=16&&
    scope.blankWidths.every(w=>Number.isSafeInteger(w)&&w>=1&&w<=64)&&
    scope.blankWidths.reduce((sum,w)=>sum+w,0)<=256);
  return scope;
}
export function operativeBlankPlan(raw:Buffer,pin:string,scope:{sourceSha:string;edition:string;owners:string[]}):Map<string,OperativeBlankScope>{
  need(typeof scope.sourceSha==='string'&&/^[a-f0-9]{64}$/.test(scope.sourceSha)&&
    typeof scope.edition==='string'&&/^PL [0-9]+-[0-9]+(?:not[0-9]+)*$/.test(scope.edition)&&
    Array.isArray(scope.owners)&&scope.owners.length>=1&&scope.owners.length<=100&&
    scope.owners.every(o=>typeof o==='string'&&/^\/us\/usc\/t[1-9][0-9]?\/s[0-9]+[A-Za-z]*$/.test(o)&&
      o.split('/')[3]===scope.owners[0]?.split('/')[3])&&
    new Set(scope.owners).size===scope.owners.length);
  need(raw.length>0&&raw.length<=128*1024&&auditSha(raw)===pin);
  const text=new TextDecoder('utf-8',{fatal:true}).decode(raw),value:unknown=JSON.parse(text);
  need(value!==null&&typeof value==='object'&&!Array.isArray(value)&&exact(value,['schemaVersion','sourceSha','edition','rows'])&&auditJson(value)===text);
  const plan=value as {schemaVersion:unknown;sourceSha:unknown;edition:unknown;rows:unknown[]};
  need(plan.schemaVersion==='usct.audit-operative-blank-plan/v1'&&plan.sourceSha===scope.sourceSha&&plan.edition===scope.edition&&
    Array.isArray(plan.rows)&&plan.rows.length>0&&plan.rows.length<=scope.owners.length);
  const out=new Map<string,OperativeBlankScope>();const publishers=new Set<string>();let prior=-1;
  for(const item of plan.rows){
    const row=auditOperativeBlankScope(item);
    const ordinal=scope.owners.indexOf(row.ownerIdentifier);
    need(ordinal>prior&&!out.has(row.ownerIdentifier)&&!publishers.has(row.publisherId));
    prior=ordinal;publishers.add(row.publisherId);out.set(row.ownerIdentifier,row);
  }
  return out;
}

/** Only copied source content is changed; the legacy generator consumes it.
 * The caller must independently pin the owner/member/source and explicit path.
 * A final exact source-to-DOM witness remains mandatory.
 */
export function generateReviewedOperativeBlankBody(owner:Element,scope:OperativeBlankScope):string{
  auditOperativeBlankScope(scope);
  need(owner.attrs['@_identifier']===scope.ownerIdentifier&&owner.attrs['@_id']===scope.publisherId);
  need(!Object.keys(owner.attrs).some(key=>key.replace(/^@_/,'').split(':').at(-1)?.toLowerCase()==='status'));
  let hits=0;
  function inspect(nodes:unknown[],depth:number):void{
    need(depth<=64);
    for(const node of nodes){
      const name=getElementName(node);
      if(!name){
        if(node!==null&&typeof node==='object'&&Object.hasOwn(node,'#text')&&
           typeof (node as Record<string,unknown>)['#text']==='string'&&
           ((node as Record<string,string>)['#text']??'').includes('_'))hits++;
        continue;
      }
      const el=findElements([node],name)[0];need(el);
      need(!['table','signature','subdivision','section'].includes(name)&&el.attrs['@_class']!=='footnoteRef'&&
        !(name==='note'&&el.attrs['@_type']==='footnote'));
      inspect(el.children,depth+1);
    }
  }
  inspect(owner.children,0);need(hits===1);
  let nodes=owner.children;
  let insideContent=false;
  let atom:ReturnType<typeof child>|undefined;
  for(const [depth,index] of scope.path.entries()){
    atom=child(nodes,index);
    const last=depth===scope.path.length-1;
    if(insideContent){
      need(last&&atom.name==='p'&&Object.keys(atom.parsed.attrs).length===0);
    }else if(atom.name==='content'||atom.name==='chapeau'){
      // The legacy emitter selects exactly one chapeau or content. No
      // ambiguous second body or alternate chapeau may be silently rewritten.
      need(findElements(nodes,'content').length+findElements(nodes,'chapeau').length===1&&
        Object.keys(atom.parsed.attrs).length===0);
      insideContent=true;
    }else{
      need(!last&&STRUCTURAL.has(atom.name));
    }
    nodes=atom.parsed.children;
  }
  need(insideContent&&atom&&nodes.length===1);
  const token=nodes[0];
  need(token!==null&&typeof token==='object'&&!Array.isArray(token)&&exact(token,['#text']));
  const text=(token as Record<string,unknown>)['#text'];
  need(typeof text==='string'&&Buffer.byteLength(text)<=4096&&Buffer.from(text).toString('utf8')===text&&
    hash(text)===scope.textSha256&&/^[\p{L}\p{M}\p{N} \t\r\n.,;:!?()–—_-]+$/u.test(text));
  const original=extractTextFromNodes(nodes);
  const widths=[...text.matchAll(/_+/g)].map(m=>m[0].length);
  need(widths.length===scope.blankWidths.length&&widths.every((w,i)=>w===scope.blankWidths[i]));
  const escaped=text.replace(/_+/g,run=>'\\_'.repeat(run.length));
  const escapedNormalized=extractTextFromNodes([{'#text':escaped}]);
  const before=generateSectionBody(owner.children);
  // Repeated identical display text is not a reliable Markdown location.
  // Refuse unless this single pinned atom has exactly one legacy occurrence.
  need(original.length>0&&before.split(original).length===2);
  const updated={...(atom.raw as Record<string,unknown>),[atom.name]:[{'#text':escaped}]};
  const after=generateSectionBody(replace(owner.children,scope.path,updated));
  need(after===before.replace(original,escapedNormalized));
  return after;
}
