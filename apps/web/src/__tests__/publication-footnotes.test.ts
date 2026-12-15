import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifyFootnotePublication } from '../lib/publication-footnotes.js';
import { loadPublicationFootnotes } from '../lib/publication-footnote-input.js';

const digest = (s: string) => createHash('sha256').update(s).digest('hex');
const receipt = {
  schemaVersion: 'usct.publication-receipt/v1', publicationId: 'publication1',
  acceptedDataCommitSha: 'a'.repeat(40), trackerSubmodulePinSha: 'a'.repeat(40),
  acceptedDataTag: 'pl-119-154', trackerBuildCommitSha: 'b'.repeat(40),
  promotedAt: '2026-12-15T00:00:00.000Z', validationPassed: true, requiredScopesComplete: true, manifestDigest: 'c'.repeat(64),
};
const route = 'title-26/chapter-1/section-3';
const body = '# 3. Witness\n\nText[1](#civic-fn-demo)\n\n## Notes\n\n[1](#civic-fnref-demo) Editorial.';
const source = 'd'.repeat(64);
const proof = {
  owner: '/us/usc/t26/s3', bodySha256: digest(body), edition: 'PL 119-154', memberSha256: source,
  ownerLocator: '/us/usc/t26/main[1]/title[1]/chapter[1]/section[3]',
  occurrences: [{ noteId: 'demo', locator: '/us/usc/t26/main[1]/title[1]/chapter[1]/section[3]/content[1]/ref[1]' }],
  edges: [{ id: 'demo', marker: '1', count: 1 }],
};
const proofBytes = JSON.stringify(proof);
const bodyByRoute = [{ id: route, body, title: '26', section: '3' }];
const base = {
  publicationId: receipt.publicationId, acceptedDataCommitSha: receipt.acceptedDataCommitSha,
  acceptedDataTag: receipt.acceptedDataTag, manifestDigest: receipt.manifestDigest,
};
const bundle = {
  schema: 'usct.source-footnote-bundle/v1', ...base,
  records: [{ route, proofJson: proofBytes }],
};
function pins(bytes: string) {
  return { schema: 'usct.source-footnote-pin/v1', ...base, bundleSha256: digest(bytes), sourceMembers: { '26': source } };
}

describe('publication footnote evidence admission', () => {
  it('binds the body, owner, route, source member, and independent bundle pin', () => {
    const bytes = JSON.stringify(bundle);
    const tested = verifyFootnotePublication({ receipt, trustedPin: pins(bytes), bundle: bytes, entries: bodyByRoute });
    if (!tested.ok) throw tested.error;
    expect(tested.value.get(route)).toEqual({ proof, pinned: { edition: proof.edition, memberSha256: source, proofSha256: digest(proofBytes) } });
  });

  it.each([
    ['altered bytes after pinning', JSON.stringify(bundle) + '\n', pins(JSON.stringify(bundle)), receipt, bodyByRoute],
    ['another accepted data commit', JSON.stringify(bundle), pins(JSON.stringify(bundle)), { ...receipt, acceptedDataCommitSha: 'e'.repeat(40) }, bodyByRoute],
    ['unadmitted receipt', JSON.stringify(bundle), pins(JSON.stringify(bundle)), { ...receipt, requiredScopesComplete: false }, bodyByRoute],
    ['changed staged body', JSON.stringify(bundle), pins(JSON.stringify(bundle)), receipt, [{ ...bodyByRoute[0]!, body: body + ' changed' }]],
    ['orphan evidence', JSON.stringify(bundle), pins(JSON.stringify(bundle)), receipt, []],
    ['wrong publisher member', JSON.stringify(bundle), { ...pins(JSON.stringify(bundle)), sourceMembers: { '26': 'e'.repeat(64) } }, receipt, bodyByRoute],
  ])('refuses %s without returning any usable proof', (_label, bytes, trustedPin, candidateReceipt, entries) => {
    expect(verifyFootnotePublication({ receipt: candidateReceipt, bundle: bytes, trustedPin, entries }).ok).toBe(false);
  });

  it.each([
    ['missing proof for a reserved anchor', []],
    ['duplicate route proof', [bundle.records[0]!, bundle.records[0]!]],
    ['wrong source owner', [{ route, proofJson: JSON.stringify({ ...proof, owner: '/us/usc/t26/s4' }) }]],
  ])('refuses %s even when the bundle is pinned', (_label, records) => {
    const bytes = JSON.stringify({ ...bundle, records });
    expect(verifyFootnotePublication({ receipt, bundle: bytes, trustedPin: pins(bytes), entries: bodyByRoute }).ok).toBe(false);
  });
});


describe('tracker-owned footnote input readback', () => {
  it('accepts a committed tracker pin and clean data but refuses dirty or uncommitted evidence', () => {
    const root = mkdtempSync(join(tmpdir(), 'tracker-footnote-input-'));
    const web = join(root, 'apps/web');
    const data = join(web, 'content-data');
    const inputs = join(web, 'build-inputs/source-footnotes');
    const trackPin = join(inputs, 'pin.json');
    const git = (repo: string, ...args: string[]) => execFileSync('git', ['-C', repo, ...args], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
    const commit = (repo: string) => git(repo, '-c', 'user.name=Footnote test', '-c', 'user.email=footnote-test@example.invalid', '-c', 'commit.gpgSign=false', 'commit', '-qm', 'test fixture');
    try {
      mkdirSync(data, { recursive: true });
      mkdirSync(join(web, 'public'));
      mkdirSync(inputs, { recursive: true });
      git(root, 'init', '-q');
      writeFileSync(join(root, 'README.md'), 'No-pin release fixture');
      git(root, 'add', 'README.md');
      commit(root);
      expect(loadPublicationFootnotes({ trackerRoot: root, entries: bodyByRoute }).ok).toBe(true);
      git(data, 'init', '-q');
      writeFileSync(join(data, 'owner.md'), body);
      git(data, 'add', 'owner.md');
      commit(data);
      const dataSha = git(data, 'rev-parse', 'HEAD');
      const receiptBound = { ...receipt, acceptedDataCommitSha: dataSha, trackerSubmodulePinSha: dataSha };
      writeFileSync(join(web, 'public/publication-receipt.json'), JSON.stringify(receiptBound));
      const content = JSON.stringify({ ...bundle, acceptedDataCommitSha: dataSha });
      const committed = JSON.stringify({ ...pins(content), acceptedDataCommitSha: dataSha });
      writeFileSync(join(inputs, 'bundle.json'), content);
      writeFileSync(trackPin, committed);
      expect(loadPublicationFootnotes({ trackerRoot: root, entries: bodyByRoute }).ok).toBe(false);
      git(root, 'add', 'apps/web/build-inputs/source-footnotes/pin.json');
      commit(root);
      expect(loadPublicationFootnotes({ trackerRoot: root, entries: bodyByRoute }).ok).toBe(false);
      git(root, 'add', 'apps/web/content-data');
      commit(root);
      const result = loadPublicationFootnotes({ trackerRoot: root, entries: bodyByRoute });
      if (!result.ok) throw result.error;
      expect(result.value.get(route)?.proof).toEqual(proof);
      // A commit names the original pin even when a replacement ref changes ordinary Git lookup.
      const head = git(root, 'rev-parse', 'HEAD');
      const oldBlob = git(root, 'rev-parse', 'HEAD:apps/web/build-inputs/source-footnotes/pin.json');
      const substitutedBundle = content + '\n';
      const substitutedPin = JSON.stringify({ ...pins(substitutedBundle), acceptedDataCommitSha: dataSha });
      writeFileSync(trackPin, substitutedPin);
      writeFileSync(join(inputs, 'bundle.json'), substitutedBundle);
      const otherBlob = git(root, 'hash-object', '-w', 'apps/web/build-inputs/source-footnotes/pin.json');
      git(root, 'replace', oldBlob, otherBlob);
      expect(git(root, 'rev-parse', 'HEAD')).toBe(head);
      expect(loadPublicationFootnotes({ trackerRoot: root, entries: bodyByRoute }).ok).toBe(false);
      git(root, 'replace', '-d', oldBlob);
      writeFileSync(trackPin, committed);
      writeFileSync(join(inputs, 'bundle.json'), content);

      // Removing both files must not turn a committed evidence-bearing release into a legacy one.
      unlinkSync(trackPin);
      unlinkSync(join(inputs, 'bundle.json'));
      expect(loadPublicationFootnotes({
        trackerRoot: root, entries: [{ ...bodyByRoute[0]!, body: '# 3. Clean-looking replacement' }],
      }).ok).toBe(false);
      writeFileSync(trackPin, committed);
      writeFileSync(join(inputs, 'bundle.json'), content);

      writeFileSync(trackPin, committed + '\n');
      expect(loadPublicationFootnotes({ trackerRoot: root, entries: bodyByRoute }).ok).toBe(false);
      writeFileSync(trackPin, committed);
      writeFileSync(join(data, 'owner.md'), body + ' altered');
      expect(loadPublicationFootnotes({ trackerRoot: root, entries: bodyByRoute }).ok).toBe(false);
    } finally {
      rmSync(root, { recursive: true });
    }
  });
});
