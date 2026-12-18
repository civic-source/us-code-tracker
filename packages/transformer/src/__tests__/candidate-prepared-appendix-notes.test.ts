import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import { projectPreparedAppendixNotes as project, type PreparedNotesScope } from '../candidate-prepared-appendix-notes.js';

const U='{http://xml.house.gov/schemas/uslm/1.0}';
const id=(i:number)=>'id00000000-0000-0000-0000-00000000000'+i;
const h=(s:string|Uint8Array)=>createHash('sha256').update(s).digest('hex');
const canonical=(v:unknown):string=>JSON.stringify(v,(_k,x:unknown)=>{
  if(!x||typeof x!=='object'||Array.isArray(x))return x;
  const o=x as Record<string,unknown>;
  return Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]]));
});
const ascii=(v:unknown)=>Buffer.from(canonical(v).replace(/[\u007f-\uffff]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))+'\n');
type N={qname:string;attrs:Record<string,string>;text:string|null;tail:string|null;children:N[]};
const n=(q:string,attrs:Record<string,string>,text:string|null,tail:string|null,...children:N[]):N=>({qname:U+q,attrs,text,tail,children});
const p=(cl:string,style:string,lit:string,...refs:N[])=>n('p',{class:cl,style:'-uslm-lc:'+style},lit,'\n',...refs);
const label='Preamble';
const locator='/us/usc/t18/s1001\u2013100';
const ref=n('ref',{href:locator},'range','6; ');
const p1=p('indent0','I21','One');
const p2=p('indent2 firstIndent-2','I26','\u2001Two');
const p3=p('indent4 firstIndent-4','I36','\u2001Three ',ref);
const p4=p('indent4 firstIndent-4','I36','Four');
const head=(lit:string)=>n('heading',{class:'centered smallCaps'},lit,null);
const first=n('note',{id:id(4),style:'-uslm-lc:I74',topic:'miscellaneous'},null,'\n',head(label),p1,p2,p3);
const second=n('note',{id:id(5),style:'-uslm-lc:I74',topic:'miscellaneous'},null,'\n',head('Other'),p4);
const parent='/us/usc/t18a/courtRules/Fake/tI', identifier='/us/usc/t18a/courtRules/Fake/rule1';
const title=n('title',{id:id(1),identifier:parent},null,null);
const rule=n('courtRule',{id:id(2),identifier},null,null);
const reduced=({qname,attrs}:N)=>({qname,attrs});
const ordinal=[2,8,5,4];
function authoredExpectation(){
  const a=[
    ['open','section',[]],['open','h3',[]],['text','Preamble'],['close','h3'],
    ['open','p',[]],['text','One'],['close','p'],
    ['open','p',[]],['text','\u2001Two'],['close','p'],
    ['open','p',[]],['text','\u2001Three '],['open','span',[['data-source-locator',locator]]],
    ['text','range'],['close','span'],['text','6; '],['close','p'],['close','section'],
  ];
  const b=[['open','section',[]],['open','h3',[]],['text','Other'],['close','h3'],
    ['open','p',[]],['text','Four'],['close','p'],['close','section']];
  const whole=[['open','aside',[['aria-labelledby','source-notes'],['data-pagefind-ignore','']]],
    ['open','h2',[['id','source-notes']]],['text','Source notes'],['close','h2'],...a,...b,['close','aside']];
  const measured=(events:unknown[])=>{
    const wire=events.map(e=>JSON.stringify(e)+'\n').join('');
    return {events:events.length,eventBytes:Buffer.byteLength(wire),sha256:h(wire)};
  };
  return {whole:measured(whole),notes:[measured(a),measured(b)] as const};
}
function fixture(change?:(a:N,b:N)=>void){
  const a=structuredClone(first),b=structuredClone(second);
  change?.(a,b);
  const notes=n('notes',{id:id(3),type:'uscNote'},'\n','\n',a,b);
  const owner={...rule,children:[notes]};
  const whole={admitted:false,ordinal,ancestry:[reduced(n('appendix',{id:id(6),identifier:'/us/usc/t18a'},null,null)),
    reduced(n('courtRules',{id:id(7),identifier:'/us/usc/t18a/courtRules/Fake'},null,null)),reduced(title),reduced(rule)],owner};
  const selected=canonical(whole),lane=canonical(notes);
  const blank=canonical({...whole,owner:{...owner,children:[{...notes,children:[]}]}});
  const sources=[blank,canonical(a),canonical(b)];
  const widths=sources.map(s=>Buffer.byteLength(s)) as [number,number,number];
  const frames=sources.map((s,i)=>Buffer.from(`[1,${i?1:0},1,${i},${widths[i]},${s}]\n`));
  const tuples:Record<string,{count:number;firstSlot:number[]}>={};
  [a,b].forEach((x,i)=>x.children.slice(1).forEach((p,j)=>{
    const sig=h(canonical([p.qname,p.attrs,'text',['lf',1],p.children.map(c=>c.qname)]));
    const bin=tuples[sig]??={count:0,firstSlot:[1,i+1,j+2]};bin.count++;
  }));
  const scope={
    owner:id(2),ordinal,parentId:id(1),parentIdentifier:parent,wrapperId:id(3),wrapperSlot:1,
    noteId:id(4),noteSlot:1,nativeObservationSha256:h(selected),wholeLaneNativeWireSha256:h(lane),
    wholeLaneNativeWireBytes:Buffer.byteLength(lane),
  };
  // Independently declared synthetic reference atom and slot rather than projected result.
  const refReceipt=ascii({owner:scope.owner,ordinal,parent:reduced(title),wrapperId:scope.wrapperId,wrapperSlot:1,
    nativeObservationSha256:scope.nativeObservationSha256,wholeLaneNativeWireSha256:scope.wholeLaneNativeWireSha256,
    wholeLaneNativeWireBytes:scope.wholeLaneNativeWireBytes,typedAdmission:false,
    roster:[{noteId:id(4),slot:[1,1],topic:'miscellaneous',paragraphSlots:[2,3,4]}],
    refParagraphs:[{noteId:id(4),paragraphSlot:[1,1,4],refSlots:[[1,1,4,1]],paragraph:p3}]});
  const pin:PreparedNotesScope={profile:'closed-appendix-notes-segments-v1',refReceipt,widths,
    refPin:{...scope,profile:'detached-indent4-inert-usc-notes-v1',edition:'Online@119-154',memberName:'usc18a.xml',
      memberSha256:'a'.repeat(64),receiptSha256:h(refReceipt),orderedParagraphs:[{slot:4,locators:[locator]}]},
    streamBytes:frames.reduce((s,b)=>s+b.length,0),wholeBytes:Buffer.byteLength(selected),tuples,
    notes:[{id:id(4),paragraphs:3},{id:id(5),paragraphs:1}],expected:authoredExpectation()};
  return {frames,pin};
}
test('complete synthetic Notes pair preserves the independently authored semantic event wire',()=>{
  const {frames,pin}=fixture();
  const output=project(frames,pin);
  expect(JSON.stringify(output)).toContain('data-source-locator');
  expect(JSON.stringify(output)).not.toContain('"href"');
});
test('wrong external owner and same-count swapped Note frames cannot project',()=>{
  const {frames,pin}=fixture();
  expect(()=>project(frames,{...pin,refPin:{...pin.refPin,owner:id(8)}})).toThrow();
  const swapped=[frames[0]!,frames[2]!,frames[1]!];
  expect(()=>project(swapped,pin)).toThrow();
});
test('coherently repinned source mutations still fail separate ref/role/event expectations',()=>{
  for(const [mutate,fault] of [
    [(a:N)=>{a.children[3]!.children[0]!.attrs.href=locator.replace('\u2013','-');},'reference preimage'],
    [(a:N)=>{a.children[2]!.text=' Two';},'event mismatch'],
    [(a:N)=>{a.children[3]!.children[0]!.tail='7; ';},'reference preimage'],
    [(a:N)=>{a.children[1]!.tail=null;},'scope mismatch'],
  ] as const){
    const {frames,pin}=fixture(mutate);
    expect(()=>project(frames,pin)).toThrow(fault);
  }
});
