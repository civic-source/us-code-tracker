import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { test } from 'vitest';

import { auditCandidateSourceMembers } from '../lib/candidate-source-member-coverage.mjs';

// The metadata-only receipt was measured from the exact official all-title ZIP:
// https://uscode.house.gov/download/releasepoints/us/pl/119/162not155/xml_uscAll%40119-162not155.zip
// 108778152 ZIP bytes, SHA-256 8f51ac316a793c2a532ade2bbd9895cbe85e3fee2c53154c0000cac516ffa91a.
// Its 58 members were checked separately for CRC, size, digest and native edition.
// Title 53 is listed as reserved in the publisher's download table, not a ZIP member.
// Native 50A has no statute owner and retains its separately verified notice-only lane.
// The fixture contains metadata only, not source XML, rendered text, or legal payloads.
const fixtures = new URL('./fixtures/genuine-olrc/', import.meta.url);
const official = readFileSync(new URL('all-title-119-162not155-measured-zip.json', fixtures), 'utf8');
const policy = readFileSync(new URL('all-title-119-162not155-candidate-policy.json', fixtures), 'utf8');
const policySha256 = 'c80362743844965cd72ecd9d9fc64dc21cca65fb05c6ec94899be0ba7799e1f7';
const sha256 = (s) => createHash('sha256').update(s).digest('hex');
const stable = (v) => Array.isArray(v) ? v.map(stable) : v && typeof v === 'object'
  ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, stable(v[k])])) : v;
const wire = (v) => JSON.stringify(stable(v));

// Actual exact two-frame receipt from the pinned current Title 9 source and independent decoded witnesses.
// These digests only verify two diagnostic frame samples, not owner coverage or release eligibility.
const frameSample = "{\"frameSha256\":[\"8482867800777ff042bd1b0ca00a70be3920ff61386e6e52180ee567169455d6\",\"dfc26ef290b47edee4ad8237bebb9b8134f537cf4bf955ea26dec454caf9f597\"],\"memberBytes\":109544,\"memberSha256\":\"3745b8ab3e76a6e7626c9000abd8c2471954fb62f75da80b06eaa231640e6b58\",\"schema\":\"usct.private-owner-frame-test/v1\"}";
const sample = { name: 'usc09.xml', receiptRaw: frameSample };

// Deliberately no parameter for a candidate to change the expected authority pin.
const audit = (samples, officialRaw = official, policyRaw = policy) =>
  auditCandidateSourceMembers({ officialRaw, policyRaw, expectedPolicySha256: policySha256, samples });

test('binds the exact 58-member source roster and keeps all acceptance levels held', () => {
  assert.equal(sha256(official), '13560212e0b8e50992ff5e2727dc600f25831d78ebe56e226648b4d3255d6ccb');
  assert.equal(sha256(policy), policySha256);
  assert.equal(sha256(frameSample), '2e7dbf8683f507d511161f1becbc5c1de0cb9570838d603d8afd0d101f788169');
  const expected = audit([sample]);
  assert.equal(expected.sourceMembers, 58);
  assert.deepEqual(expected.reservedTitles, ['53']);
  assert.equal(expected.memberReceipt, 'bound-measured-zip-receipt');
  assert.equal(expected.archiveCustody, 'not-checked');
  assert.equal(expected.ownerCompleteness, 'held');
  assert.equal(expected.physicalCompleteness, 'held');
  assert.equal(expected.sourceInventoryOnly, true);
  assert.equal(expected.releaseEligible, false);
  assert.equal(expected.members.filter((r) => r.sampleFrameCount > 0).length, 1);
  assert.deepEqual(expected.members.find((r) => r.name === 'usc09.xml'), {
    name: 'usc09.xml', lane: 'owner', noticePath: null, sampleFrameCount: 2,
    ownerCompleteness: 'held', noticeCompleteness: 'not-applicable', physicalCompleteness: 'held',
  });
  assert.deepEqual(expected.members.find((r) => r.name === 'usc50A.xml'), {
    name: 'usc50A.xml', lane: 'notice', noticePath: 'appendix/pl-119-162not155/title-50a/index.html', sampleFrameCount: 0,
    ownerCompleteness: 'not-applicable', noticeCompleteness: 'held', physicalCompleteness: 'held',
  });
  const noSamples = audit([]);
  assert.equal(noSamples.sourceMembers, 58);
  assert.equal(noSamples.members.find((r) => r.name === 'usc09.xml').sampleFrameCount, 0);
});

const p = JSON.parse(policy);
const measured = JSON.parse(official);
const heldFrames = JSON.parse(frameSample);
const short = wire({ ...p, members: p.members.filter((r) => r.name !== 'usc50A.xml') });
const order = [...p.members];
[order[0], order[1]] = [order[1], order[0]];
const reordered = wire({ ...p, members: order });
const replace = (name, fields) => wire({ ...p, members: p.members.map((r) => r.name === name ? { ...r, ...fields } : r) });
const swapped = wire({ ...heldFrames, frameSha256: [...heldFrames.frameSha256].reverse() });

const invalid = [
  ['removed reserved 53', 'Unbound detached inventory policy',
    () => audit([sample], official, wire({ ...p, reservedTitles: [] }))],
  ['notice relabeled as owner', 'Unbound detached inventory policy',
    () => audit([sample], official, replace('usc50A.xml', { lane: 'owner', noticePath: null }))],
  ['moved sample authorization', 'Unbound detached inventory policy',
    () => audit([sample], official, replace('usc10.xml', { sampleReceiptSha256: sha256(frameSample) }))],
  ['extra policy whitespace', 'Unbound detached inventory policy',
    () => audit([sample], official, policy + ' ')],
  ['same-count reserved substitution', 'Unbound measured ZIP member receipt',
    () => audit([sample], official.replace('usc50A.xml', 'usc53.xml'))],
  ['notice given a provision sample', 'No detached sample receipt authorized',
    () => audit([{ ...sample, name: 'usc50A.xml' }])],
  ['sample transplanted to other title', 'No detached sample receipt authorized',
    () => audit([{ ...sample, name: 'usc10.xml' }])],
  ['swapped frame receipt order', 'Unbound frame sample receipt',
    () => audit([{ ...sample, receiptRaw: swapped }])],
  ['duplicate sample receipt', 'Invalid or duplicate diagnostic sample envelope',
    () => audit([sample, sample])],
  ['all member hashes copied as evidence', 'Invalid or duplicate diagnostic sample envelope',
    () => audit(measured.members.map((m) => ({ name: m.name, memberSha256: m.sha256 })))],
  // A test-only alternate pin isolates deeper structural checks; normal entry above never changes its fixed pin.
  ['incomplete roster even with an alternate test pin', 'Wrong or incomplete measured ZIP member receipt',
    () => auditCandidateSourceMembers({ officialRaw: official, policyRaw: short, expectedPolicySha256: sha256(short), samples: [sample] })],
  ['reordered roster even with an alternate test pin', 'Detached policy member order or identity differs',
    () => auditCandidateSourceMembers({ officialRaw: official, policyRaw: reordered, expectedPolicySha256: sha256(reordered), samples: [sample] })],
];

for (const [name, message, run] of invalid) {
  test('fails closed: ' + name, () => assert.throws(run, { message }));
}
