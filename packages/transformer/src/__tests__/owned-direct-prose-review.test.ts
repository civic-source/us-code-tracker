import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { generateOwnedSectionBody } from '../review-direct-prose-adapter.js';
import { compileOwnedTitle } from '../owned-title.js';
import { renderDirectProseOwnerForReview } from '../owned-direct-prose-review.js';
const hash=(value: string)=>createHash('sha256').update(value).digest('hex');
const source=(run: string)=>'<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"><meta><docPublicationName>Online@119-154</docPublicationName></meta>'+
  '<main><title identifier="/us/usc/t77"><num value="77">77</num><chapter identifier="/us/usc/t77/ch1"><num value="1">1</num>'+
  '<section identifier="/us/usc/t77/s1" id="owner"><num value="1">1</num><heading>Heading</heading>'+
  '<subsection id="run" identifier="/us/usc/t77/s1/a"><num>(a)</num>'+run+'</subsection></section></chapter></title></main></uscDoc>';
const qualified='<chapeau>First paragraph.</chapeau><chapeau>Second paragraph.</chapeau>';
const prepare=(s: string)=>({
  options:{title:'77',release:'PL 119-154',generatedAt:'2026-12-15T00:00:00.000Z',sourceSha256:hash(s)},
  section:{identifier:'/us/usc/t77/s1',id:'owner',locator:'/*/*[2]/*[1]/*[2]/*[2]'},
  run:{identifier:'/us/usc/t77/s1/a',id:'run',locator:'/*/*[2]/*[1]/*[2]/*[2]/*[3]',paragraphCount:2},
});
const render=(s:string,e=prepare(s),sha=hash(JSON.stringify(e)))=>
  renderDirectProseOwnerForReview(new TextEncoder().encode(s),e,sha);
describe('private gated direct prose renderer',()=>{
  it('leaves canonical default bytes legacy and emits a separate review result',()=>{
    const xml=source(qualified);
    const base=compileOwnedTitle(xml,prepare(xml).options);
    const review=render(xml);
    if(!base.ok) throw base.error;
    if(!review.ok) throw review.error;
    expect(base.value.sections[0]!.bodyMarkdown).not.toContain('Second paragraph.');
    expect(review.value.baselineBodySha256).toBe(hash(base.value.sections[0]!.bodyMarkdown));
    expect(review.value.bodyMarkdown).toMatch(/First paragraph\.\n{2,3} {2}Second paragraph\./);
    expect(review.value.status).toBe('rendered-for-independent-review');
  });
  it('preserves one proof link and exactly one separated authored definition',()=>{
    const footnote=' <ref class="footnoteRef" idref="noteA">1</ref>' +
      '<note type="footnote" id="noteA"><num>1</num> See source note.</note>';
    const xml=source(qualified.replace('First paragraph.','First paragraph.'+footnote));
    const r=render(xml);
    if(!r.ok) throw r.error;
    expect(r.value.projectedNoteIds).toEqual(['noteA']);
    expect(r.value.bodyMarkdown).toContain('First paragraph. [1](#civic-fn-noteA)');
    expect(r.value.bodyMarkdown).toMatch(/## Notes\n+\[1\]\(#civic-fnref-noteA\) See source note\./);
    expect(r.value.bodyMarkdown.split('See source note.')).toHaveLength(2);
    expect(r.value.bodyMarkdown).not.toContain('CIVICREVIEWNOTE');
  });

  it('holds sentinel collisions and duplicated or unavailable source definitions',()=>{
    const footnote=' <ref class="footnoteRef" idref="noteA">1</ref>' +
      '<note type="footnote" id="noteA"><num>1</num> See source note.</note>';
    const xml=source(qualified.replace('First paragraph.','First paragraph.'+footnote));
    const collision=render(xml.replace('>Heading<','>CIVICREVIEWNOTE-noteA-TOKEN<'));
    expect(collision.ok ? '' : collision.error.message).toMatch(/sentinel collides/);
    const duplicate = render(xml.replace('</section>', '<notes><note type="footnote" id="noteA"><num>1</num>Duplicate.</note></notes></section>'));
    expect(duplicate.ok ? '' : duplicate.error.message).toMatch(/definition is missing, duplicated/);
    const n=(key:string,value:unknown,attributes:Record<string,string>={})=>({[key]:value,':@':attributes});
    const run=[n('num',[{'#text':'(a)'}]),n('chapeau',[{'#text':'First.'},
      n('ref',[{'#text':'1'}],{'@_class':'footnoteRef','@_idref':'noteA'}),
      n('note',[n('num',[{'#text':'1'}]),{'#text':' Note text.'}],{'@_type':'footnote','@_id':'noteA'})]),
      n('chapeau',[{'#text':'Second.'}])];
    let deep=[n('subsection',run)];
    for(let i=0;i<19;i++) deep=[n('paragraph',[n('num',[{'#text':'(1)'}]),...deep])];
    expect(()=>generateOwnedSectionBody(deep,new Set())).toThrow(/definition is missing/);
  });

  it('fails on an altered member even if the trusted evidence is unchanged',()=>{
    const xml=source(qualified);
    const r=render(xml.replace('Second','Other'),prepare(xml));
    expect(r.ok ? '' : r.error.message).toMatch(/member digest/);
  });
  it('fails unpinned, swapped-owner and equal-count shifted locators',()=>{
    const xml=source(qualified);
    const e=prepare(xml);
    for(const r of [render(xml,e,'a'.repeat(64)),render(xml,{...e,section:{...e.section,id:'other'}}),
     render(xml,{...e,run:{...e.run,locator:e.run.locator.replace(/3\]$/,'2]')}})]) expect(r.ok).toBe(false);
  });
  it('rejects missing identifiers on both witness and source even if all other coordinates match',()=>{
    const xml=source(qualified).replace(' identifier="/us/usc/t77/s1/a"','');
    const evidence=prepare(xml);
    Reflect.deleteProperty(evidence.run,'identifier');
    const r=render(xml,evidence);
    expect(r.ok ? '' : r.error.message).toMatch(/run identifier is missing or invalid/);
  });
  it('rejects blank, inherited-only, missing-source and mismatched run identifiers',()=>{
    const xml=source(qualified);
    const e=prepare(xml);
    const inherited=prepare(xml);
    Reflect.deleteProperty(inherited.run,'identifier');
    Object.setPrototypeOf(inherited.run,{identifier:e.run.identifier});
    const missingSource=xml.replace(' identifier="/us/usc/t77/s1/a"','');
    for(const r of [render(xml,{...e,run:{...e.run,identifier:' '}}),render(xml,inherited),
     render(missingSource),render(xml,{...e,run:{...e.run,identifier:'/us/usc/t77/s1/b'}})]) expect(r.ok).toBe(false);
  });
  it('holds unsupported headings with no legacy fallback output',()=>{
    const xml=source('<heading>Heading.</heading>'+qualified);
    const r=render(xml);
    expect(r.ok ? '' : r.error.message).toMatch(/numbered owner/);
  });
  it('holds namespace-substituted source and duplicate owner IDs',()=>{
    for(const run of [qualified.replace('<chapeau>Second','<chapeau xmlns="urn:other">Second'),
      qualified+'<continuation id="run">Later paragraph.</continuation>']) {
      expect(render(source(run)).ok).toBe(false);
    }
  });
});
