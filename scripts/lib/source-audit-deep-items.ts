import { auditJson, auditSha } from './source-audit-io.js';
import { findElements, generateSectionBody, getElementName, extractTextFromNodes } from '@civic-source/transformer';

type Element = ReturnType<typeof findElements>[number];
const schema='usct.private-native-deep-items/v1';
const roles=['subsection','paragraph','subparagraph','clause','subclause','item','subitem'] as const;
const deep=new Set<string>(['item','subitem']);
type DeepRole='item'|'subitem';
export interface DeepItemScope {
  role:DeepRole; path:number[]; markers:string[]; publisherId:string|null; identifier:string|null;
}
export interface DeepItemPlan {
  schema:typeof schema; ownerIdentifier:string; publisherId:string; items:DeepItemScope[];
}
function need(ok:unknown):asserts ok {if(!ok)throw new Error('Reviewed operative deep item held');}
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const markerPattern=/^\([A-Za-z0-9]+\)$/;
function same(a:unknown,b:unknown){return JSON.stringify(a)===JSON.stringify(b);}
function full(p:RegExp,s:string){return p.exec(s)?.[0]===s;}
function opaque(value:unknown,nullable:boolean):boolean{
  return nullable&&value===null || typeof value==='string'&&value.length>0&&Buffer.byteLength(value)<=512&&value.trim()===value;
}
function el(raw:unknown,tag:string):Element{
  const e=findElements([raw],tag)[0];need(e);return e;
}
function marker(owner:Element):string{
  const nums=findElements(owner.children,'num');need(nums.length===1);
  need(nums[0]!.children.every(n=>!getElementName(n)));
  const value=extractTextFromNodes(nums[0]!.children).trim();need(full(markerPattern,value));
  return value;
}
export function validateDeepItemPlan(plan:unknown,ownerIdentifier?:string):asserts plan is DeepItemPlan{
  need(object(plan)&&exact(plan,['schema','ownerIdentifier','publisherId','items'])&&
    plan.schema===schema&&typeof plan.ownerIdentifier==='string'&&full(/^\/us\/usc\/t[1-9][0-9]*\/s[0-9]+[A-Za-z]*$/,plan.ownerIdentifier)&&
    (ownerIdentifier===undefined||plan.ownerIdentifier===ownerIdentifier)&&opaque(plan.publisherId,false)&&Array.isArray(plan.items)&&plan.items.length>=1&&plan.items.length<=512);
  const paths=new Set<string>(),markers=new Set<string>(),ids=new Set<string>([plan.publisherId as string]);
  for(const x of plan.items){
    need(object(x)&&exact(x,['role','path','markers','publisherId','identifier'])&&(x.role==='item'||x.role==='subitem')&&
      Array.isArray(x.path)&&x.path.length===(x.role==='item'?6:7)&&x.path.every(k=>typeof k==='number'&&Number.isSafeInteger(k)&&k>=0&&k<=4095)&&
      Array.isArray(x.markers)&&x.markers.length===x.path.length&&x.markers.every(k=>typeof k==='string'&&full(markerPattern,k))&&
      full(x.role==='item'?/^\([a-z]{2}\)$/:/^\([A-Z]{2}\)$/,x.markers.at(-1) as string)&&opaque(x.publisherId,true)&&opaque(x.identifier,true));
    const path=JSON.stringify(x.path),mark=JSON.stringify(x.markers);
    need(!paths.has(path)&&!markers.has(mark)&&(!x.publisherId||!ids.has(x.publisherId as string)));
    paths.add(path);markers.add(mark);if(x.publisherId)ids.add(x.publisherId as string);
  }
}

/** New aggregate-only projection seam. The independently pinned ET plan must
 * be issued from exact original member/owner bytes; this is not an issuer.
 * No shared renderer changes: only on this new candidate tree are strictly
 * native-equivalent deep list roles mapped to the existing recursive list
 * container. The original tree and publisher markers never change.
 */
export function projectReviewedDeepItems(owner:Element,plan:unknown):{children:unknown[];body:string}{
  validateDeepItemPlan(plan);
  need(owner.attrs['@_identifier']===plan.ownerIdentifier&&owner.attrs['@_id']===plan.publisherId);
  const checkAttrs=(e:Element,chain:boolean)=>{
    for(const key of Object.keys(e.attrs)){
      const local=key.replace(/^@_/,'').split(':').at(-1)?.toLowerCase();
      need(local!=='status');
      if(chain&&(local==='identifier'||local==='id'))need(key==='@_identifier'||key==='@_id');
    }
  };
  checkAttrs(owner,true);
  const observed:DeepItemScope[]=[];
  let nodes=0;
  const visit=(children:unknown[],path:number[],chain:Element[],tags:string[],depth:number):unknown[]=>{
    need(depth<=64);
    let slot=-1;
    return children.map(raw=>{
      const tag=getElementName(raw);
      if(!tag)return raw;
      need(++nodes<=100000);
      const current=el(raw,tag),address=[...path,++slot],nextTags=[...tags,tag],nextChain=[...chain,current];
      checkAttrs(current,nextTags.every((x,i)=>x===roles[i]));
      let outputTag=tag;
      if(deep.has(tag)){
        // Editorial/quoted, missing/foreign or irregular role chains have no plan
        // and hold the entire projection rather than moving their text.
        need(nextTags.length===(tag==='item'?6:7)&&nextTags.every((x,i)=>x===roles[i]));
        const markers=nextChain.map(marker);
        need(observed.length<512);
        observed.push({role:tag as DeepRole,path:address,markers,publisherId:current.attrs['@_id']??null,identifier:current.attrs['@_identifier']??null});
        outputTag='subclause';
      }
      const projected=visit(current.children,address,nextChain,nextTags,depth+1);
      const obj={...(raw as Record<string,unknown>)};
      if(outputTag!==tag)delete obj[tag];
      obj[outputTag]=projected;
      return obj;
    });
  };
  const children=visit(owner.children,[],[],[],0);
  // Duplicates, hidden peers, altered parent/slot, different IDs or any omitted
  // deep occurrence cannot be accepted by a coherent candidate-only projection.
  need(observed.length===plan.items.length&&observed.every((x,i)=>{const y=plan.items[i]!;return x.role===y.role&&same(x.path,y.path)&&same(x.markers,y.markers)&&x.publisherId===y.publisherId&&x.identifier===y.identifier;}));
  return {children,body:generateSectionBody(children)};
}

export function deepItemBatchPlan(raw:Buffer,pin:string,scope:{sourceSha:string;edition:string;owners:string[]}):Map<string,DeepItemPlan>{
  need(full(/^[a-f0-9]{64}$/,scope.sourceSha)&&full(/^PL [0-9]+-[0-9]+(?:not[0-9]+)*$/,scope.edition)&&Array.isArray(scope.owners)&&scope.owners.length>=1&&scope.owners.length<=100&&new Set(scope.owners).size===scope.owners.length&&scope.owners.every(o=>typeof o==='string'&&full(/^\/us\/usc\/t[1-9][0-9]*\/s[0-9]+[A-Za-z]*$/,o)&&o.split('/')[3]===scope.owners[0]?.split('/')[3]));
  need(raw.length>0&&raw.length<=256*1024&&auditSha(raw)===pin);
  const text=new TextDecoder('utf-8',{fatal:true}).decode(raw),plan:unknown=JSON.parse(text);
  need(object(plan)&&exact(plan,['schemaVersion','sourceSha','edition','rows'])&&auditJson(plan)===text&&plan.schemaVersion==='usct.audit-deep-items-plan/v1'&&plan.sourceSha===scope.sourceSha&&plan.edition===scope.edition&&Array.isArray(plan.rows)&&plan.rows.length>=1&&plan.rows.length<=scope.owners.length);
  const result=new Map<string,DeepItemPlan>(),publishers=new Set<string>();let prior=-1;
  for(const row of plan.rows){validateDeepItemPlan(row); const index=scope.owners.indexOf(row.ownerIdentifier);need(index>prior&&!publishers.has(row.publisherId));prior=index;publishers.add(row.publisherId);result.set(row.ownerIdentifier,row);}
  return result;
}
