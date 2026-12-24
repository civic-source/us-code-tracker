/** Invented full member bytes + independently authored observation; no route. */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { compareAppendixCourtRuleMember } from '../candidate-appendix-court-rule-fragment.js';
const U='{http://xml.house.gov/schemas/uslm/1.0}';
const title='/us/usc/t11a';
const id=(n:number)=>'id00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const H=(raw:Uint8Array|string)=>createHash('sha256').update(raw).digest('hex');
const families=[{name:'Ordinary',base:10,body:'Invented ordinary body.'},{name:'Supplemental',base:20,body:'Invented supplemental body.'}];
function groupXml(f:typeof families[number]){
 const g=title+'/courtRules/'+f.name;
 return '<courtRules id="'+id(f.base)+'" identifier="'+g+'"><title id="'+id(f.base+1)+'" identifier="'+g+'/tI"><num>I</num><heading>Invented title</heading>'+
 '<courtRule id="'+id(f.base+2)+'" identifier="'+g+'/rule1" style="-uslm-lc:I11"><num value="1">Rule 1.</num><heading>Invented heading</heading><content>\n<p class="indent0" style="-uslm-lc:I11">'+f.body+'</p>\n</content>'+
 '<sourceCredit id="'+id(f.base+3)+'">(As amended <date date="2020-01-01">Jan. 1, 2020</date>, eff. <date date="2020-02-01">Feb. 1, 2020</date>.)</sourceCredit>\n'+
 '<notes id="'+id(f.base+4)+'" type="uscNote">\n<note id="'+id(f.base+5)+'" style="-uslm-lc:I21" topic="miscellaneous"><heading class="centered smallCaps">Invented note</heading><p class="indent0" style="-uslm-lc:I21">Invented note body.</p>\n</note>\n</notes>\n'+
 '</courtRule></title></courtRules>';
}
const member=()=>'<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/">'+
 '<meta><dc:title>Title 11 Appendix</dc:title><dc:type>USCTitleAppendix</dc:type><docNumber>11a</docNumber><docPublicationName>Online@120-1</docPublicationName><property role="is-positive-law">no</property><dc:publisher>OLRC</dc:publisher><dcterms:created>Invented date</dcterms:created><dc:creator>Invented compiler</dc:creator></meta>'+
 '<appendix id="'+id(1)+'" identifier="'+title+'"><num>Title 11 Appendix</num><heading>Invented appendix</heading>'+families.map(groupXml).join('')+'</appendix></uscDoc>';
// Authored native expected tree; does not derive from XML parser/candidate output.
type Native={qname:string;attrs:Record<string,string>;children:Native[];text:string|null;tail:string|null};
const N=(tag:string,attrs:Record<string,string>,text:string|null=null,tail:string|null=null,children:Native[]=[]):Native=>({qname:U+tag,attrs,children,text,tail});
function observation(i:number){
 const f=families[i]!,g=title+'/courtRules/'+f.name;
 const owner=N('courtRule',{id:id(f.base+2),identifier:g+'/rule1',style:'-uslm-lc:I11'},null,null,[
  N('num',{value:'1'},'Rule 1.'),N('heading',{},'Invented heading'),
  N('content',{},'\n',null,[N('p',{class:'indent0',style:'-uslm-lc:I11'},f.body,'\n')]),
  N('sourceCredit',{id:id(f.base+3)},'(As amended ','\n',[N('date',{date:'2020-01-01'},'Jan. 1, 2020',', eff. '),N('date',{date:'2020-02-01'},'Feb. 1, 2020','.)')]),
  N('notes',{id:id(f.base+4),type:'uscNote'},'\n','\n',[
   N('note',{id:id(f.base+5),style:'-uslm-lc:I21',topic:'miscellaneous'},null,'\n',[
    N('heading',{class:'centered smallCaps'},'Invented note'),N('p',{class:'indent0',style:'-uslm-lc:I21'},'Invented note body.','\n')])])]);
 return {admitted:false,ordinal:[2,i+3,1,3],ancestry:[
  {qname:U+'appendix',attrs:{id:id(1),identifier:title}},
  {qname:U+'courtRules',attrs:{id:id(f.base),identifier:g}},
  {qname:U+'title',attrs:{id:id(f.base+1),identifier:g+'/tI'}},
  {qname:owner.qname,attrs:owner.attrs}],owner};
}
function run(xml=member(),obs=observation(0),overrides:Record<string,unknown>={}){
 const bytes=Buffer.from(xml),raw=JSON.stringify(obs);
 return compareAppendixCourtRuleMember(bytes,raw,{edition:'Online@120-1',memberName:'usc11A.xml',memberBytes:bytes.length,
 memberSha256:H(bytes),observationSha256:H(raw),...overrides});
}
describe('invented appendix whole-member source-role seam',()=>{
 it('preserves same printed number in two distinct independently bound rule sets',()=>{
  const a=run(),b=run(member(),observation(1));
  expect(a.ruleOwnerCount).toBe(2);expect(b.ruleOwnerCount).toBe(2);
  expect(a.wholeMemberBytePinVerified).toBe(true);
  expect([a.allOwnersQualified,a.sourceRoleAuthority,a.routeAuthority,a.releaseEligible]).toEqual([false,false,false,false]);
  expect(a.projection.source.identifier).toBe(title+'/courtRules/Ordinary/rule1');
  expect(b.projection.source.identifier).toBe(title+'/courtRules/Supplemental/rule1');
  expect(a.projection.source.publisherId).not.toBe(b.projection.source.publisherId);
  expect(a.projection.source.contextOwner).not.toBe(b.projection.source.contextOwner);
  expect(a.projection.content[0]).toEqual({tag:'h1',attrs:{},children:[{text:'Rule 1. '},{text:'Invented heading'}]});
  expect(a.projection.content[1]).toEqual({tag:'div',attrs:{class:'operative'},children:[{tag:'p',attrs:{},children:[{text:families[0]!.body}]}]});
  expect(b.projection.content[1]).toEqual({tag:'div',attrs:{class:'operative'},children:[{tag:'p',attrs:{},children:[{text:families[1]!.body}]}]});
  expect(a.projection.content[2]).toEqual({tag:'p',attrs:{class:'source-credit'},children:[{text:'(As amended '},{tag:'time',attrs:{datetime:'2020-01-01'},children:[{text:'Jan. 1, 2020'}]},{text:', eff. '},{tag:'time',attrs:{datetime:'2020-02-01'},children:[{text:'Feb. 1, 2020'}]},{text:'.)'}]});
  expect(a.projection.content[3]).toEqual({tag:'aside',attrs:{'data-pagefind-ignore':'','aria-labelledby':'source-notes'},children:[{tag:'h2',attrs:{id:'source-notes'},children:[{text:'Source notes'}]},{tag:'section',attrs:{},children:[{tag:'h3',attrs:{},children:[{text:'Invented note'}]},{tag:'p',attrs:{},children:[{text:'Invented note body.'}]}]}]});
  expect(Object.hasOwn(a,'route')).toBe(false);
 });
 it('refuses crossed group coordinates and coherent same-number source identity swaps',()=>{
  const crossed=observation(0);crossed.ordinal=observation(1).ordinal;
  expect(()=>run(member(),crossed)).toThrow();
  // Exact selected owner interior remains unchanged; the new LF belongs to
  // its parent's following text and must not be silently discarded.
  expect(()=>run(member().replace('</courtRule></title>','</courtRule>\n</title>'))).toThrow();
  const switched=member().replace('/Ordinary/rule1','/Supplemental/rule1');
  expect(()=>run(switched)).toThrow();
  // Selected first owner remains unchanged while the other owner shadows it.
  expect(()=>run(member().replace(id(22),id(12)))).toThrow();
 });
 it('holds wrong member pins, edition, namespace, duplicate alias and unknown status',()=>{
  for(const options of [{memberName:'usc11.xml'},{memberName:'usc28A.xml'},{memberSha256:'0'.repeat(64)},
    {memberBytes:1},{observationSha256:'0'.repeat(64)},{shape:'ordered-direct-subsections-and-inline-notes-v1'},{creditProfile:'repeated-amendment-effective-credit-v1'}])expect(()=>run(member(),observation(0),options)).toThrow();
  for(const xml of [member().replace('Online@120-1','Online@120-2'),
    member().replace('>11a<','>11<'),
    member().replace('xmlns="http://xml.house.gov/schemas/uslm/1.0"','xmlns="urn:foreign"'),
    member().replace('identifier="'+title+'/courtRules/Supplemental/rule1"','identifier="'+title+'/courtRules/Supplemental/rule1" ID="'+id(12)+'"'),
    member().replace('id="'+id(22)+'"','id="'+id(22)+'" status="repealed"'),
    member().replace('<courtRules id="'+id(20)+'"','<courtRules xmlns="urn:foreign" id="'+id(20)+'"'),
    member().replace('/Supplemental/tI','/Supplemental/..'),
    // Unique unrelated ID + locator inside unselected content: V1 did not
    // count case-folded structural tags as owners and accepted these.
    ...['COURTRULE','CourtRules','Appendix','Title'].map(tag=>member().replace(
      families[1]!.body+'</p>',families[1]!.body+'</p><'+tag+' id="'+id(99)+'" identifier="'+title+'/inventedAlias"/>')),
    member().replace(families[0]!.body,'Changed invented body.')])expect(()=>run(xml)).toThrow();
 });
});
