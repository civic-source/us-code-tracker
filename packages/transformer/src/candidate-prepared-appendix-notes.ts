import { createHash } from 'node:crypto';
import { projectPinnedAppendixInertRefParagraphs as projectRefs } from './candidate-appendix-inert-ref-paragraphs.js';

const U='{http://xml.house.gov/schemas/uslm/1.0}';
const ID=/^id[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const HEX=/^[0-9a-f]{64}$/;
const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
type Native={qname:string;attrs:Record<string,string>;text:string|null;tail:string|null;children:Native[]};
type Content={text:string}|{tag:string;attrs:Record<string,string>;children:Content[]};
type Meter={eventBytes:number;events:number;sha256:string};
type RefPin=Parameters<typeof projectRefs>[1];
type Owner={admitted:false;ordinal:number[];ancestry:{qname:string;attrs:Record<string,string>}[];owner:Native};
export type PreparedNotesScope={
  // Host-owned external expectation. Never derive these values from supplied frames.
  profile:'closed-appendix-notes-segments-v1'; refPin:RefPin; refReceipt:Uint8Array;
  widths:readonly [number,number,number]; streamBytes:number; wholeBytes:number;
  notes:readonly [{id:string;paragraphs:number},{id:string;paragraphs:number}];
  tuples:Readonly<Record<string,{count:number;firstSlot:readonly number[]}>>;
  expected:{whole:Meter;notes:readonly [Meter,Meter]};
};
function need(ok:unknown,msg='Appendix Notes scope mismatch'): asserts ok {if(!ok)throw new Error(msg);}
function hash(data:Uint8Array|string){return createHash('sha256').update(data).digest('hex');}
function canon(value:unknown):string {
  const wire=JSON.stringify(value,(_k,v:unknown)=>{
    if(!v||typeof v!=='object'||Array.isArray(v))return v;
    const r=v as Record<string,unknown>;
    return Object.fromEntries(Object.keys(r).sort().map(k=>[k,r[k]]));
  });
  need(typeof wire==='string');
  return wire;
}
const same=(a:unknown,b:unknown)=>canon(a)===canon(b);
const bytes=(s:string)=>Buffer.byteLength(s);
const elem=(tag:string,attrs:Record<string,string>,...children:Content[]):Content=>({tag,attrs,children});
const text=(value:string):Content=>({text:value});
const shapeText=(v:string|null)=>v===null?'null':v==='\n'?'lf':'text';
function signature(p:Native){
  return hash(canon([p.qname,p.attrs,shapeText(p.text),
    [shapeText(p.tail),bytes(p.tail??'')],p.children.map(c=>c.qname)]));
}
function keys(v:object,expected:string){return Object.keys(v).sort().join(',')===expected;}
function native(n:Native,q:string,attrs:string){
  return !!n&&keys(n,'attrs,children,qname,tail,text')&&n.qname===U+q&&keys(n.attrs,attrs)&&Array.isArray(n.children);
}
function frame(raw:Uint8Array,width:number,wrapperSlot:number,i:number):unknown{
  const prefix=Buffer.from(`[1,${i===0?0:1},${wrapperSlot},${i},${width},`);
  need(Number.isSafeInteger(width)&&width>0&&raw.byteLength<=16384&&raw.byteLength===prefix.length+width+2);
  const b=Buffer.from(raw);
  need(b.subarray(0,prefix.length).equals(prefix)&&b.subarray(-2).equals(Buffer.from(']\n')));
  const body=decoder.decode(b.subarray(prefix.length,-2));
  const value:unknown=JSON.parse(body);
  need(canon(value)===body,'Noncanonical Appendix Notes frame');
  return value;
}

function events(ast:Content):Meter{
  const sha=createHash('sha256');let eventBytes=0, count=0;
  const add=(event:unknown)=>{
    const line=canon(event)+'\n';
    eventBytes+=bytes(line);count++;
    need(eventBytes<=32768&&count<=512);
    sha.update(line);
  };
  const walk=(item:Content)=>{
    if('text' in item){add(['text',item.text]);return;}
    const attrs=Object.keys(item.attrs).sort().map(k=>[k,item.attrs[k]]);
    add(['open',item.tag,attrs]);
    item.children.forEach(walk);
    add(['close',item.tag]);
  };
  walk(ast);
  return {eventBytes,events:count,sha256:sha.digest('hex')};
}

/** Candidate only. Frames and receipt are producer data; host scope is independently pinned. */
export function projectPreparedAppendixNotes(frames:readonly Uint8Array[],s:PreparedNotesScope):Content{
  const p=s.refPin;
  need(s.profile==='closed-appendix-notes-segments-v1'&&frames.length===3&&s.widths.length===3&&
    s.notes.length===2&&s.notes.every(n=>ID.test(n.id)&&Number.isInteger(n.paragraphs)&&n.paragraphs>=1&&n.paragraphs<=60)&&
    s.notes[0]!.id!==s.notes[1]!.id&&s.notes[p.noteSlot-1]?.id===p.noteId&&
    Number.isSafeInteger(s.wholeBytes)&&s.wholeBytes>0&&s.wholeBytes<=24576&&
    s.streamBytes>0&&s.streamBytes<=24576&&frames.reduce((n,b)=>n+b.byteLength,0)===s.streamBytes&&
    s.expected.notes.length===2&&[s.expected.whole,...s.expected.notes].every(m=>HEX.test(m.sha256)));
  const parts=frames.map((x,i)=>frame(x,s.widths[i]!,p.wrapperSlot,i));
  const whole=parts[0] as Owner;
  const owner=whole.owner;
  const notes=owner.children[p.wrapperSlot-1]!;
  need(whole.admitted===false&&same(whole.ordinal,p.ordinal)&&whole.ancestry.length===4&&
    whole.ancestry[2]?.qname===U+'title'&&whole.ancestry[2]?.attrs.id===p.parentId&&
    whole.ancestry[2]?.attrs.identifier===p.parentIdentifier&&
    whole.ancestry[3]?.qname===U+'courtRule'&&same(whole.ancestry[3]?.attrs.id,p.owner)&&
    whole.ancestry[3]?.attrs.identifier===owner.attrs.identifier&&
    owner.qname===U+'courtRule'&&owner.attrs.id===p.owner&&native(notes,'notes','id,type')&&
    notes.attrs.id===p.wrapperId&&notes.attrs.type==='uscNote'&&notes.text==='\n'&&notes.tail==='\n'&&notes.children.length===0);
  notes.children=parts.slice(1) as Native[];
  const reconstructed=canon(whole), lane=canon(notes);
  need(bytes(reconstructed)===s.wholeBytes&&hash(reconstructed)===p.nativeObservationSha256&&
    bytes(lane)===p.wholeLaneNativeWireBytes&&hash(lane)===p.wholeLaneNativeWireSha256,'Appendix Notes source digest mismatch');
  // Validate separately hashed reduced source receipt before linking its existing inert mapper.
  const projected=projectRefs(s.refReceipt,p);
  const evidence=JSON.parse(decoder.decode(s.refReceipt)) as {refParagraphs:{paragraphSlot:number[];paragraph:Native}[]};
  const refs=new Map(evidence.refParagraphs.map((r,i)=>[canon(r.paragraphSlot),{native:r.paragraph,ast:projected[i]!}]));
  const first:Record<string,number[]>={};
  const counts:Record<string,number>={};
  const sections=notes.children.map((n,i)=>{
    const [head,...paras]=n.children;
    const notePin=s.notes[i]!;
    need(native(n,'note','id,style,topic')&&n.attrs.id===notePin.id&&n.attrs.style==='-uslm-lc:I74'&&
      n.attrs.topic==='miscellaneous'&&n.text===null&&n.tail==='\n'&&paras.length===notePin.paragraphs&&
      head&&native(head,'heading','class')&&head.attrs.class==='centered smallCaps'&&
      head.tail===null&&head.children.length===0&&typeof head.text==='string'&&head.text.length>0);
    const body=paras.map((q,j)=>{
      need(native(q,'p','class,style')&&q.tail==='\n'&&typeof q.text==='string'&&q.text.length>0);
      const path=[p.wrapperSlot,i+1,j+2];
      const h=signature(q);need(Object.hasOwn(s.tuples,h));
      counts[h]=(counts[h]??0)+1;first[h]??=path;
      const key=canon(path),bound=refs.get(key);
      if(bound){need(same(q,bound.native),'Appendix Notes reference preimage mismatch');refs.delete(key);return bound.ast;}
      need(q.children.length===0&&(
        (q.attrs.class==='indent0'&&q.attrs.style==='-uslm-lc:I21')||
        (q.attrs.class==='indent2 firstIndent-2'&&q.attrs.style==='-uslm-lc:I26')||
        (q.attrs.class==='indent4 firstIndent-4'&&q.attrs.style==='-uslm-lc:I36')));
      return elem('p',{},text(q.text));
    });
    return elem('section',{},elem('h3',{},text(head.text)),...body);
  });
  need(refs.size===0&&Object.keys(counts).length===Object.keys(s.tuples).length&&
    Object.entries(s.tuples).every(([h,v])=>counts[h]===v.count&&same(first[h],v.firstSlot)));
  const result=elem('aside',{'aria-labelledby':'source-notes','data-pagefind-ignore':''},
    elem('h2',{id:'source-notes'},text('Source notes')),...sections);
  need(same(events(result),s.expected.whole)&&sections.every((a,i)=>same(events(a),s.expected.notes[i])),
    'Appendix Notes independent event mismatch');
  return result;
}
