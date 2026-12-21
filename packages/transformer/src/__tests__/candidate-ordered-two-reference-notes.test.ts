import { describe, expect, it } from 'vitest';
import { projectOrderedTwoReferenceNotesChildren } from '../candidate-typed-notes.js';

const uuid=(n: number)=>'id00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const text=(s: string)=>({'#text':s});
const node=(name: string, attrs: Record<string,string>, ...children: unknown[])=>({[name]:children, ':@':attrs});
const links={usc:'/us/usc/t99/s10',other:'/us/usc/t99/s11a',pl:'/us/pl/119/17'};
const cases=[
  { profile:'codification-two-usc-v1', topic:'codification', style:'I76', first:links.usc },
  { profile:'amendments-pllaw-usc-v1', topic:'amendments', style:'I74', first:links.pl },
] as const;
type Fixture=(typeof cases)[number];
function native(v:Fixture, targets=[v.first,links.other], extras:unknown[]=[],
    attrs:Record<string,string>={}, secondId=uuid(3)) {
  return [{ notes: [
    node('note',{'@_id':uuid(2),'@_role':'crossHeading','@_topic':'editorialNotes','@_style':'-uslm-lc:I74'},
      node('heading',{'@_class':'centered'},{b:[text('Editorial Notes')]})),
    node('note',{'@_id':secondId,'@_topic':v.topic,'@_style':'-uslm-lc:'+v.style,...attrs},
      node('heading',{'@_class':'centered smallCaps'},text('Authored Heading')),
      node('p',{'@_class':'indent0','@_style':'-uslm-lc:I21'},text('Before '),
        node('ref',{'@_href':targets[0]!},text('same')),text('; see '),
        node('ref',{'@_href':targets[1]!},text('same')),text('.'),...extras))
  ], ':@':{'@_id':uuid(1),'@_type':'uscNote'} }];
}
function expected(v:Fixture) {
  return { wrapper:uuid(1),notes:[
    {id:uuid(2),topic:'editorialNotes',publisherRole:'crossHeading',
      heading:{level:3,text:'Editorial Notes',strong:true},paragraphs:[]},
    {id:uuid(3),topic:v.topic,publisherRole:null,heading:{level:4,text:'Authored Heading',strong:false},
      paragraphs:[[{kind:'text',text:'Before '},{kind:'locator',locator:v.first,text:'same'},
        {kind:'text',text:'; see '},{kind:'locator',locator:links.other,text:'same'},{kind:'text',text:'.'}]]},
  ] };
}
describe('opt-in structural ordered TwoReference Notes',()=>{
  for(const v of cases) it('preserves independent ordered literal projection: '+v.profile,()=>{
    expect(projectOrderedTwoReferenceNotesChildren(native(v),v.profile)).toEqual(expected(v));
  });
  it('refuses unknown profile, order/family, extra atom, attributes, and role/ID collisions',()=>{
    const [cod,amend]=cases;
    expect(()=>projectOrderedTwoReferenceNotesChildren(native(cod),'unknown' as typeof cod.profile)).toThrow(/unsupported ordered two-reference Notes profile/u);
    const reversed=native(cod);
    reversed[0]!.notes!.reverse();
    expect(()=>projectOrderedTwoReferenceNotesChildren(reversed,cod.profile)).toThrow();
    expect(()=>projectOrderedTwoReferenceNotesChildren(native(cod,[links.pl,links.other]),cod.profile)).toThrow(/locator/u);
    expect(()=>projectOrderedTwoReferenceNotesChildren(native(amend,[links.other,links.pl]),amend.profile)).toThrow(/locator/u);
    expect(()=>projectOrderedTwoReferenceNotesChildren(native(cod,[links.usc,links.other],[text('extra')]),cod.profile)).toThrow(/two ordered references/u);
    expect(()=>projectOrderedTwoReferenceNotesChildren(native(cod,undefined,[],{'@_other':'unreviewed'}),cod.profile)).toThrow(/attributes/u);
    expect(()=>projectOrderedTwoReferenceNotesChildren(native(cod,undefined,[],{'@_topic':'amendments'}),cod.profile)).toThrow(/attributes/u);
    expect(()=>projectOrderedTwoReferenceNotesChildren(native(cod,undefined,[],{},uuid(2)),cod.profile)).toThrow(/identity/u);
    expect(()=>projectOrderedTwoReferenceNotesChildren([...native(cod),{'x:notes':[]}],cod.profile)).toThrow(/foreign/u);
  });
  it('bounds sibling count, key count and width before wrapper selection',()=>{
    const [v]=cases;
    expect(()=>projectOrderedTwoReferenceNotesChildren([...native(v),...Array.from({length:64},()=>text(' '))],v.profile))
      .toThrow(/sibling count/u);
    expect(()=>projectOrderedTwoReferenceNotesChildren([...native(v),{a:[],b:[],c:[]}],v.profile))
      .toThrow(/sibling keys/u);
    expect(()=>projectOrderedTwoReferenceNotesChildren([{['a'.repeat(65)]:[]},...native(v)],v.profile))
      .toThrow(/sibling keys/u);
    expect(()=>projectOrderedTwoReferenceNotesChildren([...native(v),...native(v)],v.profile))
      .toThrow(/unique original/u);
    expect(projectOrderedTwoReferenceNotesChildren([...native(v),...Array.from({length:63},()=>text(' '))],v.profile))
      .toEqual(expected(v));
  });
  it('equal-visible valid locator changes remain distinguishable, not rejected by grammar alone',()=>{
    const [cod,amend]=cases;
    const sameTitleSwap=projectOrderedTwoReferenceNotesChildren(native(cod,[links.other,links.usc]),cod.profile);
    const differentPl=projectOrderedTwoReferenceNotesChildren(native(amend,['/us/pl/119/18',links.other]),amend.profile);
    for(const [actual,want] of [[sameTitleSwap,expected(cod)],[differentPl,expected(amend)]] as const) {
      expect(actual.notes[1]!.paragraphs[0]!.map(run=>run.kind==='quote'?'':run.text))
        .toEqual(want.notes[1]!.paragraphs[0]!.map(run=>run.text));
      expect(actual).not.toEqual(want);
    }
  });
});
