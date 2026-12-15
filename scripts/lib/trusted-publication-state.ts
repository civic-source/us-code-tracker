import { readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PublicationReceiptSchema } from '@civic-source/types';
import { trackedBuildGit } from '../../apps/web/src/lib/tracked-build-git.js';

const RECEIPT = 'apps/web/public/publication-receipt.json';
const HISTORY = 'apps/web/public/publication-history.json';
const GITLINK = 'apps/web/content-data';

export function trustedTrackerHead(tracker: string): { root: string; head: string } {
  const root = realpathSync(tracker);
  if (trackedBuildGit(root, ['rev-parse', '--show-toplevel']).trim() !== root) {
    throw new Error('Trusted tracker checkout required');
  }
  const head = trackedBuildGit(root, ['rev-parse', '--verify', 'HEAD^{commit}']).trim();
  if (!/^[a-f0-9]{40}$/.test(head)) throw new Error('Trusted tracker commit required');
  return { root, head };
}

function checkedWorkingFile(root: string, path: string, override?: string): string {
  const expected = join(root, path);
  if ((override && resolve(override) !== expected) || realpathSync(expected) !== expected) {
    throw new Error(`Trusted publication state must use the canonical Tracker path: ${path}`);
  }
  return readFileSync(expected, 'utf8');
}

export function trustedActivePublication(tracker: string, receiptOverride?: string) {
  const { root, head } = trustedTrackerHead(tracker);
  const raw = trackedBuildGit(root, ['cat-file', 'blob', `${head}:${RECEIPT}`]);
  if (checkedWorkingFile(root, RECEIPT, receiptOverride) !== raw) {
    throw new Error('Working receipt differs from the committed active publication');
  }
  const receipt = PublicationReceiptSchema.parse(JSON.parse(raw));
  const pin = receipt.acceptedDataCommitSha;
  if (!receipt.validationPassed || !receipt.requiredScopesComplete || receipt.trackerSubmodulePinSha !== pin
      || trackedBuildGit(root, ['ls-tree', head, '--', GITLINK]).trimEnd() !== `160000 commit ${pin}\t${GITLINK}`
      || trackedBuildGit(root, ['ls-files', '--stage', '--', GITLINK]).trimEnd() !== `160000 ${pin} 0\t${GITLINK}`) {
    throw new Error('Active publication does not match the committed and staged Tracker gitlink');
  }
  return { root, head, receipt };
}

export function requireExactDataCheckout(root: string, expected: string): string {
  const checkout = join(root, GITLINK);
  if (realpathSync(checkout) !== checkout
      || trackedBuildGit(checkout, ['rev-parse', '--show-toplevel']).trim() !== checkout
      || trackedBuildGit(checkout, ['rev-parse', '--verify', 'HEAD^{commit}']).trim() !== expected
      || trackedBuildGit(checkout, ['status', '--porcelain=v1', '--untracked-files=normal']).trim()) {
    throw new Error('Reader data checkout is missing, modified, or differs from the active edition');
  }
  return checkout;
}

export function trustedPredecessor(tracker: string, receiptOverride?: string, historyOverride?: string) {
  const { root, head, receipt } = trustedActivePublication(tracker, receiptOverride);
  const raw = trackedBuildGit(root, ['cat-file', 'blob', `${head}:${HISTORY}`]);
  if (checkedWorkingFile(root, HISTORY, historyOverride) !== raw) {
    throw new Error('Working history differs from committed publication history');
  }
  const id = receipt.predecessorPublicationId;
  const sha = receipt.predecessorDataCommitSha;
  if (!id || !sha || id === receipt.publicationId || sha === receipt.acceptedDataCommitSha) {
    throw new Error('Active publication has no distinct, fully recorded predecessor');
  }
  const history = PublicationReceiptSchema.array().parse(JSON.parse(raw));
  const rows = history.filter(row => row.publicationId === id);
  const predecessor = rows[0];
  if (rows.length !== 1 || !predecessor || predecessor.acceptedDataCommitSha !== sha
      || predecessor.trackerSubmodulePinSha !== sha || !predecessor.validationPassed || !predecessor.requiredScopesComplete) {
    throw new Error('Committed history has no unique accepted predecessor with the exact recorded id, SHA and gitlink');
  }
  const checkout = requireExactDataCheckout(root, receipt.acceptedDataCommitSha);
  return { predecessor, checkout, current: receipt };
}
