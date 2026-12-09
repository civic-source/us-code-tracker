import type { APIRoute } from 'astro';
import { readReviewedHistoricalVersions } from '../../../../../../../../../scripts/lib/genuine-history-catalog';
import { historicalCollectionIdentity } from '../../../../../../../../../scripts/lib/historical-qualification';
import { hasHistoricalSourceEvidence, historicalSourceEvidence } from '../../../../../../../../../scripts/lib/historical-source-evidence';

export async function getStaticPaths() {
  const versions = await readReviewedHistoricalVersions();
  return versions.flatMap(version => {
    const proof = version.sourceQualification!;
    const collection = historicalCollectionIdentity(proof.releaseId, proof.recipeSha256).releaseId;
    if (!hasHistoricalSourceEvidence(version, collection)) return [];
    return [{ params: { collection, title: version.uscTitle, section: version.uscSection },
      props: { evidence: historicalSourceEvidence(version, collection) } }];
  });
}

export const GET: APIRoute = ({ props }) => new Response(JSON.stringify(props.evidence, null, 2) + '\n', {
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
});
