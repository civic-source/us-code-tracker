
import { createHash } from 'node:crypto';
import { findElements, getElementName } from './xml-utils.js';

type Element = ReturnType<typeof findElements>[number];
const sha=(json:string)=>createHash('sha256').update(json).digest('hex');
const hex=/^[a-f0-9]{64}$/;
const id=/^id[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const PL=/^\/us\/pl\/[1-9][0-9]*\/[1-9][0-9]*(?:\/s[1-9][0-9]*(?:\/[a-z0-9]+){0,3})?$/;
const STAT=/^\/us\/stat\/[1-9][0-9]*\/[1-9][0-9]*$/;
type Atom={kind:'text';text:string}|{kind:'locator';locator:string;text:string}|{kind:'date';iso:string;text:string};
type BlockEditorialModel={heading:Atom[];intro:Atom[];quote:{origin:string;openTail:string;lead:string;leadTail:string;
 paragraphs:{marker:string;content:string;contentTail:string;tail:string}[];after:string}};
type InlineEditorialModel={topic:'shortTitleOfAmendment'|'separability';heading:Atom[];intro:Atom[];
 quote:{origin:string;runs:Atom[];after:string}};
type EditorialModel=BlockEditorialModel|InlineEditorialModel;
type Occurrence={wrapper:string; note:string; position:number[]; role:'quoted-editorial-paragraphs'|'inline-editorial-reference-quote'|'held';
 reason:'unsupported-native-quote-shape'|null; modelSha256:string|null; model:EditorialModel|null};
export type QuoteOwnerProjection={owner:string;identifier:string;chapter:string|null;occurrences:Occurrence[]};
export type QuoteTitleAuthority={json:string;sha256:string};

function need(v:unknown, m:string): asserts v {if (!v) throw new Error(m);}
function text(n:unknown):string|undefined {
 if(n!==null&&typeof n==='object'&&Object.keys(n).length===1&&'#text' in n&&typeof n['#text']==='string')return n['#text'];
 return undefined;
}
const elems=(n:Element)=>n.children.flatMap(v=>{const tag=getElementName(v);return tag?[{tag,node:findElements([v],tag)[0]!}]:[];});
function root(n:Element,keys:string[]=[]):boolean{return Object.keys(n.attrs).sort().join(',')===keys.slice().sort().join(',');}
const tags=(n:Element)=>elems(n).map(x=>x.tag).join(',');
function literal(n:Element):string{
 need(n.children.length===1&&typeof text(n.children[0])==='string'&&text(n.children[0])!.length>0,'unsupported-native-quote-shape');
 return text(n.children[0])!;
}

/** All text between element boundaries is accounted for, including adjacent text tokens. */
function gaps(n:Element):string[]{
 const positions=[''];
 for(const child of n.children){
  if(getElementName(child)){positions.push('');continue;}
  const value=text(child);
  need(value!==undefined,'Unsupported publisher editorial structural text token');
  positions[positions.length-1]=(positions.at(-1)??'')+value;
 }
 return positions;
}
function formattingOnly(node:Element):void{
  need(gaps(node).every(s=>/^[\t\n\r ]*$/.test(s)),'Unexpected publisher editorial structural text');
}
const rawTail=(n:Element,after:number)=>gaps(n)[after+1]??'';
const rawLead=(n:Element)=>gaps(n)[0]??'';
function atoms(n:Element,stop?:string):Atom[]{
 const out:Atom[]=[];
 for(const child of n.children){
  const val=text(child);
  if(val!==undefined){if(val)out.push({kind:'text',text:val});continue;}
  const tag=getElementName(child);if(tag===stop)break;
  need(tag==='ref'||tag==='date','unsupported-native-quote-shape');
  const el=findElements([child],tag)[0]!;
  if(tag==='ref'){
   const locator=el.attrs['@_href']??'';
   need(root(el,['@_href'])&&(PL.test(locator)||STAT.test(locator)),'unsupported-native-quote-shape');
   out.push({kind:'locator',locator,text:literal(el)});
  }else{
   const iso=el.attrs['@_date']??'';
   need(root(el,['@_date'])&&/^\d{4}-\d{2}-\d{2}$/.test(iso)&&Number.isFinite(Date.parse(iso))
    &&new Date(iso).toISOString().slice(0,10)===iso,'unsupported-native-quote-shape');
   out.push({kind:'date',iso,text:literal(el)});
  }
 }
 return out;
}
function model(note:Element,p:Element,quote:Element):BlockEditorialModel {
 formattingOnly(note);
 const shape=tags(quote);
 need(note.attrs['@_topic']==='miscellaneous'&&note.attrs['@_style']==='-uslm-lc:I74'
  &&root(note,['@_id','@_style','@_topic'])&&tags(note)==='heading,p'&&root(p)&&tags(p)==='ref,date,ref,quotedContent'
  &&(shape==='inline,paragraph'||shape==='inline,paragraph,paragraph,paragraph'),'unsupported-native-quote-shape');
 const h=findElements(note.children,'heading')[0]!;
 need(root(h,['@_class'])&&h.attrs['@_class']==='centered smallCaps'&&['','ref'].includes(tags(h))
  &&rawLead(p)===''&&root(quote,['@_origin']),'unsupported-native-quote-shape');
 const heading=atoms(h),intro=atoms(p,'quotedContent');
 const [pl,c1,date,c2,stat,c3]=intro;
 need(intro.length===6&&pl?.kind==='locator'&&PL.test(pl.locator)&&pl.locator===quote.attrs['@_origin']
  &&c1?.kind==='text'&&c1.text===', '&&date?.kind==='date'&&c2?.kind==='text'&&c2.text===', '
  &&stat?.kind==='locator'&&STAT.test(stat.locator)&&c3?.kind==='text'&&c3.text===', provided that: ','unsupported-native-quote-shape');
 const [lead,...paragraphs]=elems(quote).map(x=>x.node);
 const openTail=rawLead(quote),leadTail=rawTail(quote,0),after=rawTail(p,3);
 need(lead&&root(lead)&&literal(lead).startsWith('“')&&[openTail,leadTail,after].every(x=>x==='\n'),'unsupported-native-quote-shape');
 const projected=paragraphs.map((e,i)=>{
  const [num,content]=elems(e).map(x=>x.node);
  const tail=rawTail(quote,i+1),contentTail=rawTail(e,1);
  need(tags(e)==='num,content'&&root(e,['@_class','@_style'])&&e.attrs['@_class']==='indent1'&&e.attrs['@_style']==='-uslm-lc:I22'
   &&num&&content&&root(num,['@_value'])&&num.attrs['@_value']===String(i+1)&&root(content)
   &&rawLead(e)===''&&rawTail(e,0)===''&&literal(num)==='“('+String(i+1)+')'&&tail==='\n'&&contentTail==='\n','unsupported-native-quote-shape');
  return {marker:literal(num),content:literal(content),contentTail,tail};
 });
 need(projected.at(-1)?.content.endsWith('”'),'unsupported-native-quote-shape');
 return {heading,intro,quote:{origin:pl.locator,openTail,lead:literal(lead),leadTail,paragraphs:projected,after}};
}
/** Closed publisher Notes-only quote grammar; never proposes an active URL. */
function inlineModel(note:Element,p:Element,quote:Element):InlineEditorialModel {
 const topic=note.attrs['@_topic'];
 formattingOnly(note);
 need((topic==='shortTitleOfAmendment'||topic==='separability')&&note.attrs['@_style']==='-uslm-lc:I74'
  &&root(note,['@_id','@_style','@_topic'])&&tags(note)==='heading,p'&&root(p)&&tags(p)==='ref,date,ref,quotedContent'
  &&root(quote,['@_origin']),'unsupported-native-quote-shape');
 const h=findElements(note.children,'heading')[0]!;
 need(root(h,['@_class'])&&h.attrs['@_class']==='centered smallCaps'&&tags(h)===''
  &&rawLead(p)===''&&rawTail(p,3)==='\n','unsupported-native-quote-shape');
 const intro=atoms(p,'quotedContent');
 const [pl,c1,date,c2,stat,c3]=intro;
 need(intro.length===6&&pl?.kind==='locator'&&/^\/us\/pl\/[1-9][0-9]*\/[1-9][0-9]*\/s[1-9][0-9]*$/.test(pl.locator)
  &&pl.locator===quote.attrs['@_origin']&&c1?.kind==='text'&&c1.text===', '&&date?.kind==='date'
  &&c2?.kind==='text'&&c2.text===', '&&stat?.kind==='locator'&&STAT.test(stat.locator)
  &&c3?.kind==='text'&&c3.text===', provided that: ','unsupported-native-quote-shape');
 const refs=elems(quote), between=gaps(quote);
 need(refs.length>=1&&refs.length<=4&&quote.children.length<=16&&between.length===refs.length+1
  &&between.every(s=>s.length>0&&s.length<=2048)&&between[0]!.startsWith('“')
  &&between.at(-1)!.endsWith('”'),'unsupported-native-quote-shape');
 const runs:Atom[]=[{kind:'text',text:between[0]!}];
 for(const [i,{tag,node}] of refs.entries()){
  const locator=node.attrs['@_href']??'';
  need(tag==='ref'&&root(node,['@_href'])&&/^\/us\/usc\/t[1-9][0-9]*\/s[1-9][0-9]*[A-Za-z]?$/.test(locator),
   'unsupported-native-quote-shape');
  runs.push({kind:'locator',locator,text:literal(node)},{kind:'text',text:between[i+1]!});
 }
 return {topic,heading:[{kind:'text',text:literal(h)}],intro,quote:{origin:pl.locator,runs,after:rawTail(p,3)}};
}
const BLOCKS=new Set(['paragraph','subsection','p','chapeau','table','subparagraph','level','continuation']);
/** Internal algorithm: never exported by the package or accepted from caller props; source AST already scoped. */
export function projectEditorialQuoteOwner(element:Element,scope:Omit<QuoteOwnerProjection,'occurrences'>, inline=false):QuoteOwnerProjection {
 const occurrences:Occurrence[]=[];
 const wrappers=findElements(element.children,'notes');
 need(wrappers.length<=1,'ambiguous publisher Notes wrapper');
 const w=wrappers[0]; if(!w)return {...scope,occurrences};
 formattingOnly(w);
 const wrapper=w.attrs['@_id']??'';
 need(id.test(wrapper)&&w.attrs['@_type']==='uscNote','unproved publisher Notes wrapper');
 const seen=new Set<string>();
 for(const [i,ne] of elems(w).entries()){
  const n=ne.node;
  if(ne.tag!=='note')continue;
  const note=n.attrs['@_id']??'';
  need(id.test(note)&&note!==wrapper&&note!==scope.owner&&!seen.has(note),'ambiguous publisher editorial note ID');
  seen.add(note);
  for(const [j,pe] of elems(n).entries()){
   if(pe.tag!=='p')continue;
   for(const [k,qe] of elems(pe.node).entries()){
    if(qe.tag!=='quotedContent'||(!inline&&!elems(qe.node).some(e=>BLOCKS.has(e.tag))))continue;
    const slot={wrapper,note,position:[i,j,k]};
    try{
     const m=inline?inlineModel(n,pe.node,qe.node):model(n,pe.node,qe.node);
     occurrences.push({...slot,role:inline?'inline-editorial-reference-quote':'quoted-editorial-paragraphs',reason:null,modelSha256:sha(JSON.stringify(m)),model:m});
    }catch(error){
     if(!(error instanceof Error)||error.message!=='unsupported-native-quote-shape')throw error;
     occurrences.push({...slot,role:'held',reason:'unsupported-native-quote-shape',modelSha256:null,model:null});
    }
    need(occurrences.length<=128,'bounded selected editorial quotation count');
   }
  }
 }
 return {...scope,occurrences};
}
export function checkEditorialQuoteAuthority(
 raw:QuoteTitleAuthority,source:string,inventory:string,edition:string,actual:QuoteOwnerProjection[],inline=false,
){
 const json=JSON.stringify({schema:inline?'usct.private-title-inline-editorial-reference-quotes/v1':'usct.private-title-editorial-quotes/v1',source,inventory,edition,
  owners:actual.map(row=>({...row,occurrences:row.occurrences.map(({wrapper,note,position,role,reason,modelSha256})=>({wrapper,note,position,role,reason,modelSha256}))}))});
 need(typeof raw.json==='string'&&typeof raw.sha256==='string'&&hex.test(raw.sha256)&&Buffer.byteLength(raw.json)<=32*1024
  &&sha(raw.json)===raw.sha256,'independent editorial quotation authority pin');
 need(json===raw.json,'independent title Editorial quote occurrence/owner/role mismatch');
 need(Buffer.byteLength(JSON.stringify(actual))<=128*1024,'bounded private editorial quote result');
}
