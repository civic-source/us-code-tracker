import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { projectOrderedEditorialCodificationNotes } from '../../packages/transformer/src/candidate-typed-notes.js';
import { withOnePrivateStaticRoute } from './private-static-fixture-host.js';

const owner='id00000000-0000-0000-0000-000000000001';
const wrapper='id00000000-0000-0000-0000-000000000002';
const editorial='id00000000-0000-0000-0000-000000000003';
const codification='id00000000-0000-0000-0000-000000000004';
const identifier='/us/usc/t99/s1';
const xml=`<section id="${owner}" identifier="${identifier}"><notes id="${wrapper}" type="uscNote">
  <note id="${editorial}" topic="editorialNotes" style="-uslm-lc:I74" role="crossHeading"><heading class="centered"><b>Editorial notes</b></heading></note>
  <note id="${codification}" topic="codification" style="-uslm-lc:I76">
    <heading class="centered smallCaps">Codification</heading>
    <p class="indent0" style="-uslm-lc:I21">First <ref href="/us/act/2000-02-29/ch1/s2">Act A</ref>, <ref href="/us/stat/100/2">Stat A</ref>; <ref href="/us/act/2001-03-05/ch3/s4">Act B</ref>, <ref href="/us/stat/101/4">Stat B</ref>.</p>
    <p class="indent0" style="-uslm-lc:I21">Second <ref href="/us/act/2002-04-06/ch5/s6">Act C</ref>, <ref href="/us/stat/102/6">Stat C</ref>.</p>
    <p class="indent0" style="-uslm-lc:I21">See <ref href="/us/usc/t99/s7">section 7</ref> &amp; text.</p>
  </note>
</notes></section>`;
const t=(text:string)=>({kind:'text',text} as const);
const l=(locator:string,text:string)=>({kind:'locator',locator,text} as const);
const expected={
  wrapper,notes:[
    {id:editorial,topic:'editorialNotes',publisherRole:'crossHeading',heading:{level:3,text:'Editorial notes',strong:true},paragraphs:[]},
    {id:codification,topic:'codification',publisherRole:null,heading:{level:4,text:'Codification',strong:false},paragraphs:[
      [t('First '),l('/us/act/2000-02-29/ch1/s2','Act A'),t(', '),l('/us/stat/100/2','Stat A'),t('; '),
        l('/us/act/2001-03-05/ch3/s4','Act B'),t(', '),l('/us/stat/101/4','Stat B'),t('.')],
      [t('Second '),l('/us/act/2002-04-06/ch5/s6','Act C'),t(', '),l('/us/stat/102/6','Stat C'),t('.')],
      [t('See '),l('/us/usc/t99/s7','section 7'),t(' & text.')],
    ]},
  ],
};
const proof={owner,identifier,wrapper,editorial,codification,
  projectionSha256:createHash('sha256').update(JSON.stringify(expected)).digest('hex')};
// Resolve the parser via its existing workspace owner, not a node_modules path.
const {XMLParser}=createRequire(new URL('../../packages/transformer/package.json',import.meta.url))('fast-xml-parser');
const parser=new XMLParser({ignoreAttributes:false,preserveOrder:true,parseTagValue:false,trimValues:false});
const project=(input:string)=>projectOrderedEditorialCodificationNotes(parser.parse(input)[0],proof);
const route='fixture/ordered-codification/';

it('projects source-shaped ordered Codification Notes and renders inert literal runs via ContentNodes',()=>{
  const model=project(xml);
  expect(model).toEqual(expected);
  type Content={text:string}|{tag:string;attrs:Record<string,string>;children:Content[]};
  const node=(tag:string,attrs:Record<string,string>,children:Content[]):Content=>({tag,attrs,children});
  const render=[node('section',{'aria-label':'Editorial Notes'},model.notes.map(note=>
    node('div',{'data-note-role':note.topic},[
      node('h'+note.heading.level,{},note.heading.strong?[node('b',{},[{text:note.heading.text}])]:[{text:note.heading.text}]),
      ...note.paragraphs.map(runs=>node('p',{},runs.map(run=>{
        if(run.kind==='text')return {text:run.text};
        if(run.kind!=='locator')throw Error('unreviewed synthetic ContentNodes run');
        return node('span',{'data-source-locator':run.locator},[{text:run.text}]);
      }))),
    ])))];
  withOnePrivateStaticRoute(route,(_dir,put)=>{
    put('src/inputs/ordered-codification.json',JSON.stringify(render));
    put(`src/pages/${route}index.astro`,[
      '---',
      "import ContentNodes from '../../../components/candidate/ContentNodes.astro';",
      "import content from '../../../inputs/ordered-codification.json';",
      '---',
      '<!doctype html><html><head><meta name="robots" content="noindex,nofollow"></head>',
      '<body><main><ContentNodes {content}/></main></body></html>',
    ].join('\n'));
  },raw=>{
    const html=new TextDecoder('utf-8',{fatal:true}).decode(raw).trim().replace(/<\/head>\s+<body>/,'</head><body>');
    expect(html).toBe('<!DOCTYPE html><html><head><meta name="robots" content="noindex,nofollow"></head><body><main>'
      +'<section aria-label="Editorial Notes"><div data-note-role="editorialNotes"><h3><b>Editorial notes</b></h3></div>'
      +'<div data-note-role="codification"><h4>Codification</h4>'
      +'<p>First <span data-source-locator="/us/act/2000-02-29/ch1/s2">Act A</span>, <span data-source-locator="/us/stat/100/2">Stat A</span>; '
      +'<span data-source-locator="/us/act/2001-03-05/ch3/s4">Act B</span>, <span data-source-locator="/us/stat/101/4">Stat B</span>.</p>'
      +'<p>Second <span data-source-locator="/us/act/2002-04-06/ch5/s6">Act C</span>, <span data-source-locator="/us/stat/102/6">Stat C</span>.</p>'
      +'<p>See <span data-source-locator="/us/usc/t99/s7">section 7</span> &amp; text.</p></div></section></main></body></html>');
  });
},16_000);

it('refuses same-visible locator drift, invalid dates/order and an unbound owner',()=>{
  expect(()=>project(xml.replace('/ch1/s2','/ch1/s3'))).toThrow('independent editorial Codification Notes projection differs');
  expect(()=>project(xml.replace('2000-02-29','2001-02-29'))).toThrow('unreviewed Codification Act locator');
  expect(()=>project(xml.replace('/us/act/2000-02-29/ch1/s2','/us/stat/100/2'))).toThrow('unreviewed Codification Act locator');
  expect(()=>project(xml.replace(identifier,'/us/usc/t99/s2'))).toThrow('independent editorial Codification owner differs');
  expect(()=>project(xml.replace('/us/usc/t99/s7','/us/usc/t99/s7\n'))).toThrow('unreviewed Codification USC locator');
  expect(()=>project(xml.replace('/us/usc/t99/s7','/us/usc/t99/s123456789'))).toThrow('unreviewed Codification USC locator');
  expect(()=>project(xml.replace('First ','x'.repeat(8193)))).toThrow('bounded Codification source text');
  expect(()=>project(xml.replace('First ','\ud800'))).toThrow('bounded Codification source text');
  const parsed=parser.parse(xml)[0];
  const missing={...proof,projectionSha256:undefined} as unknown as typeof proof;
  expect(()=>projectOrderedEditorialCodificationNotes(parsed,missing)).toThrow('invalid independent editorial Codification Notes scope');
  expect(()=>projectOrderedEditorialCodificationNotes(parsed,{...proof,projectionSha256:'0'.repeat(64)}))
    .toThrow('independent editorial Codification Notes projection differs');
  expect(()=>project(xml.replace(`id="${codification}"`,`id="${editorial}"`))).toThrow('independent editorial Codification note identities differ');
  expect(()=>projectOrderedEditorialCodificationNotes(parsed,{...proof,editorial:codification,codification:editorial}))
    .toThrow('independent editorial Codification note identities differ');
  const shadow=xml.replace('</section>',`<content id="${editorial}">Duplicate</content></section>`);
  expect(()=>project(shadow)).toThrow('duplicate projected publisher ID');

  const oversizedAggregate=xml.replace('</section>',`<content>${('<p>'+'x'.repeat(8192)+'</p>').repeat(9)}</content></section>`);
  expect(()=>project(oversizedAggregate)).toThrow('bounded Codification source text');
  const broad=xml.replace('</section>',`${'<content/>'.repeat(65)}</section>`);
  expect(()=>project(broad)).toThrow('bounded Codification source child roster');
});
