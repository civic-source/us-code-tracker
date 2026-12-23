import { describe, expect, it } from 'vitest';
import { selectExactOlrcListing } from '../exact-listing.js';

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
