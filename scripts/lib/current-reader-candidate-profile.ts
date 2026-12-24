/** Dry-run candidate profile binding only: not a public renderer selector or release approval.
 * External caller must independently authenticate the exact reviewed binding and context.
 * No environment, frontmatter, defaults, filesystem or self-issued authority. */
import { createHash } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { LITERAL_CURRENT_PROFILE } from '../../apps/web/src/lib/anchored-entry.js';

const KEYS=['schema','profile','candidateDataCommitSha','candidateDataTag','candidateManifestDigest',
  'sourceInventorySha256','routeManifestSha256','rendererRecipeSha256','candidateOnly','releaseAuthority'] as const;
const SCHEMA='usct.current-reader-candidate-profile-binding/v1';
const sha=/^[0-9a-f]{64}$/u,commit=/^[0-9a-f]{40}$/u,tag=/^pl-[1-9][0-9]*-[1-9][0-9]*(?:not[1-9][0-9]*)?$/u;
const full=(pattern:RegExp,value:unknown):value is string=>typeof value==='string'&&pattern.exec(value)?.[0]===value;
function held():never{throw new Error('Current reader candidate profile binding held');}
export interface CurrentRendererCandidateContext {
  candidateDataCommitSha:string;candidateDataTag:string;candidateManifestDigest:string;
  sourceInventorySha256:string;routeManifestSha256:string;rendererRecipeSha256:string;
}
export type CurrentRendererCandidateBinding=Readonly<CurrentRendererCandidateContext&{
  schema:typeof SCHEMA;profile:typeof LITERAL_CURRENT_PROFILE;candidateOnly:true;releaseAuthority:false;
}>;
function digest(raw:Buffer):string{return createHash('sha256').update(raw).digest('hex');}
export function reviewedCurrentRendererCandidateBinding(raw:Buffer, independentPin:string,
  expected:Readonly<CurrentRendererCandidateContext>):CurrentRendererCandidateBinding {
  if(!Buffer.isBuffer(raw)||raw.length<1||raw.length>4096||!full(sha,independentPin)||digest(raw)!==independentPin)held();
  let parsed:unknown;
  try{parsed=JSON.parse(raw.toString('utf8'));}catch{held();}
  if(!parsed||typeof parsed!=='object'||Array.isArray(parsed)||Object.keys(parsed).length!==KEYS.length||
      !KEYS.every(k=>Object.hasOwn(parsed,k)))held();
  const p=parsed as Record<string,unknown>;
  const values=KEYS.map(k=>p[k]);
  const canonical=Buffer.from(JSON.stringify(Object.fromEntries(KEYS.map((k,i)=>[k,values[i]])))+'\n');
  if(!raw.equals(canonical)||p.schema!==SCHEMA||p.profile!==LITERAL_CURRENT_PROFILE||
      p.candidateOnly!==true||p.releaseAuthority!==false||
      !full(commit,p.candidateDataCommitSha)||!full(tag,p.candidateDataTag)||
      !full(sha,p.candidateManifestDigest)||!full(sha,p.sourceInventorySha256)||
      !full(sha,p.routeManifestSha256)||!full(sha,p.rendererRecipeSha256))held();
  if(expected.candidateDataCommitSha!==p.candidateDataCommitSha||expected.candidateDataTag!==p.candidateDataTag||
      expected.candidateManifestDigest!==p.candidateManifestDigest||expected.sourceInventorySha256!==p.sourceInventorySha256||
      expected.routeManifestSha256!==p.routeManifestSha256||expected.rendererRecipeSha256!==p.rendererRecipeSha256)held();
  return Object.freeze(p) as CurrentRendererCandidateBinding;
}
