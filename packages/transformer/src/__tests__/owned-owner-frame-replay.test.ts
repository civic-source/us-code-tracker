import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { replayReviewedOwnerFrameBatch } from '../owned-title.js';

// The canonical frame tapes match the reviewed OLRC Title 9 119-162not155
// source bytes decoded independently; §§207/303 exercise flat/native forest.
// The authorization is a fixed test assertion, not an operational grant.
const grantSha256 = '64aacf316c91bc853d440530866735ccf9c18f3c14c54dde81fc04cc1837ac2e';
const fixture = JSON.parse(readFileSync(new URL('./fixtures/owned-frame-replay-title9.json', import.meta.url), 'utf8')) as Parameters<typeof replayReviewedOwnerFrameBatch>[0];
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

test('replays two exact source-owned frames through the maintained candidate projector', () => {
  const result = replayReviewedOwnerFrameBatch(fixture, grantSha256);
  if (!result.ok) throw result.error;
  expect(result.value).toMatchObject({candidateOnly: true, stageEligible: false, releaseEligible: false,
    sourceSha256: '3745b8ab3e76a6e7626c9000abd8c2471954fb62f75da80b06eaa231640e6b58',
    inventorySha256: '232ee88c9f231db8696cbbd2e8d764eaa39b79fb2d1ba4006c0db77f1e23a5bb',
    frameBatchSha256: '2e7dbf8683f507d511161f1becbc5c1de0cb9570838d603d8afd0d101f788169'});
  expect(result.value.records.map(r =>
    [r.identifier, r.path, digest(Array.isArray(r.operative) ? r.operative : r.operative.roots), digest(r.credit), digest(r.notes)],
  )).toEqual([
    [
      '/us/usc/t9/s207',
      'statutes/title-9/chapter-2/section-207.md',
      '7843f993e3e13e6aac573b66825d76956a1e31a777f679ba5911069bead06eb5',
      '52d9a8c0bd90e8d474be97d4ffccfacabb61e57f5e17b341e047f59fc42492fb',
      'ee5fdf2092c16254b3eeb2e980d9ceb5cf8ca568326514398aa59b064cecf8e3'
    ],
    [
      '/us/usc/t9/s303',
      'statutes/title-9/chapter-3/section-303.md',
      'a2020a13d4c4240714ef75644e44e2831a0db2b47d08d5585cbf42bb6d543327',
      'bb9ee7821b84843c0da489ee1c3094a82c4d36d2842189ad2a9beb3c6d8a05b9',
      'ffe4874e51fac22ebffe4ea1bc3d9120b9e79e992dc2010aa1ce20eecc669882'
    ]
  ]);
});

test('withholds the entire candidate batch on unresolved custody, order, or identity', () => {
  const [first, second] = fixture.frames;
  if (!first || !second) throw new Error('expected the reviewed two-owner fixture');
  const omitHold = {...second, hold:{json:'', sha256:''}};
  const badGrant = fixture.authorizationJson.replace('physicalChapterChildOrdinal":6', 'physicalChapterChildOrdinal":7');
  expect(badGrant).not.toBe(fixture.authorizationJson);
  for (const changed of [
    {...fixture, frames:[second,first]},
    {...fixture, frames:[first,first]},
    {...fixture, frames:[first]},
    {...fixture, frames:[first,omitHold]},
    {...fixture, authorizationJson:badGrant},
    {...fixture, receiptJson:fixture.receiptJson + ' '},
    {...fixture, inventoryJson:fixture.inventoryJson + ' '},
  ]) {
    const result = replayReviewedOwnerFrameBatch(changed, grantSha256);
    expect(result.ok).toBe(false);
    expect(result).not.toHaveProperty('value');
  }
});

test.each(['label', 'path'] as const)('rejects a coherently repinned wrong %s after checking source geometry', (mode) => {
  // Test-only digest changes simulate coherent but incorrect fixture review.
  // No positive case accepts a digest computed from mutable request bytes.
  const auth = JSON.parse(fixture.authorizationJson);
  const inventory = JSON.parse(fixture.inventoryJson);
  const target = auth.rows[1].scope;
  const rosterRow = inventory.records.find((row: {publisherId: string}) => row.publisherId === target.owner);
  if (!rosterRow) throw new Error('fixture roster subject missing');
  if (mode === 'label') rosterRow.label = '9999';
  else rosterRow.path = 'statutes/title-9/chapter-3/section-9999.md';

  const pin = (json: string) => createHash('sha256').update(json).digest('hex');
  const pair = (value: unknown) => {
    const json = JSON.stringify(value);
    return {json, sha256:pin(json)};
  };
  const inventoryJson = JSON.stringify(inventory);
  const inventorySha256 = pin(inventoryJson);
  const frames = fixture.frames.map((original, ordinal) => {
    const grant = auth.rows[ordinal];
    grant.scope.inventorySha256 = inventorySha256;
    if (mode === 'path' && ordinal === 1) grant.scope.path = rosterRow.path;
    const path = grant.scope.path;
    const role = pair({...JSON.parse(original.role.json), inventorySha256, path});
    const hold = pair({...JSON.parse(original.hold.json), inventorySha256});
    const permit = pair({...JSON.parse(original.permit.json), inventorySha256, path,
      roleReceiptSha256:role.sha256, holdReceiptSha256:hold.sha256});
    Object.assign(grant, {rolePin:role.sha256, holdPin:hold.sha256, permitPin:permit.sha256});
    return {raw:original.raw, role, hold, permit};
  });
  const authorizationJson = JSON.stringify(auth);
  const result = replayReviewedOwnerFrameBatch({...fixture, inventoryJson, authorizationJson, frames}, pin(authorizationJson));
  if (result.ok) throw new Error('repinned source geometry was wrongly admitted');
  expect(result.error.message).toBe('Detached manifest owner identity or role mismatch');
  expect(result).not.toHaveProperty('value');
});
