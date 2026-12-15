import { createHash } from 'node:crypto';
import { ok, err, type Result, type PublicationReceipt } from '@civic-source/types';
import { trackedBuildGit } from '../../apps/web/src/lib/tracked-build-git.js';

import { requireExactDataCheckout, trustedActivePublication, trustedTrackerHead } from './trusted-publication-state.js';

type Candidate = { commitSha: string; treeSha: string; tagName: string };
type TitlePolicy = { title: string; memberSha256: string; inventorySha256: string; owners: number };
type Policy = {
  repository: 'civic-source/us-code'; release: string; publisherManifestSha256: string;
  transformerRecipeSha256: string; verifierRecipeSha256: string; evidenceSha256: string; titles: TitlePolicy[];
};
type Admission = { kind: 'unchanged-legacy'; receipt: PublicationReceipt } | { kind: 'complete-source-to-data'; evidenceSha256: string };
const SHA = /^[a-f0-9]{64}$/;
const GIT = /^[a-f0-9]{40}$/;
const TAG = /^pl-\d+-\d+(?:not\d+)*$/;
const TITLE = /^[1-9][0-9]*[a-z]?$/;
const LEGACY = { tagName: 'pl-119-142', commitSha: '7297bf86fe00c0f850e1da9df5af5a03383fea70',
  treeSha: '62bd969eefa501b0bb324f37e23e284603488ff8' } as const;

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasKeys(value: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function isSha(value: unknown): value is string {
  return typeof value === 'string' && SHA.test(value);
}

function title(value: unknown): TitlePolicy {
  if (!object(value) || !hasKeys(value, ['title', 'memberSha256', 'inventorySha256', 'owners'])
      || typeof value.title !== 'string' || !TITLE.test(value.title) || !isSha(value.memberSha256)
      || !isSha(value.inventorySha256) || typeof value.owners !== 'number'
      || !Number.isSafeInteger(value.owners) || value.owners < 1) {
    throw new Error('Invalid title in trusted source coverage policy');
  }
  return { title: value.title, memberSha256: value.memberSha256, inventorySha256: value.inventorySha256, owners: value.owners };
}

function policy(raw: string): Policy {
  const value: unknown = JSON.parse(raw);
  if (!object(value) || !hasKeys(value, ['schemaVersion', 'repository', 'release', 'publisherManifestSha256',
    'transformerRecipeSha256', 'verifierRecipeSha256', 'evidenceSha256', 'titles'])
      || value.schemaVersion !== 'usct.source-fidelity-policy/v2' || value.repository !== 'civic-source/us-code'
      || typeof value.release !== 'string' || !TAG.test(value.release) || !isSha(value.publisherManifestSha256)
      || !isSha(value.transformerRecipeSha256) || !isSha(value.verifierRecipeSha256) || !isSha(value.evidenceSha256)
      || !Array.isArray(value.titles) || value.titles.length < 1 || value.titles.length > 128) {
    throw new Error('Invalid trusted source coverage policy');
  }
  const titles = (value.titles as unknown[]).map(title);
  if (new Set(titles.map(row => row.title)).size !== titles.length) throw new Error('Duplicate trusted source title');
  return { repository: value.repository, release: value.release, publisherManifestSha256: value.publisherManifestSha256,
    transformerRecipeSha256: value.transformerRecipeSha256, verifierRecipeSha256: value.verifierRecipeSha256,
    evidenceSha256: value.evidenceSha256, titles };
}

function completeStatement(candidate: Candidate, trusted: Policy): string {
  return JSON.stringify({
    schemaVersion: 'usct.source-fidelity-admission/v2', scope: 'complete-source-to-data',
    repository: trusted.repository, release: trusted.release,
    publisherManifestSha256: trusted.publisherManifestSha256,
    transformerRecipeSha256: trusted.transformerRecipeSha256, verifierRecipeSha256: trusted.verifierRecipeSha256,
    dataCommitSha: candidate.commitSha, dataTreeSha: candidate.treeSha,
    titles: trusted.titles.map(row => ({ title: row.title, memberSha256: row.memberSha256,
      inventorySha256: row.inventorySha256, ownersChecked: row.owners, ownersHeld: 0 })),
  }) + '\n';
}

function actualTitles(data: string, candidate: Candidate): string[] {
  const ids = trackedBuildGit(data, ['ls-tree', `${candidate.commitSha}:statutes`]).trim().split('\n');
  return ids.map(row => {
    const name = /^040000 tree [a-f0-9]{40}\ttitle-([1-9][0-9]*[a-z]?)$/.exec(row)?.[1];
    if (!name) throw new Error('Unexpected entry in candidate statute title tree');
    return name;
  }).sort();
}

function checkRecordedEvidence(tracker: string, data: string, candidate: Candidate): Admission {
  const { root, head } = trustedTrackerHead(tracker);
  const prefix = `${head}:data/source-admission/${candidate.tagName}`;
  const trusted = policy(trackedBuildGit(root, ['cat-file', 'blob', `${prefix}.policy.json`]));
  if (trusted.release !== candidate.tagName) throw new Error('Source coverage policy does not match candidate release');
  if (actualTitles(data, candidate).join(',') !== trusted.titles.map(row => row.title).sort().join(',')) {
    throw new Error('Candidate statute tree does not cover exactly the reviewed publisher titles');
  }
  const evidence = trackedBuildGit(root, ['cat-file', 'blob', `${prefix}.evidence.json`]);
  if (evidence !== completeStatement(candidate, trusted)
      || createHash('sha256').update(evidence).digest('hex') !== trusted.evidenceSha256) {
    throw new Error('Source evidence does not match the complete release, exact candidate and reviewed digest');
  }
  return { kind: 'complete-source-to-data', evidenceSha256: trusted.evidenceSha256 };
}

/** Source-to-data admission only. Final-render readback and package acceptance are separate gates. */
export function checkedSourceRelease(tracker: string, data: string, candidate: Candidate, receiptPath?: string): Result<Admission> {
  try {
    if (!TAG.test(candidate.tagName) || !GIT.test(candidate.commitSha) || !GIT.test(candidate.treeSha)
        || trackedBuildGit(data, ['rev-parse', '--verify', `${candidate.commitSha}^{tree}`]).trim() !== candidate.treeSha) {
      throw new Error('Source admission requires the exact resolved release commit and tree');
    }
    if (candidate.commitSha === LEGACY.commitSha && candidate.treeSha === LEGACY.treeSha && candidate.tagName === LEGACY.tagName) {
      const { root, receipt } = trustedActivePublication(tracker, receiptPath);
      if (receipt.acceptedDataCommitSha !== LEGACY.commitSha || receipt.acceptedDataTag !== LEGACY.tagName) {
        throw new Error('Legacy exception only allows the same currently published edition');
      }
      requireExactDataCheckout(root, LEGACY.commitSha);
      return ok({ kind: 'unchanged-legacy', receipt });
    }
    return ok(checkRecordedEvidence(tracker, data, candidate));
  } catch (error: unknown) {
    return err(new Error('Source admission refused the release candidate', { cause: error }));
  }
}
