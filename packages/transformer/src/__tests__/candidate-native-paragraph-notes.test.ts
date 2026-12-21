import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { it } from 'vitest';
import { projectDetachedNativeDerivationNotes } from '../candidate-native-paragraph-notes.js';

const id=(n: number)=>'id00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const H=(s: string)=>createHash('sha256').update(s).digest('hex');
const wire=(value: unknown):string=>JSON.stringify(value, (_key, v: unknown)=>
  v && typeof v==='object' && !Array.isArray(v)?
    Object.fromEntries(Object.entries(v).sort(([a],[b])=>a<b?-1:a>b?1:0)):v);
const text=(s: string)=>({'#text':s});
const el=(name: string, attrs: Record<string,string>, ...children: unknown[])=>({[name]:children, ':@':attrs});
const act='/us/act/2000-02-29/ch1/s2';
const stat='/us/stat/1/1';
const scope={sourceReceiptSha256:H('invented separate source-custody receipt'),edition:'PL 119-162not155',
  memberSha256:H('invented title member'),inventorySha256:H('invented inventory'),
  titleId:id(1),chapterId:id(2),chapterIdentifier:'/us/usc/t99/ch1',
  owner:id(3),identifier:'/us/usc/t99/s1',sourceOrdinal:0,ownerPath:[1,2]};
// Independently specified literal projection, not the producer's result.
const expected={wrapper:id(5),notes:[{id:id(6),topic:'derivation',publisherRole:null,
  heading:{level:3,text:'Derivation',strong:false},paragraphs:[[
    {kind:'text',text:'Invented source: '},{kind:'locator',locator:act,text:'Act A'},
    {kind:'text',text:', '},{kind:'locator',locator:stat,text:'Stat B'},{kind:'text',text:'.'},
  ]]}]};
function frame() {
  const derivation=el('note',{'@_id':id(6),'@_topic':'derivation','@_style':'-uslm-lc:I74'},
    el('heading',{'@_class':'centered smallCaps'},text('Derivation')),
    el('p',{'@_class':'indent0','@_style':'-uslm-lc:I21'},text('Invented source: '),
      el('ref',{'@_href':act},text('Act A')),text(', '),el('ref',{'@_href':stat},text('Stat B')),text('.')));
  return {schema:'usct.private-detached-native-owner-frame/v1',...scope,
    element:{':@':{'@_id':scope.owner,'@_identifier':scope.identifier},section:[
      el('num',{'@_value':'1'},text('1')),el('heading',{},text('Invented')),
      el('content',{},el('p',{},text('Invented operative body'))),text('\n'),
      el('sourceCredit',{'@_id':id(4)},text('Invented Credit')),
      el('notes',{'@_id':id(5),'@_type':'uscNote'},derivation)]}};
}
function data(f=frame()) {
  const raw=wire(f);
  const proof={schema:'usct.private-detached-native-paragraph-proof/v1',profile:'act-stat-derivation-v1',
    ...scope,ownerFrameSha256:H(raw),wrapper:id(5),noteId:id(6),creditId:id(4),wrapperSlot:4,
    projectionSha256:H(JSON.stringify(expected)),directRoles:['num','heading','content','sourceCredit','notes']};
  return {raw,proof};
}
const run=(raw: string, proof: ReturnType<typeof data>['proof'])=>{
  const p=wire(proof);
  return projectDetachedNativeDerivationNotes(raw,p,H(p));
};
it('produces one privately bound document using the existing protected Derivation grammar',()=>{
  const {raw,proof}=data();
  const x=run(raw,proof);
  assert.equal(JSON.stringify({wrapper:x.document.wrapper,notes:x.document.notes}),JSON.stringify(expected));
  assert.equal(x.document.wrapperSlot,4);
  assert.equal(x.document.edition,'PL 119-162not155');
  assert.equal(x.originalSourceReverified,false);
  assert.equal(x.stageEligible||x.searchEligible||x.releaseEligible,false);
});
it('rejects wrong independent pins, source scope, roles, metadata and same-shape literal changes',()=>{
  const {raw,proof}=data();
  assert.throws(()=>projectDetachedNativeDerivationNotes(raw,wire(proof),'0'.repeat(64)),/proof differs/u);
  assert.throws(()=>run(raw+' ',proof),/frame bytes differ/u);
  assert.throws(()=>run(raw,{...proof,profile:'unknown'}),/scope differs/u);
  assert.throws(()=>run(raw,{...proof,wrapperSlot:3}),/scope differs/u);
  assert.throws(()=>run(raw,{...proof,creditId:scope.owner}),/scope differs/u);
  const scopeMismatch=data({...frame(),edition:'PL 119-162'});
  assert.throws(()=>run(scopeMismatch.raw,scopeMismatch.proof),/observed detached owner scope differs/u);
  const pathMismatch=data({...frame(),ownerPath:[1,3]});
  assert.throws(()=>run(pathMismatch.raw,pathMismatch.proof),/observed detached owner scope differs/u);
  for (const bad of [
    raw.replace('"content"','"subsection"'),
    raw.replace('"notes"','"foreign:notes"'),
  ]) assert.throws(()=>run(bad,{...proof,ownerFrameSha256:H(bad)}),/role geometry/u);
  const alias=raw.replace('"@_id":"'+id(4)+'"','"@_alias:id":"'+id(4)+'"');
  assert.throws(()=>run(alias,{...proof,ownerFrameSha256:H(alias)}),/Credit identity/u);
  const literal=raw.replace('Invented source: ','Invented source; ');
  assert.throws(()=>run(literal,{...proof,ownerFrameSha256:H(literal)}),/literal Derivation Notes projection/u);
  const altered=raw.replace('/ch1/s2','/ch1/s3');
  assert.throws(()=>run(altered,{...proof,ownerFrameSha256:H(altered)}),/literal Derivation Notes projection/u);
  const ambiguous='{"schema":"usct.private-detached-native-owner-frame/v1",'+raw.slice(1);
  assert.throws(()=>run(ambiguous,{...proof,ownerFrameSha256:H(ambiguous)}),/frame bytes differ/u);
});
