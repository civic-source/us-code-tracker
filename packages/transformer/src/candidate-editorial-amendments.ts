/** Typed candidate-only profile for exactly one editorial heading and one ordered Amendments note. */
import { createHash } from 'node:crypto';
import { admitOrderedAmendments } from './candidate-ordered-amendments.js';
import type { OrderedAmendments, OrderedAmendmentsProof } from './candidate-ordered-amendments.js';

type EditorialHeading = {
  id:string; topic:'editorialNotes'; publisherRole:'crossHeading';
  heading:{level:3;text:'Editorial Notes';strong:true};
};
type WrapperProof = { wrapperSha256:string; editorialHeadingId:string; child:OrderedAmendmentsProof };
const digest=/^[a-f0-9]{64}$/;
const id=/^id[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const hash=(data:Uint8Array)=>createHash('sha256').update(data).digest('hex');
function need(ok:unknown,description:string):asserts ok {
  if(!ok)throw Error('editorial Amendments wrapper: '+description);
}
function keys(x:unknown,names:string):boolean {
  return x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')===names;
}
/** Trusted proof separately pins source wrapper and selected child. Never issue a proof from the caller's own mutated wire. */
export function admitEditorialAmendmentsWrapper(raw:Uint8Array, proof:WrapperProof):{
  owner:string;wrapper:string;notes:[EditorialHeading,OrderedAmendments];
} {
  need(raw.byteLength>0&&raw.byteLength<=208*1024&&keys(proof,'child,editorialHeadingId,wrapperSha256')
    &&typeof proof.wrapperSha256==='string'&&digest.test(proof.wrapperSha256)&&hash(raw)===proof.wrapperSha256,'wrapper pin');
  const t=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(raw);
  const v=JSON.parse(t);
  need(keys(v,'edition,identifier,memberSha256,notes,owner,wrapper')&&JSON.stringify(v)===t,'wrapper fields or canonical JSON');
  // All shared scope fields must exactly match the independently verified #488 child proof.
  for(const k of ['edition','identifier','memberSha256','owner','wrapper'] as const) {
    need(typeof v[k]==='string'&&v[k]===proof.child[k],'wrapper identity '+k);
  }
  need(Array.isArray(v.notes)&&v.notes.length===2,'exact complete ordered two-note roster');
  const [heading,amendment]=v.notes;
  need(keys(heading,'heading,id,publisherRole,topic')&&typeof proof.editorialHeadingId==='string'
    &&id.test(proof.editorialHeadingId)&&heading.id===proof.editorialHeadingId
    &&![proof.child.owner,proof.child.wrapper,proof.child.note].includes(heading.id)
    &&heading.topic==='editorialNotes'&&heading.publisherRole==='crossHeading','publisher editorial role or identity');
  need(keys(heading.heading,'level,strong,text')&&heading.heading.level===3&&heading.heading.strong===true
    &&heading.heading.text==='Editorial Notes','exact native Editorial Notes title');
  const child=admitOrderedAmendments(new TextEncoder().encode(JSON.stringify(amendment)),proof.child);
  return {owner:v.owner,wrapper:v.wrapper,notes:[heading,child]};
}
