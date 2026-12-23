import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { diagnoseExactOlrcListing, selectExactOlrcListing } from '../exact-listing.js';

const edition = '120-42not40';
const sourceUrl = 'https://uscode.house.gov/download.html';
const release = 'download/releasepoints/us/pl/120/42not40/';
const url = (name: string) => release + name + '@' + edition + '.zip';
const a = (href: string, label: string) => '<a href="'+href+'">'+label+'</a>';
const label = (stem: string) => stem === 'All'
  ? '<div class="usctitle" id="alltitles">All titles in the format selected compressed into a zip archive.</div>'
  : /a$/i.test(stem) ? '<div class="usctitleappendix">Appendix</div>'
    : '<div class="usctitle">'+Number(stem)+' - Invented title</div>';
const row = (stem: string, extra = '', options: {xmlLabel?: string; first?: boolean} = {}) => {
  const xml = a(url('xml_usc'+stem),options.xmlLabel ?? '[XML]');
  return '<div class="uscitem">'+label(stem)+'<div class="itemcurrency">'+
    (stem==='All'?'&nbsp;':'120-42, except 120-40')+'</div><div class="itemdownloadlinks">'+
    (options.first?extra+xml:xml+extra)+'</div></div>';
};
const fixture = (links: string) => new TextEncoder().encode(
  '<!DOCTYPE html><main><h2>Current Release Point</h2>'+
  '<h3 class="releasepointinformation">Public Law 120-42, except for Public Law 120-40</h3>'+
  '<p class="releasepointdescription">All files are current through Public Law 120-42 (January 19, 2027), except for Public Law 120-40.</p>'+
  '<div class="uscitemlist">'+links+'</div></main>');
const select = (links: string) => selectExactOlrcListing(fixture(links),sourceUrl,edition);
const companion = (format: string, title: string, label: string) => a(url(format+'_usc'+title),label);
const siblings = (stem: string) => companion('htm',stem,'[XHTML]')+
  companion('pcc',stem,'[PCC]')+companion('pdf',stem,'[PDF]');

describe('exact listing: recognized co-advertised non-XML formats', () => {
  it('keeps only XML links when native rows also advertise XHTML, PCC and PDF', () => {
    const xmlOnly = select(row('All')+row('01'));
    expect(xmlOnly).toMatchObject({
      corpusAuthority:false, edition, aggregateUrl:'https://uscode.house.gov/'+url('xml_uscAll'),
      titleLinks:[{title:'1',url:'https://uscode.house.gov/'+url('xml_usc01')}],
    });
    const multi = select(row('All',siblings('All'))+row('01',siblings('01')));
    expect(multi).toMatchObject({
      corpusAuthority:false, edition, aggregateUrl:xmlOnly?.aggregateUrl, titleLinks:xmlOnly?.titleLinks,
    });
    expect(multi?.listingSha256).not.toBe(xmlOnly?.listingSha256);
  });
  it.each([
    ['unknown format',companion('other','01','[OTHER]')],
    ['misleading XML label',companion('htm','01','[XML]')],
    ['unexpected XML sibling',companion('xml','01','[XHTML]')],
    ['mismatched row identity',companion('htm','02','[XHTML]')],
    ['mismatched filename padding',companion('htm','1','[XHTML]')],
    ['duplicate native format',companion('htm','01','[XHTML]')+companion('htm','01','[XHTML]')],
    ['wrong origin',a('https://example.invalid/'+url('htm_usc01'),'[XHTML]')],
    ['wrong edition',a(url('htm_usc01').replace('@'+edition,'@120-42'),'[XHTML]')],
    ['wrong browser resolution',a(url('htm_usc01').replace('download/',''),'[XHTML]')],
    ['query suffix',a(url('htm_usc01')+'?redirect=1','[XHTML]')],
  ])('still holds %s',(_why,sibling) => {
    expect(select(row('All')+row('01',sibling))).toBeUndefined();
  });
  it('reads companion-before-XML and binds the distinct appendix row to its preceding title', () => {
    const good = select(row('All',siblings('All'),{first:true})+row('01')+row('01a',siblings('01a'),{first:true}));
    expect(good?.titleLinks.map(x => x.title)).toEqual(['1','1a']);
    expect(select(row('All')+row('02')+row('01a',siblings('01a')))).toBeUndefined();
  });
  it('requires the XML label and native row only when companions are present', () => {
    expect(select(row('All')+row('01','',{xmlLabel:'download'}))?.titleLinks).toHaveLength(1);
    expect(select(row('All')+row('01',siblings('01'),{xmlLabel:'download'}))).toBeUndefined();
    expect(select(row('All')+row('01',siblings('01')).replace('class="uscitem"','class="forged"'))).toBeUndefined();
    expect(select(row('All',siblings('All')).replace('id="alltitles"','id="forged"')+row('01'))).toBeUndefined();
    expect(select(row('All')+row('01',siblings('01')).replace('1 - Invented title','2 - Invented title'))).toBeUndefined();
    expect(select(row('All')+'<section>'+row('01',siblings('01'))+'</section>')).toBeUndefined();
  });
  it('holds same-count replacement of XML with a known companion', () => {
    const good = row('All')+row('01',siblings('01'))+row('02');
    const bad = row('All')+row('01',siblings('01'))+
      '<div class="uscitem"><div class="itemdownloadlinks">'+companion('htm','02','[XHTML]')+'</div></div>';
    expect(select(good)?.titleLinks).toHaveLength(2);
    expect(select(bad)).toBeUndefined();
  });
  it('holds an orphan known-format link outside the native XML row', () => {
    expect(select(row('All')+row('01')+
      '<div class="itemdownloadlinks">'+companion('htm','01','[XHTML]')+'</div>')).toBeUndefined();
  });
});

describe('exact listing diagnostics keep selection behavior and hold details bounded', () => {
  const valid = row('All',siblings('All'))+row('01',siblings('01'));
  const diagnostic = (links: string) => diagnoseExactOlrcListing(fixture(links),sourceUrl,edition);
  const sameHold = (raw: Uint8Array, reason: string, source = sourceUrl, requested = edition) => {
    expect(diagnoseExactOlrcListing(raw,source,requested)).toEqual({phase:'held',reason});
    expect(selectExactOlrcListing(raw,source,requested)).toBeUndefined();
  };

  it('returns precisely the old selection payload, with no diagnostic fields added', () => {
    const raw = fixture(valid);
    const expected = {
      schema:'usct.olrc-exact-listing-selection/v1',edition,sourceUrl,
      listingSha256:createHash('sha256').update(raw).digest('hex'),
      dateET:'2027-01-19T00:00:00.000Z',
      aggregateUrl:'https://uscode.house.gov/'+url('xml_uscAll'),
      titleLinks:[{title:'1',url:'https://uscode.house.gov/'+url('xml_usc01')}],
      corpusAuthority:false,
    };
    const actual = diagnoseExactOlrcListing(raw,sourceUrl,edition);
    expect(actual).toEqual({phase:'selected',selection:expected});
    expect(JSON.stringify(selectExactOlrcListing(raw,sourceUrl,edition))).toBe(JSON.stringify(expected));
  });
  it('reports bounded request and parser classes, not paths, text, or raw parser values', () => {
    sameHold(fixture(valid),'request-edition',sourceUrl,'120-42not42');
    sameHold(fixture(valid),'request-source','https://example.invalid/invented-private');
    sameHold(new Uint8Array(),'input-size');
    sameHold(new Uint8Array([0xc0,0x80]),'input-encoding');
    sameHold(fixture(valid+'<p class="secret" class="dup">x</p>'),'html-duplicate-attribute');
    sameHold(fixture(valid+'<p k=>x</p>'),'html-token-syntax');
    sameHold(fixture(valid+'<p>&#65 test</p>'),'html-other');
  });
  it('separates native heading scope, edition, and archive validity without widening', () => {
    sameHold(fixture(valid+'<div><h2>Unrelated nested section</h2></div>'),'section-geometry');
    sameHold(fixture(valid+'<h2>Current Release Point</h2>'),'section-heading');
    sameHold(fixture(valid),'edition-disagreement',sourceUrl,'120-42not39');
    sameHold(fixture(row('All')+row('01',companion('other','01','[OTHER]'))),'archive-format');
    sameHold(fixture(row('All')+row('01',a(url('htm_usc01').replace('@'+edition,'@120-42'),'[XHTML]'))),'archive-url');
    sameHold(fixture(row('All')+row('01',companion('htm','1','[XHTML]'))),'companion-row');
    sameHold(fixture(row('All')+row('01',companion('htm','01','[XML]'))),'companion-label');
    sameHold(fixture(row('All')+row('01',companion('htm','01','[XHTML]').repeat(2))),'companion-duplicate');
    sameHold(fixture(row('01')),'xml-incomplete');
    expect(diagnostic(valid).phase).toBe('selected');
  });
});

describe('exact listing: numbered changed-title companion rows', () => {
  const changed = (markup: string) =>
    markup.replace('class="usctitle"', 'class="usctitlechanged"');

  it('accepts a changed numbered title without returning its companions', () => {
    const got = select(row('All')+changed(row('01',siblings('01'))));
    expect(got?.titleLinks).toEqual([{title:'1',url:'https://uscode.house.gov/'+url('xml_usc01')}]);
    expect(got?.corpusAuthority).toBe(false);
  });
  it('accepts an appendix following the matching changed numbered title', () => {
    expect(select(row('All')+changed(row('01',siblings('01')))+row('01a',siblings('01a')))
      ?.titleLinks.map(link => link.title)).toEqual(['1','1a']);
    expect(select(row('All')+changed(row('02'))+row('01a',siblings('01a')))).toBeUndefined();
  });
  it.each(['usctitlechanged-lookalike','usctitle usctitlechanged',
    'usctitlechanged unknown','usctitlechanged usctitlechanged'])('rejects marker %s', marker => {
    const forged = row('01',siblings('01')).replace('class="usctitle"', 'class="'+marker+'"');
    expect(select(row('All')+forged)).toBeUndefined();
  });
  it('still rejects wrong displayed title and a changed aggregate marker', () => {
    expect(select(row('All')+changed(row('01',siblings('01'))).replace('1 - Invented title','2 - Invented title')))
      .toBeUndefined();
    expect(select(changed(row('All',siblings('All')))+row('01'))).toBeUndefined();
  });
  it('leaves the XML-only adapter result unchanged without companion geometry', () => {
    const accepted = select(row('All')+changed(row('01','',{xmlLabel:'download'})));
    expect(accepted?.titleLinks).toEqual([{title:'1',url:'https://uscode.house.gov/'+url('xml_usc01')}]);
    expect(accepted?.corpusAuthority).toBe(false);
  });
});
