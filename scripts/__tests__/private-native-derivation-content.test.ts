import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import { withOnePrivateStaticRoute } from './private-static-fixture-host.js';
import { projectPrivateNativeDerivationContent } from '../../packages/transformer/src/private-native-derivation-content.js';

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

const project=(raw: string, proof: ReturnType<typeof data>['proof'])=>{
  const serialized=wire(proof);
  return projectPrivateNativeDerivationContent(raw,serialized,H(serialized));
};

test('detached Act/Stat Notes use the maintained private content renderer; citations are inert',()=>{
  const {raw,proof}=data();
  const content=project(raw,proof);
  withOnePrivateStaticRoute('private-derivation-test/',(_tmp,put)=>{
    put('src/inputs/notes.json',JSON.stringify(content));
    put('src/pages/private-derivation-test.astro',`---
import ContentNodes from '../components/candidate/ContentNodes.astro';
import content from '../inputs/notes.json';
---
<html lang="en"><head><title>Private Notes fixture</title><meta name="robots" content="noindex,nofollow" /></head><body><main><ContentNodes content={content} /></main></body></html>`);
  },raw=>{
    const html=raw.toString('utf8');
    expect(html).toContain('<meta name="robots" content="noindex,nofollow">');
    const main=html.match(/<main>([\s\S]*?)<\/main>/u)?.[1];
    expect(main?.replace(/<\/h3>\s*<p>/u,'</h3><p>')).toBe('<h3>Derivation</h3><p>Invented source: <span data-source-locator="/us/act/2000-02-29/ch1/s2">Act A</span>, <span data-source-locator="/us/stat/1/1">Stat B</span>.</p>');
    expect(html).not.toMatch(/href=|data-pagefind-|data-publisher-id=/u);
  });
},15_000);

test('cannot render equal-visible wrong locator, reversed citations, or missing Notes',()=>{
  const {raw,proof}=data();
  const changed=raw.replace('/ch1/s2','/ch1/s3');
  assert.throws(()=>project(changed,{...proof,ownerFrameSha256:H(changed)}),/literal Derivation Notes projection differs/u);
  const reversed=raw.replace(act,'temporary-locator').replace(stat,act).replace('temporary-locator',stat);
  assert.throws(()=>project(reversed,{...proof,ownerFrameSha256:H(reversed)}),/source note run order/u);
  const missing=frame();
  missing.element.section.pop();
  const absent=wire(missing);
  assert.throws(()=>project(absent,{...proof,ownerFrameSha256:H(absent)}),/role geometry/u);
});
