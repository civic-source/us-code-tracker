import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import * as buildGit from '../../apps/web/src/lib/tracked-build-git.js';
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
  it('allows the old exact corpus only as an unchanged currently published rebuild', () => {
    fixtures((tracker, data, newer) => {
      const legacy = { tagName: 'pl-119-142', commitSha: '7297bf86fe00c0f850e1da9df5af5a03383fea70',
        treeSha: '62bd969eefa501b0bb324f37e23e284603488ff8' };
      const checkout = join(tracker, 'apps/web/content-data');
      mkdirSync(checkout, { recursive: true });
      git(checkout, 'init', '-q');
      writeFileSync(join(checkout, 'README'), 'Old edition');
      git(checkout, 'add', '.');
      commit(checkout);
      const oldCheckout = git(checkout, 'rev-parse', 'HEAD');
      const actualGit = buildGit.trackedBuildGit;
      // Stand in for the large pinned data objects; the checkout transitions and Tracker gitlinks are real.
      const mock = vi.spyOn(buildGit, 'trackedBuildGit').mockImplementation((directory, args, maximum) => {
        if (directory === data && args.join(' ') === `rev-parse --verify ${legacy.commitSha}^{tree}`) {
          return legacy.treeSha + '\n';
        }
        const actual = actualGit(directory, args, maximum);
        return directory === checkout && args.join(' ') === 'rev-parse --verify HEAD^{commit}'
          && actual.trim() === oldCheckout ? legacy.commitSha + '\n' : actual;
      });
      const dir = join(tracker, 'apps/web/public');
      mkdirSync(dir, { recursive: true });
      const writeState = (active: typeof newer) => {
        writeFileSync(join(dir, 'publication-receipt.json'), JSON.stringify({
          publicationId: `pub-${active.tagName}-${active.commitSha.slice(0, 12)}`,
          acceptedDataCommitSha: active.commitSha, acceptedDataTag: active.tagName,
          trackerSubmodulePinSha: active.commitSha, trackerBuildCommitSha: git(tracker, 'rev-parse', 'HEAD'),
          promotedAt: '2026-12-15T14:30:00Z', validationPassed: true, requiredScopesComplete: true,
          manifestDigest: 'a'.repeat(64),
        }));
        git(tracker, 'add', 'apps/web/public/publication-receipt.json');
        git(tracker, 'update-index', '--add', '--cacheinfo', `160000,${active.commitSha},apps/web/content-data`);
        commit(tracker);
      };
      try {
        writeState(legacy);
        expect(checkedSourceRelease(tracker, data, legacy)).toMatchObject({ ok: true, value: { kind: 'unchanged-legacy' } });
        writeFileSync(join(checkout, 'README'), 'Different checked-out edition');
        git(checkout, 'add', '.');
        commit(checkout);
        expect(checkedSourceRelease(tracker, data, legacy).ok).toBe(false);
        expect(readFileSync(join(checkout, 'README'), 'utf8')).toBe('Different checked-out edition');
        git(checkout, 'checkout', '--detach', oldCheckout);
        git(tracker, 'update-index', '--cacheinfo', `160000,${newer.commitSha},apps/web/content-data`);
        expect(checkedSourceRelease(tracker, data, legacy).ok).toBe(false);
        writeState(newer);
        expect(checkedSourceRelease(tracker, data, legacy).ok).toBe(false);
      } finally { mock.mockRestore(); }
    });
  });

  it('refuses a new release with no Tracker-committed trust policy, including a worktree-only policy', () => {
    fixtures((tracker, data, candidate) => {
      expect(checkedSourceRelease(tracker, data, candidate).ok).toBe(false);
      publishTestPolicy(tracker, candidate, expectedTitles, 0, false);
      expect(checkedSourceRelease(tracker, data, candidate).ok).toBe(false);
    });
  });

  it('refuses a count-only candidate on the real promotion CLI before mutating the receipt or index', () => {
    fixtures((tracker, data, candidate) => {
      git(data, 'tag', candidate.tagName);
      const receiptDir = join(tracker, 'apps/web/public');
      mkdirSync(receiptDir, { recursive: true });
      const receipt = join(receiptDir, 'publication-receipt.json');
      const old = Buffer.from('legacy accepted receipt bytes');
      writeFileSync(receipt, old);
      const index = git(tracker, 'write-tree');
      expect(() => execFileSync(process.execPath, ['--import', 'tsx', 'scripts/promote-publication.ts',
        '--action', 'promote', '--tracker-repo', tracker, '--data-repo', data, '--ref', candidate.commitSha],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 10000 })).toThrow(/Source admission refused/);
      expect(readFileSync(receipt)).toEqual(old);
      expect(git(tracker, 'write-tree')).toBe(index);
      expect(existsSync(join(receiptDir, 'publication-history.json'))).toBe(false);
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
