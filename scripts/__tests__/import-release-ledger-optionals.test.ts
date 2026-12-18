import { describe, expect, it, vi } from 'vitest';
import { recordReleaseLedgerOutcome, type ImportState } from '../lib/import-helpers.js';

const release = { congress: 119, law: 162, lawSegment: '162not155', label: 'PL 119-162not155' };
const now = '2026-12-18T00:00:00.000Z';
const key = '119-162not155';
const existing = {
  tagName: 'pl-119-162not155-rev2', commitSha: 'previous-commit', manifestHash: 'previous-manifest',
  revision: 2, supersedesTag: 'pl-119-162not155',
};
const plain = {
  releaseKey: key, label: release.label, status: 'complete',
  titleOutcomes: { '09': 'ok' }, failedTitles: [], updatedAt: now,
};
const state = (): ImportState => ({ lastCompletedReleasePoint: null, manifests: {} });

describe('optional import ledger metadata remains absent or retains its exact value', () => {
  it('does not create optional own keys when meta and prior record are absent', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(now));
      const entry = recordReleaseLedgerOutcome(state(), release, { '09': 'ok' });
      expect(entry).toStrictEqual(plain);
    } finally {
      vi.useRealTimers();
    }
  });

  it('uses prior values for omitted or undefined meta entries and prefers provided values', () => {
    const checkpoint = state();
    recordReleaseLedgerOutcome(checkpoint, release, { '09': 'ok' }, { ...existing, nowIso: now });
    const entry = recordReleaseLedgerOutcome(checkpoint, release, { '09': 'ok' }, {
      tagName: undefined, revision: 3, nowIso: now,
    });
    expect(entry).toStrictEqual({ ...plain, ...existing, revision: 3 });
  });

  it('keeps legacy falsy omission, not fallback, for explicit empty or zero values', () => {
    const checkpoint = state();
    recordReleaseLedgerOutcome(checkpoint, release, { '09': 'ok' }, { ...existing, nowIso: now });
    const entry = recordReleaseLedgerOutcome(checkpoint, release, { '09': 'ok' }, {
      tagName: '', commitSha: '', manifestHash: '', revision: 0, supersedesTag: '', nowIso: now,
    });
    expect(entry).toStrictEqual(plain);
  });
});
