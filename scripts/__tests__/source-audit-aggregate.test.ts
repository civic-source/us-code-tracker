import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { auditInventory, auditSource } from '../lib/source-audit-input.js';

const digest = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');
const xml = '<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"><meta><docPublicationName>Online@119-162not155</docPublicationName></meta><main><title identifier="/us/usc/t18"><num>18</num><chapter identifier="/us/usc/t18/ch2"><num>2</num><section identifier="/us/usc/t18/s31"><num>31.</num><heading>Invented heading</heading><content>Invented fixture text.</content></section></chapter></title></main></uscDoc>';
const aggregateUrl = 'https://uscode.house.gov/download/releasepoints/us/pl/119/162not155/xml_uscAll@119-162not155.zip';

describe('opt-in aggregate source audit', () => {
  let root: string;
  let archive: string;
  let inventory: string;
  let base: { schemaVersion: string; title: string; releaseLabel: string;
    archive: { url: string; sha256: string; byteLength: number };
    member: { name: string; sha256: string; byteLength: number };
    listing: { url: string; sha256: string; byteLength: number };
    selection: { archiveEntries: number; memberCrc32: string } };

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'civic-aggregate-audit-invented-'));
    archive = join(root, 'aggregate.zip'); inventory = join(root, 'inventory.json');
    const source = join(root, 'invented.xml'); await writeFile(source, xml);
    const crc = execFileSync('python3', ['-c',
      'import sys,zipfile,zlib\nb=open(sys.argv[1],"rb").read()\nwith zipfile.ZipFile(sys.argv[2],"x") as z:z.writestr("usc18.xml",b);z.writestr("usc54.xml",b"invented control")\nprint(f"{zlib.crc32(b):08x}")',
      source, archive], { encoding: 'utf8' }).trim();
    const zip = await readFile(archive);
    base = { schemaVersion: 'usct.retained-source-inventory/v2', title: '18', releaseLabel: 'PL 119-162not155',
      archive: { url: aggregateUrl, sha256: digest(zip), byteLength: zip.length },
      member: { name: 'usc18.xml', sha256: digest(xml), byteLength: Buffer.byteLength(xml) },
      listing: { url: 'https://uscode.house.gov/download.html', sha256: digest('invented listing'), byteLength: 16 },
      selection: { archiveEntries: 2, memberCrc32: crc } };
    await writeFile(inventory, JSON.stringify(base));
  });
  afterEach(async () => { await rm(root, { recursive: true, force: true }); });

  async function edit(fn: (value: typeof base) => void) {
    const value = structuredClone(base); fn(value); await writeFile(inventory, JSON.stringify(value));
  }

  it('selects exact original aggregate member and retains listing and central pins', async () => {
    const value = await auditInventory(inventory);
    expect(value).toEqual(base);
    expect(await auditSource(archive, value)).toEqual(Buffer.from(xml));
  });

  it.each([
    ['edition exclusions', (v: typeof base) => { v.releaseLabel = 'PL 119-162not162'; }],
    ['edition/URL mismatch', (v: typeof base) => { v.releaseLabel = 'PL 119-161not155'; }],
    ['foreign member', (v: typeof base) => { v.member.name = 'usc54.xml'; }],
    ['member alias', (v: typeof base) => { v.member.name = 'usc018.xml'; }],
    ['individual archive URL', (v: typeof base) => { v.archive.url = aggregateUrl.replace('uscAll', 'usc18'); }],
    ['query archive URL', (v: typeof base) => { v.archive.url += '?unexpected=1'; }],
    ['listing URL', (v: typeof base) => { v.listing.url = 'https://example.invalid/download.html'; }],
    ['listing digest', (v: typeof base) => { v.listing.sha256 = 'x'; }],
    ['invalid entry count', (v: typeof base) => { v.selection.archiveEntries = 1; }],
    ['invalid CRC spelling', (v: typeof base) => { v.selection.memberCrc32 = 'BAD'; }],
    ['invalid width', (v: typeof base) => { v.member.byteLength = 128 * 1024 ** 2 + 1; }],
  ] as const)('rejects %s before selected reading', async (_label, change) => {
    await edit(change); await expect(auditInventory(inventory)).rejects.toThrow();
  });

  it.each([
    ['wrong CRC', (v: typeof base) => { v.selection.memberCrc32 = v.selection.memberCrc32 === '00000000' ? 'ffffffff' : '00000000'; }],
    ['wrong entry count', (v: typeof base) => { v.selection.archiveEntries = 3; }],
    ['wrong member hash', (v: typeof base) => { v.member.sha256 = '0'.repeat(64); }],
    ['wrong member width', (v: typeof base) => { v.member.byteLength++; }],
    ['wrong outer hash', (v: typeof base) => { v.archive.sha256 = '0'.repeat(64); }],
    ['wrong outer width', (v: typeof base) => { v.archive.byteLength++; }],
  ] as const)('refuses physically inconsistent %s', async (_label, change) => {
    await edit(change); await expect(auditSource(archive, await auditInventory(inventory))).rejects.toThrow();
  });

  it.each(['ZIP_BZIP2', 'ZIP_LZMA'])('refuses unsupported selected compression %s before materialization', async method => {
    const source = join(root, 'invented.xml');
    execFileSync('python3', ['-c',
      'import sys,zipfile\nwith zipfile.ZipFile(sys.argv[2],"w",compression=getattr(zipfile,sys.argv[3])) as z:z.write(sys.argv[1],"usc18.xml");z.writestr("usc54.xml",b"invented control")',
      source, archive, method]);
    const zip = await readFile(archive);
    await edit(v => { v.archive.sha256 = digest(zip); v.archive.byteLength = zip.length; });
    await expect(auditSource(archive, await auditInventory(inventory))).rejects.toThrow('Unsupported compression for streaming verification');
  });

  it('rejects duplicate compact properties and does not fall through to v1', async () => {
    await writeFile(inventory, JSON.stringify(base).replace('"title":"18"', '"title":"54","title":"18"'));
    await expect(auditInventory(inventory)).rejects.toThrow('compact unique JSON');
    await writeFile(inventory, JSON.stringify({ ...base, schemaVersion: 'usct.retained-source-inventory/v1' }));
    await expect(auditInventory(inventory)).rejects.toThrow('canonical credential-free');
  });

  it('keeps the full audit CLI report-only and rejects a mismatched publisher edition', async () => {
    const repository = join(root, 'data'); await mkdir(repository);
    execFileSync('git', ['init', '--quiet', repository]);
    execFileSync('git', ['-C', repository, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
      '-c', 'commit.gpgsign=false', 'commit', '--allow-empty', '--quiet', '-m', 'invented empty fixture']);
    const ref = execFileSync('git', ['-C', repository, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    function run(output: string) {
      return spawnSync(process.execPath, ['--import', 'tsx', resolve('scripts/audit-source-correction.ts'),
        '--inventory', inventory, '--archive', archive, '--data-repo', repository, '--accepted-ref', ref,
        '--generated-at', '2026-12-24T00:00:00.000Z', '--output', join(root, output), '--all'],
      { encoding: 'utf8', timeout: 30_000, maxBuffer: 2 * 1024 ** 2 });
    }
    const result = run('audit');
    expect(result.status, result.stdout + result.stderr).toBe(0);
    const report = JSON.parse(await readFile(join(root, 'audit/audit-manifest.json'), 'utf8')) as Record<string, unknown>;
    expect(report).toMatchObject({ source: base, publisherAcquisitionVerified: false,
      selectedFragmentQualified: true, dataAccepted: false, buildCompleted: false, deploymentVerified: false,
      records: [expect.objectContaining({ section: '31', candidatePass: true, storedPass: false })] });
    expect(execFileSync('git', ['-C', repository, 'status', '--porcelain'], { encoding: 'utf8' })).toBe('');
    await edit(value => { value.releaseLabel = 'PL 119-163not155'; value.archive.url = aggregateUrl.replaceAll('162', '163'); });
    const wrong = run('wrong-edition');
    expect(wrong.status).toBe(2);
    await expect(readFile(join(root, 'wrong-edition/audit-manifest.json'))).rejects.toMatchObject({ code: 'ENOENT' });
  }, 60_000);
});
