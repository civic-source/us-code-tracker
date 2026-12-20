import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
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
  titles = expectedTitles, held = 0, commitPolicy = true, fixtureRelease = release) {
  const directory = join(tracker, 'data', 'source-admission');
  mkdirSync(directory, { recursive: true });
  const report = JSON.stringify({
    schemaVersion: 'usct.source-fidelity-admission/v2', scope: 'complete-source-to-data', ...facts, release: fixtureRelease,
    dataCommitSha: candidate.commitSha, dataTreeSha: candidate.treeSha,
    titles: titles.map(t => ({ title: t.title, memberSha256: t.memberSha256,
      inventorySha256: t.inventorySha256, ownersChecked: t.owners, ownersHeld: held })),
  }) + '\n';
  writeFileSync(join(directory, fixtureRelease + '.evidence.json'), report);
  writeFileSync(join(directory, fixtureRelease + '.policy.json'), JSON.stringify({
    schemaVersion: 'usct.source-fidelity-policy/v2', ...facts, release: fixtureRelease, evidenceSha256: sha(report), titles: expectedTitles,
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

describe('read-only source assessment CLI', () => {
  it('uses only committed evidence for the explicit edition and exact data object without publication mutations', () => {
    fixtures((tracker, data, candidate) => {
      const edition = 'pl-119-162not155'; // Synthetic Git fixture, not an OLRC qualification.
      const cli = fileURLToPath(new URL('../promote-publication.ts', import.meta.url));
      const markerPaths = [
        'apps/web/public/publication-receipt.json',
        'apps/web/public/publication-history.json',
        'apps/web/public/search-shards/manifest.json',
      ];
      mkdirSync(join(tracker, 'apps/web/public/search-shards'), { recursive: true });
      for (const path of markerPaths) writeFileSync(join(tracker, path), path + '\n');
      git(tracker, 'update-index', '--add', '--cacheinfo', `160000,${candidate.commitSha},apps/web/content-data`);
      const snapshot = () => ({
        trackerHead: git(tracker, 'rev-parse', 'HEAD'),
        dataHead: git(data, 'rev-parse', 'HEAD'),
        index: git(tracker, 'ls-files', '--stage'),
        tags: git(data, 'tag', '--list'),
        markers: markerPaths.map(path => readFileSync(join(tracker, path)).toString('base64')),
      });
      function invoke(args: string[], selectedTracker = tracker, selectedData = data) {
        const before = snapshot();
        const result = spawnSync(process.execPath, ['--import', 'tsx', cli,
          '--tracker-repo', selectedTracker, '--data-repo', selectedData, ...args],
        { encoding: 'utf8', timeout: 5000, maxBuffer: 16 * 1024 });
        if (result.error) throw result.error;
        expect(snapshot()).toEqual(before);
        return result;
      }
      const opts = (tag: string, ref: string) => ['--action', 'assess-source', '--release', tag, '--ref', ref];
      const run = (tag: string, ref: string) => invoke(opts(tag, ref));
      function refused(tag: string, ref: string) {
        const result = run(tag, ref);
        expect(result.status, result.stderr).toBe(1);
        expect(result.stdout).toBe('');
        expect(result.stderr).toMatch(/^Source assessment (refused|requires)/);
      }

      for (const args of [
        ['--action', 'assess-source', '--action', 'promote'],
        ['--action', 'promote', '--action', 'assess-source'],
        [...opts(edition, candidate.commitSha), '--action=promote'],
        ['--action=promote', ...opts(edition, candidate.commitSha)],
        [...opts(edition, candidate.commitSha), '--release', edition],
        [...opts(edition, candidate.commitSha), '--ref', candidate.commitSha],
        [...opts(edition, candidate.commitSha), '--data-repo', data],
      ]) {
        const rejection = invoke(args);
        expect(rejection.status).toBe(1);
        expect(rejection.stdout).toBe('');
        expect(rejection.stderr).toBe('Source assessment requires exactly one action, release and ref, with no repeated options\n');
      }
      refused(edition, candidate.commitSha);
      publishTestPolicy(tracker, candidate, expectedTitles, 0, false, edition);
      refused(edition, candidate.commitSha);
      publishTestPolicy(tracker, candidate, expectedTitles, 1, true, edition);
      refused(edition, candidate.commitSha);
      publishTestPolicy(tracker, candidate, expectedTitles, 0, true, edition);
      const assessment = run(edition, candidate.commitSha);
      expect(assessment.status, assessment.stderr).toBe(0);
      expect(assessment.stderr).toBe('');
      expect(JSON.parse(assessment.stdout)).toEqual({
        kind: 'complete-source-to-data', release: edition, commitSha: candidate.commitSha,
        treeSha: candidate.treeSha, publicationAuthorized: false,
        evidenceSha256: sha(readFileSync(join(tracker, 'data/source-admission', edition + '.evidence.json'), 'utf8')),
      });

      // A real local-file promisor clone has an available origin but deliberately lacks objects.
      // Assessment must not fetch the missing data tree OR the committed Tracker policy blob.
      const partial = (repo: string, suffix: string, filter: string) => {
        git(repo, 'config', 'uploadpack.allowFilter', 'true');
        const clone = repo + suffix;
        git(repo, 'clone', '--no-local', '--no-checkout', '--filter=' + filter, repo, clone);
        expect(git(clone, 'config', '--get', 'remote.origin.promisor')).toBe('true');
        return clone;
      };
      const partialData = partial(data, '-partial', 'tree:0');
      const partialTracker = partial(tracker, '-partial', 'blob:none');
      const policyOid = git(tracker, 'rev-parse', 'HEAD:data/source-admission/' + edition + '.policy.json');
      for (const [repo, missing, assessorTracker, assessorData] of [
        [partialData, candidate.treeSha, tracker, partialData],
        [partialTracker, policyOid, partialTracker, data],
      ] as const) {
        const objects = () => readdirSync(join(repo, '.git/objects'), { recursive: true }).sort();
        expect(() => git(repo, '-c', 'protocol.file.allow=never', 'cat-file', '-t', missing)).toThrow();
        const before = objects();
        const rejection = invoke(opts(edition, candidate.commitSha), assessorTracker, assessorData);
        expect(rejection.status).toBe(1);
        expect(rejection.stdout).toBe('');
        expect(rejection.stderr).toBe('Source assessment refused the exact release candidate\n');
        expect(objects()).toEqual(before);
        expect(() => git(repo, '-c', 'protocol.file.allow=never', 'cat-file', '-t', missing)).toThrow();
      }

      refused('pl-119-162', candidate.commitSha);
      refused(edition + '\n', candidate.commitSha);
      refused(edition, 'HEAD');
      refused(edition, candidate.treeSha);
      writeFileSync(join(data, 'statutes/title-18/chapter-1/section-2.md'), '# Different fixture text');
      git(data, 'add', '-A');
      commit(data);
      refused(edition, git(data, 'rev-parse', 'HEAD'));
    });
  }, 45_000);
});
