import { createHash } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { expect, test } from 'vitest';
import { projectPrivateNeutralNotesAst } from '../private-neutral-notes-ast.js';

const NS='{http://xml.house.gov/schemas/uslm/1.0}';
const uid=(n:number)=>'id00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const title='/us/usc/t99',chapter=title+'/ch1',identifier=title+'/s1';
const sha=(v:string)=>createHash('sha256').update(v,'utf8').digest('hex');
const canon=(v:unknown):string=>JSON.stringify(v,(_k,x:unknown)=>x!==null&&typeof x==='object'&&!Array.isArray(x)
  ?Object.fromEntries(Object.entries(x).sort(([a],[b])=>a<b?-1:a>b?1:0)):x);
type Event=unknown[];
const open=(name:string,attrs:Record<string,string>={}):Event=>['open',NS+name,Object.entries(attrs).sort(([a],[b])=>a<b?-1:a>b?1:0)];
const close=(name:string):Event=>['close',NS+name];
const txt=(v:string):Event=>['text',v];
const tail=(v:string):Event=>['tail',v];
const leaf=(name:string,v:string,attrs:Record<string,string>={}):Event[]=>[open(name,attrs),txt(v),close(name)];
const ref=(loc:string,v:string):Event[]=>leaf('ref',v,{href:loc});
const date=(iso:string):Event[]=>leaf('date','same day',{date:iso});
const paragraph=(...atoms:Event[]):Event[]=>[open('p',{class:'indent0',style:'-uslm-lc:I21'}),...atoms,close('p'),tail('\n')];
const heading=(value:string,strong=false,lead='',trail='',following=''):Event[]=>[
  open('heading',{class:strong?'centered':'centered smallCaps'}),
  ...(strong?[...(lead?[txt(lead)]:[]),...leaf('b',value),...(trail?[tail(trail)]:[])]:[txt(value)]),
  close('heading'),...(following?[tail(following)]:[])
];
const note=(n:number,topic:string,style:string,cross:boolean,body:Event[]):Event[]=>[
  open('note',{id:uid(n),topic,style,...(cross?{role:'crossHeading'}:{})}),...body,close('note'),tail('\n')
];
// Independent synthetic event fixture, matching the ET author's separately literal
// shared invented expected AST. No input from a candidate output or actual source.
function fixture(){
  const events:Event[]=[
    open('section',{id:uid(1),identifier}),...leaf('num','1',{value:'1'}),
    open('notes',{id:uid(4),type:'uscNote'}),txt('\n'),
    ...note(5,'editorialNotes','-uslm-lc:I74',true,heading('Invented cross heading',true,' ','\t','\n')),
    ...note(6,'amendments','-uslm-lc:I74',false,[
      ...heading('Invented amendments',false,'','','\n'),
      ...paragraph(txt('Before '),...ref('/us/pl/120/1','PL'),tail(', '),...ref('urn:invented:opaque','Opaque'),tail('.'))
    ]),
    ...note(7,'unclassified publisher topic','-uslm-lc:I74',true,heading('Invented category',true)),
    ...note(8,'executiveOrder','-uslm-lc:I86',false,[
      txt('\n'),...heading('Invented multi paragraph',false,'','','\n'),
      ...paragraph(txt('A '),...date('2024-02-29'),tail(', '),...date('2025-02-28'),tail(', '),...date('2026-02-28'),tail('.')),
      ...paragraph(...ref(title+'/s2','Same display'),tail(' '),...date('2024-02-29'),tail(', '),
        ...ref('/us/stat/1/2','Stat'),tail(' '),...ref(title+'/s3','Same display'),tail('.')),
      ...[1,2,3,4,5].flatMap(i=>paragraph(txt('Invented literal '+i+'.')))
    ]),
    close('notes'),tail('\t'),close('section')
  ];
  const ancestors=[['title',title,uid(2)],['chapter',chapter,uid(3)]] as const;
  const make=(items=events)=>{
    const frame=canon({context:ancestors.map(([n,k,i])=>[NS+n,k,i]),events:items,ownerOrdinal:0,outcome:'ordinary'});
    const scope={schema:'usct.private-owner-notes-frame-scope/v1',member:'usc99.xml',edition:'Online@120-1',
      memberSha256:'a'.repeat(64),owner:uid(1),identifier,ownerOrdinal:0,physicalOrdinals:[0,1,0,1,1],
      ownerQName:NS+'section',publisherStatus:null,frameSha256:sha(frame)};
    const scopeRaw=canon(scope);
    return {frame,controls:{scopeRaw,scopeSha256:sha(scopeRaw),ancestors,wrapperSlot:1}};
  };
  return {events,make};
}
const EXPECTED='a3e8dfcab06891829b0dd684b694a26c3d45682d29540106a767bb1412747f31';
const FRAME='b06cfc1298d66e61bad575f11f6b8bb8a15c3e27935eba369c610007d39feecc';
const SCOPE='53a1ce478d59cf506205598eb7b2882cc6734ba3650517ceb6ef5401e0afad68';
function project(f:ReturnType<ReturnType<typeof fixture>['make']>){
  return projectPrivateNeutralNotesAst(f.frame,f.controls);
}
test('exact independently literal generic AST, all seven paragraphs, raw inert topic/ref and whitespace',()=>{
  const f=fixture().make();
  expect(Buffer.byteLength(f.frame)).toBe(5837);
  expect(sha(f.frame)).toBe(FRAME);expect(f.controls.scopeSha256).toBe(SCOPE);
  const raw=project(f);expect(Buffer.byteLength(raw)).toBe(3672);expect(sha(raw)).toBe(EXPECTED);
  const model=JSON.parse(raw);
  expect(model.wrapper.notes.map((n:{paragraphs:unknown[]})=>n.paragraphs.length)).toEqual([0,1,0,7]);
  expect(model.wrapper.notes[2].topic).toBe('unclassified publisher topic');
  expect(model.wrapper.notes[1].paragraphs[0].atoms[3]).toEqual({kind:'ref',locator:'urn:invented:opaque',text:'Opaque'});
  expect(model.wrapper.notes[0].heading).toMatchObject({leadingWhitespace:' ',innerTrailingWhitespace:'\t'});
  expect(model.wrapper.followingWhitespace).toBe('\t');
});
function modifyAttr(events:Event[],tag:string,key:string,old:string,replacement:string){
  const event=events.find(e=>e[0]==='open'&&e[1]===NS+tag&&(e[2] as string[][]).some(p=>p[0]===key&&p[1]===old));
  if(!event)throw new Error('invented mutation missing');
  const pair=(event[2] as string[][]).find(p=>p[0]===key);if(!pair)throw new Error('invented key missing');pair[1]=replacement;
}
test('coherent fixture repin preserves changed inert metadata, not old expected AST',()=>{
  for(const [tag,key,old,next] of [
    ['ref','href','urn:invented:opaque','urn:invented:changed'],
    ['date','date','2024-02-29','2024-02-28'],
    ['note','topic','unclassified publisher topic','unclassified different topic']
  ]){
    const f=fixture();const original=JSON.parse(project(f.make()));
    modifyAttr(f.events,tag!,key!,old!,next!);
    const replacement=project(f.make());
    expect(sha(replacement)).not.toBe(EXPECTED);
    expect(JSON.parse(replacement).wrapper).not.toEqual(original.wrapper);
    expect(replacement).toContain(next!);
  }
  const f=fixture();const original=JSON.parse(project(f.make()));
  const at=f.events.findIndex(e=>e[0]==='tail'&&e[1]==='\t');expect(at).toBeGreaterThan(0);
  f.events[at]=tail(' \t');const changed=project(f.make());
  expect(JSON.parse(changed).wrapper).not.toEqual(original.wrapper);
  expect(sha(changed)).not.toBe(EXPECTED);
});
test('refuses stale scope, malformed calendar, duplicate identities, and unknown attributes',()=>{
  const f=fixture(),prior=f.make();modifyAttr(f.events,'ref','href','urn:invented:opaque','urn:invented:changed');
  expect(()=>projectPrivateNeutralNotesAst(f.make().frame,prior.controls)).toThrow();
  for(const [tag,key,old,next] of [
    ['date','date','2024-02-29','2025-02-29'],
    ['note','id',uid(8),uid(6)],
    ['note','topic','unclassified publisher topic','x'.repeat(129)],
    ['ref','href','urn:invented:opaque','x'.repeat(1025)],
    ['note','style','-uslm-lc:I74','-uslm-lc:I01']
  ]){
    const bad=fixture();modifyAttr(bad.events,tag!,key!,old!,next!);expect(()=>project(bad.make())).toThrow();
  }
  const bad=fixture(),event=bad.events.find(e=>e[0]==='open'&&e[1]===NS+'ref')!;
  (event[2] as string[][]).push(['unknown','invented']);expect(()=>project(bad.make())).toThrow();
});
test('refuses wrapper wrong slot, noncanonical duplicate-key scope, and unknown inline node',()=>{
  const f=fixture(),v=f.make();
  expect(()=>projectPrivateNeutralNotesAst(v.frame,{...v.controls,wrapperSlot:0})).toThrow();
  const duplicate=v.controls.scopeRaw.replace('{','{"schema":"usct.private-owner-notes-frame-scope/v1",');
  expect(()=>projectPrivateNeutralNotesAst(v.frame,{...v.controls,scopeRaw:duplicate,scopeSha256:sha(duplicate)})).toThrow();
  const refOpen=f.events.findIndex(e=>e[0]==='open'&&e[1]===NS+'ref');
  expect(refOpen).toBeGreaterThan(0);f.events[refOpen]=open('i');f.events[refOpen+2]=close('i');
  expect(()=>project(f.make())).toThrow();
});

test('closed direct-chapter scope rejects coherently repinned invalid member, edition or coordinate width',()=>{
  const f=fixture().make();
  for(const edit of [
    {member:'usc00.xml'}, {member:'usc99.xml\n'}, {edition:'Online@0-1'}, {edition:'Online@120-1\n'},
    {edition:'Online@012-1'}, {edition:'Online@120-1not2not3'}, {identifier:title+'/s'+'1'.repeat(241)},
    {identifier:'/us/usc/t98/s1'}, {physicalOrdinals:[0,1,0,1]},
    {physicalOrdinals:[0,1,0,1,250000]}
  ]){
    const scopeRaw=canon({...JSON.parse(f.controls.scopeRaw),...edit});
    expect(()=>projectPrivateNeutralNotesAst(f.frame,{...f.controls,scopeRaw,scopeSha256:sha(scopeRaw)})).toThrow();
  }
});
test('same words in different paragraph boundaries or order do not equal the independent model',()=>{
  const f=fixture(),before=JSON.parse(project(f.make()));
  const first=f.events.findIndex(e=>e[0]==='text'&&e[1]==='Invented literal 1.');
  const second=f.events.findIndex(e=>e[0]==='text'&&e[1]==='Invented literal 2.');
  expect(first).toBeGreaterThan(0);expect(second).toBeGreaterThan(first);
  [f.events[first],f.events[second]]=[f.events[second]!,f.events[first]!];
  expect(JSON.parse(project(f.make())).wrapper).not.toEqual(before.wrapper);
  const merge=fixture(),at=merge.events.findIndex(e=>e[0]==='text'&&e[1]==='Invented literal 1.');
  // Replace the boundary close/tail/open with the next text joined to the first.
  expect(merge.events[at+1]).toEqual(close('p'));
  expect(merge.events[at+2]).toEqual(tail('\n'));
  expect(merge.events[at+3]).toEqual(open('p',{class:'indent0',style:'-uslm-lc:I21'}));
  merge.events.splice(at,5,txt('Invented literal 1.\nInvented literal 2.'));
  const merged=JSON.parse(project(merge.make()));
  expect(merged.wrapper.notes[3].paragraphs).toHaveLength(6);
  expect(merged.wrapper).not.toEqual(before.wrapper);
});

test('rejects nested courtRule and invalid decoded attributes even outside Notes',()=>{
  const nested=fixture();
  nested.events.splice(4,0,open('courtRule',{id:uid(9)}),close('courtRule'));
  const nestedFrame=nested.make();
  expect(()=>projectPrivateNeutralNotesAst(nestedFrame.frame,{...nestedFrame.controls,wrapperSlot:2})).toThrow();
  for(const invalid of ['invented\u0000','invented\uD800']){
    const bad=fixture();
    const num=bad.events.find(e=>e[0]==='open'&&e[1]===NS+'num')!;
    (num[2] as string[][]).unshift(['meta',invalid]);
    expect(()=>project(bad.make())).toThrow();
  }
});
test('coherently changed decoded title/chapter context is held by literal member-title binding',()=>{
  const f=fixture().make(),raw=JSON.parse(f.frame);
  raw.context[0][1]='/us/usc/t98';raw.context[1][1]='/us/usc/t98/ch1';
  const frame=canon(raw),scopeRaw=canon({...JSON.parse(f.controls.scopeRaw),frameSha256:sha(frame)});
  expect(()=>projectPrivateNeutralNotesAst(frame,{scopeRaw,scopeSha256:sha(scopeRaw),wrapperSlot:1,
    ancestors:[['title','/us/usc/t98',uid(2)],['chapter','/us/usc/t98/ch1',uid(3)]]})).toThrow();
});
