import { expect, it } from 'vitest';
import { projectGroupedNotesWrapper as project, projectOrderedNotesChildren,
  projectMixedOrderedNotesChildren, projectActOnlyDerivationNotes, projectActOnlyDerivationNotesWrapper,
  projectDatedEditorialNotes } from '../candidate-typed-notes.js';

const id=(n:number)=>'id00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const text=(s:string)=>({'#text':s});
const el=(t:string,children:unknown[],attrs:Record<string,string>={})=>({[t]:children,':@':attrs});
const styled=(...v:unknown[])=>el('p',v,{'@_class':'indent0','@_style':'-uslm-lc:I21'});
const ref=(href:string,display='same source display')=>el('ref',[text(display)],{'@_href':href});
const date=(iso='2024-02-29')=>el('date',[text('same date display')],{'@_date':iso});
const literal=(value:string)=>({kind:'text',text:value});
const locator=(value:string,text='same source display')=>({kind:'locator',locator:value,text});
const iso=(value:string)=>({kind:'date',iso:value,text:'same date display'});
const act='/us/act/1910-01-01/ch4/s5', stat='/us/stat/32/33', law='/us/pl/110/4',
  sect=law+'/s5', usc='/us/usc/t9/s7';
const mixed='derivation-mixed-effective-amendment-v1', short='derivation-statutory-short-title-v1';
function part(n:number,topic:string,label:string,p?:unknown,cross=false){
  const heading=el('heading',cross?[el('b',[text(label)])]:[text(label)],
    {'@_class':cross?'centered':'centered smallCaps'});
  return el('note',[heading,...(p?[p]:[])],{'@_id':id(n),'@_topic':topic,'@_style':'-uslm-lc:I74',
    ...(cross?{'@_role':'crossHeading'}:{})});
}
const wrapper=(parts:unknown[])=>el('notes',parts.flatMap(part=>[text('\n'),part]).concat(text('\n')),
  {'@_id':id(1),'@_type':'uscNote'});
const drv=(only=false)=>part(2,'derivation','Derivation',styled(ref(act),...(only?[text(' tail')]:[text(', '),ref(stat),text('.')])));
const cross=(topic:string)=>part(topic==='editorialNotes'?3:5,topic,'Invented cross heading',undefined,true);
function mix(fault=''){
  const amend=part(4,'amendments','Invented Amendment',styled(text(' Before '),ref(law),text(' also.')));
  const effective=part(fault==='collision'?4:6,'effectiveDateOfAmendment','Invented Effective Date',styled(text(' Before '),
    ref(fault==='cross-law'?'/us/pl/110/6':law),text(' then '),date(fault==='zero-year'?'0000-02-29':'2024-02-29'),
    text(' after '),ref(fault==='bad-section'?'/us/pl/110/4/s05':fault==='cross-law'?'/us/pl/110/6/s5':sect),
    text(' cited '),ref(fault==='same-visible'?'/us/usc/t9/s8':usc),text('.')));
  const rows=[drv(),cross('editorialNotes'),amend,cross(fault==='role'?'editorialNotes':'statutoryNotes'),effective];
  if(fault==='swap') [rows[2],rows[3]]=[rows[3]!,rows[2]!];
  if(fault==='extra')rows.push(effective);
  return wrapper(rows);
}
function quoted(fault=''){
  const q=el('quotedContent',[text(fault==='boundary'?'replace quoted opening':'“literal before '),
    ref(fault==='quote-family'?law:fault==='same-visible'?'/us/usc/t9/s8':usc),
    text(' after quotation”')],{'@_origin':fault==='origin'?'/us/pl/110/4/s7':sect});
  const p=el('p',[ref(sect),text(', '),date(),text(', '),ref(stat),text(': '),q,text(fault==='after'?'extra':'\n')]);
  return wrapper([drv(),cross('statutoryNotes'),part(6,'shortTitleOfAmendment','Invented Short Title',p)]);
}
const note=(n:number,topic:string,label:string,runs:unknown[]|null,role:'crossHeading'|null=null)=>({id:id(n),
  topic,publisherRole:role,heading:{level:role||topic==='derivation'?3:4,text:label,strong:role!==null},paragraph:runs});
const derivation=note(2,'derivation','Derivation',[locator(act),literal(', '),locator(stat),literal('.')]);
const expectedMixed={wrapper:id(1),notes:[derivation,note(3,'editorialNotes','Invented cross heading',null,'crossHeading'),
  note(4,'amendments','Invented Amendment',[literal(' Before '),locator(law),literal(' also.')]),
  note(5,'statutoryNotes','Invented cross heading',null,'crossHeading'),
  note(6,'effectiveDateOfAmendment','Invented Effective Date',[literal(' Before '),locator(law),literal(' then '),
    iso('2024-02-29'),literal(' after '),locator(sect),literal(' cited '),locator(usc),literal('.')])]};
const expectedShort={wrapper:id(1),notes:[derivation,note(5,'statutoryNotes','Invented cross heading',null,'crossHeading'),
  note(6,'shortTitleOfAmendment','Invented Short Title',[locator(sect),literal(', '),iso('2024-02-29'),literal(', '),
    locator(stat),literal(': '),{kind:'quote',origin:sect,children:[literal('“literal before '),locator(usc),
      literal(' after quotation”')]},literal('\n')])]};
it('projects independently literal mixed and short-title shapes in exact authored order',()=>{
  expect(project(mix(),mixed)).toEqual(expectedMixed);
  expect(project(quoted(),short)).toEqual(expectedShort);
  // Valid but substituted same-visible native metadata changes typed model; later independent pin must refuse it.
  expect(project(mix('same-visible'),mixed)).not.toEqual(expectedMixed);
  expect(project(quoted('same-visible'),short)).not.toEqual(expectedShort);
});
it('refuses incoherent groups, laws, dates, identities and quote boundaries',()=>{
  for (const f of ['cross-law','bad-section','zero-year','collision','swap','role','extra'])
    expect(()=>project(mix(f),mixed),f).toThrow();
  for (const f of ['boundary','quote-family','origin','after'])
    expect(()=>project(quoted(f),short),f).toThrow();
  expect(()=>project(quoted(),mixed)).toThrow();
  expect(()=>project(mix(),short)).toThrow();
});
it('leaves existing ordinary / mixed defaults and ACT-only opt-in separate',()=>{
  expect(projectOrderedNotesChildren([wrapper([drv()])])).toEqual({wrapper:id(1),notes:[derivation]});
  expect(projectActOnlyDerivationNotesWrapper(wrapper([drv(true)])).notes[0]?.paragraph).toEqual([locator(act),literal(' tail')]);
  expect(()=>projectOrderedNotesChildren([quoted()])).toThrow();
  expect(()=>projectMixedOrderedNotesChildren([mix()])).toThrow();
});

it('projects ACT alone through both entrypoints without inventing Stat or rewriting the tail', () => {
  const raw = wrapper([drv(true)]);
  const owner = el('section', [raw], { '@_id': id(9), '@_identifier': '/us/usc/t9/s1' });
  const expected = { wrapper: id(1), notes: [note(2, 'derivation', 'Derivation',
    [locator(act), literal(' tail')])] };
  expect(projectActOnlyDerivationNotes(owner)).toEqual(expected);
  expect(projectActOnlyDerivationNotesWrapper(raw)).toEqual(expected);
  expect(() => projectOrderedNotesChildren([raw])).toThrow();
  const yearZero = wrapper([part(2, 'derivation', 'Derivation',
    styled(ref('/us/act/0000-01-01/ch4/s5'), text(' tail')))]);
  expect(() => projectActOnlyDerivationNotesWrapper(yearZero)).toThrow(/ACT-only Derivation locator/);
});

it('preserves dated editorial text atoms and distinct ISO values behind identical displays', () => {
  const owner = (day: string) => el('section', [wrapper([drv(), cross('editorialNotes'),
    part(4, 'amendments', 'Invented Amendment', styled(text(' lead '), date(day),
      text(' between '), date('2020-02-29'), text(' tail ')))])], { '@_id': id(9) });
  expect(projectDatedEditorialNotes(owner('2024-02-29'))).toEqual({ wrapper: id(1), notes: [
    derivation, note(3, 'editorialNotes', 'Invented cross heading', null, 'crossHeading'),
    note(4, 'amendments', 'Invented Amendment', [literal(' lead '), iso('2024-02-29'),
      literal(' between '), iso('2020-02-29'), literal(' tail ')]),
  ] });
  expect(() => projectDatedEditorialNotes(owner('2024-02-30'))).toThrow();
});
