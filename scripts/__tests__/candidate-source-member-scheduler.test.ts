import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { expect, it } from 'vitest';

import { pin, source } from '../../packages/transformer/src/__tests__/fixtures/owned-appendix-50a.js';
import { scheduleCandidateSourceMembers } from '../lib/candidate-source-member-scheduler.js';

const fixtures = new URL('./fixtures/genuine-olrc/', import.meta.url);
const officialRaw = readFileSync(new URL('all-title-119-162not155-measured-zip.json', fixtures), 'utf8');
const policyRaw = readFileSync(new URL('all-title-119-162not155-candidate-policy.json', fixtures), 'utf8');
const expectedPolicySha256 = 'c80362743844965cd72ecd9d9fc64dc21cca65fb05c6ec94899be0ba7799e1f7';
const input = { officialRaw, policyRaw, expectedPolicySha256 };
// Exact bytes already attested against the official ZIP in the private 50A readback.
const notice = () => Buffer.from(source.toString('utf8').replace(pin.edition, 'Online@119-162not155'));
const digest = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');

it('dispatches one ownerless 50A candidate and explicitly holds every other real ZIP member', () => {
  const bytes = notice();
  const schedule = scheduleCandidateSourceMembers({ ...input, noticeBytes: bytes });
  bytes.fill(0); // The result retains a verified projection, never the input buffer.
  expect(Object.keys(schedule).sort()).toEqual(['edition', 'members', 'notRequested']);
  expect(schedule.edition).toBe('119-162not155');
  expect(schedule.notRequested).toEqual([{ title: '53', reason: 'publisher-reserved' }]);
  const measured = (JSON.parse(officialRaw) as { members: Array<{ name: string; bytes: number; sha256: string }> }).members;
  expect(schedule.members.map(row => row.source)).toEqual(measured.map(row => ({
    memberName: row.name, memberBytes: row.bytes, memberSha256: row.sha256,
  })));
  expect(schedule.members).toHaveLength(58);
  const held = schedule.members.filter(row => row.kind === 'held');
  expect(held).toHaveLength(57);
  expect(held.every(row => row.reason === 'producer-not-implemented')).toBe(true);
  expect(held.find(row => row.source.memberName === 'usc09.xml')?.source).toEqual({
    memberName: 'usc09.xml', memberBytes: 109544,
    memberSha256: '3745b8ab3e76a6e7626c9000abd8c2471954fb62f75da80b06eaa231640e6b58',
  });
  const output = schedule.members.find(row => row.kind === 'document-notice');
  if (!output) throw Error('No notice projection');
  expect(output.path).toBe('appendix/pl-119-162not155/title-50a/index.html');
  expect(output.physicalReadback).toBe('held');
  expect(output.candidate.records.map(row => row.kind)).toEqual(['document-notice']);
  expect(output.candidate.releaseEligible).toBe(false);
  expect(digest(JSON.stringify(output.candidate))).toBe('580a11a5b0f094a7f14cc1f3998187a38341164d7212bf1066de39cbc9d02a1c');
});

it('distinguishes withheld source bytes from bad bytes, and cannot promote the inventory to physical evidence', () => {
  const held = scheduleCandidateSourceMembers(input).members;
  expect(held).toHaveLength(58);
  expect(held.every(row => row.kind === 'held')).toBe(true);
  expect(held.find(row => row.source.memberName === 'usc50A.xml')).toMatchObject({
    kind: 'held', reason: 'source-bytes-not-supplied',
  });
  expect(() => scheduleCandidateSourceMembers({ ...input, noticeBytes: source })).toThrow(/source pin/);
  expect(() => scheduleCandidateSourceMembers({ ...input, noticeBytes: Buffer.alloc(0) })).toThrow(/source pin/);
  const altered = notice();
  altered[0] ^= 1;
  expect(() => scheduleCandidateSourceMembers({ ...input, noticeBytes: altered })).toThrow(/source pin/);
  expect(() => scheduleCandidateSourceMembers({
    ...input, officialRaw: officialRaw.replace('usc50A.xml', 'usc53.xml'), noticeBytes: notice(),
  })).toThrow(/Unbound measured ZIP member receipt/);
  expect(() => scheduleCandidateSourceMembers({
    ...input, policyRaw: policyRaw.replace('title-50a/', 'title-50/'), noticeBytes: notice(),
  })).toThrow(/Unbound detached inventory policy/);
});
