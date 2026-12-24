/** First legacy-v1 -> literal-v2 publication identity proposal.
 * Dry-run only. Does not issue an accepted receipt or change a live renderer selector.
 * Trusted inputs must be independently authenticated before calling. */
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { PublicationReceiptSchema } from '@civic-source/types';
import { reviewedCurrentRendererCandidateBinding, type CurrentRendererCandidateContext } from './current-reader-candidate-profile.js';

const PROPOSAL='usct.current-reader-publication-receipt-proposal/v2' as const;
const SHA=/^[0-9a-f]{64}$/u;
const TAG=/^pl-[1-9][0-9]{0,2}-[1-9][0-9]{0,4}(?:not[1-9][0-9]{0,4}(?:and[1-9][0-9]{0,4})*)?$/u;
const full=(p:RegExp,v:unknown):v is string=>typeof v==='string'&&p.exec(v)?.[0]===v;
const H=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const wire=(v:unknown)=>Buffer.from(JSON.stringify(v)+'\n');
function held():never{throw new Error('Current reader publication proposal held');}

export interface LegacyPublicationPredecessor {
  receiptSha256:string;publicationId:string;acceptedDataCommitSha:string;acceptedDataTag:string;
}
function exactLegacy(raw:Buffer, expected:Readonly<LegacyPublicationPredecessor>) {
  if(!Buffer.isBuffer(raw)||raw.length<1||raw.length>32768||!full(SHA,expected.receiptSha256)||H(raw)!==expected.receiptSha256)held();
  let data:unknown;
  try{data=JSON.parse(raw.toString('utf8'));}catch{held();}
  const parsed=PublicationReceiptSchema.safeParse(data);
  if(!parsed.success)held();
  const p=parsed.data;
  // Existing promotion writer's exact v1 serialization; don't let a stripped unknown
  // profile, missing version/default or duplicate JSON property be read as legacy.
  if(!raw.equals(Buffer.from(JSON.stringify(p,null,2)+'\n'))||
      p.schemaVersion!=='usct.publication-receipt/v1'||p.validationPassed!==true||p.requiredScopesComplete!==true||
      p.acceptedDataCommitSha!==p.trackerSubmodulePinSha||!full(TAG,p.acceptedDataTag)||
      !full(/^[0-9a-f]{40}$/u,p.acceptedDataCommitSha)||!full(/^[0-9a-f]{40}$/u,p.trackerBuildCommitSha)||
      !full(SHA,p.manifestDigest)||
      p.publicationId!==`pub-${p.acceptedDataTag}-${p.acceptedDataCommitSha.slice(0,12)}`||
      p.publicationId!==expected.publicationId||p.acceptedDataCommitSha!==expected.acceptedDataCommitSha||
      p.acceptedDataTag!==expected.acceptedDataTag||
      (p.predecessorPublicationId===undefined)!==(p.predecessorDataCommitSha===undefined)||
      (p.predecessorPublicationId!==undefined&&(!p.predecessorPublicationId||!p.predecessorPublicationId.endsWith('-'+p.predecessorDataCommitSha!.slice(0,12))))||
      p.predecessorPublicationId===p.publicationId||p.predecessorDataCommitSha===p.acceptedDataCommitSha)held();
  return p;
}

export function proposeLiteralPublicationReceipt(input:{
  bindingRaw:Buffer;independentBindingSha256:string;candidate:Readonly<CurrentRendererCandidateContext>;
  legacyReceiptRaw:Buffer;independentPredecessor:Readonly<LegacyPublicationPredecessor>;
}) {
  const b=reviewedCurrentRendererCandidateBinding(input.bindingRaw,input.independentBindingSha256,input.candidate);
  const p=exactLegacy(input.legacyReceiptRaw,input.independentPredecessor);
  // First migration only: require a distinct candidate data commit AND release tag.
  // No same-data renderer-only promotion through the legacy idempotence/predecessor path.
  if(!full(TAG,b.candidateDataTag)||p.acceptedDataCommitSha===b.candidateDataCommitSha||p.acceptedDataTag===b.candidateDataTag)held();
  const profileIdentity={schema:'usct.current-reader-publication-identity/v2',candidateDataCommitSha:b.candidateDataCommitSha,
    candidateDataTag:b.candidateDataTag,profile:b.profile,rendererRecipeSha256:b.rendererRecipeSha256,
    bindingSha256:input.independentBindingSha256};
  const publicationId=`pub-v2-${b.candidateDataTag}-${H(wire(profileIdentity))}`;
  if(publicationId===p.publicationId||publicationId===p.predecessorPublicationId)held();
  return Object.freeze({
    schema:PROPOSAL,publicationId,proposedDataCommitSha:b.candidateDataCommitSha,proposedDataTag:b.candidateDataTag,
    candidateManifestDigest:b.candidateManifestDigest,sourceInventorySha256:b.sourceInventorySha256,
    routeManifestSha256:b.routeManifestSha256,rendererProfile:b.profile,rendererRecipeSha256:b.rendererRecipeSha256,
    bindingSha256:input.independentBindingSha256,predecessorPublicationId:p.publicationId,
    predecessorDataCommitSha:p.acceptedDataCommitSha,predecessorReceiptSha256:input.independentPredecessor.receiptSha256,
    candidateOnly:true as const,validationPassed:false as const,requiredScopesComplete:false as const,
    releaseAuthority:false as const,
  });
}
export type LiteralPublicationReceiptProposal=ReturnType<typeof proposeLiteralPublicationReceipt>;

/** Compare the exact independently pinned proposal to a fresh derivation; no self-issued proof. */
export function verifyLiteralPublicationReceiptProposal(raw:Buffer, independentProposalSha256:string,
    input:Parameters<typeof proposeLiteralPublicationReceipt>[0]):LiteralPublicationReceiptProposal {
  if(!Buffer.isBuffer(raw)||raw.length<1||raw.length>8192||!full(SHA,independentProposalSha256)||H(raw)!==independentProposalSha256)held();
  const expected=proposeLiteralPublicationReceipt(input);
  if(!raw.equals(wire(expected)))held();
  return expected;
}
