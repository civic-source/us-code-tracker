/** Opt-in private structural Notes projection. No admission, route, rendering or link authority.
 * Caller must independently bind the complete retained source/roster/coordinates and global identity.
 * The pinned detached frame and exact scope are checked here; no topic interpretation.
 */
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { decodeDetachedOwner } from './owned-owner-frame.js';

const NS = '{http://xml.house.gov/schemas/uslm/1.0}';
const SHA = /^[0-9a-f]{64}$/u;
const ID = /^id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const CAP = { frame: 65536, scope: 8192, events: 4096, ast: 32768, notes: 32, paragraphs: 32, atoms: 256, nodes: 1024, depth: 20 };
type Obj = Record<string, unknown>;
type Node = { name: string; attrs: Obj; children: unknown[] };
type Block = { node: Node; followingWhitespace: string };
type Controls = {
  scopeRaw: string;
  scopeSha256: string;
  ancestors: readonly (readonly [string, string, string])[];
  wrapperSlot: number;
};
function need(ok: unknown): asserts ok {
  if (!ok) throw new Error('Private neutral Notes AST held');
}
function object(x: unknown): x is Obj { return x !== null && typeof x === 'object' && !Array.isArray(x); }
function exact(x: unknown, keys: readonly string[]): x is Obj {
  return object(x) && Object.keys(x).length === keys.length && keys.every(k => Object.hasOwn(x, k));
}
function full(pattern: RegExp, value: string): boolean { return pattern.exec(value)?.[0]===value; }
function sha(x: string): string { return createHash('sha256').update(x, 'utf8').digest('hex'); }
function canon(x: unknown): string {
  return JSON.stringify(x, (_k, v: unknown) => object(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
}
function boundedString(x: unknown, limit: number, nonempty = false): string {
  need(typeof x === 'string' && (!nonempty || x.length > 0) && Buffer.byteLength(x, 'utf8') <= limit);
  // XML 1.0 character domain; forbid lone surrogate and noncharacters excluded by XML.
  for (const ch of x) {
    const n = ch.codePointAt(0)!;
    need(n === 9 || n === 10 || n === 13 || n >= 32 && n <= 0xd7ff ||
      n >= 0xe000 && n <= 0xfffd || n >= 0x10000 && n <= 0x10ffff);
  }
  return x;
}
function whitespace(x: string): string { need(/^[ \t\r\n]*$/u.test(x)); return x; }
function attr(n: Node, keys: string[]): void { need(exact(n.attrs, keys.map(k => '@_' + k))); }
function id(x: unknown): string { const v = boundedString(x, 38, true); need(full(ID,v)); return v; }
function text(x: unknown): string | undefined {
  return exact(x, ['#text']) ? boundedString(x['#text'], CAP.ast, true) : undefined;
}
function node(x: unknown, expected?: string): Node {
  need(object(x)); const keys = Object.keys(x).filter(k => k !== ':@');
  need(keys.length === 1 && exact(x, [keys[0]!, ':@']));
  const name = keys[0]!; need(expected === undefined || name === expected);
  const children = x[name]; const attrs = x[':@'];
  need(Array.isArray(children) && object(attrs));
  return { name, attrs, children };
}
function literal(n: Node): string {
  need(n.children.length === 1);
  const t = text(n.children[0]); need(t !== undefined && !/^[ \t\r\n]*$/u.test(t)); return t;
}
// Detached decoder preserves direct head text and child tails as distinct ordered text entries.
function blocks(children: unknown[], max: number): { leadingWhitespace: string; blocks: Block[] } {
  let i = 0; let leadingWhitespace = '';
  const first = text(children[0]);
  if (first !== undefined) { leadingWhitespace = whitespace(first); i++; }
  const out: Block[] = [];
  while (i < children.length) {
    need(out.length < max);
    const n = node(children[i++]);
    let followingWhitespace = '';
    const tail = text(children[i]);
    if (tail !== undefined) { followingWhitespace = whitespace(tail); i++; }
    out.push({ node: n, followingWhitespace });
  }
  return { leadingWhitespace, blocks: out };
}
function dateIso(x: unknown): string {
  const v = boundedString(x, 10, true);
  need(full(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/u,v));
  const [y,m,d] = v.split('-').map(Number);
  need(y !== undefined && m !== undefined && d !== undefined && y > 0 && m >= 1 && m <= 12);
  const days = [31, y%4===0 && (y%100!==0 || y%400===0) ? 29 : 28, 31,30,31,30,31,31,30,31,30,31];
  need(d >= 1 && d <= days[m-1]!); return v;
}
function paragraph(b: Block, count: {nodes:number}) {
  const n = b.node; need(n.name === 'p'); attr(n, ['class','style']);
  need(n.attrs['@_class'] === 'indent0' && n.attrs['@_style'] === '-uslm-lc:I21');
  need(n.children.length > 0 && n.children.length <= CAP.atoms);
  const atoms = n.children.map(x => {
    need(++count.nodes<=CAP.nodes);
    const t = text(x); if (t !== undefined) return { kind:'text', text:t } as const;
    const a = node(x); const display = literal(a);
    if (a.name === 'date') { attr(a,['date']); return {kind:'date',iso:dateIso(a.attrs['@_date']),text:display} as const; }
    need(a.name === 'ref'); attr(a,['href']);
    const locator = boundedString(a.attrs['@_href'],1024,true);
    need(!/^[ \t\r\n]*$/u.test(locator));
    return {kind:'ref',locator,text:display} as const;
  });
  need(atoms.some(a=>a.kind!=='text'||!/^[ \t\r\n]*$/u.test(a.text)));
  return {class:'indent0',style:'-uslm-lc:I21',atoms,followingWhitespace:b.followingWhitespace};
}
function heading(b: Block, strong: boolean) {
  const n = b.node; need(n.name === 'heading'); attr(n,['class']);
  const cls = strong ? 'centered' : 'centered smallCaps'; need(n.attrs['@_class'] === cls);
  if (!strong) return {class:cls,body:{kind:'text',text:literal(n)},leadingWhitespace:'',innerTrailingWhitespace:'',followingWhitespace:b.followingWhitespace};
  const s = blocks(n.children,1); need(s.blocks.length === 1);
  const x = s.blocks[0]!; need(x.node.name === 'b'); attr(x.node,[]);
  return {class:cls,body:{kind:'strong',text:literal(x.node)},leadingWhitespace:s.leadingWhitespace,
    innerTrailingWhitespace:x.followingWhitespace,followingWhitespace:b.followingWhitespace};
}
function note(b: Block, count: {nodes:number}) {
  const n=b.node; need(n.name==='note');
  const hasRole=Object.hasOwn(n.attrs,'@_role'); attr(n,['id','topic','style',...(hasRole?['role']:[])]);
  const topic=boundedString(n.attrs['@_topic'],512,true); need([...topic].length<=128 && !/^[ \t\r\n]*$/u.test(topic));
  const style=n.attrs['@_style']; need(style==='-uslm-lc:I74'||style==='-uslm-lc:I86');
  const role=hasRole?n.attrs['@_role']:null; need(!hasRole||role==='crossHeading'&&style==='-uslm-lc:I74');
  const body=blocks(n.children, CAP.paragraphs+1); need(body.blocks.length>=1);
  const [head,...p]=body.blocks; need(head && (role==='crossHeading'?p.length===0:p.length>=1&&p.length<=CAP.paragraphs));
  count.nodes+=2+p.length+Number(role==='crossHeading'); need(count.nodes<=CAP.nodes);
  return {id:id(n.attrs['@_id']),topic,style,role,leadingWhitespace:body.leadingWhitespace,
    heading:heading(head,role==='crossHeading'),paragraphs:p.map(x=>paragraph(x,count)),followingWhitespace:b.followingWhitespace};
}
/** Exact raw detached frame and independent scope; caller must verify global source/roster/coordinate provenance.
 * Returns only an inert canonical AST string; no qualification flag or public caller.
 */
export function projectPrivateNeutralNotesAst(frameRaw: string, c: Controls): string {
  boundedString(frameRaw,CAP.frame,true); boundedString(c.scopeRaw,CAP.scope,true);
  need(full(SHA,c.scopeSha256) && sha(c.scopeRaw)===c.scopeSha256);
  const scope: unknown=JSON.parse(c.scopeRaw);
  need(exact(scope,['schema','member','edition','memberSha256','frameSha256','owner','identifier','ownerOrdinal',
    'physicalOrdinals','ownerQName','publisherStatus'])&&canon(scope)===c.scopeRaw);
  need(scope.schema==='usct.private-owner-notes-frame-scope/v1' &&
    typeof scope.member==='string'&&full(/^usc(?:0[1-9]|[1-9][0-9])\.xml$/u,scope.member)&&
    typeof scope.edition==='string'&&full(/^Online@[1-9][0-9]{0,2}-[1-9][0-9]{0,4}(?:not[1-9][0-9]{0,4})?$/u,scope.edition)&&
    typeof scope.memberSha256==='string'&&full(SHA,scope.memberSha256)&&
    typeof scope.frameSha256==='string'&&full(SHA,scope.frameSha256)&&sha(frameRaw)===scope.frameSha256&&
    scope.ownerQName===NS+'section'&&scope.publisherStatus===null);
  const owner=id(scope.owner), identifier=boundedString(scope.identifier,1024,true);
  need([...identifier].length<=240);
  const titleLocator='/us/usc/t'+String(Number(scope.member.slice(3,5)));
  const ownerPrefix=titleLocator+'/s';
  need(identifier.startsWith(ownerPrefix)&&full(/^[1-9][0-9]*[a-z]?$/u,identifier.slice(ownerPrefix.length)));
  need(typeof scope.ownerOrdinal==='number'&&Number.isSafeInteger(scope.ownerOrdinal)&&scope.ownerOrdinal>=0&&scope.ownerOrdinal<250000&&
    Array.isArray(scope.physicalOrdinals)&&scope.physicalOrdinals.length===5&&
    scope.physicalOrdinals.every((v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<250000)&&
    Number.isSafeInteger(c.wrapperSlot)&&c.wrapperSlot>=0&&c.wrapperSlot<64);
  need(Array.isArray(c.ancestors)&&c.ancestors.length===2&&c.ancestors[0]?.[0]==='title'&&c.ancestors[1]?.[0]==='chapter');
  const chapterLocator=c.ancestors[1]![1];
  need(c.ancestors[0]![1]===titleLocator&&typeof chapterLocator==='string'&&chapterLocator.startsWith(titleLocator+'/ch')&&
    full(/^[1-9][0-9]*[A-Za-z]*$/u,chapterLocator.slice((titleLocator+'/ch').length)));
  const ids=new Set<string>([owner]), identifiers=new Set<string>([identifier]);
  for(const a of c.ancestors) {
    need(Array.isArray(a)&&a.length===3&&typeof a[0]==='string'&&full(/^[A-Za-z][A-Za-z0-9-]*$/u,a[0]));
    const k=boundedString(a[1],1024,true),i=id(a[2]);need(!ids.has(i)&&!identifiers.has(k));ids.add(i);identifiers.add(k);
  }
  const f:unknown=JSON.parse(frameRaw);
  need(exact(f,['context','events','outcome','ownerOrdinal'])&&canon(f)===frameRaw&&
    Array.isArray(f.events)&&f.events.length>=2&&f.events.length<=CAP.events);
  const e=decodeDetachedOwner(frameRaw,{batchOrdinal:scope.ownerOrdinal,ancestors:c.ancestors});
  need(e.attrs['@_id']===owner&&e.attrs['@_identifier']===identifier&&
    !Object.keys(e.attrs).some(k=>k.toLowerCase()==='@_status'||['@_id','@_identifier'].includes(k.toLowerCase())&&k!==k.toLowerCase()));
  for(const v of Object.values(e.attrs))boundedString(v,CAP.frame);
  let nodes=0, wrappers=0;
  const visit=(xs:unknown[],depth:number):void=>{
    need(depth<=CAP.depth);
    for(const x of xs){
      if(text(x)!==undefined)continue;
      const n=node(x); need(++nodes<=CAP.events && !['section','courtrule'].includes(n.name.toLowerCase()));
      if(n.name.toLowerCase()==='notes'){need(n.name==='notes'&&depth===0);wrappers++;}
      for(const [k,v] of Object.entries(n.attrs)){
        boundedString(v,CAP.frame);
        const folded=k.toLowerCase();
        if(folded==='@_id'){need(k==='@_id');const i=id(v);need(!ids.has(i));ids.add(i);}
        if(folded==='@_identifier'){need(k==='@_identifier');const i=boundedString(v,1024,true);need(!identifiers.has(i));identifiers.add(i);}
      }
      visit(n.children,depth+1);
    }
  };
  visit(e.children,0);need(wrappers===1);
  const direct=e.children.filter(x=>text(x)===undefined);
  const nums=direct.map(x=>node(x)).filter(n=>n.name==='num');
  need(nums.length===1&&nums[0]!.attrs['@_value']===identifier.slice(ownerPrefix.length));
  const wrapperRaw=direct[c.wrapperSlot]; const w=node(wrapperRaw,'notes'); attr(w,['id','type']);
  need(w.attrs['@_type']==='uscNote');
  const at=e.children.indexOf(wrapperRaw);need(at>=0);
  const followingWhitespace=whitespace(text(e.children[at+1])??'');
  const body=blocks(w.children,CAP.notes);need(body.blocks.length>=1);
  const count={nodes:1};
  const result=canon({schema:'usct.private-neutral-notes-ast/v1',member:scope.member,edition:scope.edition,
    memberSha256:scope.memberSha256,owner,identifier,ownerOrdinal:scope.ownerOrdinal,frameSha256:scope.frameSha256,
    scopeSha256:c.scopeSha256,wrapperSlot:c.wrapperSlot,wrapper:{id:id(w.attrs['@_id']),type:'uscNote',
      leadingWhitespace:body.leadingWhitespace,notes:body.blocks.map(x=>note(x,count)),followingWhitespace}});
  need(Buffer.byteLength(result,'utf8')<=CAP.ast);return result;
}
