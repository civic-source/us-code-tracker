import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'vitest';

import { replayReviewedOwnerFrameBatch } from '../../packages/transformer/src/owned-title.js';
// The diagnostic's implementation is JS; no runtime import of the TAR verifier.
import { auditCandidateSourceMembers } from '../lib/candidate-source-member-coverage.mjs';

const repo = new URL('../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, repo), 'utf8');
const fixtures = 'scripts/__tests__/fixtures/genuine-olrc/';
const sha = (raw) => createHash('sha256').update(raw).digest('hex');
const digest = (value) => sha(JSON.stringify(value));
const input = JSON.parse(read('packages/transformer/src/__tests__/fixtures/owned-frame-replay-title9.json'));
const grant = '64aacf316c91bc853d440530866735ccf9c18f3c14c54dde81fc04cc1837ac2e';
const policySha256 = 'c80362743844965cd72ecd9d9fc64dc21cca65fb05c6ec94899be0ba7799e1f7';
const batchSha256 = '2e7dbf8683f507d511161f1becbc5c1de0cb9570838d603d8afd0d101f788169';
const noticeReceiptSha256 = 'add3c534e17aaaa5e77e8f266ec0241640ace9ebf0b35e41cc67870f75fa487e';
// Exact stdout independently measured by the private Astro/Python mode, including LF.
// This is one render sample, not an archive entry, an issued grant, or a publication receipt.
const noticeReceipt = "{\"candidateOnly\":true,\"edition\":\"Online@119-162not155\",\"htmlBytes\":1136,\"htmlSha256\":\"8788591508f20871ed458ed7923dede8d8a7ff57e74721aab9db5ae661b5ccc7\",\"memberName\":\"usc50A.xml\",\"memberSha256\":\"4afb2ab12164c7a94a446142a9df56a2911c06f6c0f3cb84902bdbec84b78806\",\"path\":\"appendix/pl-119-162not155/title-50a/index.html\",\"releaseEligible\":false,\"schema\":\"usct.private-notice-render-receipt/v1\",\"sourceDtoSha256\":\"580a11a5b0f094a7f14cc1f3998187a38341164d7212bf1066de39cbc9d02a1c\",\"wholeArchiveVerified\":false}\n";
const officialRaw = read(fixtures + 'all-title-119-162not155-measured-zip.json');
const policyRaw = read(fixtures + 'all-title-119-162not155-candidate-policy.json');
const measured = JSON.parse(officialRaw);
const replay = replayReviewedOwnerFrameBatch(input, grant);
if (!replay.ok) throw replay.error;
const expectedRoles = [
  ['/us/usc/t9/s207', 'statutes/title-9/chapter-2/section-207.md',
    '7843f993e3e13e6aac573b66825d76956a1e31a777f679ba5911069bead06eb5',
    '52d9a8c0bd90e8d474be97d4ffccfacabb61e57f5e17b341e047f59fc42492fb',
    'ee5fdf2092c16254b3eeb2e980d9ceb5cf8ca568326514398aa59b064cecf8e3'],
  ['/us/usc/t9/s303', 'statutes/title-9/chapter-3/section-303.md',
    'a2020a13d4c4240714ef75644e44e2831a0db2b47d08d5585cbf42bb6d543327',
    'bb9ee7821b84843c0da489ee1c3094a82c4d36d2842189ad2a9beb3c6d8a05b9',
    'ffe4874e51fac22ebffe4ea1bc3d9120b9e79e992dc2010aa1ce20eecc669882'],
];

function compose(source, render) {
  assert.equal(source.frameBatchSha256, batchSha256, 'unbound batch');
  assert.equal(source.frameBatchSha256, sha(input.receiptJson), 'unbound frame receipt');
  assert.equal(source.sourceSha256, measured.members.find(r => r.name === 'usc09.xml')?.sha256, 'wrong source member');
  assert.equal(source.candidateOnly, true, 'not candidate evidence');
  assert.equal(source.stageEligible, false, 'false stage eligibility');
  assert.equal(source.releaseEligible, false, 'false release eligibility');
  const coverage = auditCandidateSourceMembers({ officialRaw, policyRaw, expectedPolicySha256: policySha256,
    samples: [{ name: 'usc09.xml', receiptRaw: input.receiptJson }] });
  assert.equal(coverage.sourceMembers, 58);
  const samples = coverage.members.filter((row) => row.sampleFrameCount > 0);
  assert.equal(samples.length, 1, 'owner samples must cover one source member');
  assert.equal(samples[0]?.sampleFrameCount, source.records.length, 'missing replay owner sample');
  assert.deepEqual(source.records.map(row => [
    row.identifier, row.path, digest(Array.isArray(row.operative) ? row.operative : row.operative.roots),
    digest(row.credit), digest(row.notes),
  ]), expectedRoles, 'replay owner, route or role drift');
  assert.equal(sha(render), noticeReceiptSha256, 'unbound 50A render sample');
  const r = JSON.parse(render);
  const notice = coverage.members.find((row) => row.name === r.memberName);
  assert.equal(notice?.lane, 'notice', 'wrong physical sample lane');
  assert.equal(notice.noticePath, r.path, 'wrong physical sample route');
  assert.equal(r.memberSha256, measured.members.find(row => row.name === r.memberName)?.sha256, 'wrong notice member');
  assert.equal(r.edition, 'Online@' + coverage.edition, 'wrong notice edition');
  assert.deepEqual([r.candidateOnly, r.releaseEligible, r.wholeArchiveVerified], [true, false, false]);
  assert.equal(coverage.archiveCustody, 'not-checked');
  assert.equal(coverage.ownerCompleteness, 'held');
  assert.equal(coverage.physicalCompleteness, 'held');
  assert.equal(coverage.releaseEligible, false);
  assert.notEqual(samples[0]?.name, notice.name);
  const sampled = [samples[0].name, notice.name];
  return {
    expectedMembers: coverage.sourceMembers, sampledMembers: sampled.length,
    withoutSamplesHeld: coverage.members.filter((row) => !sampled.includes(row.name)).length,
    ownerSamples: [{ member: samples[0].name, records: source.records.length, provenance: 'offline-owner-replay' }],
    noticeSample: { member: notice.name, provenance: 'exact-private-render', path: r.path },
    ownerCompleteness: coverage.ownerCompleteness, physicalCompleteness: coverage.physicalCompleteness,
    archiveCustody: coverage.archiveCustody, candidateOnly: true, wholeArchiveVerified: false, releaseEligible: false,
  };
}

test('composes pinned owner and render samples without advancing archive qualification', () => {
  assert.deepEqual(compose(replay.value, noticeReceipt), {
    expectedMembers: 58, sampledMembers: 2, withoutSamplesHeld: 56,
    ownerSamples: [{ member: 'usc09.xml', records: 2, provenance: 'offline-owner-replay' }],
    noticeSample: { member: 'usc50A.xml', provenance: 'exact-private-render', path: 'appendix/pl-119-162not155/title-50a/index.html' },
    ownerCompleteness: 'held', physicalCompleteness: 'held', archiveCustody: 'not-checked',
    candidateOnly: true, wholeArchiveVerified: false, releaseEligible: false,
  });
});

test('withholds candidate composition on missing, altered or substituted evidence', () => {
  const src = replay.value;
  assert.throws(() => compose({ ...src, records: src.records.slice(0, 1) }, noticeReceipt), /missing replay owner sample/);
  const wrongDateJson = JSON.stringify(src).replace(/"(date|iso)":"\d{4}-\d{2}-\d{2}"/, '"$1":"1901-01-01"');
  assert.notEqual(wrongDateJson, JSON.stringify(src));
  assert.throws(() => compose(JSON.parse(wrongDateJson), noticeReceipt), /replay owner, route or role drift/);
  const wrongRoute = structuredClone(src);
  const [one, two] = wrongRoute.records;
  if (!one || !two) throw new Error('missing reviewed fixture owners');
  [one.path, two.path] = [two.path, one.path];
  assert.throws(() => compose(wrongRoute, noticeReceipt), /replay owner, route or role drift/);
  for (const altered of [
    '', noticeReceipt.replace('8788591508f20871','0000000000000000'),
    noticeReceipt.replace('title-50a/index.html','title-09/index.html'),
    noticeReceipt.replace('"wholeArchiveVerified":false','"wholeArchiveVerified":true'),
    input.receiptJson,
  ]) {
    assert.notEqual(altered, noticeReceipt);
    assert.throws(() => compose(src, altered), /unbound 50A render sample/);
  }
});
