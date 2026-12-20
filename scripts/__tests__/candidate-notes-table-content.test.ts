import { expect, it } from 'vitest';
import { withOnePrivateStaticRoute } from './private-static-fixture-host.js';

import { createHash } from 'node:crypto';
import { projectReviewedEditorialTable } from './candidate-editorial-table.mjs';

const X = '{http://www.w3.org/1999/xhtml}', N = '{http://xml.house.gov/schemas/uslm/1.0}';
type Native = [string, Record<string, string>, string | null, Native[], string | null];
function node(name: string, children: Native[] = [], attrs = {}, lead: string | null = null, tail: string | null = null): Native {
  return [X + name, attrs, lead, children, tail];
}
const table = node('table', [
  node('colgroup', [node('col'), node('col'), node('col')]),
  node('thead', [
    node('tr', [node('th', [node('p', [], {}, 'Sample')], { colspan: '3', scope: 'colgroup' })]),
    node('tr', ['A','B','C'].map(label => node('th', [node('p', [], {}, label)]))),
  ]),
  node('tbody', [node('tr', [
    node('td', [node('p', [], {}, 'Row')]),
    node('td', [node('p', [
      node('i', [], {}, 'italic', ' tail '),
      node('a', [], { href: '/us/act/1900-01-01/ch1' }, 'Citation', ' after.'),
    ], {}, 'Before < & ')]),
    node('td', [node('p', [], {}, 'End')]),
  ])]),
], {style:'border-collapse:collapse;'});
const digest = (s:string) => createHash('sha256').update(s).digest('hex');
const id = 'id00000000-0000-0000-0000-000000000001';
const wrapperId='id00000000-0000-0000-0000-000000000002';
const noteId='id00000000-0000-0000-0000-000000000003';
const source = {
  ordinal:1, identifier:'/us/usc/t99/s1', publisherId:id, sourceRole:'editorial_notes',
  sourceTableInfosetSha256:'0'.repeat(64), expected:null, tablePath:[4,0,0],
  exactTableAstSha256:digest(JSON.stringify(table)),
  lane:{wrapperQName:N+'notes',wrapperAttrs:{id:wrapperId,type:'uscNote'},selectedChildOrdinal:0,directChildRoles:[N+'note'],
    note:[N+'note',{id:noteId,topic:'historicalAndRevision'},null,[table],null] as [string,object,null,Native[],null]},
};
// Synthetic pins intentionally recomputed when testing grammar rejection only.
const context={edition:'PL 119-162not155',memberSha256:'2'.repeat(64)};
function project(record:typeof source, actualContext=context) {
  const raw=JSON.stringify(record);
  return projectReviewedEditorialTable(raw,{...context,identifier:source.identifier,publisherId:source.publisherId,
    ordinal:1,wrapperId,noteId,tablePath:[4,0,0],recordSha256:digest(raw)},actualContext);
}

// Independent authored serialization, not generated from the model or the
// successful render. Match the full artifact so extra attributes/routes fail.
const expected = '<!DOCTYPE html><html><head><meta name="robots" content="noindex,nofollow"></head>'
  + '<body><main><section data-editorial-lane="notes" data-fixture-ordinal="1"><table><colgroup><col><col><col></colgroup>'
  + '<thead><tr><th colspan="3" scope="colgroup"><p>Sample</p></th></tr><tr><th><p>A</p></th><th><p>B</p></th><th><p>C</p></th></tr></thead>'
  + '<tbody><tr><td><p>Row</p></td><td><p>Before &lt; &amp; <i>italic</i> tail '
  + '<span data-source-role="inert-citation" data-source-locator-sha256="b7911458451822fadfb253373eb02bb1b5def9aa24133e1de6aa0ff09b161122">Citation</span> after.</p></td><td><p>End</p></td></tr></tbody>'
  + '</table></section></main></body></html>';

it('keeps synthetic editorial table structure and inert content in private Astro HTML', () => {
  const content = [project(source)];
  const route = 'fixture/notes-table-content/';
  withOnePrivateStaticRoute(route, (_root, put) => {
    put('src/inputs/notes-table-content.json', JSON.stringify(content));
    put(`src/pages/${route}index.astro`, [
      '---',
      "import ContentNodes from '../../../components/candidate/ContentNodes.astro';",
      "import content from '../../../inputs/notes-table-content.json';",
      '---',
      '<!doctype html><html><head><meta name="robots" content="noindex,nofollow"></head>',
      '<body><main><ContentNodes {content}/></main></body></html>',
    ].join('\n'));
  }, raw => {
    const html = new TextDecoder('utf-8', { fatal: true }).decode(raw).trim();
    const verify = (actual: string) => {
      expect(actual.replace(/<col\/>/g, '<col>').replace(/<\/head>\s+<body>/, '</head><body>')).toBe(expected);
    };
    verify(html);

    // Same-visible corruptions do not pass. None become an Astro input.
    for (const [from, to] of [
      ['colspan="3"', 'colspan="2"'],
      ['<th><p>A</p></th>', '<td><p>A</p></td>'],
      ['data-editorial-lane="notes"', 'data-editorial-lane="operative"'],
      ['<span data-source-role="inert-citation" data-source-locator-sha256="b7911458451822fadfb253373eb02bb1b5def9aa24133e1de6aa0ff09b161122">Citation</span>', '<a href="https://example.invalid/">Citation</a>'],
      ['<table>', '<table style="color:red">'],
      [' tail ', ' '],
    ] as const) {
      expect(html).toContain(from);
      expect(() => verify(html.replace(from, to))).toThrow();
    }
  });
}, 16_000);

it('holds incompatible source grammar and authority before rendering (synthetic only)', () => {
  for (const kind of ['style','element','href','span','lane','authority','owner','structural-tail','reversed-head','unexpected-note-role','wrapper-alias','infoset','wrong-slot','lone-surrogate','xml-nul'] as const) {
    const r=structuredClone(source);
    const t=r.lane.note[3][0]!;
    const row=t[3][2]![3][0]!;
    if(kind==='style')t[1].style='display:none';
    if(kind==='element')row[3][0]![3][0]![0]=X+'script';
    if(kind==='href')row[3][1]![3][0]![3][1]![1].href='https://example.invalid/';
    if(kind==='span')t[3][1]![3][0]![3][0]![1].colspan='9999';
    if(kind==='lane')r.sourceRole='operative';
    if(kind==='authority')Object.assign(r,{routeAuthority:true});
    if(kind==='owner')r.identifier='/us/usc/t99/s2';
    if(kind==='structural-tail')t[3][0]![5]='visible';
    if(kind==='reversed-head')t[3][1]![3].reverse();
    if(kind==='unexpected-note-role')r.lane.directChildRoles.push(X+'table');
    if(kind==='wrapper-alias')r.lane.wrapperAttrs.id=r.publisherId;
    if(kind==='lone-surrogate')row[3][0]![3][0]![2]='\ud800';
    if(kind==='xml-nul')row[3][0]![3][0]![2]='\u0000';
    if(kind==='wrong-slot')r.tablePath=[5,0,0];
    if(kind==='infoset')r.sourceTableInfosetSha256='not-a-sha';
    r.exactTableAstSha256=digest(JSON.stringify(t));
    expect(() => project(r),kind).toThrow();
  }
  expect(() => project(source,{...context,edition:'PL 119-162'})).toThrow('detached member or edition differs');
  expect(() => project(source,{...context,memberSha256:'3'.repeat(64)})).toThrow('detached member or edition differs');
});
