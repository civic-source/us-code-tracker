import { createHash } from 'node:crypto';

const U = '{http://xml.house.gov/schemas/uslm/1.0}';
const SHA = /^[0-9a-f]{64}$/;
const ID = /^id[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const simple = /^\/us\/usc\/t[1-9][0-9]{0,2}[a-z]?\/s[0-9]{1,8}[a-z]?$/;
// Keep the exact publisher spelling, including any stated exclusions.
const publisherEdition = /^Online@[1-9]\d{1,2}-([1-9]\d{0,4})(?:not([1-9]\d{0,4}(?:and[1-9]\d{0,4})*))?$/;
function exactPublisherEdition(edition: unknown): boolean {
  if (typeof edition !== 'string') return false;
  const match = publisherEdition.exec(edition);
  if (!match || match[0] !== edition) return false;
  const through = Number(match[1]);
  let prior = 0;
  for (const item of match[2]?.split('and') ?? []) {
    const excluded = Number(item);
    if (excluded <= prior || excluded > through) return false;
    prior = excluded;
  }
  return true;
}
// Opaque authority-only source spelling: neither endpoint is interpreted.
const opaqueRange = /^\/us\/usc\/t[1-9][0-9]{0,2}[a-z]?\/s[0-9]{1,8}\u2013[0-9]{1,8}$/;

type Native = { qname: string; attrs: Record<string,string>; text: string|null; tail: string|null; children: Native[] };
type Text = { text: string };
type Inert = { tag: 'span'; attrs: { 'data-source-locator': string }; children: [Text] };
type Paragraph = { tag: 'p'; attrs: Record<string,never>; children: (Text|Inert)[] };
type Row = { noteId: string; paragraphSlot: number[]; refSlots: number[][]; paragraph: Native };
type Roster = { noteId: string; slot: number[]; paragraphSlots: number[]; topic: string };
type Evidence = {
  owner: string; ordinal: number[]; parent: {qname:string;attrs:Record<string,string>};
  wrapperId: string; wrapperSlot: number; nativeObservationSha256:string; wholeLaneNativeWireSha256:string;
  wholeLaneNativeWireBytes: number; refParagraphs: Row[]; roster: Roster[]; typedAdmission: false;
};
type Pin = {
  profile: 'detached-indent4-inert-usc-notes-v1'; edition: `Online@${number}-${number}`
    | `Online@${number}-${number}not${number}` | `Online@${number}-${number}not${number}and${string}`;
  memberName:string; memberSha256:string; receiptSha256:string; owner: string; ordinal: number[];
  parentId:string; parentIdentifier:string; wrapperId:string; wrapperSlot:number;
  nativeObservationSha256:string; wholeLaneNativeWireSha256:string; wholeLaneNativeWireBytes:number;
  noteId:string; noteSlot:number;
  orderedParagraphs: readonly {slot:number; locators: readonly string[]}[];
};

function need(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
function keys(value: object, expected: string) {
  return value !== null && typeof value === 'object' && Object.keys(value).sort().join(',')===expected;
}
function same(a: unknown, b: unknown) { return JSON.stringify(a)===JSON.stringify(b); }
function asciiCanonical(value: unknown): string | undefined {
  // Source receipt is Python sorted compact JSON with ensure_ascii=True.
  return JSON.stringify(value,(_key,child: unknown)=> {
    if(!child || typeof child!=='object' || Array.isArray(child)) return child;
    const row=child as Record<string,unknown>;
    return Object.fromEntries(Object.keys(row).sort().map(k=>[k,row[k]]));
  })?.replace(/[\u007f-\uffff]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
}
function id(value: string) { return ID.test(value); }
function native(n: Native, name: string, attrs: string) {
  return keys(n,'attrs,children,qname,tail,text') && n.qname===U+name &&
    keys(n.attrs,attrs) && Array.isArray(n.children);
}

/** Projects detached, independently pinned paragraph evidence, not a complete Note or owner. */
export function projectPinnedAppendixInertRefParagraphs(raw: Uint8Array, pin: Pin): readonly Paragraph[] {
  need(pin.profile==='detached-indent4-inert-usc-notes-v1' &&
    exactPublisherEdition(pin.edition) &&
    /^usc[0-9]{2}[aA]\.xml$/.test(pin.memberName) &&
    [pin.memberSha256,pin.receiptSha256,pin.nativeObservationSha256,pin.wholeLaneNativeWireSha256].every(h=>SHA.test(h)) &&
    [pin.owner,pin.parentId,pin.wrapperId,pin.noteId].every(id) &&
    pin.ordinal.length===4 && pin.ordinal.every(n=>Number.isSafeInteger(n)&&n>0) &&
    Number.isSafeInteger(pin.wrapperSlot)&&pin.wrapperSlot>0 &&
    Number.isSafeInteger(pin.noteSlot)&&pin.noteSlot>0 &&
    Number.isSafeInteger(pin.wholeLaneNativeWireBytes)&&pin.wholeLaneNativeWireBytes>0 &&
    raw.byteLength>0 && raw.byteLength<=8192 &&
    createHash('sha256').update(raw).digest('hex')===pin.receiptSha256,'Unbound Appendix ref receipt');
  const wire=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(raw);
  need(wire.endsWith('\n') && !wire.slice(0,-1).includes('\n'),'Malformed Appendix ref receipt frame');
  const e=JSON.parse(wire) as Evidence;
  need(asciiCanonical(e)+'\n'===wire,'Noncanonical Appendix ref evidence');
  const title='/us/usc/t'+pin.memberName.slice(3,-4).replace(/^0/,'').toLowerCase();
  need(keys(e,'nativeObservationSha256,ordinal,owner,parent,refParagraphs,roster,typedAdmission,wholeLaneNativeWireBytes,wholeLaneNativeWireSha256,wrapperId,wrapperSlot') &&
    e.typedAdmission===false && e.owner===pin.owner &&
    same(e.ordinal,pin.ordinal) && e.wrapperId===pin.wrapperId && e.wrapperSlot===pin.wrapperSlot &&
    e.nativeObservationSha256===pin.nativeObservationSha256 && e.wholeLaneNativeWireSha256===pin.wholeLaneNativeWireSha256 &&
    e.wholeLaneNativeWireBytes===pin.wholeLaneNativeWireBytes && keys(e.parent,'attrs,qname') &&
    e.parent.qname===U+'title' && keys(e.parent.attrs,'id,identifier') &&
    e.parent.attrs.id===pin.parentId && e.parent.attrs.identifier===pin.parentIdentifier &&
    pin.parentIdentifier.startsWith(title+'/courtRules/') &&
    Array.isArray(e.roster) && e.roster.length>0 && e.roster.length<=8 &&
    new Set(e.roster.map(n=>n.noteId)).size===e.roster.length,
    'Wrong Appendix ref owner or role');
  const note=e.roster[pin.noteSlot-1];
  need(note && note.noteId===pin.noteId && note.topic==='miscellaneous' &&
    same(note.slot,[pin.wrapperSlot,pin.noteSlot]) && Array.isArray(note.paragraphSlots),
    'Wrong Appendix ref Note');
  need(Array.isArray(e.refParagraphs) && e.refParagraphs.length>0 &&
    e.refParagraphs.length<=5 && e.refParagraphs.length===pin.orderedParagraphs.length &&
    pin.orderedParagraphs.every((p,i)=>Number.isSafeInteger(p.slot)&&p.slot>=2 &&
      (i===0 || p.slot>pin.orderedParagraphs[i-1]!.slot)),
    'Wrong Appendix ref paragraph roster');
  let count=0;
  return e.refParagraphs.map<Paragraph>((row,i)=>{
    const spec=pin.orderedParagraphs[i]!;
    const scope=[pin.wrapperSlot,pin.noteSlot,spec.slot];
    const p=row.paragraph;
    need(keys(row,'noteId,paragraph,paragraphSlot,refSlots') && row.noteId===pin.noteId &&
      same(row.paragraphSlot,scope) && note.paragraphSlots.includes(spec.slot) &&
      native(p,'p','class,style') && p.attrs.class==='indent4 firstIndent-4' &&
      p.attrs.style==='-uslm-lc:I36' && typeof p.text==='string' && p.text.startsWith('\u2001') &&
      p.tail==='\n' && p.children.length>=1 && p.children.length<=5 &&
      p.children.length===spec.locators.length &&
      same(row.refSlots,p.children.map((_,idx)=>[...scope,idx+1])),
      'Wrong Appendix ref paragraph shape or placement');
    const children: (Text|Inert)[]=[{text:p.text}];
    p.children.forEach((ref,idx)=>{
      const href=ref.attrs.href;
      need(native(ref,'ref','href') && ref.children.length===0 &&
        typeof href==='string' && href===spec.locators[idx] &&
        (simple.test(href)||opaqueRange.test(href)) &&
        typeof ref.text==='string' && ref.text.trim() && (ref.tail===null || typeof ref.tail==='string') &&
        ++count<=5,'Wrong Appendix inert native ref');
      children.push({tag:'span',attrs:{'data-source-locator':href},children:[{text:ref.text}]});
      if(ref.tail!==null) children.push({text:ref.tail});
    });
    return {tag:'p',attrs:{},children};
  });
}
