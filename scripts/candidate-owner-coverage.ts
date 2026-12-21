/** Candidate-only coverage join for held small regular titles. No writes or index grants. */
import { createHash } from 'node:crypto';
import type { traceScheduledOwnedArchiveTitleCandidate } from './import-history.js';

type Trace = Awaited<ReturnType<typeof traceScheduledOwnedArchiveTitleCandidate>>;
type Dict = Record<string, unknown>;
const roles = ['operative', 'credit', 'notes'] as const;
const sourceHolds = [
  'typed-grouped-disposition-required', 'typed-nonoperative-disposition-required',
  'chapterless-routing-required',
] as const;
const projectionHolds = ['unsupported-source-shape', 'physical-readback-unavailable'] as const;
const memberHoldReasons = {
  'pre-read': ['unsupported-member-width', 'missing-or-unbound-independent-inventory'],
  holder: ['pinned-member-unavailable'],
  trace: ['invalid-source-encoding', 'independent-owner-trace-refused', 'bounded-owner-report-refused'],
} as const;
type MemberHold = {
  [Stage in keyof typeof memberHoldReasons]: { at: Stage; reason: typeof memberHoldReasons[Stage][number] }
}[keyof typeof memberHoldReasons];
type SourceHold = typeof sourceHolds[number];
type ProjectHold = typeof projectionHolds[number];
type Reason = SourceHold | ProjectHold | 'source-member-unavailable' | 'independent-role-mismatch';
type Identity = Readonly<{ ordinal: number; publisherId: string; identifier: string }>;
type Work = Readonly<{
  edition: string; member: string; memberBytes: number; memberSha256: string; inventorySha256: string;
  owners: readonly Identity[];
}>;
type LanePin = Readonly<{ mode: 'present' | 'verified-absent'; sha256: string }>;
type OracleRow = { identity: Identity; lanes: LanePin[] | null };
export type CandidateShardExecutor = (input: Work) => Promise<string>;
const cap = 256 * 1024;
const maxOwners = 256;
const maxMemberBytes = 2 * 1024 * 1024;
const shardSize = 8;
const identifier = /^\/us\/usc\/t([1-9][0-9]?)\/s[A-Za-z0-9.,/ –-]{1,240}$/u;
const name = /^usc(?:0[1-9]|[1-4][0-9]|5[0-24])\.xml$/u;
const ownerId = /^id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const exact = (pattern: RegExp, raw: unknown): raw is string =>
  typeof raw === 'string' && pattern.exec(raw)?.[0] === raw;
const sha = (raw: string) => createHash('sha256').update(raw).digest('hex');
const wire = (v: unknown) => JSON.stringify(v);
const hash = (v: unknown): v is string => exact(/^[a-f0-9]{64}$/u, v);
function need(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new Error(reason);
}
function obj(value: unknown, fields: readonly string[]): Dict {
  need(value !== null && typeof value === 'object' && !Array.isArray(value)
    && Reflect.ownKeys(value).length === fields.length
    && fields.every(k => Object.hasOwn(Object.getOwnPropertyDescriptor(value, k) ?? {}, 'value')),
  'unclosed candidate coverage record');
  return value as Dict;
}
function parse(raw: string, expected?: string): unknown {
  need(typeof raw === 'string' && raw.length > 0 && raw.length <= cap && Buffer.byteLength(raw) <= cap,
    'candidate coverage packet width');
  if (expected !== undefined) need(hash(expected) && sha(raw) === expected, 'unbound candidate coverage packet');
  const result: unknown = JSON.parse(raw);
  need(wire(result) === raw, 'noncanonical candidate coverage packet');
  return result;
}
function isOne<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (values as readonly string[]).includes(value);
}
const ownerFields = ['ordinal', 'publisherId', 'identifier'] as const;
function identity(row: Dict, title: string): Identity {
  need(typeof row.ordinal === 'number' && Number.isSafeInteger(row.ordinal) && row.ordinal >= 0
    && exact(ownerId, row.publisherId) && exact(identifier, row.identifier)
    && identifier.exec(row.identifier)?.[1] === title, 'invalid candidate owner identity');
  return { ordinal: row.ordinal, publisherId: row.publisherId, identifier: row.identifier };
}
function sameOwner(a: Identity, b: Identity): boolean {
  return a.ordinal === b.ordinal && a.publisherId === b.publisherId && a.identifier === b.identifier;
}
function lanePin(raw: unknown, role: typeof roles[number]): LanePin {
  const x = obj(raw, ['mode', 'sha256']);
  need((x.mode === 'present' || role === 'notes' && x.mode === 'verified-absent') && hash(x.sha256),
    'invalid independent lane expectation');
  return { mode: x.mode, sha256: x.sha256 };
}
function safeText(value: unknown, allowEmpty = false): value is string {
  if (typeof value !== 'string' || !allowEmpty && value.length === 0 || Buffer.byteLength(value) > 4096) return false;
  return Array.from(value).every(c => {
    const n = c.codePointAt(0)!;
    return n === 9 || n === 10 || n === 13 || n >= 32 && n <= 0xd7ff
      || n >= 0xe000 && n <= 0xfffd || n >= 0x10000 && n <= 0x10ffff;
  });
}
// Observation is an exact, balanced typed event tape, not a processor-provided
// digest or "matched" flag. Profile-specific source and literal checks belong to
// the independent producer, then agree exact bytes here. Nothing renders this.
function measureLane(raw: unknown, role: typeof roles[number]): LanePin {
  const x = obj(raw, ['mode', 'events']);
  need(Array.isArray(x.events) && x.events.length <= 4096, 'candidate lane event count');
  if (x.mode === 'verified-absent') {
    need(role === 'notes' && x.events.length === 0, 'invalid candidate absence shape');
  } else need(x.mode === 'present' && x.events.length > 0, 'invalid candidate lane mode');
  const stack: string[] = [];
  for (const event of x.events) {
    need(Array.isArray(event) && event.length >= 2, 'invalid candidate lane event');
    const [kind, token, attrs] = event;
    if (kind === 'text') {
      need(event.length === 2 && stack.length > 0 && safeText(token), 'invalid candidate lane text');
    } else if (kind === 'start') {
      need(event.length === 3 && exact(/^[a-z][a-z0-9-]{0,31}$/u, token) && stack.length < 32
        && attrs !== null && typeof attrs === 'object' && !Array.isArray(attrs), 'invalid candidate start');
      const pairs = Object.entries(attrs as Dict);
      need(pairs.length <= 16 && pairs.every(([key, value], i) =>
        exact(/^[a-z][a-z0-9-]{0,63}$/u, key) && safeText(value, true) && (!i || key > pairs[i - 1]![0])),
      'unordered or invalid candidate attributes');
      stack.push(token);
    } else need(kind === 'end' && event.length === 2 && stack.length > 0 && stack.pop() === token,
      'unbalanced candidate lane events');
  }
  need(stack.length === 0, 'unbalanced candidate lane events');
  return { mode: x.mode, sha256: sha(wire(['usct.candidate-role-events/v1', role, x.mode, x.events])) };
}
const noSearch = { searchable: false as const };
function resultRow(owner: Identity, reason: Reason | null) {
  return { ...owner, state: reason === null ? 'candidate-roles-matched' as const : 'held' as const,
    reason, ...noSearch };
}
function memberHold(at: unknown, reason: unknown): MemberHold {
  if (at === 'pre-read' && isOne(memberHoldReasons[at], reason)) return { at, reason };
  if (at === 'holder' && isOne(memberHoldReasons[at], reason)) return { at, reason };
  if (at === 'trace' && isOne(memberHoldReasons[at], reason)) return { at, reason };
  throw new Error('invalid candidate member hold diagnostic');
}

function boundTrace(
  trace: Trace, expected: Work, captureHold?: (hold: MemberHold) => void,
): readonly { state: 'identity-only' | 'held'; reason: SourceHold | null }[] | null {
  const t = trace.selected;
  const scheduled = trace.schedule.members.filter(r => r.source.memberName === expected.member);
  need(trace.schedule.edition === expected.edition.slice(3) && scheduled.length === 1 &&
    scheduled[0]?.kind === 'held' && scheduled[0].source.memberSha256 === expected.memberSha256
    && scheduled[0].source.memberBytes === expected.memberBytes, 'wrong scheduled member custody');
  need(t.candidateOnly === true && t.releaseEligible === false && t.edition === expected.edition
    && t.member === expected.member && t.sourceSha256 === expected.memberSha256, 'wrong held scheduler member');
  // This is a private adapter for actual intact results from the existing held
  // importer, not a service accepting JSON that alleges transport authority.
  if (t.state === 'member-held') {
    if (captureHold) captureHold(memberHold(t.at, t.reason));
    return null;
  }
  need(t.state === 'member-identity-accounted' && t.inventorySha256 === expected.inventorySha256
    && t.records.length === expected.owners.length, 'incomplete held scheduler owner roster');
  let counted = 0;
  const records = t.records.map((r, i) => {
    need(sameOwner({ ordinal: i, publisherId: r.publisherId, identifier: r.identifier }, expected.owners[i]!),
      'missing, additional or reordered held scheduler owner');
    if (r.state === 'identity-only' && r.reason === null) counted++;
    else need(r.state === 'held' && isOne(sourceHolds, r.reason), 'invalid held scheduler owner outcome');
    return { state: r.state, reason: r.reason };
  });
  need(t.identityOnlyCount === counted && t.heldCount === records.length - counted, 'invalid scheduler counts');
  return records;
}
function expectedMembers(scope: Dict, oracle: Dict, edition: string) {
  need(Array.isArray(scope.members) && Array.isArray(oracle.members)
    && scope.members.length > 0 && scope.members.length <= 2 && scope.members.length === oracle.members.length,
  'incomplete candidate member roster');
  const memberKeys = ['member', 'memberBytes', 'memberSha256', 'inventorySha256', 'owners'] as const;
  const seen = new Set<string>();
  return scope.members.map((raw, i) => {
    const s = obj(raw, memberKeys), m = obj((oracle.members as unknown[])[i], memberKeys);
    need(exact(name, s.member) && typeof s.memberBytes === 'number' && Number.isSafeInteger(s.memberBytes)
      && s.memberBytes > 0 && s.memberBytes <= maxMemberBytes && hash(s.memberSha256) && hash(s.inventorySha256)
      && m.member === s.member && m.memberBytes === s.memberBytes && m.memberSha256 === s.memberSha256 && m.inventorySha256 === s.inventorySha256
      && !seen.has(s.member) && Array.isArray(s.owners) && Array.isArray(m.owners)
      && s.owners.length > 0 && s.owners.length <= maxOwners && s.owners.length === m.owners.length,
    'unbound or incomplete candidate member expectation');
    seen.add(s.member);
    const title = String(Number(s.member.slice(3, 5)));
    const ids = new Set<string>();
    const rows: OracleRow[] = s.owners.map((item, j) => {
      const a = identity(obj(item, ownerFields), title);
      const b = obj((m.owners as unknown[])[j], [...ownerFields, 'lanes']);
      need(a.ordinal === j && !ids.has(a.publisherId) && sameOwner(a, identity(b, title)),
        'duplicate or reordered independent owner expectation');
      ids.add(a.publisherId);
      const lanes = b.lanes === null ? null : obj(b.lanes, roles);
      return { identity: a, lanes: lanes && roles.map(k => lanePin(lanes[k], k)) };
    });
    return { edition, member: s.member, memberBytes: s.memberBytes, memberSha256: s.memberSha256, inventorySha256: s.inventorySha256, rows };
  });
}

/**
 * Internal observed-only small-title adapter. Both expected SHA values are
 * separately reviewed and held by the trusted caller before any projection.
 * executor is trusted local projection/readback code, receives identities but
 * never the lane oracle. The external runner, not this callback gate, is
 * responsible for child input custody, memory/time and output byte ceilings.
 * No network, page, body, or search publication is authorized.
 */
async function executeCoverage(
  scopeRaw: string, expectedScopeSha256: string, oracleRaw: string, expectedOracleSha256: string,
  traces: readonly Trace[], execute: CandidateShardExecutor, withDiagnostics: boolean,
) {
  need(hash(expectedScopeSha256) && hash(expectedOracleSha256), 'missing independent coverage pins');
  const scope = obj(parse(scopeRaw, expectedScopeSha256), ['schema', 'edition', 'members']);
  const oracle = obj(parse(oracleRaw, expectedOracleSha256), ['schema', 'edition', 'scopeSha256', 'members']);
  need(scope.schema === 'usct.private-small-candidate-coverage/v1'
    && oracle.schema === 'usct.private-candidate-role-oracle/v1' && oracle.scopeSha256 === expectedScopeSha256
    && exact(/^PL [1-9][0-9]{0,2}-[1-9][0-9]{0,3}(?:not[1-9][0-9]{0,3}(?:and[1-9][0-9]{0,3})*)?$/u, scope.edition)
    && oracle.edition === scope.edition, 'different candidate source generation');
  const members = expectedMembers(scope, oracle, scope.edition);
  need(traces.length === members.length, 'missing or extra held scheduler member');
  // Preflight all members and independent identity/hold claims before any worker.
  const prepared = members.map((m, i) => {
    const work = { edition: m.edition, member: m.member, memberBytes: m.memberBytes, memberSha256: m.memberSha256,
      inventorySha256: m.inventorySha256, owners: Object.freeze(m.rows.map(r => Object.freeze(r.identity))) };
    const diagnostic: { member: string; memberSha256: string; sourceHold: MemberHold | null } = {
      member: work.member, memberSha256: work.memberSha256, sourceHold: null,
    };
    const trace = boundTrace(traces[i]!, work, withDiagnostics ? hold => { diagnostic.sourceHold = hold; } : undefined);
    if (trace) for (const [i, x] of trace.entries()) {
      need(x.state === 'identity-only' || m.rows[i]!.lanes === null, 'independent source hold was upgraded');
    }
    return { work, trace, rows: m.rows, diagnostic };
  });
  const observed = [];
  for (const { work, trace, rows } of prepared) {
    const out = new Map<number, ReturnType<typeof resultRow>>();
    const ready: OracleRow[] = [];
    for (const { identity, lanes } of rows) {
      const origin = trace?.[identity.ordinal];
      if (!origin) out.set(identity.ordinal, resultRow(identity, 'source-member-unavailable'));
      else if (origin.reason !== null) out.set(identity.ordinal, resultRow(identity, origin.reason));
      else if (!lanes) out.set(identity.ordinal, resultRow(identity, 'unsupported-source-shape'));
      else ready.push({ identity, lanes });
    }
    for (let i = 0; i < ready.length; i += shardSize) {
      const batch = ready.slice(i, i + shardSize);
      const request = Object.freeze({ ...work, owners: Object.freeze(batch.map(row => row.identity)) });
      const observation = obj(parse(await execute(request)),
        ['edition', 'member', 'memberBytes', 'memberSha256', 'inventorySha256', 'owners']);
      need(observation.edition === work.edition && observation.member === work.member
        && observation.memberBytes === work.memberBytes && observation.memberSha256 === work.memberSha256 && observation.inventorySha256 === work.inventorySha256
        && Array.isArray(observation.owners) && observation.owners.length === batch.length,
      'different or incomplete candidate shard');
      for (const [j, evidence] of observation.owners.entries()) {
        const row = obj(evidence, [...ownerFields, 'status', 'reason', 'lanes']);
        const { identity: expected, lanes } = batch[j]!;
        need(sameOwner(expected, identity(row, String(Number(work.member.slice(3, 5))))),
          'duplicate, missing or reordered candidate shard row');
        let reason: Reason | null;
        if (row.status === 'held') {
          need(isOne(projectionHolds, row.reason) && row.lanes === null, 'invalid candidate shard hold');
          reason = row.reason;
        } else {
          need(row.status === 'observed' && row.reason === null && lanes !== null, 'invalid candidate shard observation');
          const measured = obj(row.lanes, roles);
          const actual = roles.map(k => measureLane(measured[k], k));
          reason = actual.every((pin, k) => pin.mode === lanes[k]!.mode && pin.sha256 === lanes[k]!.sha256)
            ? null : 'independent-role-mismatch';
        }
        out.set(expected.ordinal, resultRow(expected, reason));
      }
    }
    need(out.size === rows.length, 'incomplete emitted candidate owner roster');
    observed.push({ member: work.member, memberBytes: work.memberBytes, memberSha256: work.memberSha256, inventorySha256: work.inventorySha256,
      owners: rows.map(r => out.get(r.identity.ordinal)!) });
  }
  const receipt = { schema: 'usct.private-candidate-coverage-receipt/v1', edition: scope.edition,
    candidateOnly: true as const, releaseEligible: false as const, bodyAdmitted: false as const,
    searchable: false as const, scopeSha256: expectedScopeSha256, oracleSha256: expectedOracleSha256, members: observed };
  return { receipt, diagnostics: {
    schema: 'usct.private-candidate-member-diagnostics/v1' as const, edition: scope.edition,
    scopeSha256: expectedScopeSha256, oracleSha256: expectedOracleSha256,
    candidateOnly: true as const, releaseEligible: false as const,
    members: prepared.map(({ diagnostic }) => diagnostic),
  } };
}

export async function executeSmallCandidateCoverage(
  scopeRaw: string, expectedScopeSha256: string, oracleRaw: string, expectedOracleSha256: string,
  traces: readonly Trace[], execute: CandidateShardExecutor,
) {
  const { receipt } = await executeCoverage(
    scopeRaw, expectedScopeSha256, oracleRaw, expectedOracleSha256, traces, execute, false,
  );
  return receipt;
}

/** Opt in to a separate member diagnostics receipt; ordinary owner accounting is unchanged. */
export function executeSmallCandidateCoverageWithDiagnostics(
  scopeRaw: string, expectedScopeSha256: string, oracleRaw: string, expectedOracleSha256: string,
  traces: readonly Trace[], execute: CandidateShardExecutor,
) {
  return executeCoverage(scopeRaw, expectedScopeSha256, oracleRaw, expectedOracleSha256, traces, execute, true);
}
