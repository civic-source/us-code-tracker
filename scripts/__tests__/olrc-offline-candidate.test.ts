import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { TokenBucket } from '../../packages/shared/src/index.js';
import { expect, it } from 'vitest';
import { stageOwnedArchiveTitleCandidate, stageScheduledOwnedArchiveTitleCandidate } from '../import-history.js';
import { parseReleasePointStr } from '../lib/release-points.js';

const exec = promisify(execFile);
const digest = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
const release = parseReleasePointStr('pl/119/162not155');
const owner = 'id00000000-0000-0000-0000-000000000001';
const source = '<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0">'
  + '<meta><docPublicationName>Online@119-162not155</docPublicationName></meta>'
  + '<main><title identifier="/us/usc/t9"><num value="9">9</num>'
  + '<chapter identifier="/us/usc/t9/ch1"><num value="1">1</num>'
  + '<section id="' + owner + '" identifier="/us/usc/t9/s1"><num value="1">1</num>'
  + '<heading>Definitions</heading><content><p>Fixture operative text.</p></content></section>'
  + '</chapter></title></main></uscDoc>';
const inventory = JSON.stringify({ schema: 'usct.publisher-owner-inventory/v1',
  title: '9', release: 'PL 119-162not155', sourceSha256: digest(source), records: [{
    publisherId: owner, identifier: '/us/usc/t9/s1', chapterIdentifier: '/us/usc/t9/ch1',
    label: '1', sourceStatus: null, disposition: 'chapter', path: 'statutes/title-9/chapter-1/section-1.md',
    members: null,
  }] });

it('reconciles a small offline archive and reports only a candidate member outcome', async () => {
  if (!release) throw new Error('Expected release identity');
  const dir = await mkdtemp(join(tmpdir(), 'olrc-coordinator-test-'));
  try {
    const archivePath = join(dir, 'current.zip');
    const { stdout } = await exec('python3', ['-IB', '-c', `import sys,zipfile,zlib
member=sys.argv[2].encode('utf-8')
with zipfile.ZipFile(sys.argv[1],'w',compression=zipfile.ZIP_DEFLATED) as z:
 z.writestr('usc09.xml',member)
 z.writestr('usc50A.xml',b'<appendix/>')
print(format(zlib.crc32(member),'08x'))`, archivePath, source], { timeout: 5000 });
    const bytes = await readFile(archivePath);
    const rate = new TokenBucket({ capacity: 10, refillRate: 10, refillIntervalMs: 10 });
    const request = { archivePath, archivePin: { sha256: digest(bytes), byteLength: bytes.length },
      memberPin: { name: 'usc09.xml', sha256: digest(source), byteLength: Buffer.byteLength(source) },
      inventory: { json: inventory, sha256: digest(inventory) },
      selection: { archiveEntries: 2, memberCrc32: stdout.trim() }, generatedAt: '2026-12-19T00:00:00.000Z' };
    const projected = await stageOwnedArchiveTitleCandidate(release, '09', request, rate);
    expect(projected).toMatchObject({ state: 'member-projected', candidateOnly: true, releaseEligible: false,
      projectedOwnerCount: 1, inventorySha256: request.inventory.sha256 });
    expect(projected).not.toHaveProperty('sections');

    // Test authority comes from this fixture setup, not the submitted preview request.
    // Both ZIP entries are synthetic; its 50A placeholder is never projected.
    const fixtureMembers = [
      { bytes: Buffer.byteLength(source), crc32: stdout.trim(), filenameFamily: 'regular',
        name: 'usc09.xml', sha256: digest(source) },
      { bytes: 11, crc32: '63522d7e', filenameFamily: 'appendix',
        name: 'usc50A.xml', sha256: digest('<appendix/>') },
    ];
    const officialRaw = JSON.stringify({
      archiveBytes: bytes.length, archiveSha256: digest(bytes), edition: '119-162not155',
      members: fixtureMembers, releaseEligible: false, schema: 'usct.all-title-measured-source-members/v1',
      sourceManifestOnly: true, uncompressedBytes: Buffer.byteLength(source) + 11,
      xmlEditionAndMemberMetadataVerified: true,
    }) + '\n';
    const policyRaw = JSON.stringify({
      edition: '119-162not155', manifestSha256: digest(officialRaw),
      members: fixtureMembers.map(row => ({
        lane: row.name === 'usc50A.xml' ? 'notice' : 'owner', memberSha256: row.sha256, name: row.name,
        noticePath: row.name === 'usc50A.xml' ? 'appendix/pl-119-162not155/title-50a/index.html' : null,
        sampleReceiptSha256: null,
      })),
      releaseEligible: false, reservedTitles: ['53'], schema: 'usct.private-source-member-policy/v1',
    });
    const preview = { officialRaw, policyRaw, archivePath, generatedAt: request.generatedAt, inventoryJson: inventory };
    const expected = { edition: '119-162not155', memberName: 'usc09.xml',
      policySha256: digest(policyRaw), inventorySha256: digest(inventory) };
    const scheduled = await stageScheduledOwnedArchiveTitleCandidate(preview, expected, rate);
    expect(scheduled.selected).toEqual(projected);
    expect(scheduled.schedule.notRequested).toEqual([{ title: '53', reason: 'publisher-reserved' }]);
    expect(scheduled.schedule.members.map(row => row.source.memberName)).toEqual(['usc09.xml', 'usc50A.xml']);
    expect(scheduled.schedule.members[1]).toMatchObject({ kind: 'held', reason: 'source-bytes-not-supplied' });
    await expect(stageScheduledOwnedArchiveTitleCandidate(preview,
      { ...expected, edition: '119-162' }, rate)).rejects.toThrow('edition differs');
    for (const memberName of ['usc50A.xml', 'usc53.xml']) {
      await expect(stageScheduledOwnedArchiveTitleCandidate(preview,
        { ...expected, memberName }, rate)).rejects.toThrow('not in the measured source lane');
    }
    await expect(stageScheduledOwnedArchiveTitleCandidate(
      { ...preview, officialRaw: officialRaw.replace('usc09.xml', 'usc08.xml') }, expected, rate,
    )).rejects.toThrow('Unbound measured ZIP member receipt');
    const absent = await stageScheduledOwnedArchiveTitleCandidate(
      { ...preview, archivePath: join(dir, 'not-present.zip') }, expected, rate,
    );
    expect(absent.selected).toMatchObject({ state: 'member-held', at: 'holder', releaseEligible: false });
    const changedRoster = inventory.replace('/us/usc/t9/s1', '/us/usc/t9/s2');
    const unbound = await stageScheduledOwnedArchiveTitleCandidate(
      { ...preview, inventoryJson: changedRoster }, expected, rate,
    );
    expect(unbound.selected).toMatchObject({ state: 'member-held', at: 'pre-read', releaseEligible: false });

    // Real current manifest/policy; nothing from the real archive is accessed.
    const fixtures = new URL('./fixtures/genuine-olrc/', import.meta.url);
    const official = {
      officialRaw: await readFile(new URL('all-title-119-162not155-measured-zip.json', fixtures), 'utf8'),
      policyRaw: await readFile(new URL('all-title-119-162not155-candidate-policy.json', fixtures), 'utf8'),
      archivePath: join(dir, 'not-present.zip'), generatedAt: request.generatedAt,
    };
    const liveSourceScope = { edition: '119-162not155', memberName: 'usc42.xml',
      policySha256: 'c80362743844965cd72ecd9d9fc64dc21cca65fb05c6ec94899be0ba7799e1f7' };
    const current = await stageScheduledOwnedArchiveTitleCandidate(official, liveSourceScope, rate);
    expect(current.schedule.members).toHaveLength(58);
    expect(current.schedule.notRequested).toEqual([{ title: '53', reason: 'publisher-reserved' }]);
    expect(current.schedule.members.find(row => row.source.memberName === 'usc50A.xml'))
      .toMatchObject({ kind: 'held', reason: 'source-bytes-not-supplied' });
    expect(current.selected).toMatchObject({ candidateOnly: true, releaseEligible: false,
      state: 'member-held', at: 'pre-read', reason: 'unsupported-member-width' });
    expect(current.selected).not.toHaveProperty('projectedOwnerCount');

    const blocked = await stageOwnedArchiveTitleCandidate(release, '09', { ...request,
      archivePath: join(dir, 'not-present.zip'), inventory: { ...request.inventory, json: '{}' } }, rate);
    expect(blocked).toMatchObject({ state: 'member-held', at: 'pre-read', releaseEligible: false });
    const missingArchive = await stageOwnedArchiveTitleCandidate(release, '09', {
      ...request, archivePath: join(dir, 'not-present.zip'),
    }, rate);
    expect(missingArchive).toMatchObject({ state: 'member-held', at: 'holder',
      candidateOnly: true, releaseEligible: false });
    expect(missingArchive).not.toHaveProperty('projectedOwnerCount');

    const wrongRoster = JSON.parse(inventory);
    wrongRoster.records[0].label = '2';
    const wrongRosterJson = JSON.stringify(wrongRoster);
    const semantic = await stageOwnedArchiveTitleCandidate(release, '09', {
      ...request, inventory: { json: wrongRosterJson, sha256: digest(wrongRosterJson) },
    }, rate);
    expect(semantic).toMatchObject({ state: 'member-held', at: 'producer',
      candidateOnly: true, releaseEligible: false });
    expect(semantic).not.toHaveProperty('projectedOwnerCount');
    const { inventory: _unused, ...base } = request;
    const large = await stageOwnedArchiveTitleCandidate(release, '42', { ...base,
      archivePath: join(dir, 'not-present.zip'),
      memberPin: { name: 'usc42.xml', byteLength: 113756773,
        sha256: '38c65900c645205dbb2ba10fdc11081235f05b5d846cbee18bf77dd068661879' },
      selection: { archiveEntries: 58, memberCrc32: '4de954a1' } }, rate);
    expect(large).toMatchObject({ state: 'member-held', at: 'pre-read', reason: 'unsupported-member-width' });
    expect(large).not.toHaveProperty('inventorySha256');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}, 20_000);
