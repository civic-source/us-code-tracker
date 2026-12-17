import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { traceOwnedTitleAdmission } from '../owned-title.js';

const sha = (value: string): string => createHash('sha256').update(value).digest('hex');
const id = (n: number): string => 'id00000000-0000-0000-0000-' + String(n).padStart(12, '0');
const heading = '<heading class="centered smallCaps">Derivation</heading>';
const wrapper = `<notes type="uscNote" id="${id(4)}"><note id="${id(5)}" topic="derivation" style="-uslm-lc:I74">${heading}<p class="indent0" style="-uslm-lc:I21">From <ref href="/us/act/1947-07-30/ch392/s1">Act</ref>, <ref href="/us/stat/61/669">61 Stat. 669</ref>.</p></note></notes>`;
const xml = (notes = wrapper): string => `<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0" identifier="/us/usc/t9"><meta><docPublicationName>Online@119-154</docPublicationName></meta><main><title id="${id(1)}" identifier="/us/usc/t9"><num value="9">9</num><chapter id="${id(2)}" identifier="/us/usc/t9/ch1"><num value="1">1</num><section id="${id(3)}" identifier="/us/usc/t9/s1"><num value="1">1</num><heading>Title</heading><content>Operative body.</content>${notes}</section></chapter></title></main></uscDoc>`;

function trace(document: string, mode: 'complete' | 'default' | 'wrong' | 'mixed' | 'extra' = 'complete') {
  const sourceSha256 = sha(document);
  const options = { title: '9', release: 'PL 119-154', generatedAt: '2026-12-17T00:00:00.000Z', sourceSha256 };
  const inventory = JSON.stringify({ schema: 'usct.publisher-owner-inventory/v1', title: '9',
    release: options.release, sourceSha256, records: [{publisherId:id(3), identifier:'/us/usc/t9/s1',
      chapterIdentifier:'/us/usc/t9/ch1',label:'1',sourceStatus:null,disposition:'chapter',members:null,
      path:'statutes/title-9/chapter-1/section-1.md'}] });
  const model = { owner:id(3), identifier:'/us/usc/t9/s1', edition:options.release, memberSha256:sourceSha256,
    chapterIdentifier:'/us/usc/t9/ch1', chapterId:id(2), wrapper:id(4), notes:[{
      id:id(5),topic:'derivation',publisherRole:null,heading:{level:3,text:'Derivation',strong:false},paragraph:[
        {kind:'text',text:'From '},{kind:'locator',locator:'/us/act/1947-07-30/ch392/s1',text:'Act'},
        {kind:'text',text:', '},{kind:'locator',locator:'/us/stat/61/669',text:'61 Stat. 669'},{kind:'text',text:'.'},
      ],
    }],titleId:id(1),wrapperSlot:3 };
  const json = JSON.stringify({schema:'usct.owned-complete-ordered-notes/v1',memberSha256:sourceSha256,
    inventorySha256:sha(inventory),title:'9',edition:options.release,
    owners:[{owner:id(3),projectionSha256:sha(JSON.stringify(model))}]});
  const receipt = { json, sha256: sha(json) };
  const editorial = { profile: 'complete-ordered-notes' as const, receipt };
  const result = mode === 'wrong'
    ? traceOwnedTitleAdmission(document, options, inventory, sha(inventory), undefined, undefined,
      { ...editorial, profile: 'partial-editorial-quotes' })
    : mode === 'extra'
      ? Reflect.apply(traceOwnedTitleAdmission, undefined, [document, options, inventory, sha(inventory),
        undefined, undefined, editorial, receipt]) as ReturnType<typeof traceOwnedTitleAdmission>
      : traceOwnedTitleAdmission(document, options, inventory, sha(inventory), mode === 'mixed' ? receipt : undefined,
        undefined, mode === 'default' ? undefined : editorial);
  return { model, result };
}

describe('ordered complete Notes in the actual title admission entry', () => {
  it('emits the independently pinned whole ordered wrapper only in the new mode', () => {
    const { result, model } = trace(xml());
    expect(result).toMatchObject({ok:true,value:{releaseEligible:false,orderedNotes:[
      {publisherId:id(3),status:'complete',document:model},
    ]}});
    const old = trace(xml(), 'default').result;
    expect(old).toMatchObject({ok:true});
    if (old.ok) expect(old.value).not.toHaveProperty('orderedNotes');
  });

  it.each(['wrong', 'mixed', 'extra'] as const)('rejects the %s profile combination', (mode) => {
    expect(trace(xml(), mode).result).toMatchObject({ok:false});
  });

  it.each([
    ['authored interstitial text', wrapper.replace(heading, heading+'New author-owned words')],
    ['authored NBSP interstitial text', wrapper.replace(heading, heading+'\u00a0')],
    ['authored NBSP CDATA', wrapper.replace(heading, heading+'<![CDATA[\u00a0]]>')],
    ['authored interstitial CDATA', wrapper.replace(heading, heading+'<![CDATA[New author-owned words]]>')],
    ['foreign wrapper', wrapper.replace('<notes ', '<notes xmlns="urn:foreign" ')],
    ['moved direct wrapper slot', '<heading>Extra heading</heading>'+wrapper],
    ['unmodeled heading date', wrapper.replace('>Derivation</heading>', '><date date="1947-07-30">Derivation</date></heading>')],
    ['duplicate publisher ID', wrapper.replace(id(5),id(4))],
  ])('refuses %s even after title and inventory pins are refreshed', (_name, edited) => {
    expect(trace(xml(edited)).result).toMatchObject({ok:false});
  });
});
