import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { test } from 'vitest';

const script = fileURLToPath(new URL('../verify-owned-source-batch.py', import.meta.url));
const schema = 'usct.owned-source-batch/v1';
const profile = 'usct.operative-dated-credit-dry/v1';
const edition = 'PL 119-154';
const owner17 = 'id00000000-0000-0000-0000-000000000017';
const owner26 = 'id00000000-0000-0000-0000-000000000026';

const sorted = (x) => Array.isArray(x) ? x.map(sorted) : x && typeof x === 'object'
  ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted(x[k])])) : x;
const wire = (x) => JSON.stringify(sorted(x));
const sha = (s) => createHash('sha256').update(s).digest('hex');
const member = (title, owner, digest) => ({
  title, ownerCount: 2, placementHeld: 0, sourceSha256: sha(`source-${title}`),
  inventorySha256: sha(`inventory-${title}`), orderedCensusSha256: sha(`order-${title}`),
  projected: { [owner]: sha(digest) },
});
const fixture = () => {
  const expected = [member(17, owner17, 'title17'), member(26, owner26, 'title26')];
  return {
    plan: { schema, profile, edition, expected },
    receipts: expected.map((m) => ({
      member: structuredClone(m), profile, edition, privateDryOnly: true, releaseEligible: false,
    })),
  };
};
const invoke = (input, pin = sha(wire(input.plan)), raw = wire(input)) => spawnSync(
  'python3', ['-BO', script, '--plan-sha256', pin],
  { input: raw, encoding: 'utf8', timeout: 3000 },
);
const refused = (result, reason) => {
  assert.ifError(result.error);
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, reason);
};

test('strict public entry verifies the disjoint ordered batch and returns only dry metadata', () => {
  const bundle = fixture();
  const result = invoke(bundle);
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.deepEqual(JSON.parse(result.stdout), {
    schema, profile, edition, identityOwners: 4, members: 2, placementHeld: 0, projectedOwners: 2,
    planSha256: sha(wire(bundle.plan)), privateDryOnly: true, releaseEligible: false,
  });
});

test('late same-count projection or census substitution never returns the earlier receipt', () => {
  const bundle = fixture();
  bundle.receipts[1].member.projected[owner26] = sha('foreign text');
  refused(invoke(bundle), /differs from the independent plan/);
  const stale = fixture();
  stale.receipts[1].member.orderedCensusSha256 = stale.receipts[0].member.orderedCensusSha256;
  refused(invoke(stale), /differs from the independent plan/);
  stale.receipts.reverse();
  refused(invoke(stale), /differs from the independent plan/);
});

test('rejects even a repinned overlap and a valid-looking stale edition or publication claim', () => {
  const overlap = fixture();
  const repeated = { [owner17]: sha('rebound') };
  overlap.plan.expected[1].projected = repeated;
  overlap.receipts[1].member.projected = repeated;
  refused(invoke(overlap), /multiple members/);
  const stale = fixture();
  stale.receipts[1].edition = 'PL 119-142';
  refused(invoke(stale), /dry-only/);
  stale.receipts[1].edition = edition;
  stale.receipts[1].releaseEligible = true;
  refused(invoke(stale), /dry-only/);
});

test('rejects wrong plan pin, duplicate JSON, missing member and excessive bytes', () => {
  const bundle = fixture();
  refused(invoke(bundle, sha('different plan')), /plan digest mismatch/);
  refused(invoke(bundle, sha(wire(bundle.plan)), wire(bundle).replace('"title":17','"title":17,"title":17')), /duplicate-key/);
  refused(invoke(bundle, sha(wire(bundle.plan)), ' '.repeat(256 * 1024 + 1)), /bounded receipt/);
  bundle.receipts.pop();
  refused(invoke(bundle), /incomplete/);
});

test('rejects a repinned repeated source, census or inventory commitment for distinct members', () => {
  for (const key of ['sourceSha256', 'orderedCensusSha256', 'inventorySha256']) {
    const bundle = fixture();
    bundle.plan.expected[1].ownerCount = 3;
    bundle.receipts[1].member.ownerCount = 3;
    bundle.plan.expected[1][key] = bundle.plan.expected[0][key];
    bundle.receipts[1].member[key] = bundle.plan.expected[0][key];
    refused(invoke(bundle), /duplicate member commitment/);
  }
});
