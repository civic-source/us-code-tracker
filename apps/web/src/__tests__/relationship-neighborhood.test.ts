import { describe, expect, it } from 'vitest';
import { relationshipIdentity, parseRelationshipShard } from '../lib/relationship-neighborhood';

describe('edition-bound Inspector neighborhoods', () => {
  const key = relationshipIdentity('pl-119-142', 18, '1001')!;
  const shard = { schemaVersion: 'usct.relationship-neighborhood/v1', releaseId: 'pl-119-142', provisionId: 'prov-18-1001', citation: '18 U.S.C. § 1001', edges: [] };
  it('uses the exact accepted data tag, including a revision', () => {
    expect(relationshipIdentity('pl-119-142-rev2', 18, '1001')?.path).toBe('pl-119-142-rev2/18-1001.json');
  });
  it('declines unsafe or unqualified coordinates rather than guessing a release', () => {
    expect(relationshipIdentity(null, 18, '1001')).toBeNull();
    expect(relationshipIdentity('old-edition', 18, '1001')).toBeNull();
    expect(relationshipIdentity('pl-119-142', 18, '../1001')).toBeNull();
  });
  it('rejects another law edition or a neighboring provision even with valid JSON shape', () => {
    expect(parseRelationshipShard({ ...shard, releaseId: 'pl-119-73' }, key)).toBeNull();
    expect(parseRelationshipShard({ ...shard, provisionId: 'prov-18-1002' }, key)).toBeNull();
    expect(parseRelationshipShard(shard, key)).toEqual(shard);
  });
  it('rejects missing or malformed annotated edges', () => {
    expect(parseRelationshipShard({ ...shard, edges: null }, key)).toBeNull();
    expect(parseRelationshipShard({ ...shard, edges: [{ assertionId: 'one' }] }, key)).toBeNull();
  });
});
