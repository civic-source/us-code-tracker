import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import { checkEditorialQuoteAuthority, projectEditorialQuoteOwner } from '../owned-editorial-quotes.js';

const id = (n: number) => 'id' + n.toString(16).padStart(8, '0') + '-0000-0000-0000-000000000000';
const text = (value: string) => ({ '#text': value });
const el = (tag: string, children: unknown[], attrs: Record<string, string> = {}) => ({
  [tag]: children, ':@': Object.fromEntries(Object.entries(attrs).map(([k, v]) => ['@_' + k, v])),
});
const ref = (href: string, label: string) => el('ref', [text(label)], { href });
const hash = (j: string) => createHash('sha256').update(j).digest('hex');

test('partial source Notes preserves multiple literal inert refs and tails; no block admission', () => {
  const scope = { owner: id(1), identifier: '/us/usc/t3/s2', chapter: '1' };
  const origin = '/us/pl/120/2/s1';
  const a = '/us/usc/t4/s10C', b = '/us/usc/t3/s8';
  const make = (href = a, label = 'the first reference', block = false, swapped = false, tail = ' before ') => ({
    attrs: { '@_id': scope.owner },
    children: [el('notes', [el('note', [
      el('heading', [text('Publisher heading')], {class:'centered smallCaps'}),
      el('p', [ref(origin, 'Pub. L.'), text(', '), el('date',[text('Jan. 1, 2026')], {date:'2026-01-01'}),
        text(', '), ref('/us/stat/140/2', '140 Stat. 2'), text(', provided that: '),
        el('quotedContent', [text('“See '), ref(swapped ? b : href, label), text(tail),
          ref(swapped ? href : b,'the second reference'), text(' and '), ref(a, 'the first reference'), text('.”'),
          ...(block ? [el('paragraph',[text('extra block')])] : [])], {origin}), text('\n')]),
    ], {id:id(3), topic:'shortTitleOfAmendment', style:'-uslm-lc:I74'})], {id:id(2),type:'uscNote'})],
  });
  const project = (href?: string,label?: string,block?: boolean) =>
    projectEditorialQuoteOwner(make(href,label,block),scope,true);
  expect(projectEditorialQuoteOwner(make(),scope).occurrences).toEqual([]);
  const good=project();
  expect(good.occurrences[0]?.role).toBe('inline-editorial-reference-quote');
  expect(good.occurrences[0]?.model?.quote).toEqual({origin,after:'\n',runs:[
    {kind:'text',text:'“See '},{kind:'locator',locator:a,text:'the first reference'},
    {kind:'text',text:' before '},{kind:'locator',locator:b,text:'the second reference'},
    {kind:'text',text:' and '},{kind:'locator',locator:a,text:'the first reference'},
    {kind:'text',text:'.”'},
  ]});
  const json=JSON.stringify({schema:'usct.private-title-inline-editorial-reference-quotes/v1',
    source:'source',inventory:'inventory',edition:'edition',owners:[{...good,
      occurrences:good.occurrences.map(({wrapper,note,position,role,reason,modelSha256})=>({
        wrapper,note,position,role,reason,modelSha256}))}]});
  const receipt={json,sha256:hash(json)};
  const verify=(value:typeof good)=>checkEditorialQuoteAuthority(receipt,'source','inventory','edition',[value],true);
  expect(()=>verify(good)).not.toThrow();
  expect(()=>verify(project('/us/usc/t4/s10c'))).toThrow(/owner\/role mismatch/);
  expect(()=>verify(project(a,'false label'))).toThrow(/owner\/role mismatch/);
  const mismatch = () => checkEditorialQuoteAuthority(receipt,'source','inventory','edition',[good]);
  expect(mismatch).toThrow(/owner\/role mismatch/);
  const legacyJson = JSON.stringify({schema:'usct.private-title-editorial-quotes/v1',
    source:'source',inventory:'inventory',edition:'edition',owners:[]});
  expect(() => checkEditorialQuoteAuthority({json:legacyJson,sha256:hash(legacyJson)},
    'source','inventory','edition',[],true)).toThrow(/owner\/role mismatch/);
  const swapped = projectEditorialQuoteOwner(make(a,undefined,false,true),scope,true);
  expect(swapped.occurrences[0]?.role).toBe('inline-editorial-reference-quote');
  expect(()=>verify(swapped)).toThrow(/owner\/role mismatch/);
  const changedTail = projectEditorialQuoteOwner(make(a,undefined,false,false,' after '),scope,true);
  expect(changedTail.occurrences[0]?.role).toBe('inline-editorial-reference-quote');
  expect(()=>verify(changedTail)).toThrow(/owner\/role mismatch/);
  expect(project(a,undefined,true).occurrences[0]?.role).toBe('held');
});
