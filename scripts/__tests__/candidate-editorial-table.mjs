// Candidate-only exact source-owned Notes table projection. No reader admission.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const N='{http://xml.house.gov/schemas/uslm/1.0}',X='{http://www.w3.org/1999/xhtml}';
const digest=x=>createHash('sha256').update(x).digest('hex');
const id=/^id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const small=/^[\t\r\n ]*$/;
const xmlText=/^[\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]*$/u;
const grammar={table:'colgroup,thead,tbody',colgroup:'col,col,col',col:'',thead:'tr,tr',tbody:'tr',
 th:'p',td:'p',i:'',a:'',span:''};
const allowedAttrs={table:['class','id','style','width'],colgroup:[],col:['style'],thead:[],tbody:['style'],
 tr:['class','style'],th:['colspan','rowspan','scope','style'],td:['colspan','rowspan','style'],
 p:['class','style'],i:[],span:['style'],a:['href']};
const styleKeys={
 table:['border-collapse','border-bottom','-uslm-lc'],
 col:['width','min-width','max-width'],
 tbody:['font-size','line-height'],
 tr:['font-size','border-bottom','border-top','-uslm-lc'],
 th:['width','min-width','max-width','text-align','vertical-align','border-left','border-right'],
 td:['text-align','vertical-align','border-left','border-right','padding-left','padding-right'],
 p:['text-align','text-indent','padding-left'],span:['font-variant']};
const pt=/^(?:[0-9]{1,3})(?:\.[0-9]{1,3})?pt$/;
function css(tag,raw){
 assert(typeof raw==='string'&&raw.length<=384,'style bounds');
 const obj=new Map();
 for(const x of raw.split(';')){
  const item=x.trim();if(!item)continue;
  const [key,value,...extra]=item.split(':').map(z=>z.trim());
  assert(!extra.length&&styleKeys[tag]?.includes(key)&&value&&!obj.has(key),'unreviewed or duplicate CSS property');
  let valid=false;
  if(key==='border-collapse')valid=value==='collapse';
  else if(key.startsWith('border-'))valid=value==='1px solid black';
  else if(key==='-uslm-lc')valid=['c3,L2,tp7,s10,xls80,xs80,tp7,s10,xls80,xs80','I95','I01','h1'].includes(value);
  else if(key==='text-align')valid=['left','center'].includes(value);
  else if(key==='vertical-align')valid=['middle','top'].includes(value);
  else if(key==='text-indent')valid=value==='-1em';
  else if(key==='font-variant')valid=value==='small-caps';
  else if(key==='padding-left'||key==='padding-right')valid=pt.test(value)||value==='1em';
  else valid=pt.test(value);
  assert(valid,'unreviewed CSS value');
  obj.set(key,value);
 }
 return obj;
}
function modelNode(node,depth=0){
 assert(depth<=8&&Array.isArray(node)&&node.length===5,'node envelope');
 const [qn,a,t,k,tail]=node;
 assert(typeof qn==='string'&&qn.startsWith(X)&&a&&typeof a==='object'&&!Array.isArray(a)&&Array.isArray(k),'expanded XHTML node');
 const tag=qn.slice(X.length);
 assert(Object.hasOwn(allowedAttrs,tag)&&Object.keys(a).every(key=>allowedAttrs[tag].includes(key)&&typeof a[key]==='string'),'unreviewed native attribute');
 for(const v of [t,tail])assert(v===null||typeof v==='string'&&Buffer.byteLength(v)<=4096&&xmlText.test(v),'text bounds or XML character');
 assert(k.length<=8&&k.every(c=>Array.isArray(c)&&typeof c[0]==='string'&&c[0].startsWith(X)),'closed child bounds');
 const wanted=k.map(c=>c[0].slice(X.length));
 if(Object.hasOwn(grammar,tag))assert.equal(wanted.join(),grammar[tag],'native child roster');
 else if(tag==='tr')assert(['th','th,th,th','td,td,td'].includes(wanted.join()),'native row type');
 else assert(k.length<=8&&wanted.every(x=>['a','i','span'].includes(x)),'native paragraph inline slots');
 if(!['a','i','span'].includes(tag))assert(tail===null||small.test(tail),'non-whitespace structural tail');
 if(['table','thead','tbody','tr','colgroup','col','th','td'].includes(tag))
   assert(t===null||small.test(t),'non-layout structural text');
 if(tag==='thead'||tag==='tbody'){
  const slots=tag==='thead'?[['th:3'],['th:1','th:1','th:1']]:[['td:1','td:1','td:1']];
  assert.deepEqual(k.map(row=>row[3].map(cell=>{
   assert((cell[1].rowspan??'1')==='1','unreviewed row span');
   return cell[0].slice(X.length)+':'+(cell[1].colspan??'1');
  })),slots,'unreviewed table row-group columns or order');
 }
 if(Object.hasOwn(a,'class'))assert((tag==='table'&&a.class==='HNR')||(tag==='tr'&&['header','title'].includes(a.class))
    ||(tag==='p'&&a.class==='leaders'),'unreviewed source class');
 if(Object.hasOwn(a,'id'))assert(id.test(a.id),'publisher source ID format');
 if(Object.hasOwn(a,'width'))assert(/^(?:[1-9][0-9]?|100)%$/.test(a.width),'native table width');
 const style=Object.hasOwn(a,'style')?css(tag,a.style):new Map();
 const s={kind:tag};
 if(tag==='th'||tag==='td'){
  for(const key of ['rowspan','colspan']){
   assert(!Object.hasOwn(a,key)||/^[1-9][0-9]{0,2}$/.test(a[key]),'unreviewed span');s[key]=Number(a[key]??'1');
  }
  if(Object.hasOwn(a,'scope')){assert(['row','col','rowgroup','colgroup'].includes(a.scope),'unreviewed header scope');s.scope=a.scope;}
 }
 if(tag==='a'){
  assert(typeof a.href==='string'&&a.href.length<=160&&/^\/us\/(?:act|stat)(?:\/[A-Za-z0-9][A-Za-z0-9-]*){2,10}$/.test(a.href),'unreviewed inert source locator');
  s.kind='inert-citation';s.locator=a.href;
 }
 if(tag==='span'&&style.has('font-variant'))s.variant='small-caps';
 if(tag==='i')s.emphasis='italic';
 return [qn,a,s,t,k.map(child=>modelNode(child,depth+1)),tail];
}

const sha=/^[0-9a-f]{64}$/;
const textDecoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const keys=(o,expected)=>o&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).sort().join()===expected;
function semanticContent([,,traits,lead,nodes]){
 const {kind,locator,variant,rowspan,colspan,scope}=traits;
 const attrs={};
 if(kind==='inert-citation'){
  attrs['data-source-role']='inert-citation';
  attrs['data-source-locator-sha256']=digest(locator);
 }
 if(variant==='small-caps')attrs['data-source-variant']='small-caps';
 if(rowspan>1)attrs.rowspan=String(rowspan);
 if(colspan>1)attrs.colspan=String(colspan);
 if(scope)attrs.scope=scope;
 const children=lead?[{text:lead}]:[];
 for(const n of nodes){
  children.push(semanticContent(n));
  if(n[5])children.push({text:n[5]});
 }
 return {tag:kind==='inert-citation'?'span':kind,attrs,children};
}

/**
 * Input: trusted caller supplies a detached pin made from an independently
 * reviewed source-owned record. Never derive that pin from the passed packet.
 * Output: candidate typed HTML transport only. Scope/parse errors throw;
 * caller must hold the owner, not fall back to a flattened Notes table.
 */
export function projectReviewedEditorialTable(raw, pin, sourceContext){
 assert(typeof raw==='string'&&Buffer.byteLength(raw)<=16*1024,'source-owned table packet cap');
 assert(keys(pin,'edition,identifier,memberSha256,noteId,ordinal,publisherId,recordSha256,tablePath,wrapperId')&&sha.test(pin.recordSha256)
   &&typeof pin.identifier==='string'&&typeof pin.publisherId==='string'
   &&Number.isSafeInteger(pin.ordinal)&&pin.ordinal>=1&&pin.ordinal<=4096
   &&typeof pin.edition==='string'&&/^PL [0-9]{1,3}-[0-9]{1,4}(?:not[0-9]{1,4})?$/.test(pin.edition)
   &&typeof pin.memberSha256==='string'&&sha.test(pin.memberSha256)
   &&id.test(pin.wrapperId)&&id.test(pin.noteId)
   &&Array.isArray(pin.tablePath)&&pin.tablePath.length===3
   &&Number.isSafeInteger(pin.tablePath[0])&&pin.tablePath[0]>=0&&pin.tablePath[0]<=64
   &&pin.tablePath[1]===0&&pin.tablePath[2]===0,'detached review identity');
 assert(keys(sourceContext,'edition,memberSha256')&&sourceContext.edition===pin.edition
  &&sourceContext.memberSha256===pin.memberSha256,'detached member or edition differs');
 assert.equal(digest(raw),pin.recordSha256,'source-owned table detached pin');
 assert.equal(textDecoder.decode(Buffer.from(raw)),raw,'source-owned table UTF-8');
 const r=JSON.parse(raw);
 assert.equal(JSON.stringify(r),raw,'noncanonical table record');
 assert(keys(r,'exactTableAstSha256,expected,identifier,lane,ordinal,publisherId,sourceRole,sourceTableInfosetSha256,tablePath')
  &&keys(r.lane,'directChildRoles,note,selectedChildOrdinal,wrapperAttrs,wrapperQName')
  &&keys(r.lane.wrapperAttrs,'id,type')&&r.lane.wrapperAttrs.type==='uscNote'
  &&Array.isArray(r.lane.note)&&r.lane.note.length===5
  &&keys(r.lane.note[1],'id,topic'),'closed publisher table record');
 assert.equal(r.ordinal,pin.ordinal,'source-owned table ordinal');
 assert.equal(r.identifier,pin.identifier,'source-owned table owner');
 assert.equal(r.publisherId,pin.publisherId,'source-owned table publisher ID');
 assert(id.test(r.publisherId)&&/^\/us\/usc\/t[0-9a-z]+\/s[0-9a-z-]+$/.test(r.identifier),'source-owned table identity');
 assert.deepEqual([r.sourceRole,r.lane.wrapperQName,r.lane.note[0],r.lane.note[1].topic],
  ['editorial_notes',N+'notes',N+'note','historicalAndRevision'],'publisher Notes ownership');
 // Prior infoset digest and expectation payload are escrow provenance only.
 // This projector checks syntax for the former; neither is a semantic oracle here.
 assert(typeof r.sourceTableInfosetSha256==='string'&&sha.test(r.sourceTableInfosetSha256),'malformed source infoset provenance');
 assert.deepEqual(r.tablePath,pin.tablePath,'publisher table slot differs');
 assert(r.lane.selectedChildOrdinal===pin.tablePath[1]
  &&Array.isArray(r.lane.directChildRoles)&&r.lane.directChildRoles.length>=1
  &&r.lane.directChildRoles.length<=16&&r.lane.directChildRoles.every(q=>q===N+'note')
  &&r.lane.wrapperAttrs.id===pin.wrapperId&&r.lane.note[1].id===pin.noteId
  &&new Set([r.publisherId,pin.wrapperId,pin.noteId]).size===3,'publisher Notes placement');
 assert(Array.isArray(r.lane.note[3])&&r.lane.note[3].length>=1&&r.lane.note[3].length<=16
  &&r.lane.note[3].slice(1).every(n=>Array.isArray(n)&&n[0]===N+'p'),
  'unreviewed selected Notes child roster');
 const tbl=r.lane.note[3][0];
 assert.equal(tbl[0],X+'table','publisher note-owned XHTML table');
 assert.equal(digest(JSON.stringify(tbl)),r.exactTableAstSha256,'table extent digest');
 const content=semanticContent(modelNode(tbl));
 return {tag:'section',attrs:{'data-editorial-lane':'notes','data-fixture-ordinal':String(r.ordinal)},children:[content]};
}
