import { createHash } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { executeSmallCandidateCoverage, executeSmallCandidateCoverageWithDiagnostics,
  type CandidateShardExecutor } from '../candidate-owner-coverage.js';

type Trace = Parameters<typeof executeSmallCandidateCoverage>[4][number];
const D = (s: string) => createHash('sha256').update(s).digest('hex');
const J = JSON.stringify;
const edition = 'PL 119-162not155';
const keys = ['operative', 'credit', 'notes'] as const;
const owners = (title: number, width: number) => Array.from({ length: width }, (_, i) => ({
  ordinal: i,
  publisherId: 'id00000000-0000-0000-0000-' + String(100 * title + i).padStart(12, '0'),
  identifier: '/us/usc/t' + title + '/s' + String(i + 1),
}));
function fixture() {
  const plan = { schema: 'usct.private-small-candidate-coverage/v1', edition, members: [
    { member: 'usc09.xml', memberBytes: 109544, memberSha256: 'b'.repeat(64), inventorySha256: 'c'.repeat(64), owners: owners(9, 11) },
    { member: 'usc13.xml', memberBytes: 482445, memberSha256: 'd'.repeat(64), inventorySha256: 'e'.repeat(64), owners: owners(13, 1) },
  ] };
  // Detached source expectations deliberately have no processor receipt fields.
  // Case 7 has generic unsupported grammar (no independent role evidence).
  const oracle = { schema: 'usct.private-candidate-role-oracle/v1', edition, scopeSha256: D(J(plan)),
    members: plan.members.map((m, n) => ({ ...m, owners: m.owners.map(o => {
      if (n === 0 && [3, 7].includes(o.ordinal)) return { ...o, lanes: null };
      const lanes = Object.fromEntries(keys.map(key => {
        const mode = key === 'notes' && o.ordinal === 1 ? 'verified-absent' : 'present';
        let tape: unknown[] = [['start', 'p', {}], ['text', key + ' source'], ['end', 'p']];
        if (key === 'operative' && o.ordinal === 0) {
          tape = [['start', 'time', { datetime: '1970-07-31' }], ['text', 'July 31'], ['end', 'time']];
        }
        return [key, { mode, sha256: D(J(['usct.candidate-role-events/v1', key, mode, mode === 'present' ? tape : []])) }];
      }));
      return { ...o, lanes };
    }) })) };
  const schedule: Trace['schedule'] = { edition: edition.slice(3),
    members: plan.members.map(m => ({ kind:'held',source:{ memberName:m.member,
      memberSha256:m.memberSha256,memberBytes:m.memberBytes },reason:'producer-not-implemented' })),
    notRequested:[{title:'53',reason:'publisher-reserved'}],
  };
  const traces = plan.members.map((m,n):Trace => {
    const selected={edition,candidateOnly:true as const,releaseEligible:false as const,
      member:m.member,sourceSha256:m.memberSha256};
    if(n) return {schedule,selected:{...selected,state:'member-held',at:'holder',reason:'pinned-member-unavailable'}};
    return {schedule,selected:{...selected,state:'member-identity-accounted',inventorySha256:m.inventorySha256,
      identityOnlyCount:10,heldCount:1,records:m.owners.map(o=>({publisherId:o.publisherId,identifier:o.identifier,
        ...(o.ordinal===3 ? {state:'held' as const,reason:'typed-grouped-disposition-required' as const}
                         : {state:'identity-only' as const,reason:null})})),
    }};
  });
  return { plan, oracle, traces };
}
// Separately authored observation factory: sends ordered typed evidence, not hashes.
function executorObservation(work: Parameters<CandidateShardExecutor>[0]) {
  const outcomes = work.owners.map(id => {
    if (id.ordinal === 4) return { ...id, status: 'held', reason: 'physical-readback-unavailable', lanes: null };
    const lanes = Object.fromEntries(keys.map(lane => {
      if (lane === 'notes' && id.ordinal === 1) return [lane, { mode: 'verified-absent', events: [] }];
      const element = lane === 'operative' && id.ordinal === 0 ? 'time' : 'p';
      const attrs = element === 'time' ? { datetime: '1970-07-31' } : {};
      const value = element === 'time' ? 'July 31' : lane + ' source';
      return [lane, { mode: 'present', events: [['start', element, attrs], ['text', value], ['end', element]] }];
    }));
    return { ...id, status: 'observed', reason: null, lanes };
  });
  return { ...work, owners: outcomes };
}
const execute: CandidateShardExecutor = async w => J(executorObservation(w));
const invoke = (f: ReturnType<typeof fixture>, via=execute) =>
  executeSmallCandidateCoverage(J(f.plan), D(J(f.plan)), J(f.oracle), D(J(f.oracle)), f.traces, via);

it('executes bounded held-title batches and accounts every member and owner once, without search grants', async () => {
  const f = fixture();
  const stage = vi.fn(execute);
  const result = await invoke(f, stage);
  expect(stage.mock.calls.map(([w]) => w.owners.map(o => o.ordinal))).toEqual([[0, 1, 2, 4, 5, 6, 8, 9], [10]]);
  expect(result.members.map(x => x.member)).toEqual(['usc09.xml', 'usc13.xml']);
  expect(result.members[0]?.owners.map(x => x.ordinal)).toEqual(Array.from({length: 11}, (_, i) => i));
  expect(result.members[0]?.owners.filter(x => x.state === 'held').map(x => x.reason)).toEqual([
    'typed-grouped-disposition-required', 'physical-readback-unavailable', 'unsupported-source-shape',
  ]);
  expect(result.members[1]?.owners[0]?.reason).toBe('source-member-unavailable');
  expect(result.members.flatMap(x => x.owners).every(x => x.searchable === false)).toBe(true);
  expect(result).toMatchObject({ releaseEligible: false, bodyAdmitted: false, searchable: false });
  expect(J(result)).not.toContain('source"');
});
it('requires the separate fixed oracle and detects same-visible changed ISO and absent Notes', async () => {
  const f = fixture();
  let first = true;
  const replay: CandidateShardExecutor = async work => {
    const r = JSON.parse(J(executorObservation(work)));
    if (first) {
      first = false;
      r.owners[0].lanes.operative.events[0][2].datetime = '1970-07-30';
      r.owners[1].lanes.notes = { mode: 'present', events: [['start', 'p', {}], ['text', 'Added Notes'], ['end','p']] };
    }
    return J(r);
  };
  const got = await invoke(f, replay);
  expect(got.members[0]?.owners.slice(0, 2).map(r => r.reason)).toEqual([
    'independent-role-mismatch', 'independent-role-mismatch',
  ]);
  const original = J(f.oracle);
  f.oracle.members[0]!.owners[0]!.lanes!.operative!.sha256 = '0'.repeat(64);
  const stage = vi.fn(execute);
  await expect(executeSmallCandidateCoverage(J(f.plan), D(J(f.plan)), J(f.oracle), D(original), f.traces, stage))
    .rejects.toThrow('unbound candidate coverage packet');
  expect(stage).not.toHaveBeenCalled();
});
it('refuses missing, extra, reordered or wrong-generation scheduler rows before any projection', async () => {
  for (const mutation of ['missing-member', 'reordered-member', 'wrong-member', 'missing-owner', 'reordered-owner', 'upgrade', 'scope-dupe']) {
    const f = fixture();
    const stage = vi.fn(execute);
    const trace = f.traces[0]!.selected;
    if (trace.state !== 'member-identity-accounted') throw new Error('bad synthetic trace');
    if (mutation === 'missing-member') f.traces.pop();
    if (mutation === 'reordered-member') f.traces.reverse();
    if (mutation === 'wrong-member') trace.sourceSha256 = 'f'.repeat(64);
    if (mutation === 'missing-owner') trace.records.pop();
    if (mutation === 'reordered-owner') trace.records.reverse();
    if (mutation === 'upgrade') f.oracle.members[0]!.owners[3]!.lanes = f.oracle.members[0]!.owners[0]!.lanes;
    if (mutation === 'scope-dupe') {
      f.plan.members[1] = f.plan.members[0]!;
      f.oracle.members[1] = f.oracle.members[0]!;
      f.oracle.scopeSha256 = D(J(f.plan));
    }
    await expect(invoke(f, stage)).rejects.toThrow();
    expect(stage).not.toHaveBeenCalled();
  }
});
it('refuses ambiguous, opaque or unauthorized worker DTOs with no candidate receipt', async () => {
  for (const kind of ['extra','missing','reorder','member','self-attested','search','bad-event','oversized']) {
    const run: CandidateShardExecutor = async w => {
      const x = JSON.parse(J(executorObservation(w)));
      if (kind === 'extra') x.owners.push(x.owners[0]);
      if (kind === 'missing') x.owners.pop();
      if (kind === 'reorder') x.owners.reverse();
      if (kind === 'member') x.memberSha256 = 'f'.repeat(64);
      if (kind === 'self-attested') x.owners[0].lanes.operative = { mode: 'present', sha256: '0'.repeat(64) };
      if (kind === 'search') x.owners[0].searchable = true;
      if (kind === 'bad-event') x.owners[0].lanes.operative.events.pop();
      if (kind === 'oversized') return ' '.repeat(256 * 1024 + 1);
      return J(x);
    };
    await expect(invoke(fixture(), run)).rejects.toThrow();
  }
});

it('snapshots verified inputs before worker and suppresses partial receipts after late failure', async () => {
  const f = fixture();
  let calls = 0;
  const worker: CandidateShardExecutor = async w => {
    const packet = await execute(w);
    if (++calls === 1) {
      f.traces.reverse();
      f.oracle.members[0]!.owners.length = 0;
      expect(Object.isFrozen(w.owners) && Object.isFrozen(w.owners[0])).toBe(true);
    }
    return packet;
  };
  expect((await invoke(f, worker)).members[0]?.owners).toHaveLength(11);
  expect(calls).toBe(2);
  let count = 0;
  await expect(invoke(fixture(), async w => ++count === 1 ? execute(w) : '{}')).rejects.toThrow();
  expect(count).toBe(2);
});
it('rejects appendix, reserved member and noncanonical edition before any worker', async () => {
  for (const change of ['usc05A.xml', 'usc53.xml', 'PL 119-162not155not154']) {
    const f = fixture();
    if (change.startsWith('usc')) {
      f.plan.members[0]!.member = change;
      f.oracle.members[0]!.member = change;
    } else f.plan.edition = f.oracle.edition = change;
    f.oracle.scopeSha256 = D(J(f.plan));
    const stage=vi.fn(execute);
    await expect(invoke(f, stage)).rejects.toThrow();
    expect(stage).not.toHaveBeenCalled();
  }
});


it('refuses changed selected schedule width, digest or kind before starting any shard', async () => {
  for (const key of ['width', 'hash', 'kind'] as const) {
    const f=fixture();
    const entry=f.traces[0]!.schedule.members[0]!;
    if (entry.kind!=='held') throw new Error('bad synthetic schedule');
    if (key==='width') Object.defineProperty(entry.source,'memberBytes',{value:entry.source.memberBytes+1});
    if (key==='hash') Object.defineProperty(entry.source,'memberSha256',{value:'f'.repeat(64)});
    if (key==='kind') Object.defineProperty(entry,'kind',{value:'unexpected'});
    const stage=vi.fn(execute);
    await expect(invoke(f,stage)).rejects.toThrow('wrong scheduled member custody');
    expect(stage).not.toHaveBeenCalled();
  }
});

const diagnosticCases = [
  ['pre-read', 'unsupported-member-width'],
  ['pre-read', 'missing-or-unbound-independent-inventory'],
  ['holder', 'pinned-member-unavailable'],
  ['trace', 'invalid-source-encoding'],
  ['trace', 'independent-owner-trace-refused'],
  ['trace', 'bounded-owner-report-refused'],
] as const;
const invokeWithDiagnostics = (f: ReturnType<typeof fixture>, via=execute) =>
  executeSmallCandidateCoverageWithDiagnostics(J(f.plan), D(J(f.plan)), J(f.oracle), D(J(f.oracle)), f.traces, via);

function allHeld(at: typeof diagnosticCases[number][0], reason: string) {
  const f = fixture();
  for (const trace of f.traces) {
    const { edition, candidateOnly, releaseEligible, member, sourceSha256 } = trace.selected;
    trace.selected = { edition, candidateOnly, releaseEligible, member, sourceSha256,
      state: 'member-held', at, reason };
  }
  return f;
}

it.each(diagnosticCases)('reports %s/%s separately with unchanged owner accounting and no worker', async (at, reason) => {
  const f = allHeld(at, reason);
  const stage = vi.fn(execute);
  const ordinary = await invoke(f, stage);
  const out = await invokeWithDiagnostics(f, stage);
  expect(stage).not.toHaveBeenCalled();
  expect(J(out.receipt)).toBe(J(ordinary));
  expect(out.receipt.members.flatMap(m => m.owners).every(o =>
    o.state === 'held' && o.reason === 'source-member-unavailable' && !o.searchable)).toBe(true);
  expect(out.diagnostics).toEqual({ schema: 'usct.private-candidate-member-diagnostics/v1', edition,
    scopeSha256: D(J(f.plan)), oracleSha256: D(J(f.oracle)), candidateOnly: true, releaseEligible: false,
    members: f.plan.members.map(({ member, memberSha256 }) => ({ member, memberSha256, sourceHold: { at, reason } })) });
});

it('refuses an invalid stage/reason only for diagnostics, without entering any worker', async () => {
  const f = allHeld('holder', 'bounded-owner-report-refused');
  const stage = vi.fn(execute);
  await expect(invoke(f, stage)).resolves.toMatchObject({ candidateOnly: true, releaseEligible: false });
  await expect(invokeWithDiagnostics(f, stage)).rejects.toThrow('invalid candidate member hold diagnostic');
  expect(stage).not.toHaveBeenCalled();
});

it('snapshots member diagnostics before dispatch and does not return a partial sidecar after a late shard failure', async () => {
  const f = fixture();
  const accounted = await invokeWithDiagnostics(f, async work => {
    const held = f.traces[1]!.selected;
    if (held.state !== 'member-held') throw new Error('bad synthetic held trace');
    held.reason = 'mutated-after-dispatch';
    return execute(work);
  });
  expect(accounted.diagnostics.members.map(m => m.sourceHold)).toEqual([
    null, { at: 'holder', reason: 'pinned-member-unavailable' },
  ]);
  expect(J(accounted.receipt)).toBe(J(await invoke(fixture())));
  let calls = 0;
  await expect(invokeWithDiagnostics(fixture(), async w => ++calls === 1 ? execute(w) : '{}')).rejects.toThrow();
  expect(calls).toBe(2);
});
