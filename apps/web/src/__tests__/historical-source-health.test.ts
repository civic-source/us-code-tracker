import { describe, expect, it } from 'vitest';
import type { SourceRefreshMeta } from '@civic-source/types';
import {
  historicalMembership,
  readHistoricalGenerations,
} from '../../../../scripts/lib/historical-qualification';
import { historicalSourceEvidence } from '../../../../scripts/lib/historical-source-evidence';
import { historicalSourcePins } from '../../../../scripts/lib/olrc-historical-sources';

const collection = 'olrc-pilot-5264964aa90d521b91e8c9f4fbe6a5e252eae8e2b7a65f091bb408bf2706c0ad';
const source = historicalSourcePins.find((pin) => pin.releaseId === 'pl-119-142')!;
const version = readHistoricalGenerations()
  .generations.flatMap((generation) => generation.versions)
  .find(
    (entry) =>
      entry.uscSection === '1001' && historicalMembership(entry).sourceReleaseId === collection,
  )!;

function observation(overrides: Partial<SourceRefreshMeta>): SourceRefreshMeta {
  return {
    source: source.requestedUrl,
    scope: 'sha256:' + source.archive.sha256,
    observedAt: '2026-11-27T12:00:00.000Z',
    status: 'success-nonempty',
    isStale: false,
    retainedPriorSnapshot: false,
    httpStatus: 200,
    ...overrides,
  };
}

function report(latestRefresh?: SourceRefreshMeta) {
  return historicalSourceEvidence(version, collection, latestRefresh);
}

describe('retained OLRC reader health', () => {
  it('distinguishes a completed, clean source check from unknown publisher freshness', () => {
    expect(report()).toMatchObject({
      freshness: 'unknown',
      acquisition: 'succeeded',
      check: 'complete_no_findings',
      lastSuccessfulObservation: source.retrievedAt,
      coverage: { checked: 3, total: 1399 },
    });
  });

  it('retains the last success when a later acquisition fails and the source is stale', () => {
    const failed = observation({
      status: 'failed',
      failureKind: 'network_error',
      httpStatus: 503,
      isStale: true,
      retainedPriorSnapshot: true,
      lastSuccessAt: source.retrievedAt,
    });
    expect(report(failed)).toMatchObject({
      acquisition: 'failed',
      freshness: 'stale',
      lastSuccessfulObservation: source.retrievedAt,
      check: 'complete_no_findings',
    });
  });

  it('refuses a different retained generation labelled with this collection ID', () => {
    const other = readHistoricalGenerations()
      .generations.flatMap((generation) => generation.versions)
      .find(
        (entry) =>
          entry.uscSection === '1001' &&
          entry.sourceQualification?.releaseId === 'pl-119-142' &&
          historicalMembership(entry).sourceReleaseId !== collection,
      )!;
    expect(other).toBeDefined();
    expect(() => historicalSourceEvidence(other, collection)).toThrow();
  });

  it('keeps freshness unknown when an otherwise successful receipt omits that evidence', () => {
    const receipt: Partial<SourceRefreshMeta> = observation({});
    delete receipt.isStale;
    expect(historicalSourceEvidence(version, collection, receipt)).toMatchObject({
      acquisition: 'succeeded',
      freshness: 'unknown',
      lastSuccessfulObservation: receipt.observedAt,
    });
  });

  it('withholds health claims for a different archive or an impossible observation time', () => {
    for (const change of [
      { scope: 'sha256:' + '0'.repeat(64) },
      { observedAt: '2020-01-01T00:00:00Z' },
      { lastSuccessAt: '2030-01-01T00:00:00Z' },
      { httpStatus: 503 },
      { retainedPriorSnapshot: true },
      { expectedPages: 3, completedPages: 1 },
      { completedPages: 1 },
    ]) {
      expect(report(observation(change))).toMatchObject({
        freshness: 'unknown',
        acquisition: 'conflicting_evidence',
        lastSuccessfulObservation: source.retrievedAt,
      });
    }
  });
});
