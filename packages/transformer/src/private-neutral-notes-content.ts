/** Private opt-in projection of an independently matched generic Notes AST.
 * The caller must supply the independent source-issued model pin and verified scope.
 * No importer, route, search, links, anchors or publication authority is granted here.
 */
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';

type Obj = Record<string,unknown>;
export type PrivateNotesContent = {text:string}|{tag:'section'|'div'|'h3'|'h4'|'strong'|'p'|'time'|'span';attrs:Record<string,string>;children:PrivateNotesContent[]};
export interface IndependentNeutralNotesModel {
  modelBytes:number;
  modelSha256:string;
  member:string;
  memberSha256:string;
  edition:string;
  owner:string;
  identifier:string;
  ownerOrdinal:number;
  scopeSha256:string;
  frameSha256:string;
  wrapperSlot:number;
}
const MAX=32768;
const ID=/^id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const SHA=/^[0-9a-f]{64}$/u;
const full=(pattern:RegExp,x:string)=>pattern.exec(x)?.[0]===x;
const object=(x:unknown):x is Obj=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const exact=(x:unknown,k:readonly string[]):x is Obj=>object(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
function need(ok:unknown): asserts ok {if(!ok)throw new Error('Private matched Notes content held');}
const canon=(x:unknown)=>JSON.stringify(x,(_k,v:unknown)=>object(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const sha=(x:string)=>createHash('sha256').update(x,'utf8').digest('hex');
function literal(x:unknown,cap=MAX,nonblank=false):string {
  need(typeof x==='string'&&Buffer.byteLength(x,'utf8')<=cap&&(!nonblank||!/^[ \t\r\n]*$/u.test(x)));
  for(const c of x){const n=c.codePointAt(0)!;need(n===9||n===10||n===13||n>=32&&n<=0xd7ff||n>=0xe000&&n<=0xfffd||n>=0x10000&&n<=0x10ffff);}
  return x;
}
function ws(x:unknown):string {const v=literal(x);need(/^[ \t\r\n]*$/u.test(v));return v;}
function iso(x:unknown):string {
  const v=literal(x,10,true);need(full(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/u,v));
  const [y,m,d]=v.split('-').map(Number);
  need(y!==undefined&&m!==undefined&&d!==undefined&&y>0&&m>=1&&m<=12);
  const days=[31,y%4===0&&(y%100!==0||y%400===0)?29:28,31,30,31,30,31,31,30,31,30,31];
  need(d>=1&&d<=days[m-1]!);return v;
}
function text(text:string):PrivateNotesContent{return {text};}
function tag(tag:Exclude<PrivateNotesContent,{text:string}>['tag'],children:PrivateNotesContent[],attrs:Record<string,string>={}):PrivateNotesContent {
  return {tag,attrs,children};
}
function gap(out:PrivateNotesContent[],x:unknown):void {const v=ws(x);if(v)out.push(text(v));}
function atom(x:unknown):PrivateNotesContent {
  need(object(x));
  if(x.kind==='text'){need(exact(x,['kind','text']));const v=literal(x.text,MAX);need(v.length>0);return text(v);}
  if(x.kind==='date'){need(exact(x,['kind','iso','text']));return tag('time',[text(literal(x.text,MAX,true))],{datetime:iso(x.iso)});}
  need(x.kind==='ref'&&exact(x,['kind','locator','text']));
  return tag('span',[text(literal(x.text,MAX,true))],{'data-source-locator':literal(x.locator,1024,true)});
}
/** Input is a candidate AST already independently matched to the source-issued model.
 * An untrusted AST cannot mint its own expected digest. The explicit external pin is
 * checked here; source custody, global identity and expected-plan provenance stay external.
 */
export function privateNeutralNotesContent(raw:string,expected:IndependentNeutralNotesModel):readonly PrivateNotesContent[] {
  need(typeof raw==='string'&&Buffer.byteLength(raw,'utf8')>0&&Buffer.byteLength(raw,'utf8')<=MAX);
  need(exact(expected,['modelBytes','modelSha256','member','memberSha256','edition','owner','identifier',
    'ownerOrdinal','scopeSha256','frameSha256','wrapperSlot']));
  need(Number.isSafeInteger(expected.modelBytes)&&expected.modelBytes===Buffer.byteLength(raw,'utf8')&&
    typeof expected.modelSha256==='string'&&full(SHA,expected.modelSha256)&&sha(raw)===expected.modelSha256);
  const m:unknown=JSON.parse(raw);
  need(exact(m,['schema','member','edition','memberSha256','owner','identifier','ownerOrdinal','frameSha256','scopeSha256','wrapperSlot','wrapper'])&&
    canon(m)===raw&&m.schema==='usct.private-neutral-notes-ast/v1');
  for(const k of ['member','edition','memberSha256','owner','identifier','ownerOrdinal','frameSha256','scopeSha256','wrapperSlot'] as const)
    need(m[k]===expected[k]);
  need(typeof m.member==='string'&&full(/^usc(?:0[1-9]|[1-9][0-9])\.xml$/u,m.member)&&
    typeof m.edition==='string'&&full(/^Online@[1-9][0-9]{0,2}-[1-9][0-9]{0,4}(?:not[1-9][0-9]{0,4})?$/u,m.edition)&&
    typeof m.owner==='string'&&full(ID,m.owner)&&typeof m.identifier==='string'&&m.identifier.length>0&&[...m.identifier].length<=240&&
    typeof m.ownerOrdinal==='number'&&Number.isSafeInteger(m.ownerOrdinal)&&m.ownerOrdinal>=0&&m.ownerOrdinal<250000&&
    typeof m.wrapperSlot==='number'&&Number.isSafeInteger(m.wrapperSlot)&&m.wrapperSlot>=0&&m.wrapperSlot<64);
  for(const k of ['memberSha256','frameSha256','scopeSha256'] as const)need(typeof m[k]==='string'&&full(SHA,m[k]));
  literal(m.identifier,1024,true);
  const prefix='/us/usc/t'+String(Number(m.member.slice(3,5)))+'/s';
  need(m.identifier.startsWith(prefix)&&full(/^[1-9][0-9]*[a-z]?$/u,m.identifier.slice(prefix.length)));
  const w=m.wrapper;need(exact(w,['id','type','leadingWhitespace','notes','followingWhitespace'])&&w.type==='uscNote'&&
    Array.isArray(w.notes)&&w.notes.length>=1&&w.notes.length<=32);
  const ids=new Set<string>([m.owner]);
  const unique=(x:unknown):void=>{need(typeof x==='string'&&full(ID,x)&&!ids.has(x));ids.add(x);};
  unique(w.id);let count=1;
  const blocks:PrivateNotesContent[]=[];gap(blocks,w.leadingWhitespace);
  for(const n of w.notes){
    need(exact(n,['id','topic','style','role','leadingWhitespace','heading','paragraphs','followingWhitespace']));
    unique(n.id);const topic=literal(n.topic,512,true);need([...topic].length<=128);
    need(n.style==='-uslm-lc:I74'||n.style==='-uslm-lc:I86');
    const cross=n.role==='crossHeading';need(n.role===null||cross&&n.style==='-uslm-lc:I74');
    need(Array.isArray(n.paragraphs)&&(cross?n.paragraphs.length===0:n.paragraphs.length>=1&&n.paragraphs.length<=32));
    count+=2+n.paragraphs.length+Number(cross);need(count<=1024);
    const contentNodes:PrivateNotesContent[]=[];gap(contentNodes,n.leadingWhitespace);
    const h=n.heading;
    need(exact(h,['class','body','leadingWhitespace','innerTrailingWhitespace','followingWhitespace'])&&
      h.class===(cross?'centered':'centered smallCaps')&&exact(h.body,['kind','text'])&&h.body.kind===(cross?'strong':'text'));
    const words=literal(h.body.text,MAX,true);
    if(cross){
      const content:PrivateNotesContent[]=[];gap(content,h.leadingWhitespace);content.push(tag('strong',[text(words)]));
      gap(content,h.innerTrailingWhitespace);contentNodes.push(tag('h3',content));
    }else{
      need(h.leadingWhitespace===''&&h.innerTrailingWhitespace==='');contentNodes.push(tag('h4',[text(words)]));
    }
    gap(contentNodes,h.followingWhitespace);
    for(const p of n.paragraphs){
      need(exact(p,['class','style','atoms','followingWhitespace'])&&p.class==='indent0'&&p.style==='-uslm-lc:I21'&&
        Array.isArray(p.atoms)&&p.atoms.length>=1&&p.atoms.length<=256);
      count+=p.atoms.length;need(count<=1024);
      const content=p.atoms.map(atom);
      need(content.some(x=>!('text'in x)||!/^[ \t\r\n]*$/u.test(x.text)));
      contentNodes.push(tag('p',content));gap(contentNodes,p.followingWhitespace);
    }
    blocks.push(tag('div',contentNodes,{'data-source-note-id':n.id as string}));gap(blocks,n.followingWhitespace);
  }
  const out=[tag('section',blocks,{'data-source-notes-id':w.id as string})];gap(out,w.followingWhitespace);
  // ContentNodes is a fixed-tag/attribute DTO; structural whitespace is emitted
  // in authored order. Physical renderer fidelity must be checked independently.
  need(Buffer.byteLength(canon(out),'utf8')<=65536);return out;
}
