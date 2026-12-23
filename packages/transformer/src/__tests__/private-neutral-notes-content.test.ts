import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { expect,test } from 'vitest';
import { privateNeutralNotesContent, type IndependentNeutralNotesModel, type PrivateNotesContent } from '../private-neutral-notes-content.js';

const uid=(n:number)=>'id00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const sha=(x:string)=>createHash('sha256').update(x,'utf8').digest('hex');
const canon=(v:unknown)=>JSON.stringify(v,(_k,x:unknown)=>x!==null&&typeof x==='object'&&!Array.isArray(x)
  ?Object.fromEntries(Object.entries(x).sort(([a],[b])=>a<b?-1:a>b?1:0)):x);
type Atom={kind:'text';text:string}|{kind:'date';iso:string;text:string}|{kind:'ref';locator:string;text:string};
const literal=(text:string):Atom=>({kind:'text',text});
const date=(iso:string):Atom=>({kind:'date',iso,text:'same day'});
const ref=(locator:string,text:string):Atom=>({kind:'ref',locator,text});
const h=(text:string,strong=false,leadingWhitespace='',innerTrailingWhitespace='',followingWhitespace='')=>({
 class:strong?'centered':'centered smallCaps',body:{kind:strong?'strong':'text',text},leadingWhitespace,innerTrailingWhitespace,followingWhitespace});
const p=(...atoms:Atom[])=>({class:'indent0',style:'-uslm-lc:I21',atoms,followingWhitespace:'\n'});
const n=(id:number,topic:string,style:string,role:'crossHeading'|null,heading:ReturnType<typeof h>,paragraphs:ReturnType<typeof p>[],leadingWhitespace='')=>({
 id:uid(id),topic,style,role,heading,paragraphs,leadingWhitespace,followingWhitespace:'\n'});
// Independent literal AST fixture, same externally expected model SHA as ET/candidate test.
// This is authored model data, never output of the candidate projector.
function model(){
 return {schema:'usct.private-neutral-notes-ast/v1',member:'usc99.xml',edition:'Online@120-1',memberSha256:'a'.repeat(64),owner:uid(1),
  identifier:'/us/usc/t99/s1',ownerOrdinal:0,frameSha256:'b06cfc1298d66e61bad575f11f6b8bb8a15c3e27935eba369c610007d39feecc',
  scopeSha256:'53a1ce478d59cf506205598eb7b2882cc6734ba3650517ceb6ef5401e0afad68',wrapperSlot:1,
  wrapper:{id:uid(4),type:'uscNote',leadingWhitespace:'\n',followingWhitespace:'\t',notes:[
  n(5,'editorialNotes','-uslm-lc:I74','crossHeading',h('Invented cross heading',true,' ','\t','\n'),[]),
  n(6,'amendments','-uslm-lc:I74',null,h('Invented amendments',false,'','','\n'),
   [p(literal('Before '),ref('/us/pl/120/1','PL'),literal(', '),ref('urn:invented:opaque','Opaque'),literal('.'))]),
  n(7,'unclassified publisher topic','-uslm-lc:I74','crossHeading',h('Invented category',true),[]),
  n(8,'executiveOrder','-uslm-lc:I86',null,h('Invented multi paragraph',false,'','','\n'),[
   p(literal('A '),date('2024-02-29'),literal(', '),date('2025-02-28'),literal(', '),date('2026-02-28'),literal('.')),
   p(ref('/us/usc/t99/s2','Same display'),literal(' '),date('2024-02-29'),literal(', '),ref('/us/stat/1/2','Stat'),literal(' '),ref('/us/usc/t99/s3','Same display'),literal('.')),
   ...[1,2,3,4,5].map(i=>p(literal('Invented literal '+i+'.')))],'\n')]
 }};
}
function pin(m:ReturnType<typeof model>):IndependentNeutralNotesModel{
 const raw=canon(m);
 return {modelBytes:Buffer.byteLength(raw),modelSha256:sha(raw),member:m.member,memberSha256:m.memberSha256,edition:m.edition,
  owner:m.owner,identifier:m.identifier,ownerOrdinal:m.ownerOrdinal,scopeSha256:m.scopeSha256,frameSha256:m.frameSha256,wrapperSlot:m.wrapperSlot};
}
const t=(text:string):PrivateNotesContent=>({text});
const el=(tag:Exclude<PrivateNotesContent,{text:string}>['tag'],children:PrivateNotesContent[],attrs:Record<string,string>={}):PrivateNotesContent=>({tag,attrs,children});
const time=(datetime:string)=>el('time',[t('same day')],{datetime});
const span=(locator:string,text:string)=>el('span',[t(text)],{'data-source-locator':locator});
const group=(id:number,children:PrivateNotesContent[])=>el('div',children,{'data-source-note-id':uid(id)});
function elements(xs:readonly PrivateNotesContent[]):Exclude<PrivateNotesContent,{text:string}>[] {
 return xs.filter((x):x is Exclude<PrivateNotesContent,{text:string}>=>!('text'in x));
}
test('literal ContentNodes exact order, seven paragraphs, escaped-at-render text, and inert metadata',()=>{
 const m=model(),raw=canon(m),expected=pin(m);
 expect(expected.modelBytes).toBe(3672);
 expect(expected.modelSha256).toBe('a3e8dfcab06891829b0dd684b694a26c3d45682d29540106a767bb1412747f31');
 const want=[el('section',[
  t('\n'),group(5,[el('h3',[t(' '),el('strong',[t('Invented cross heading')]),t('\t')]),t('\n')]),t('\n'),
  group(6,[el('h4',[t('Invented amendments')]),t('\n'),el('p',[t('Before '),span('/us/pl/120/1','PL'),t(', '),span('urn:invented:opaque','Opaque'),t('.')]),t('\n')]),t('\n'),
  group(7,[el('h3',[el('strong',[t('Invented category')])])]),t('\n'),
  group(8,[t('\n'),el('h4',[t('Invented multi paragraph')]),t('\n'),
   el('p',[t('A '),time('2024-02-29'),t(', '),time('2025-02-28'),t(', '),time('2026-02-28'),t('.')]),t('\n'),
   el('p',[span('/us/usc/t99/s2','Same display'),t(' '),time('2024-02-29'),t(', '),span('/us/stat/1/2','Stat'),t(' '),span('/us/usc/t99/s3','Same display'),t('.')]),t('\n'),
   ...[1,2,3,4,5].flatMap(i=>[el('p',[t('Invented literal '+i+'.')]),t('\n')])]),t('\n')
 ],{'data-source-notes-id':uid(4)}),t('\t')];
 const content=privateNeutralNotesContent(raw,expected);
 expect(content).toEqual(want);
 const groups=elements(elements(content)[0]!.children);
 expect(groups.map(g=>elements(g.children).filter(x=>x.tag==='p').length)).toEqual([0,1,0,7]);
 expect(canon(content)).not.toContain('"href"');
 expect(canon(content)).not.toContain('unclassified publisher topic');
});
test('same displayed headings in distinct contextual groups are not deduplicated or keyed by label',()=>{
 const m=model();
 m.wrapper.notes=[
  n(5,'statutoryNotes','-uslm-lc:I74','crossHeading',h('Invented statutory group',true),[]),
  n(6,'unclassified statutory topic','-uslm-lc:I74',null,h('Transfer of Functions'),[p(literal('First distinct payload'))]),
  n(7,'executiveDocuments','-uslm-lc:I74','crossHeading',h('Invented executive group',true),[]),
  n(8,'unclassified executive topic','-uslm-lc:I86',null,h('Transfer of Functions'),[p(literal('Second distinct payload'))])
 ];
 const out=privateNeutralNotesContent(canon(m),pin(m)),notes=elements(elements(out)[0]!.children);
 expect(notes.map(x=>x.attrs['data-source-note-id'])).toEqual([uid(5),uid(6),uid(7),uid(8)]);
 expect(notes.map(x=>elements(x.children).map(c=>[c.tag,c.children]))).toEqual([
  [['h3',[el('strong',[t('Invented statutory group')])]]],
  [['h4',[t('Transfer of Functions')]],['p',[t('First distinct payload')]]],
  [['h3',[el('strong',[t('Invented executive group')])]]],
  [['h4',[t('Transfer of Functions')]],['p',[t('Second distinct payload')]]]
 ]);
 expect(canon(out)).not.toContain('"id"');
});
test('requires exact independent width/digest and owner/scope/frame identity before projection',()=>{
 const m=model(),raw=canon(m),expected=pin(m);
 for(const bad of [{modelBytes:expected.modelBytes+1},{modelSha256:'0'.repeat(64)},{owner:uid(9)},
  {scopeSha256:'1'.repeat(64)},{frameSha256:'2'.repeat(64)},{ownerOrdinal:1},{wrapperSlot:2}]){
  expect(()=>privateNeutralNotesContent(raw,{...expected,...bad})).toThrow();
 }
 const changed=model();changed.wrapper.notes[1]!.paragraphs[0]!.atoms[3]=ref('urn:invented:changed','Opaque');
 expect(()=>privateNeutralNotesContent(canon(changed),expected)).toThrow();
 const ds=model();ds.wrapper.notes[3]!.paragraphs[0]!.atoms[1]=date('2024-02-28');
 expect(()=>privateNeutralNotesContent(canon(ds),expected)).toThrow();
});
test('malformed repinned AST fails closed; opaque locator and markup-like text remain inert DTO values',()=>{
 const m=model();m.wrapper.notes[1]!.paragraphs[0]!.atoms[3]=ref('urn:invented:<opaque>"','<invented & literal>');
 const out=privateNeutralNotesContent(canon(m),pin(m));
 expect(canon(out)).toContain('urn:invented:<opaque>');
 expect(canon(out)).not.toContain('"href"');
 const bad=[model(),model(),model(),model(),model()];
 bad[0]!.wrapper.notes[1]!.id=uid(5);
 bad[1]!.wrapper.notes[3]!.paragraphs[0]!.atoms[1]=date('2025-02-29');
 bad[2]!.wrapper.notes[0]!.heading.leadingWhitespace='not whitespace';
 Object.assign(bad[3]!.wrapper.notes[1]!.paragraphs[0]!.atoms[3]!,{tag:'a'});
 bad[4]!.wrapper.notes[2]!.style='unexpected';
 for(const x of bad)expect(()=>privateNeutralNotesContent(canon(x),pin(x))).toThrow();
});

test('coherently repinned wrong-title identifier and empty text atom are refused; XML whitespace text stays valid',()=>{
 const crossTitle=model();crossTitle.identifier='/us/usc/t98/s1';
 expect(()=>privateNeutralNotesContent(canon(crossTitle),pin(crossTitle))).toThrow();
 const empty=model();empty.wrapper.notes[1]!.paragraphs[0]!.atoms[0]=literal('');
 expect(()=>privateNeutralNotesContent(canon(empty),pin(empty))).toThrow();
 const space=model();space.wrapper.notes[1]!.paragraphs[0]!.atoms[0]=literal(' \t');
 const out=privateNeutralNotesContent(canon(space),pin(space));
 expect(canon(out)).toContain(JSON.stringify(' \t'));
});
