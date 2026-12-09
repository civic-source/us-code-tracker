import { SourceRefreshMetaSchema, type ProvisionVersion } from '@civic-source/types';
import { historicalRecordDigest, readHistoricalGenerations } from './historical-qualification.js';
import { historicalSourcePins, type HistoricalSourcePin } from './olrc-historical-sources.js';

export const evidenceCollectionId = 'olrc-pilot-5264964aa90d521b91e8c9f4fbe6a5e252eae8e2b7a65f091bb408bf2706c0ad';

export function hasHistoricalSourceEvidence(version: ProvisionVersion, collectionId: string): boolean {
  return collectionId === evidenceCollectionId && version.sourceQualification?.releaseId === 'pl-119-142'
    && version.uscTitle === '18' && version.uscSection === '1001';
}

type Acquisition = 'succeeded' | 'failed' | 'partial' | 'unknown' | 'conflicting_evidence';
type Freshness = 'current' | 'stale' | 'unknown';
interface Health {
  acquisition: Acquisition;
  freshness: Freshness;
  lastSuccessfulObservation: string;
  lastAttemptedAt: string | null;
}

// The sidecar default is useful for refresh jobs, but a missing freshness assessment cannot certify a retained edition.
const refreshEvidence = SourceRefreshMetaSchema.extend({
  isStale: SourceRefreshMetaSchema.shape.isStale.unwrap().optional(),
});

function conflictsWithSuccess(receipt: typeof refreshEvidence._output): boolean {
  return receipt.retainedPriorSnapshot || receipt.failureKind !== undefined
    || (receipt.httpStatus !== undefined && receipt.httpStatus !== 200)
    || receipt.completedPages !== receipt.expectedPages || receipt.completedPages === 0
    || (receipt.lastSuccessAt !== undefined && Date.parse(receipt.lastSuccessAt) !== Date.parse(receipt.observedAt));
}

function sourceHealth(source: HistoricalSourcePin, latestRefresh: unknown): Health {
  const pinned: Health = { acquisition: 'succeeded', freshness: 'unknown',
    lastSuccessfulObservation: source.retrievedAt, lastAttemptedAt: source.retrievedAt };
  if (latestRefresh === undefined) return pinned;
  const conflict: Health = { ...pinned, acquisition: 'conflicting_evidence', lastAttemptedAt: null };
  const parsed = refreshEvidence.safeParse(latestRefresh);
  if (!parsed.success) return conflict;
  const receipt = parsed.data;
  if (receipt.source !== source.requestedUrl || receipt.scope !== `sha256:${source.archive.sha256}`
    || Date.parse(receipt.observedAt) < Date.parse(source.retrievedAt)) return conflict;
  const success = receipt.status === 'success-nonempty';
  const lastSuccess = success ? receipt.observedAt : receipt.lastSuccessAt ?? source.retrievedAt;
  if (Date.parse(lastSuccess) < Date.parse(source.retrievedAt) || Date.parse(lastSuccess) > Date.parse(receipt.observedAt)
    || (success && conflictsWithSuccess(receipt))
    || receipt.status === 'success-empty') return conflict;
  if (receipt.status === 'absent' || receipt.status === 'not_collected') {
    return { ...pinned, acquisition: 'unknown', lastAttemptedAt: null };
  }
  return { acquisition: success ? 'succeeded' : receipt.status === 'partial' ? 'partial' : 'failed',
    freshness: receipt.isStale ? 'stale' : success && receipt.isStale === false ? 'current' : 'unknown',
    lastAttemptedAt: receipt.observedAt, lastSuccessfulObservation: lastSuccess };
}

/** The reader and its JSON export describe the same previously qualified section and collection. */
export function historicalSourceEvidence(version: ProvisionVersion, collectionId: string, latestRefresh?: unknown) {
  const proof = version.sourceQualification;
  const source = historicalSourcePins.find(pin => pin.releaseId === proof?.releaseId);
  if (!proof || !source || !hasHistoricalSourceEvidence(version, collectionId)) {
    throw new Error('Historical source evidence requires the selected release and section');
  }
  const generation = readHistoricalGenerations().generations.find(item =>
    item.collections.some(collection => collection.releaseId === collectionId && collection.publisherReleaseId === proof.releaseId));
  const peers = generation?.versions.filter(peer => peer.sourceQualification?.releaseId === proof.releaseId) ?? [];
  const retained = peers.find(peer => peer.provisionVersionId === version.provisionVersionId);
  if (!retained || historicalRecordDigest(retained) !== historicalRecordDigest(version) || source.httpStatus !== 200) {
    throw new Error('Historical source evidence requires the reviewed record in the selected collection');
  }
  return { schemaVersion: 'usct.historical-source-evidence/v1', collectionId, publisher: source.publisher,
    edition: source.publisherEdition, releaseId: source.releaseId, sectionIdentifier: proof.sectionIdentifier,
    archiveUrl: source.requestedUrl, archiveSha256: proof.archiveSha256, memberName: proof.memberName,
    memberSha256: proof.memberSha256, witnessSha256: proof.witnessSha256, ...sourceHealth(source, latestRefresh === undefined ? source.latestRefresh : latestRefresh),
    check: 'complete_no_findings' as const, checkScope: proof.scope,
    coverage: { checked: peers.length, total: source.canonicalProvisionCount, scope: 'canonical Title 18 provisions in this edition' },
    unqualified: ['Tables', 'Footnotes', 'Title 18 provisions outside the checked collection'] };
}
