import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { TokenBucket } from '@civic-source/shared';
import { expect, it } from 'vitest';
import { stageOwnedArchiveTitleCandidate } from '../import-history.js';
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
