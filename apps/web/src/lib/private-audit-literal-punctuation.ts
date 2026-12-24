/** Private, explicitly requested source-text candidate experiment.
 * Never a substitute for the actual accepted/stored/public renderer or its proof.
 */
import { LITERAL_CURRENT_PROFILE, withSubsectionAnchors } from './anchored-entry.js';
export const LITERAL_AUDIT_PROFILE = 'private-literal-source-punctuation/v1' as const;

export async function renderLiteralAuditCandidate(input: {
  profile: typeof LITERAL_AUDIT_PROFILE; lane: 'candidate'; body: string;
}): Promise<{profile:typeof LITERAL_AUDIT_PROFILE; html:string; candidateOnly:true; actualPublicRendererMatched:false; releaseAuthority:false}> {
  if (input.profile !== LITERAL_AUDIT_PROFILE || input.lane !== 'candidate' ||
      typeof input.body !== 'string' || !input.body.length || Buffer.byteLength(input.body)>2*1024**2) {
    throw new Error('Literal punctuation candidate scope held');
  }
  const compiled=await withSubsectionAnchors({body:input.body,rendered:{html:''}},LITERAL_CURRENT_PROFILE);
  if(!compiled.ok)throw compiled.error;
  if (Buffer.byteLength(compiled.value.rendered.html)>16*1024**2) throw new Error('Literal punctuation candidate HTML held');
  return {profile:LITERAL_AUDIT_PROFILE,html:compiled.value.rendered.html,candidateOnly:true,actualPublicRendererMatched:false,releaseAuthority:false};
}
