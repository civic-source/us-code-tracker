import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkedSourceRelease } from '../lib/source-release-admission.js';

const release = 'pl-119-154';
const sha = (value: string) => createHash('sha256').update(value).digest('hex');
const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], {
  encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
}).trim();
const commit = (repo: string) => git(repo, '-c', 'user.name=Admission fixture', '-c', 'user.email=admission@example.invalid',
  '-c', 'commit.gpgSign=false', 'commit', '-qm', 'Test evidence fixture');

function fixtures<T>(check: (tracker: string, data: string, candidate: { commitSha: string; treeSha: string; tagName: string }) => T): T {
  const root = mkdtempSync(join(tmpdir(), 'source-admission-'));
  try {
    const tracker = join(root, 'tracker');
    const data = join(root, 'data');
    mkdirSync(tracker);
    mkdirSync(join(data, 'statutes/title-2/chapter-1'), { recursive: true });
    mkdirSync(join(data, 'statutes/title-18/chapter-1'), { recursive: true });
    git(tracker, 'init', '-q');
    git(data, 'init', '-q');
    writeFileSync(join(tracker, 'README.md'), 'Test tracker');
    git(tracker, 'add', '.');
    commit(tracker);
    writeFileSync(join(data, 'statutes/title-2/chapter-1/section-1.md'), '# Fixture 1');
    writeFileSync(join(data, 'statutes/title-18/chapter-1/section-2.md'), '# Fixture 2');
    git(data, 'add', '-A');
    commit(data);
    return check(tracker, data, { commitSha: git(data, 'rev-parse', 'HEAD'), treeSha: git(data, 'rev-parse', 'HEAD^{tree}'), tagName: release });
  } finally { rmSync(root, { recursive: true }); }
}

const expectedTitles = [
  { title: '18', memberSha256: 'a'.repeat(64), inventorySha256: 'b'.repeat(64), owners: 1 },
  { title: '2', memberSha256: 'c'.repeat(64), inventorySha256: 'd'.repeat(64), owners: 1 },
];
const facts = {
  repository: 'civic-source/us-code', release, publisherManifestSha256: 'e'.repeat(64),
  transformerRecipeSha256: 'f'.repeat(64), verifierRecipeSha256: '1'.repeat(64),
};
function publishTestPolicy(tracker: string, candidate: { commitSha: string; treeSha: string },
  titles = expectedTitles, held = 0, commitPolicy = true) {
  const directory = join(tracker, 'data', 'source-admission');
  mkdirSync(directory, { recursive: true });
  const report = JSON.stringify({
    schemaVersion: 'usct.source-fidelity-admission/v2', scope: 'complete-source-to-data', ...facts,
    dataCommitSha: candidate.commitSha, dataTreeSha: candidate.treeSha,
    titles: titles.map(t => ({ title: t.title, memberSha256: t.memberSha256,
      inventorySha256: t.inventorySha256, ownersChecked: t.owners, ownersHeld: held })),
  }) + '\n';
  writeFileSync(join(directory, release + '.evidence.json'), report);
  writeFileSync(join(directory, release + '.policy.json'), JSON.stringify({
    schemaVersion: 'usct.source-fidelity-policy/v2', ...facts, evidenceSha256: sha(report), titles: expectedTitles,
  }));
  if (commitPolicy) {
    git(tracker, 'add', 'data/source-admission');
    commit(tracker);
  }
}

describe('independently pinned source release coverage', () => {
  it('does not exempt an older release from committed coverage evidence', () => {
    fixtures((tracker, data, candidate) => {
      expect(checkedSourceRelease(tracker, data, { ...candidate, tagName: 'pl-119-142' }).ok).toBe(false);
    });
  });

  it('refuses a new release with no Tracker-committed trust policy, including a worktree-only policy', () => {
    fixtures((tracker, data, candidate) => {
      expect(checkedSourceRelease(tracker, data, candidate).ok).toBe(false);
      publishTestPolicy(tracker, candidate, expectedTitles, 0, false);
      expect(checkedSourceRelease(tracker, data, candidate).ok).toBe(false);
    });
  });

  it('refuses a count-only candidate in the checker without mutating the receipt or index', () => {
    fixtures((tracker, data, candidate) => {
      git(data, 'tag', candidate.tagName);
      const receiptDir = join(tracker, 'apps/web/public');
      mkdirSync(receiptDir, { recursive: true });
      const receipt = join(receiptDir, 'publication-receipt.json');
      const old = Buffer.from('legacy accepted receipt bytes');
      writeFileSync(receipt, old);
      const index = git(tracker, 'write-tree');
      expect(checkedSourceRelease(tracker, data, candidate).ok).toBe(false);
      expect(readFileSync(receipt)).toEqual(old);
      expect(git(tracker, 'write-tree')).toBe(index);
      expect(existsSync(join(receiptDir, 'publication-history.json'))).toBe(false);
    });
  });

  it('rejects a tree object supplied as the candidate commit even with matching committed evidence', () => {
    fixtures((tracker, data, candidate) => {
      const forged = { ...candidate, commitSha: candidate.treeSha };
      publishTestPolicy(tracker, forged);
      expect(checkedSourceRelease(tracker, data, forged).ok).toBe(false);
    });
  });

  it('accepts exact committed evidence only for the exact complete synthetic title set and tree', () => {
    fixtures((tracker, data, candidate) => {
      publishTestPolicy(tracker, candidate);
      expect(checkedSourceRelease(tracker, data, candidate)).toMatchObject({ ok: true });
      expect(checkedSourceRelease(tracker, data, { ...candidate, treeSha: 'a'.repeat(40) }).ok).toBe(false);
    });
  });

  it('refuses one held owner even with matching evidence digest', () => {
    fixtures((tracker, data, candidate) => {
      publishTestPolicy(tracker, candidate, expectedTitles, 1);
      expect(checkedSourceRelease(tracker, data, candidate).ok).toBe(false);
    });
  });

  it('refuses a subset with matching counts for all reported titles', () => {
    fixtures((tracker, data, candidate) => {
      publishTestPolicy(tracker, candidate, expectedTitles.slice(0, 1));
      expect(checkedSourceRelease(tracker, data, candidate).ok).toBe(false);
    });
  });

  it('refuses a candidate whose committed tree is missing one expected title', () => {
    fixtures((tracker, data, initial) => {
      git(data, 'rm', '-r', 'statutes/title-18');
      commit(data);
      const candidate = { ...initial, commitSha: git(data, 'rev-parse', 'HEAD'), treeSha: git(data, 'rev-parse', 'HEAD^{tree}') };
      publishTestPolicy(tracker, candidate);
      expect(checkedSourceRelease(tracker, data, candidate).ok).toBe(false);
    });
  });
});
