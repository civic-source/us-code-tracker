/** Candidate-only adapter after source extraction/namespace verification, before flattening to Markdown. */
import { createHash } from 'node:crypto';
import { projectCandidateMixedContentProse } from './candidate-mixed-content-prose.js';
import { adaptAdmittedNumberedProseSlot } from './candidate-private-list-forest.js';

const MAX_OWNERS = 64;
const MAX_EVENTS = 256;
const MAX_PROJECTION_BYTES = 256 * 1024;
const PIN = /^[a-f0-9]{64}$/;
const ID = /^id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const USLM = 'http://xml.house.gov/schemas/uslm/1.0';
const ROLES = new Set(['subsection', 'paragraph', 'subparagraph', 'clause', 'subclause']);
type Raw = Record<string, unknown>;
type Slot = {role:string;ownerId:string;identifier:string;marker:string;ordinal:number;contentOrdinal:number};
type Row = {sectionId:string;sectionIdentifier:string;extentSha256:string;slot:Slot;projectedSha256:string};

/** The caller has verified each extent against the original member and effective inherited QName namespace. */
export type PreparedProseTitle = {
  edition:string;titleIdentifier:string;memberSha256:string;
  scopes: readonly {extentSha256:string; namespace:string;section:unknown}[];
};

function requireThat(x:unknown,message:string):asserts x {
  if (!x) throw new Error('Candidate mixed prose: ' + message);
}

function obj(x:unknown):Raw {
  requireThat(x !== null && typeof x==='object' && !Array.isArray(x),'expected ordered object');
  return x as Raw;
}

function keys(x:unknown,...names:string[]):boolean {
  const y=obj(x);
  return Object.keys(y).length===names.length && names.every(n=>Object.hasOwn(y,n));
}

const h=(x:string)=>createHash('sha256').update(x).digest('hex');
const pin=(v:unknown):v is string=>typeof v==='string' && PIN.test(v);
const authorityId=(v:unknown):v is string=>typeof v==='string' && ID.test(v);
const ordinal=(v:unknown):v is number=>typeof v==='number' && Number.isSafeInteger(v) && v>=0 && v<MAX_EVENTS;
const allowedNamespace=(attrs:Raw)=>attrs['@_xmlns']===undefined || attrs['@_xmlns']===USLM;

function parsedElement(node:unknown,role:string):{children:unknown[];attrs:Raw} {
  const x=obj(node);
  requireThat((keys(x,role) || keys(x,role,':@')) && Array.isArray(x[role])
    && x[role].length<=MAX_EVENTS,'wrong effective source QName or scope bound');
  const attrs=x[':@']===undefined ? {} : obj(x[':@']);
  requireThat(allowedNamespace(attrs),'wrong effective namespace');
  return {children:x[role],attrs};
}

function elementAt(children:unknown[],index:number):unknown {
  const nodes=children.filter(node=>{
    const raw=obj(node);
    if (!Object.hasOwn(raw,'#text')) return true;
    requireThat(keys(raw,'#text') && typeof raw['#text']==='string','ambiguous source text event');
    return false;
  });
  requireThat(index<nodes.length,'missing physical source ordinal');
  return nodes[index];
}

function readRow(input:unknown,title:string):Row {
  const row=obj(input);
  const slot=obj(row.slot);
  requireThat(keys(row,'sectionId','sectionIdentifier','extentSha256','slot','projectedSha256')
    && authorityId(row.sectionId) && typeof row.sectionIdentifier==='string'
    && new RegExp('^'+title+'/s[1-9][0-9]*$').test(row.sectionIdentifier)
    && pin(row.extentSha256) && pin(row.projectedSha256), 'wrong independent section scope');
  requireThat(keys(slot,'role','ownerId','identifier','marker','ordinal','contentOrdinal')
    && typeof slot.role==='string' && ROLES.has(slot.role) && authorityId(slot.ownerId) && slot.ownerId!==row.sectionId
    && typeof slot.marker==='string' && /^\([A-Za-z0-9]{1,8}\)$/.test(slot.marker)
    && slot.identifier===row.sectionIdentifier+'/'+slot.marker.slice(1,-1)
    && ordinal(slot.ordinal) && ordinal(slot.contentOrdinal), 'wrong independent slot scope');
  return {sectionId:row.sectionId,sectionIdentifier:row.sectionIdentifier,extentSha256:row.extentSha256,
    slot:{role:slot.role,ownerId:slot.ownerId,identifier:slot.identifier,marker:slot.marker,
      ordinal:slot.ordinal,contentOrdinal:slot.contentOrdinal},projectedSha256:row.projectedSha256};
}

/** Root trust pins come from a separately verified publisher-source issuer, not the projector or DOM. */
export function projectPreparedMixedContentTitle(
  prepared: PreparedProseTitle, rawAuthority:string, pinnedAuthority:{authoritySha256:string;memberSha256:string},
) {
  requireThat(pin(pinnedAuthority.authoritySha256) && pin(pinnedAuthority.memberSha256)
    && prepared.memberSha256===pinnedAuthority.memberSha256 && /^PL [0-9]+-[0-9]+$/.test(prepared.edition)
    && /^\/us\/usc\/t[1-9][0-9]*$/.test(prepared.titleIdentifier)
    && Array.isArray(prepared.scopes) && prepared.scopes.length>0 && prepared.scopes.length<=MAX_OWNERS
    && Buffer.byteLength(rawAuthority)<=64*1024 && h(rawAuthority)===pinnedAuthority.authoritySha256,
    'untrusted prepared member or authority bytes');
  const authority=obj(JSON.parse(rawAuthority) as unknown);
  requireThat(JSON.stringify(authority)===rawAuthority && keys(authority,'schema','edition','titleIdentifier','memberSha256','rows')
    && authority.schema==='usct.candidate-mixed-content-slots/v1' && authority.edition===prepared.edition
    && authority.titleIdentifier===prepared.titleIdentifier && authority.memberSha256===prepared.memberSha256
    && Array.isArray(authority.rows) && authority.rows.length===prepared.scopes.length, 'untrusted scoped roster');
  const seen=new Set<string>();
  const census={matched:0,held:0,unclaimed:0};
  let projectionBytes=0;
  const outcomes=authority.rows.map((input:unknown,index:number)=>{
    const row=readRow(input,prepared.titleIdentifier);
    const supplied=prepared.scopes[index]!;
    const slot=row.slot;
    requireThat(supplied.namespace===USLM && row.extentSha256===supplied.extentSha256 && !seen.has(slot.ownerId),
      'wrong captured extent, namespace, or duplicate slot');
    seen.add(slot.ownerId);
    const section=parsedElement(supplied.section,'section');
    requireThat(section.attrs['@_id']===row.sectionId && section.attrs['@_identifier']===row.sectionIdentifier,
      'wrong original section owner');
    const parent=parsedElement(elementAt(section.children,slot.ordinal),slot.role);
    requireThat(parent.attrs['@_id']===slot.ownerId && parent.attrs['@_identifier']===slot.identifier,
      'wrong numbered owner or ordinal');
    const num=parsedElement(elementAt(parent.children,0),'num');
    requireThat(num.attrs['@_value']===slot.marker.slice(1,-1) && num.children.length===1
      && keys(num.children[0],'#text') && obj(num.children[0])['#text']===slot.marker, 'wrong original numbered marker');
    const content=elementAt(parent.children,slot.contentOrdinal);
    parsedElement(content,'content');
    const outcome=projectCandidateMixedContentProse(content,slot.role);
    const projected=JSON.stringify(outcome);
    projectionBytes+=Buffer.byteLength(projected);
    requireThat(projectionBytes<=MAX_PROJECTION_BYTES,'bounded title projection');
    requireThat(h(projected)===row.projectedSha256,'independent ordered role/digest mismatch');
    const identity={sectionId:row.sectionId,identifier:slot.identifier,ownerId:slot.ownerId};
    if (outcome.status==='not-applicable') {
      census.unclaimed++;
      return {...identity,status:'unclaimed' as const,reason:outcome.reason};
    }
    if (outcome.status==='held') {
      census.held++;
      return {...identity,status:'held' as const,reason:outcome.reason,childOrdinal:outcome.childOrdinal};
    }
    census.matched++;
    const nodes=adaptAdmittedNumberedProseSlot(row.sectionIdentifier,{
      id:slot.ownerId,identifier:slot.identifier,marker:slot.marker,anchor:'subsec-'+slot.marker.slice(1,-1),
    },outcome.paragraphs.map(row=>row.block));
    return {...identity,status:'matched' as const,source:outcome.paragraphs,nodes};
  });
  return {candidateOnly:true as const,releaseEligible:false as const,census,outcomes};
}
