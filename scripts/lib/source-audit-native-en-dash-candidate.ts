/** Opt-in private identity evidence only. The caller supplies a complete,
 * validated namespace-preserving ordered parse of the independently pinned
 * source member, never the ordinary prefix-stripped candidate converter.
 * The exact literal native section is not a reader route or a range expansion.
 */
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

const U = 'http://xml.house.gov/schemas/uslm/1.0';
const DIGEST = /^[0-9a-f]{64}$/;
const NATIVE = /^[0-9]+[A-Za-z]*–[0-9]+[A-Za-z]*$/;
const TRANSPORT = /^[0-9]+[A-Za-z]*[-–][0-9]+[A-Za-z]*$/;
const ID = /^id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const CONTAINERS = new Set(['subtitle','part','subpart','chapter','subchapter','division']);
const hash = (raw: Uint8Array) => createHash('sha256').update(raw).digest('hex');
const fold = (s: string) => s.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g,'').toLowerCase();
const local = (s: string) => s.split(':').at(-1)!;
const collisionKey = (s: string) => s.replace('–','-').toLowerCase();
const full = (re: RegExp,s: string) => re.exec(s)?.[0] === s;
function need(x: unknown): asserts x { if (!x) throw new Error('private-native-en-dash-candidate-held'); }
function obj(v: unknown): Record<string,unknown> {
  need(v !== null && typeof v === 'object' && !Array.isArray(v));
  return v as Record<string,unknown>;
}
function exact(v: Record<string,unknown>,keys: string[]) {
  need(isDeepStrictEqual(Object.keys(v).sort(),[...keys].sort()));
}
function pin(raw: Uint8Array,sha: string,cap: number) {
  need(raw.byteLength > 0 && raw.byteLength <= cap && full(DIGEST,sha) && hash(raw)===sha);
}
function decode(raw: Uint8Array): unknown {
  try {
    const wire=new TextDecoder('utf-8',{fatal:true}).decode(raw);
    const value: unknown=JSON.parse(wire);
    // ET canonical sorted compact packet, exactly one trailing LF.
    const canonical=Array.isArray(value)?value:Object.fromEntries(Object.keys(obj(value)).sort().map(k=>[k,obj(value)[k]]));
    need(JSON.stringify(canonical)+'\n'===wire);
    return value;
  } catch { throw new Error('private-native-en-dash-candidate-held'); }
}

type Node = { tag:string; attrs:Record<string,unknown>; rawChildren:unknown[];
  parent:Node|undefined; position:number; children:Node[] };
function readTree(parsed: unknown) {
  need(Array.isArray(parsed)&&parsed.length===1);
  const all: Node[]=[];
  function read(raw: unknown, parent: Node|undefined, position:number, depth:number):Node {
    need(depth<=128&&all.length<1000000);
    const o=obj(raw), keys=Object.keys(o).filter(k=>k!==':@');
    need(keys.length===1&&keys[0]!=='#text'&&Array.isArray(o[keys[0]!]));
    const n:Node={tag:keys[0]!,attrs:Object.hasOwn(o,':@')?obj(o[':@']):{},
      rawChildren:o[keys[0]!] as unknown[],parent,position,children:[]};
    all.push(n);
    for(const v of n.rawChildren) {
      const child=obj(v);
      if(Object.hasOwn(child,'#text')) { exact(child,['#text']);need(typeof child['#text']==='string'); }
      else n.children.push(read(v,n,n.children.length+1,depth+1));
    }
    return n;
  }
  return {root:read(parsed[0],undefined,1,0),all};
}
function literal(n:Node,key:string):string|undefined {
  const v=n.attrs['@_'+key];
  need(v===undefined||typeof v==='string');
  return v as string|undefined;
}
function directText(n:Node):string {
  need(n.children.length===0&&Object.keys(n.attrs).length===0&&n.rawChildren.length===1);
  const row=obj(n.rawChildren[0]);exact(row,['#text']);need(typeof row['#text']==='string');
  return row['#text'];
}
function editionValid(value:string):boolean {
  const m=/^Online@([1-9][0-9]{1,2})-([1-9][0-9]{0,4})(?:not([1-9][0-9]{0,4}(?:and[1-9][0-9]{0,4})*))?$/.exec(value);
  if(!m||m[0]!==value)return false;
  const exclusions=m[3]?m[3].split('and').map(Number):[];
  return exclusions.length<=8&&exclusions.every((n,i)=>n<Number(m[2])&&(i===0||n>exclusions[i-1]!));
}
function aliases(n:Node) {
  const result:{raw:string;name:string;value:string}[]=[];
  for(const [k,v] of Object.entries(n.attrs)) {
    need(k.startsWith('@_')&&typeof v==='string');
    const raw=k.slice(2),name=local(raw).toLowerCase();
    if(['id','identifier','status'].includes(name))result.push({raw,name,value:v});
  }
  return result;
}

export function verifyPrivateNativeEnDashCandidate(
  parsed:unknown, sourceSha256:string, controlSha256:string,
  acceptedRaw:Uint8Array, acceptedSha256:string, expectedRaw:Uint8Array, expectedSha256:string,
) {
  pin(expectedRaw,expectedSha256,4096);pin(acceptedRaw,acceptedSha256,2*1024**2);
  need(full(DIGEST,sourceSha256)&&full(DIGEST,controlSha256));
  const e=obj(decode(expectedRaw));
  exact(e,['schema','sourceSha256','controlSha256','edition','ownerIdentifier','publisherId',
    'physicalLocator','chapterIdentifier','nativeNumber','transportKey','acceptedSha256',
    'statusAttributeAbsent','candidateOnly','sourceRoleAuthority','routeAuthority','releaseAuthority']);
  need(e.schema==='usct.private-native-en-dash-evidence/v1'&&e.sourceSha256===sourceSha256&&
    e.controlSha256===controlSha256&&e.acceptedSha256===acceptedSha256&&e.statusAttributeAbsent===true&&
    e.candidateOnly===true&&e.sourceRoleAuthority===false&&e.routeAuthority===false&&e.releaseAuthority===false);
  const number=e.nativeNumber,ident=e.ownerIdentifier,pid=e.publisherId;
  need(typeof number==='string'&&number.length<=64&&full(NATIVE,number)&&typeof ident==='string'&&
    typeof pid==='string'&&full(ID,pid));
  const title=/^\/us\/usc\/t(?:[1-9]|[1-4][0-9]|5[0-4])(?=\/s)/.exec(ident)?.[0];
  need(title&&ident===title+'/s'+number);
  const transportKey=collisionKey(number);
  need(e.transportKey===number.replace('–','-'));
  const accepted=decode(acceptedRaw);
  need(Array.isArray(accepted)&&accepted.length<=20000);
  let prior='';
  for(const path of accepted) {
    need(typeof path==='string'&&path.length<=512&&path>prior);prior=path;
    const match=/^statutes\/title-([0-9]+)\/chapter-[A-Za-z0-9-]+\/section-([A-Za-z0-9–-]+)\.md$/.exec(path);
    need(match&&match[0]===path&&title==='/us/usc/t'+match[1]&&collisionKey(match[2]!)!==transportKey);
  }
  const {root,all}=readTree(parsed);
  need(root.tag==='uscDoc'&&literal(root,'xmlns')===U);
  const meta=root.children.filter(n=>local(n.tag).toLowerCase()==='meta');
  need(meta.length===1&&meta[0]!.tag==='meta');
  const editionNodes=meta[0]!.children.filter(n=>local(n.tag).toLowerCase()==='docpublicationname');
  need(editionNodes.length===1&&editionNodes[0]!.tag==='docPublicationName');
  const edition=directText(editionNodes[0]!);need(editionValid(edition)&&edition===e.edition);
  const matches=all.filter(n=>local(n.tag)==='section'&&literal(n,'identifier')===ident);
  need(matches.length===1);
  const owner=matches[0]!;
  need(owner.tag==='section'&&literal(owner,'id')===pid);
  const chain:Node[]=[];
  for(let n:Node|undefined=owner;n;n=n.parent)chain.unshift(n);
  need(chain.length>=5&&chain[0]===root&&chain[1]!.tag==='main'&&chain[2]!.tag==='title'&&
    literal(chain[2]!,'identifier')===title&&chain.slice(3,-1).every(n=>CONTAINERS.has(n.tag)));
  need(root.children.filter(n=>local(n.tag).toLowerCase()==='main').length===1&&
    chain[1]!.children.filter(n=>local(n.tag).toLowerCase()==='title').length===1);
  const chapters=chain.filter(n=>n.tag==='chapter');need(chapters.length===1);
  const chapter=literal(chapters[0]!,'identifier');need(chapter===e.chapterIdentifier&&typeof chapter==='string'&&
    chapter.startsWith(title+'/')&&full(/^(?:[A-Za-z0-9-]+\/)*ch[A-Za-z0-9-]+$/,chapter.slice(title.length+1)));
  const expectedAliases=new Map<string,Node[]>();
  for(const n of [...chain,...meta,...editionNodes]) {
    need(n===root||!Object.keys(n.attrs).some(k=>k==='@_xmlns'||k.startsWith('@_xmlns:')));
    need(aliases(n).every(a=>a.raw===a.name&&a.name!=='status'));
  }
  for(const n of chain)for(const a of aliases(n)) {
    need(a.value.length>0&&a.value.length<=512&&fold(a.value)===a.value.toLowerCase());
    const key=a.name+'\0'+fold(a.value);
    const prev=expectedAliases.get(key)??[];
    if(prev.length)need(a.name==='identifier'&&a.value===title&&prev.length===1&&prev[0]===root&&n===chain[2]);
    expectedAliases.set(key,[...prev,n]);
  }
  const count=new Map<string,number>();let collisionCount=0;
  for(const n of all)for(const a of aliases(n)) {
    // ASCII native identity grammar; en dash only as literal selected separator.
    // Refuse Unicode fold ambiguity rather than attempting transliteration.
    if(a.name!=='status')need(full(/^[\x20-\x7e\t\r\n–]*$/,a.value));
    const key=a.name+'\0'+fold(a.value),bound=expectedAliases.get(key);
    if(bound){need(a.raw===a.name&&bound.includes(n));count.set(key,(count.get(key)??0)+1);}
    const prefix=title+'/s',v=fold(a.value),tail=v.slice(prefix.length);
    if(a.name==='identifier'&&v.startsWith(prefix)&&full(TRANSPORT,tail)&&collisionKey(tail)===transportKey) {
      need(n===owner&&a.raw==='identifier'&&a.value===ident);collisionCount++;
    }
  }
  need(collisionCount===1&&[...expectedAliases].every(([k,v])=>count.get(k)===v.length));
  const nums=owner.children.filter(n=>local(n.tag).toLowerCase()==='num');
  need(nums.length===1&&nums[0]!.tag==='num'&&directText(nums[0]!)==='§ '+number+'.');
  const physicalLocator=(literal(root,'identifier')||root.tag)+'/'+chain.slice(1).map(n=>n.tag+'['+n.position+']').join('/');
  need(physicalLocator.length>=1&&physicalLocator.length<=2048&&physicalLocator===e.physicalLocator);
  return {schema:'usct.private-native-en-dash-candidate/v1',sourceSha256,controlSha256,
    edition,ownerIdentifier:ident,publisherId:pid,physicalLocator,chapterIdentifier:chapter,
    nativeNumber:number,acceptedSha256,candidateOnly:true,sourceRoleAuthority:false,routeAuthority:false,releaseAuthority:false};
}
