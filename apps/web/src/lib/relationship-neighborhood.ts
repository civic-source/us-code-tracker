import { acceptedReleaseContext } from './accepted-release-context';

interface RelationshipEdge {
  assertionId: string;
  direction: 'outbound' | 'inbound';
  relationType: string;
  peerId: string;
  peerLabel: string;
  authorityKind: string;
  extractionState: string;
  editorialReview: string;
  versionAlignmentState: string;
  propositionText?: string;
  evidenceExcerpts: string[];
}
interface RelationshipShard {
  schemaVersion: 'usct.relationship-neighborhood/v1';
  provisionId: string;
  citation: string;
  releaseId: string;
  edges: RelationshipEdge[];
  availability?: 'source_gap';
  sourceCorrection?: { reason: string };
}
interface RelationshipIdentity {
  path: string;
  releaseId: string;
  provisionId: string;
}

export function relationshipIdentity(acceptedTag: string | null, title: string | number, section: string): RelationshipIdentity | null {
  const releaseId = acceptedReleaseContext(acceptedTag ?? '')?.dataTag;
  if (!releaseId || !/^[1-9][0-9]*[a-z]?$/.test(String(title)) || !/^[0-9][A-Za-z0-9-]*$/.test(section)) return null;
  const coordinate = `${title}-${section}`;
  return { path: `${releaseId}/${coordinate}.json`, releaseId, provisionId: `prov-${coordinate}` };
}

const edgeKeys = [
  'assertionId', 'relationType', 'peerId', 'peerLabel', 'authorityKind', 'extractionState', 'editorialReview', 'versionAlignmentState',
] as const;
const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function isEdge(v: unknown): v is RelationshipEdge {
  return object(v)
    && (v.direction === 'outbound' || v.direction === 'inbound')
    && edgeKeys.every(key => typeof v[key] === 'string')
    && (v.propositionText === undefined || typeof v.propositionText === 'string')
    && Array.isArray(v.evidenceExcerpts) && v.evidenceExcerpts.every(x => typeof x === 'string');
}

export function parseRelationshipShard(input: unknown, key: RelationshipIdentity): RelationshipShard | null {
  if (!object(input) || input.schemaVersion !== 'usct.relationship-neighborhood/v1'
    || input.provisionId !== key.provisionId || input.releaseId !== key.releaseId
    || typeof input.citation !== 'string' || !Array.isArray(input.edges) || !input.edges.every(isEdge)
    || (input.availability !== undefined && input.availability !== 'source_gap')
    || (input.sourceCorrection !== undefined && (!object(input.sourceCorrection) || typeof input.sourceCorrection.reason !== 'string'))) return null;
  if (new Set(input.edges.map(edge => edge.assertionId)).size !== input.edges.length) return null;
  return input as unknown as RelationshipShard;
}
