/** Candidate-only detached owner Notes producer. It neither reads XML nor issues custody. */
import { createHash } from 'node:crypto';
import { projectOrderedNotesChildren } from './candidate-typed-notes.js';

type SourceNote = ReturnType<typeof projectOrderedNotesChildren>['notes'][number];
type DerivationNote = Omit<SourceNote, 'paragraph' | 'topic'> & {
  topic: 'derivation';
  paragraphs: [NonNullable<SourceNote['paragraph']>];
};
export type CandidateNativeParagraphNotesDocument = Readonly<{
  owner: string; identifier: string; edition: string; memberSha256: string; inventorySha256: string;
  chapterIdentifier: string; chapterId: string; titleId: string;
  wrapper: string; wrapperSlot: number; notes: readonly [DerivationNote];
}>;
type Obj = Record<string, unknown>;
const H = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
const UUID = /^id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const SHA = /^[0-9a-f]{64}$/u;
const XML_S = /^[ \t\r\n]*$/u;
const roles = ['num','heading','content','sourceCredit','notes'] as const;
function need(v: unknown, why: string): asserts v { if (!v) throw new Error(why); }
function obj(v: unknown): v is Obj { return !!v && typeof v === 'object' && !Array.isArray(v); }
const match = (r: RegExp, v: unknown): v is string => typeof v === 'string' && r.exec(v)?.[0] === v;
function keys(v: unknown, names: string): v is Obj {
  return obj(v) && Object.keys(v).sort().join(' ') === names.split(' ').sort().join(' ');
}
function wire(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(wire).join(',') + ']';
  if (obj(v)) return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + wire(v[k])).join(',') + '}';
  const s=JSON.stringify(v); need(s!==undefined,'unsupported detached Notes wire value'); return s;
}
function open(raw: string, pin: unknown, cap: number, why: string): unknown {
  need(typeof raw==='string' && 0<Buffer.byteLength(raw) && Buffer.byteLength(raw)<=cap &&
       match(SHA,pin) && H(raw)===pin,why);
  try {
    const v:unknown=JSON.parse(raw);
    need(wire(v)===raw,why);
    return v;
  } catch { throw new Error(why); }
}
const slot = (v: unknown): v is number => typeof v==='number' && Number.isSafeInteger(v) && v>=0 && v<=2048;

/** The caller supplies an independently pinned proof and the corresponding
 * already-custodied detached source owner frame. Exact byte/role comparison
 * here is deliberately not evidence that either input came from OLRC. */
export function projectDetachedNativeDerivationNotes(
  frameRaw: string, proofRaw: string, expectedProofSha256: string,
) {
  const p = open(proofRaw,expectedProofSha256,8*1024,'independent detached Notes proof differs');
  const scope = 'sourceReceiptSha256 edition memberSha256 inventorySha256 titleId chapterId chapterIdentifier ' +
    'owner identifier sourceOrdinal ownerPath';
  need(keys(p,'schema profile ownerFrameSha256 wrapper noteId creditId wrapperSlot projectionSha256 directRoles '+scope) &&
    p.schema==='usct.private-detached-native-paragraph-proof/v1' && p.profile==='act-stat-derivation-v1' &&
    match(/^PL [1-9]\d*-[1-9]\d*(?:not[1-9]\d*(?:and[1-9]\d*)*)?$/u,p.edition) &&
    match(/^\/us\/usc\/t[1-9]\d*\/ch[1-9]\d*$/u,p.chapterIdentifier) &&
    match(/^\/us\/usc\/t[1-9]\d*\/s[1-9]\d*$/u,p.identifier) &&
    p.identifier.split('/s')[0]===p.chapterIdentifier.split('/ch')[0] &&
    match(UUID,p.titleId) && match(UUID,p.chapterId) && match(UUID,p.owner) &&
    match(UUID,p.creditId) && match(UUID,p.wrapper) && match(UUID,p.noteId) &&
    new Set([p.titleId,p.chapterId,p.owner,p.creditId,p.wrapper,p.noteId]).size===6 &&
    match(SHA,p.sourceReceiptSha256) && match(SHA,p.memberSha256) && match(SHA,p.inventorySha256) &&
    match(SHA,p.projectionSha256) && slot(p.sourceOrdinal) &&
    Array.isArray(p.ownerPath) && p.ownerPath.length===2 && p.ownerPath.every(slot) &&
    p.wrapperSlot===4 && wire(p.directRoles)===wire(roles), 'independent detached Notes scope differs');
  const f=open(frameRaw,p.ownerFrameSha256,64*1024,'detached Notes frame bytes differ');
  need(keys(f,'schema element '+scope) && f.schema==='usct.private-detached-native-owner-frame/v1' &&
    scope.split(' ').every(k=>wire(f[k])===wire(p[k])), 'observed detached owner scope differs');
  const owner=f.element;
  need(keys(owner,'section :@') && keys(owner[':@'],'@_id @_identifier') &&
    owner[':@']['@_id']===p.owner && owner[':@']['@_identifier']===p.identifier &&
    Array.isArray(owner.section) && owner.section.length<=32,'unsupported detached statutory owner');
  const children: unknown[]=[];
  for(const atom of owner.section) {
    if(keys(atom,'#text')) {need(match(XML_S,atom['#text']),'non-whitespace direct owner text');continue;}
    children.push(atom);
  }
  need(children.length===roles.length && children.every((v,i)=>
    obj(v) && (keys(v,roles[i]!) || keys(v,roles[i]!+' :@')) && Array.isArray(v[roles[i]!])),
  'unqualified detached owner direct role geometry');
  const credit=children[3];
  need(keys(credit,'sourceCredit :@') && keys(credit[':@'],'@_id') && credit[':@']['@_id']===p.creditId,
    'detached source Credit identity differs');
  // Reuse the protected structural parser and its literal/punctuation/locator
  // grammar. Do not rebuild a native document from rendered markup or prose.
  const picked=projectOrderedNotesChildren(children);
  const note=picked.notes[0];
  need(picked.wrapper===p.wrapper && picked.notes.length===1 && note?.topic==='derivation' &&
    note.id===p.noteId && note.paragraph!==null,'detached Derivation group differs');
  const {paragraph,...group}=note;
  const groups: [DerivationNote] = [{...group,topic:'derivation',paragraphs:[paragraph]}];
  need(H(JSON.stringify({wrapper:picked.wrapper,notes:groups}))===p.projectionSha256,
    'independent literal Derivation Notes projection differs');
  const document: CandidateNativeParagraphNotesDocument = {
    owner:p.owner,identifier:p.identifier,edition:p.edition,memberSha256:p.memberSha256,
    chapterIdentifier:p.chapterIdentifier,chapterId:p.chapterId,wrapper:picked.wrapper,notes:groups,
    titleId:p.titleId,wrapperSlot:p.wrapperSlot,inventorySha256:p.inventorySha256,
  };
  return {schema:'usct.private-detached-native-derivation-projection/v1',document,
    observationOnly:true,originalSourceReverified:false,candidateOnly:true,stageEligible:false,
    searchEligible:false,releaseEligible:false} as const;
}
