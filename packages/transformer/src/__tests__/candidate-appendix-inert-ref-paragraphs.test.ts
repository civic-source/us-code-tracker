import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { projectPinnedAppendixInertRefParagraphs as project } from '../candidate-appendix-inert-ref-paragraphs.js';

const sha=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');
const sourceSha='6b42833f474d40a79b1fecad3a9ae06dc556ad3e432acebe534fa9eff1612943';
const oracleSha='29bbcf5d2fadfc44a790f2bd78d75a59a01215d8dc34da7f9937333b88105403';
const load=(name:string,len:number,digest:string)=>{
  const raw=readFileSync(new URL('./fixtures/'+name,import.meta.url));
  expect(raw.byteLength).toBe(len);
  expect(sha(raw)).toBe(digest);
  return raw;
};
type Atom = {kind:'text';text:string}|{kind:'inert-locator';locator:string;text:string};
type Fixture = { expected:{atoms:Atom[];paragraphSlot:number[];sourceOuterTail:string}[];
  readback:{activeLinks:number;inertReferenceTag:string;paragraphTag:string};
  source:{owner:string;noteId:string;wrapperSlot:number;receiptSha256:string;receiptBytes:number;
    nativeObservationSha256:string;wholeLaneNativeWireSha256:string}; typedAdmission:boolean;releaseEligible:boolean };
type Mutation = { owner:string; refParagraphs:{paragraphSlot:number[];paragraph:{
  text:string;tail:string;children:{qname:string;attrs:Record<string,string>;text:string;tail:string}[];
}}[] };

function exact() {
  const raw=load('crim-rule27-ref-native.json',3167,sourceSha);
  const oracle=JSON.parse(load('crim-rule27-ref-expected.json',2333,oracleSha).toString('utf8')) as Fixture;
  expect(oracle.source.receiptSha256).toBe(sourceSha);
  expect(oracle.source.receiptBytes).toBe(raw.byteLength);
  expect(oracle.typedAdmission).toBe(false);
  expect(oracle.releaseEligible).toBe(false);
  expect(oracle.expected).toHaveLength(3);
  expect(oracle.expected.map(p=>p.sourceOuterTail)).toEqual(['\n','\n','\n']);
  const pin:Parameters<typeof project>[1]={
    profile:'detached-indent4-inert-usc-notes-v1',edition:'Online@119-154',
    memberName:'usc18a.xml',memberSha256:'fcc5809f248e3b1cea51546bf65c2d961b2c5bf4ca567a76012f64aa38e6eda1',
    receiptSha256:sourceSha,owner:oracle.source.owner,ordinal:[2,8,10,10],
    parentId:'id99fd6f50-f24e-11f1-841c-9e54cabf3cf6',parentIdentifier:'/us/usc/t18a/courtRules/Crim/tVI',
    wrapperId:'id99ffe0c1-f24e-11f1-841c-9e54cabf3cf6',wrapperSlot:oracle.source.wrapperSlot,
    nativeObservationSha256:oracle.source.nativeObservationSha256,
    wholeLaneNativeWireSha256:oracle.source.wholeLaneNativeWireSha256,wholeLaneNativeWireBytes:16503,
    noteId:oracle.source.noteId,noteSlot:1,
    orderedParagraphs:oracle.expected.map(p=>({slot:p.paragraphSlot[2]!,
      locators:p.atoms.flatMap(a=>a.kind==='inert-locator'?[a.locator]:[])})),
  };
  return { raw,oracle,pin };
}

function edit(raw:Uint8Array,change:(j:Mutation)=>void) {
  const j=JSON.parse(Buffer.from(raw).toString('utf8')) as Mutation;
  change(j);
  return Buffer.from(JSON.stringify(j,(_k,v:unknown)=>{
    if(!v || typeof v!=='object' || Array.isArray(v)) return v;
    const x=v as Record<string,unknown>;
    return Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]]));
  }).replace(/[\u007f-\uffff]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))+'\n','ascii');
}

test('three exact source paragraphs become only independently expected inert p nodes in order',()=>{
  const {raw,oracle,pin}=exact();
  const actual=project(raw,pin);
  expect(oracle.readback.activeLinks).toBe(0);
  expect(actual).toEqual(oracle.expected.map(p=>({tag:oracle.readback.paragraphTag,attrs:{},
    children:p.atoms.map(a=>a.kind==='text'?{text:a.text}:{
      tag:oracle.readback.inertReferenceTag,attrs:{'data-source-locator':a.locator},children:[{text:a.text}],
    }),
  })));
  expect(actual.every(p=>p.children[0] && 'text' in p.children[0] && p.children[0].text.startsWith('\u2001'))).toBe(true);
  expect(actual[1]?.children[2]).toEqual({text:'6; '});
});

test('same-visible foreign target and ASCII range rewrite refuse even under coherent synthetic receipt hashes',()=>{
  const {raw,pin}=exact();
  const wrong=edit(raw,e=>{e.refParagraphs[0]!.paragraph.children[0]!.attrs.href=pin.orderedParagraphs[2]!.locators[0]!;});
  expect(()=>project(wrong,pin)).toThrow('Unbound Appendix ref receipt');
  expect(()=>project(wrong,{...pin,receiptSha256:sha(wrong)})).toThrow('Wrong Appendix inert native ref');
  const range=pin.orderedParagraphs[1]!.locators[0]!;
  const dash=range.replace('\u2013','-');
  expect(dash).not.toBe(range);
  const normalized=edit(raw,e=>{e.refParagraphs[1]!.paragraph.children[0]!.attrs.href=dash;});
  const synthetic=pin.orderedParagraphs.map((p,i)=>i!==1?p:{...p,locators:[dash,...p.locators.slice(1)]});
  expect(()=>project(normalized,{...pin,receiptSha256:sha(normalized),orderedParagraphs:synthetic}))
    .toThrow('Wrong Appendix inert native ref');
});

test('same-count source roles, namespace, and exact leading separator cannot be substituted',()=>{
  const {raw,pin}=exact();
  for(const change of [
    (e:Mutation)=>{e.refParagraphs[0]!.paragraphSlot[1]=2;},
    (e:Mutation)=>{e.refParagraphs[0]!.paragraph.children[0]!.qname='{urn:foreign}ref';},
    (e:Mutation)=>{e.refParagraphs[0]!.paragraph.children[0]!.qname='{http://xml.house.gov/schemas/uslm/1.0}a';},
    (e:Mutation)=>{e.refParagraphs[0]!.paragraph.text=e.refParagraphs[0]!.paragraph.text.replace('\u2001',' ');},
  ]) {
    const wrong=edit(raw,change);
    expect(sha(wrong)).not.toBe(sourceSha);
    expect(()=>project(wrong,{...pin,receiptSha256:sha(wrong)})).toThrow(/Wrong Appendix (?:ref paragraph|inert native ref)/);
  }
});

test('supports publisher edition exclusions without rewriting the edition or changing projection',()=>{
  // The receipt does not carry an edition. These validate only the separately
  // supplied pin grammar, not the old sample's provenance in another edition.
  const {raw,pin}=exact();
  const legacy=project(raw,pin);
  for(const edition of ['Online@119-162not155','Online@119-162not154and155','Online@119-162not162','Online@119-99999not1and99999'] as const) {
    expect(project(raw,{...pin,edition})).toEqual(legacy);
  }
  for(const edition of [
    'Online@119-162not','Online@119-162not0155','Online@119-162not155and',
    'Online@119-162and155','Online@119-162not155and0154','Online@119-162not155\n',
    'Online@119-162not155,154','Online@119-162 not155',' Online@119-162',undefined,null,
    'Online@119-162not155and155','Online@119-162not155and154','Online@119-162not163',
    'Online@119-162not9999999999999','Online@119-100000','Online@119-99999not1and100000',
  ]) {
    expect(()=>project(raw,{...pin,edition:edition as typeof pin.edition})).toThrow('Unbound Appendix ref receipt');
  }
});
