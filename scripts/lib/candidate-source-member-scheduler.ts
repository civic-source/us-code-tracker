import { Buffer } from 'node:buffer';

import { projectOwnedAppendixNotice, type AppendixNoticeCandidate, type AppendixNoticePin } from '../../packages/transformer/src/owned-appendix.js';
import { auditCandidateSourceMembers } from './candidate-source-member-coverage.mjs';

type Source = Readonly<{ memberName: string; memberBytes: number; memberSha256: string }>;
type CandidateOutcome = Readonly<
  | { kind: 'held'; source: Source; reason: 'producer-not-implemented' | 'source-bytes-not-supplied' }
  | { kind: 'document-notice'; source: Source; path: string; candidate: AppendixNoticeCandidate;
      physicalReadback: 'held' }
>;

type CandidateSchedule = Readonly<{
  edition: string;
  members: readonly CandidateOutcome[];
  notRequested: readonly Readonly<{ title: string; reason: 'publisher-reserved' }>[];
}>;

/** Offline compiler dispatch only. The caller supplies detached policy authority,
 * and optional exact member bytes. No writes or archive/publication decisions. */
export function scheduleCandidateSourceMembers(input: Readonly<{
  officialRaw: string;
  policyRaw: string;
  expectedPolicySha256: string;
  noticeBytes?: Uint8Array;
}>): CandidateSchedule {
  const { officialRaw, policyRaw, expectedPolicySha256, noticeBytes } = input;
  const coverage = auditCandidateSourceMembers({ officialRaw, policyRaw, expectedPolicySha256, samples: [] });
  // The audit has already authenticated the immutable raw string and each row.
  const measured = JSON.parse(officialRaw) as { members: Array<{ name: string; bytes: number; sha256: string }> };
  const members: CandidateOutcome[] = measured.members.map((row, index) => {
    const lane = coverage.members[index];
    if (!lane || lane.name !== row.name) throw new Error('Measured scheduler lane order differs');
    const source = { memberName: row.name, memberBytes: row.bytes, memberSha256: row.sha256 };
    if (lane.lane !== 'notice' || row.name !== 'usc50A.xml' || !lane.noticePath) {
      return { kind: 'held', source, reason: 'producer-not-implemented' };
    }
    if (noticeBytes === undefined) return { kind: 'held', source, reason: 'source-bytes-not-supplied' };
    if (noticeBytes.byteLength !== row.bytes || row.bytes > 64 * 1024) {
      throw new Error('Appendix source pin does not match supplied bytes');
    }
    // Capture exactly once. Never retain caller-owned mutable source bytes.
    const snapshot = Buffer.from(noticeBytes);
    const candidate = projectOwnedAppendixNotice(snapshot, {
      ...source, memberName: row.name, edition: `Online@${coverage.edition}` as AppendixNoticePin['edition'],
    });
    return { kind: 'document-notice', source, path: lane.noticePath, candidate, physicalReadback: 'held' };
  });

  return {
    edition: coverage.edition,
    members,
    notRequested: coverage.reservedTitles.map((title: string) => ({ title, reason: 'publisher-reserved' })),
  };
}
