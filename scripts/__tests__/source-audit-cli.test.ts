import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { auditClock, auditPhaseMetrics } from '../lib/source-audit-io.js';
import { auditFootnote } from '../lib/source-audit-footnote-plan.js';

const fixture = new URL('./fixtures/source-audit/pl-119-142-section-31-derived.xml', import.meta.url);
const digest = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');
const generatedAt = '2026-11-25T01:39:48.293Z';

const pinChanges: Array<[string, { archive?: Record<string, unknown>; member?: Record<string, unknown> }]> = [
    ['archive-digest', { archive: { sha256: '0'.repeat(64) } }],
    ['member-digest', { member: { sha256: '0'.repeat(64) } }],
    ['oversized-member', { member: { byteLength: 128 * 1024 ** 2 + 1 } }],
    ['unsafe-member', { member: { name: '../usc18.xml' } }],
    ['credential-url', { archive: { url: 'https://name:PRIVATE_URL_SENTINEL@uscode.house.gov/source.zip' } }],
    ['query-url', { archive: { url: 'https://uscode.house.gov/download/releasepoints/us/pl/119/142/xml_usc18@119-142.zip?token=PRIVATE_URL_SENTINEL' } }],
  ];

describe('bounded source-correction audit CLI', () => {
  let root: string;
  let repository: string;
  let archive: string;
  let inventory: string;
  let acceptedRef: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'civic-source-audit-'));
    repository = join(root, 'data');
    await mkdir(repository);
    const xml = await readFile(fixture);
    const source = join(root, 'fixture.xml');
    archive = join(root, 'fixture.zip'); inventory = join(root, 'inventory.json');
    await writeFile(source, xml);
    // A derived test envelope is intentionally not an original publisher ZIP.
    execFileSync('python3', ['-c', 'import sys,zipfile\nwith zipfile.ZipFile(sys.argv[2],"w") as z:z.write(sys.argv[1],"usc18.xml")', source, archive]);
    const zip = await readFile(archive);
    await writeFile(inventory, JSON.stringify({ schemaVersion: 'usct.retained-source-inventory/v1', title: '18',
      releaseLabel: 'PL 119-142', archive: { url: 'https://uscode.house.gov/download/releasepoints/us/pl/119/142/xml_usc18@119-142.zip',
        sha256: digest(zip), byteLength: zip.length }, member: { name: 'usc18.xml', sha256: digest(xml), byteLength: xml.length } }));
    const path = join(repository, 'statutes/title-18/chapter-2');
    await mkdir(path, { recursive: true });
    await writeFile(join(path, 'section-31.md'), await readFile(new URL('./fixtures/source-audit/accepted-section-31-7297.md', import.meta.url)));
    execFileSync('git', ['init', '--quiet', repository]);
    execFileSync('git', ['-C', repository, 'add', '.']);
    execFileSync('git', ['-C', repository, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
      '-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'fixture']);
    acceptedRef = execFileSync('git', ['-C', repository, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  });
  afterEach(async () => { await rm(root, { recursive: true, force: true }); });

  function run(output: string, extra: string[] = [], environment = process.env, timeout = 30_000) {
    return spawnSync(process.execPath, ['--import', 'tsx', resolve('scripts/audit-source-correction.ts'),
      '--inventory', inventory, '--archive', archive, '--data-repo', repository, '--accepted-ref', acceptedRef,
      '--generated-at', generatedAt, '--output', join(root, output), ...(extra.includes('--all') ? [] : ['--sections', '31']), ...extra],
    { encoding: 'utf8', timeout, maxBuffer: 2 * 1024 ** 2, env: environment });
  }

  async function replaceSource(xml: string) {
    const source = join(root, 'replacement.xml'); await writeFile(source, xml);
    execFileSync('python3', ['-c', 'import sys,zipfile\nwith zipfile.ZipFile(sys.argv[2],"w") as z:z.write(sys.argv[1],"usc18.xml")', source, archive]);
    const zip = await readFile(archive);
    const value = JSON.parse(await readFile(inventory, 'utf8')) as { archive: { sha256: string; byteLength: number }; member: { sha256: string; byteLength: number } };
    value.archive.sha256 = digest(zip); value.archive.byteLength = zip.length;
    value.member.sha256 = digest(xml); value.member.byteLength = Buffer.byteLength(xml);
    await writeFile(inventory, JSON.stringify(value));
  }

  async function replaceAggregateSource(xml: string) {
    await replaceSource(xml);
    const source = join(root, 'replacement.xml');
    const crc = execFileSync('python3', ['-c',
      'import sys,zipfile\nwith zipfile.ZipFile(sys.argv[2],"w",compression=zipfile.ZIP_DEFLATED) as z:\n z.write(sys.argv[1],"usc18.xml")\n z.writestr("usc19.xml","invented second member")\n print(format(z.getinfo("usc18.xml").CRC,"08x"))',
      source, archive], { encoding: 'utf8' }).trim();
    const zip = await readFile(archive);
    await writeFile(inventory, JSON.stringify({ schemaVersion: 'usct.retained-source-inventory/v2', title: '18',
      releaseLabel: 'PL 119-142', archive: { url: 'https://uscode.house.gov/download/releasepoints/us/pl/119/142/xml_uscAll@119-142.zip',
        sha256: digest(zip), byteLength: zip.length }, member: { name: 'usc18.xml', sha256: digest(xml), byteLength: Buffer.byteLength(xml) },
      listing: { url: 'https://uscode.house.gov/download.html', sha256: digest('invented listing'), byteLength: 16 },
      selection: { archiveEntries: 2, memberCrc32: crc } }));
  }

  it('qualifies reconstructed section31 while retaining the stored all-lane failure and immutable Git input', async () => {
    const before = execFileSync('git', ['-C', repository, 'status', '--porcelain'], { encoding: 'utf8' });
    const process = run('audit');
    expect(process.status, process.stdout + process.stderr).toBe(0);
    const report = JSON.parse(await readFile(join(root, 'audit', 'audit-manifest.json'), 'utf8')) as {
      state: string; selectedFragmentQualified: boolean; dataAccepted: boolean;
      records: Array<{ section: string; storedPass: boolean; candidatePass: boolean; difference: string }>;
    };
    expect(report).toMatchObject({ state: 'renderer-fragment-audit', selectedFragmentQualified: true, dataAccepted: false });
    expect(report.records).toEqual([expect.objectContaining({ section: '31', storedPass: false,
      candidatePass: true, difference: 'body_changed' })]);
    expect(execFileSync('git', ['-C', repository, 'status', '--porcelain'], { encoding: 'utf8' })).toBe(before);
  }, 30_000);
  it('inventories every source record and stages more than100 sections in bounded batches', async () => {
    const xml = '<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"><meta><docPublicationName>Online@119-142</docPublicationName></meta><main><title identifier="/us/usc/t18"><num>18</num><chapter identifier="/us/usc/t18/ch2"><num>2</num>'
      + Array.from({ length: 101 }, (_, index) => `<section identifier="/us/usc/t18/s${index + 1}"><num>${index + 1}.</num><heading>Example</heading><content>Literal test content.</content></section>`).join('')
      + '</chapter></title></main></uscDoc>';
    await replaceSource(xml);
    const process = run('all', ['--all']);
    expect(process.status, process.stdout + process.stderr).toBe(0);
    const report = JSON.parse(await readFile(join(root, 'all/audit-manifest.json'), 'utf8')) as {
      sourceInventory: { topLevelSourceRecords: number }; records: unknown[]; batches: Array<{ sections: string[] }>;
    };
    expect(report.sourceInventory.topLevelSourceRecords).toBe(101);
    expect(report.records).toHaveLength(101);
    expect(report.batches.map(batch => batch.sections.length)).toEqual([100, 1]);
  }, 30_000);

  it('replays canonical manifests byte-for-byte while binding actual producer and oracle identities', async () => {
    const first = run('cold-one'); const second = run('cold-two');
    expect(first.status, first.stdout + first.stderr).toBe(0);
    expect(second.status, second.stdout + second.stderr).toBe(0);
    const one = await readFile(join(root, 'cold-one/audit-manifest.json'), 'utf8');
    expect(one).toBe(await readFile(join(root, 'cold-two/audit-manifest.json'), 'utf8'));
    const manifest = JSON.parse(one) as { recipe: { files: Record<string, string>; nodeVersion: string }; transport: Array<{path:string}> };
    expect(manifest.transport.some(row => row.path === 'batch-0000-phase-metrics.json')).toBe(false);
    const metrics = JSON.parse(await readFile(join(root, 'cold-one/batch-0000-phase-metrics.json'), 'utf8')) as {
      schema: string; completed: boolean; releaseAuthority: boolean;
      rows: Array<{phase:string; section:string|null; lane:string|null; elapsedMs:number; inputBytes:number|null; outputBytes:number|null}>;
    };
    expect(metrics).toMatchObject({schema:'usct.private-source-audit-phase-metrics/v1',completed:true,releaseAuthority:false});
    expect(metrics.rows.map(row => row.phase)).toEqual(['accepted-git','stage','candidate-read','candidate-hash',
      'body-decode','render','html-write','html-hash','body-decode','render','html-write','html-hash','witness']);
    expect(metrics.rows.filter(row=>row.phase==='render').map(row=>[row.section,row.lane])).toEqual([['31','candidate'],['31','stored']]);
    for (const row of metrics.rows) {
      expect(Object.keys(row).sort()).toEqual(['elapsedMs','inputBytes','lane','outputBytes','phase','section']);
      expect(Number.isFinite(row.elapsedMs) && row.elapsedMs >= 0).toBe(true);
    }
    expect(manifest.recipe.nodeVersion).toBe(process.version);
    expect(manifest.recipe.files['scripts/python/uslm_fidelity.py']).toBe(digest(await readFile('scripts/python/uslm_fidelity.py')));
    expect(manifest.recipe.files['apps/web/src/lib/anchored-entry.ts']).toBe(digest(await readFile('apps/web/src/lib/anchored-entry.ts')));
  }, 30_000);

  it('resumes only pinned staging while reproducing the cold manifest and fresh source witnesses', async () => {
    expect(run('original').status).toBe(0);
    const cold = await readFile(join(root, 'original/audit-manifest.json'));
    const resumed = run('resumed', ['--resume-from', join(root, 'original'), '--resume-sha256', digest(cold)]);
    expect(resumed.status, resumed.stdout + resumed.stderr).toBe(0);
    expect(await readFile(join(root, 'resumed/audit-manifest.json'), 'utf8')).toBe(cold.toString('utf8'));
    const operation = JSON.parse(await readFile(join(root, 'resumed/audit-operation.json'), 'utf8')) as { reusedCandidates: number };
    expect(operation.reusedCandidates).toBe(1);
    const witness = JSON.parse(await readFile(join(root, 'resumed/records/31-candidate-witness.json'), 'utf8')) as { pass: boolean };
    expect(witness.pass).toBe(true);
  }, 30_000);

  it('requires finite operational metrics and holds an otherwise successful diagnostic on write failure', async () => {
    const metrics = auditPhaseMetrics('batch-0000');
    const scope = {section:'31',lane:'candidate' as const};
    const start = auditClock();
    expect(() => metrics.mark('invalid' as never,start,scope,1,1)).toThrow('Audit phase metrics bound exceeded');
    expect(() => metrics.mark('render',start,{...scope,lane:'invalid' as never},1,1)).toThrow();
    expect(() => metrics.mark('render',start,{...scope,section:'31/secret'},1,1)).toThrow();
    expect(() => metrics.mark('render',start,{...scope,section:'1'.repeat(65)},1,1)).toThrow();
    expect(() => metrics.mark('candidate-read',start,{...scope,lane:'stored'},undefined,1)).toThrow();
    expect(() => metrics.mark('render',start,scope,true as never,1)).toThrow();
    expect(() => metrics.mark('render',start,scope,1,16*1024**2+1)).toThrow();
    expect(() => metrics.mark('witness',start,scope)).toThrow();
    expect(() => metrics.mark('render',Number.NaN,scope,1,1)).toThrow();
    for(let i=0;i<1300;i++) metrics.mark('render',start,scope,1,1);
    expect(() => metrics.mark('render',start,scope,1,1)).toThrow('Audit phase metrics bound exceeded');
    const preload=join(root,'metrics-write-failure.mjs');
    await writeFile(preload,`import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
const open = fs.open; const statfs = fs.statfs;
fs.open = async (...args) => { if (String(args[0]).endsWith('batch-0000-phase-metrics.json')) throw new Error('metrics-write-held'); return open(...args); };
fs.statfs = async (...args) => { const value=await statfs(...args); if (process.env.INVENTED_PRIMARY_FAILURE==='1' && process.argv[1]?.endsWith('prepare-source-correction.ts')) return {...value,bavail:(1024n**3n)/value.bsize}; return value; };
syncBuiltinESMExports();
`);
    const env={...process.env,NODE_OPTIONS:`--import=${pathToFileURL(preload).href}`};
    const held=run('metrics-write-failure',[],env);
    expect(held.status,held.stdout+held.stderr).toBe(2);
    expect(held.stderr).toContain('metrics-write-held');
    await expect(readFile(join(root,'metrics-write-failure/audit-manifest.json'))).rejects.toMatchObject({code:'ENOENT'});
    const primary=run('metrics-primary-failure',[],{...env,INVENTED_PRIMARY_FAILURE:'1'});
    expect(primary.status,primary.stdout+primary.stderr).toBe(2);
    expect(primary.stderr).toContain('Bounded source-correction producer failed');
    expect(primary.stderr).not.toContain('metrics-write-held');
    await expect(readFile(join(root,'metrics-primary-failure/audit-manifest.json'))).rejects.toMatchObject({code:'ENOENT'});
  }, 60_000);

  it('keeps the2GiB reserve inside the existing producer worker when space changes between processes', async () => {
    const preload = join(root, 'capacity-boundary.mjs');
    await writeFile(preload, `import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
const original = fs.statfs;
fs.statfs = async (...args) => { const value = await original(...args); if (process.argv[1]?.endsWith('prepare-source-correction.ts')) return { ...value, bavail: (1024n ** 3n) / value.bsize }; return value; };
syncBuiltinESMExports();
`);
    const result = run('worker-reserve', [], { ...process.env, NODE_OPTIONS: `--import=${pathToFileURL(preload).href}` });
    expect(result.status).toBe(2);
    expect(await readFile(join(root, 'worker-reserve/batch-0000-producer.stderr.txt'), 'utf8')).toContain('2048 MiB reserve');
  }, 30_000);

  it('reports extra accepted paths and blocks claiming the whole source inventory is qualified', async () => {
    const path = 'statutes/title-18/chapter-2/section-999999.md';
    await writeFile(join(repository, path), '# Unmapped stored record.\n');
    execFileSync('git', ['-C', repository, 'add', '.']);
    execFileSync('git', ['-C', repository, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
      '-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'extra fixture']);
    acceptedRef = execFileSync('git', ['-C', repository, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    const result = run('extra-path', ['--all']);
    expect(result.status, result.stdout + result.stderr).toBe(1);
    const report = JSON.parse(await readFile(join(root, 'extra-path/audit-manifest.json'), 'utf8')) as {
      acceptedInventory: { extraPaths: string[] }; selectedFragmentQualified: boolean;
    };
    expect(report.acceptedInventory.extraPaths).toEqual([path]);
    expect(report.selectedFragmentQualified).toBe(false);
  }, 30_000);

  it('blocks selected repair qualification when the stored comparison is operationally inconclusive', async () => {
    await writeFile(join(repository, 'statutes/title-18/chapter-2/section-31.md'),
      '---\ncurrent_through: "PL 119-142"\n---\n' + Array.from({ length: 140 }, (_, index) => '    '.repeat(index) + '- Nested stored list.').join('\n'));
    execFileSync('git', ['-C', repository, 'add', '.']);
    execFileSync('git', ['-C', repository, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
      '-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'inconclusive fixture']);
    acceptedRef = execFileSync('git', ['-C', repository, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    const result = run('inconclusive');
    const report = JSON.parse(await readFile(join(root, 'inconclusive/audit-manifest.json'), 'utf8')) as {
      selectedFragmentQualified: boolean; records: Array<{ classification: string; storedWitness: { exitCode: number } }>;
    };
    expect(report.records[0]?.storedWitness.exitCode).toBe(2);
    expect(result.status, result.stdout + result.stderr).toBe(2);
    expect(report.selectedFragmentQualified).toBe(false);
    expect(report.records[0]?.classification).toBe('comparison_inconclusive');
  }, 30_000);

  it('reads committed bytes while preserving dirty statutes and untracked checkpoints', async () => {
    const dirty = join(repository, 'statutes/title-18/chapter-2/section-31.md');
    const checkpoint = join(repository, '.import-state.json');
    await writeFile(dirty, 'UNCOMMITTED_IMPORT_MUST_SURVIVE');
    await writeFile(checkpoint, '{"uncommitted":"retain"}');
    const before = execFileSync('git', ['-C', repository, 'status', '--porcelain'], { encoding: 'utf8' });
    expect(run('dirty').status).toBe(0);
    const report = JSON.parse(await readFile(join(root, 'dirty/audit-manifest.json'), 'utf8')) as { records: Array<{ storedSha256: string }> };
    expect(report.records[0]?.storedSha256).toBe(digest(await readFile(new URL('./fixtures/source-audit/accepted-section-31-7297.md', import.meta.url))));
    expect(await readFile(dirty, 'utf8')).toBe('UNCOMMITTED_IMPORT_MUST_SURVIVE');
    expect(await readFile(checkpoint, 'utf8')).toBe('{"uncommitted":"retain"}');
    expect(execFileSync('git', ['-C', repository, 'status', '--porcelain'], { encoding: 'utf8' })).toBe(before);
  }, 30_000);

  it.each(['missing', 'corrupt'])('refuses %s pinned resume transport without creating replacement outputs', async mode => {
    expect(run('original').status).toBe(0);
    const bytes = await readFile(join(root, 'original/audit-manifest.json'));
    const report = JSON.parse(bytes.toString()) as { records: Array<{ candidatePath: string }> };
    const path = join(root, 'original', report.records[0]!.candidatePath);
    if (mode === 'missing') await rm(path); else await writeFile(path, 'CORRUPT_TRANSPORT');
    const result = run('refused', ['--resume-from', join(root, 'original'), '--resume-sha256', digest(bytes)]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('Resume transport');
    await expect(readFile(join(root, 'refused/audit-manifest.json'))).rejects.toMatchObject({ code: 'ENOENT' });
  }, 30_000);

  it('invalidates staging when the declared fixed generation input changes', async () => {
    expect(run('original').status).toBe(0);
    const previous = await readFile(join(root, 'original/audit-manifest.json'));
    const next = '2026-11-25T02:00:00.000Z';
    const result = run('invalidated', ['--resume-from', join(root, 'original'), '--resume-sha256', digest(previous), '--generated-at', next]);
    expect(result.status, result.stdout + result.stderr).toBe(0);
    const operation = JSON.parse(await readFile(join(root, 'invalidated/audit-operation.json'), 'utf8')) as { reusedCandidates: number; invalidatedCandidates: number };
    expect(operation).toEqual({ reusedCandidates: 0, invalidatedCandidates: 1 });
    const report = JSON.parse(await readFile(join(root, 'invalidated/audit-manifest.json'), 'utf8')) as { generatedAt: string };
    expect(report.generatedAt).toBe(next);
  }, 30_000);

  it('updates the accepted commit context while reusing staging for an unchanged statute blob', async () => {
    expect(run('original').status).toBe(0);
    const previous = await readFile(join(root, 'original/audit-manifest.json'));
    await writeFile(join(repository, 'annotation-only.txt'), 'Unrelated fixture metadata.');
    execFileSync('git', ['-C', repository, 'add', '.']);
    execFileSync('git', ['-C', repository, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
      '-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'annotation fixture']);
    acceptedRef = execFileSync('git', ['-C', repository, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    const result = run('incremental', ['--resume-from', join(root, 'original'), '--resume-sha256', digest(previous)]);
    expect(result.status, result.stdout + result.stderr).toBe(0);
    const operation = JSON.parse(await readFile(join(root, 'incremental/audit-operation.json'), 'utf8')) as { reusedCandidates: number };
    expect(operation.reusedCandidates).toBe(1);
    const report = JSON.parse(await readFile(join(root, 'incremental/audit-manifest.json'), 'utf8')) as { acceptedRef: string };
    expect(report.acceptedRef).toBe(acceptedRef);
  }, 30_000);

  it.each([
    '<table><tr><td>Unsupported table.</td></tr></table>',
    '<notes><note role="footnote">Unsupported footnote.</note></notes>',
    '<unclassified>Unknown text-bearing structure.</unclassified>',
  ])('retains unqualified source structures and blocks accepting their selected fragment', async addition => {
    const xml = await readFile(fixture, 'utf8');
    const at = xml.lastIndexOf('</section>');
    await replaceSource(xml.slice(0, at) + addition + xml.slice(at));
    const result = run('unsupported');
    expect(result.status, result.stdout + result.stderr).toBe(1);
    const report = JSON.parse(await readFile(join(root, 'unsupported/audit-manifest.json'), 'utf8')) as {
      selectedFragmentQualified: boolean; records: Array<{ candidateWitness: { issues: unknown[] } }>;
    };
    expect(report.selectedFragmentQualified).toBe(false);
    expect(report.records[0]?.candidateWitness.issues.length).toBeGreaterThan(0);
  }, 30_000);

  it.each(pinChanges)('refuses invalid retained %s pins before creating any output', async (_name, change) => {
    const value = JSON.parse(await readFile(inventory, 'utf8')) as { archive: Record<string, unknown>; member: Record<string, unknown> };
    value.archive = { ...value.archive, ...change.archive }; value.member = { ...value.member, ...change.member };
    await writeFile(inventory, JSON.stringify(value));
    const result = run('invalid-pins');
    expect(result.status).toBe(2);
    expect(result.stdout + result.stderr).not.toContain('PRIVATE_URL_SENTINEL');
    await expect(readFile(join(root, 'invalid-pins/input.xml'))).rejects.toMatchObject({ code: 'ENOENT' });
  }, 30_000);

  it.each(['missing', 'duplicate'])('blocks %s canonical source identity without inventing an alias', async mode => {
    const xml = await readFile(fixture, 'utf8');
    const replacement = mode === 'missing' ? xml.replace('identifier="/us/usc/t18/s31"', 'identifier="/us/usc/t18/s999999"')
      : xml.replace('</chapter>', xml.slice(xml.indexOf('<section'), xml.lastIndexOf('</section>') + '</section>'.length) + '</chapter>');
    await replaceSource(replacement);
    const result = run('bad-identity');
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('absent, grouped or ambiguous');
  }, 30_000);

  it('blocks attributing retained bytes to a different publisher edition', async () => {
    const value = JSON.parse(await readFile(inventory, 'utf8')) as { releaseLabel: string; archive: { url: string } };
    value.releaseLabel = 'PL 119-73';
    value.archive.url = 'https://uscode.house.gov/download/releasepoints/us/pl/119/73/xml_usc18@119-73.zip';
    await writeFile(inventory, JSON.stringify(value));
    expect(run('wrong-release').status).toBe(2);
    const packet = JSON.parse(await readFile(join(root, 'wrong-release/inventory.stdout.json'), 'utf8')) as { state: string; error: string };
    expect(packet.state).toBe('inconclusive');
    expect(packet.error).toContain('publisher edition');
  }, 30_000);

  it('rejects forged cached acceptance after an attacker repins internally consistent wrong staging bytes', async () => {
    expect(run('original').status).toBe(0);
    const prior = join(root, 'original/audit-manifest.json');
    const report = JSON.parse(await readFile(prior, 'utf8')) as {
      selectedFragmentQualified: boolean; records: Array<{ candidatePath: string; candidateSha256: string }>;
      batches: Array<{ name: string; candidate: { files: Array<{ path: string; sha256: string }> } }>;
      transport: Array<{ path: string; sha256: string; byteLength: number }>;
    };
    const record = report.records[0]!;
    const original = await readFile(join(root, 'original', record.candidatePath), 'utf8');
    const changed = original.replace(/^# .+$/m, '# Fabricated source heading');
    expect(changed).not.toBe(original);
    await writeFile(join(root, 'original', record.candidatePath), changed);
    record.candidateSha256 = digest(changed); report.selectedFragmentQualified = true;
    const batch = report.batches[0]!;
    batch.candidate.files[0]!.sha256 = digest(changed);
    const manifestPath = `${batch.name}-candidate-manifest.json`;
    await writeFile(join(root, 'original', manifestPath), JSON.stringify(batch.candidate, null, 2) + '\n');
    for (const path of [record.candidatePath, manifestPath]) {
      const payload = await readFile(join(root, 'original', path));
      const pin = report.transport.find(item => item.path === path)!;
      pin.sha256 = digest(payload); pin.byteLength = payload.length;
    }
    const pinned = JSON.stringify(report, null, 2) + '\n'; await writeFile(prior, pinned);
    const result = run('forged-cache', ['--resume-from', join(root, 'original'), '--resume-sha256', digest(pinned)]);
    expect(result.status).not.toBe(0);
    if (result.status === 1) {
      const current = JSON.parse(await readFile(join(root, 'forged-cache/audit-manifest.json'), 'utf8')) as {
        selectedFragmentQualified: boolean; records: Array<{ candidateWitness: { pass: boolean } }>;
      };
      expect(current.selectedFragmentQualified).toBe(false);
      expect(current.records[0]?.candidateWitness.pass).toBe(false);
    } else expect(result.status).toBe(2);
  }, 30_000);

  it('aborts rather than treating an unknown worker file size as zero quota usage', async () => {
    const preload = join(root, 'size-boundary.mjs');
    await writeFile(preload, `import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
const original = fs.lstat; let fired = false;
fs.lstat = async (...args) => { if (!fired && process.argv[1]?.endsWith('audit-source-correction.ts') && String(args[0]).endsWith('/section-31.md')) { fired = true; const error = new Error('Transient unknown worker metadata'); error.code = 'ENOENT'; throw error; } return original(...args); };
syncBuiltinESMExports();
`);
    const result = run('unknown-size', [], { ...process.env, NODE_OPTIONS: `--import=${pathToFileURL(preload).href}` });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('Transient unknown worker metadata');
  }, 30_000);

  it('refuses a FIFO archive before opening it can block the audit indefinitely', async () => {
    await rm(archive); execFileSync('mkfifo', [archive]);
    const result = run('fifo-input', [], process.env, 3_000);
    expect(result.status, result.stdout + result.stderr).toBe(2);
    await expect(readFile(join(root, 'fifo-input/audit-manifest.json'))).rejects.toMatchObject({ code: 'ENOENT' });
  }, 10_000);

  it('reads the physical accepted commit rather than mutable local Git replacement views', async () => {
    const originalRef = acceptedRef;
    const original = await readFile(join(repository, 'statutes/title-18/chapter-2/section-31.md'));
    await writeFile(join(repository, 'statutes/title-18/chapter-2/section-31.md'), '---\ncurrent_through: "PL 119-142"\n---\n# Replacement view.\n');
    execFileSync('git', ['-C', repository, 'add', '.']);
    execFileSync('git', ['-C', repository, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
      '-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'replacement fixture']);
    const replacement = execFileSync('git', ['-C', repository, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    execFileSync('git', ['-C', repository, 'replace', originalRef, replacement]);
    const result = run('replacement-view');
    expect(result.status, result.stdout + result.stderr).toBe(0);
    const report = JSON.parse(await readFile(join(root, 'replacement-view/audit-manifest.json'), 'utf8')) as {
      records: Array<{ storedSha256: string }>;
    };
    expect(report.records[0]?.storedSha256).toBe(digest(original));
  }, 30_000);

  it('does not lazily fetch missing accepted blobs from a promisor repository', async () => {
    const upstream = join(root, 'promisor.git');
    execFileSync('git', ['clone', '--quiet', '--local', '--no-hardlinks', '--bare', repository, upstream]);
    const blob = execFileSync('git', ['-C', repository, 'rev-parse', `${acceptedRef}:statutes/title-18/chapter-2/section-31.md`], { encoding: 'utf8' }).trim();
    execFileSync('git', ['-C', repository, 'remote', 'add', 'origin', upstream]);
    for (const [key, value] of [['core.repositoryformatversion', '1'], ['extensions.partialClone', 'origin'],
      ['remote.origin.promisor', 'true'], ['remote.origin.partialclonefilter', 'blob:none']]) execFileSync('git', ['-C', repository, 'config', key!, value!]);
    await rm(join(repository, '.git/objects', blob.slice(0, 2), blob.slice(2)));
    const result = run('missing-blob');
    expect(result.status, result.stdout + result.stderr).toBe(2);
    const remainsMissing = spawnSync('git', ['--no-lazy-fetch', '-C', repository, 'cat-file', '-e', blob]);
    expect(remainsMissing.status).not.toBe(0);
  }, 30_000);

  it('keeps literal publisher identity and accounts for missing/ambiguous producer owners without killing the cohort', async () => {
    const section = (id: string, label: string, heading: string, content = 'Invented text.') =>
      `<section identifier="${id}"><num>${label}</num><heading>${heading}</heading><content>${content}</content></section>`;
    const xml = '<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"><meta><docPublicationName>Online@119-142</docPublicationName></meta><main><title identifier="/us/usc/t18"><num>18</num><chapter identifier="/us/usc/t18/ch2"><num>2</num>'
      + '<section identifier="/us/usc/t18/s1" status="repealed"><num>1.</num><heading>Genuine invented repealed heading</heading><notes><note><p>Invented repealed note.</p></note></notes></section>'
      + section('/us/usc/t18/s50–1', '50–1.', 'En dash owner must never become s1')
      + section('/us/usc/t18/s315g /us/usc/t18/s315g–1', '315g–1.', 'Grouped owner must never become s1')
      + '<article>' + section('/us/usc/t18/s3', '3.', 'Unsupported container') + '</article>'
      + section('/us/usc/t18/s4', '4.', 'Duplicate owner first')
      + '<article>' + section('/us/usc/t18/s4', '4.', 'Duplicate literal owner under unsupported container') + '</article>'
      + section('/us/usc/t18/s31', '31.', 'Ordinary independent owner') + '</chapter></title></main></uscDoc>';
    await replaceSource(xml);
    // Legacy strict producer must still refuse its ambiguous synthesized
    // selection; the bounded audit opt-in uses the actual source ID.
    const direct = (output: string, extra: string[]) => spawnSync(process.execPath,
      ['--import', 'tsx', resolve('scripts/prepare-source-correction.ts'), '--xml', join(root, 'replacement.xml'),
        '--sha256', digest(xml), '--title', '18', '--sections', '1,3,4,31', '--release', 'PL 119-142',
        '--generated-at', generatedAt, '--output', join(root, output), ...extra], { encoding: 'utf8', timeout: 30_000 });
    const strict = direct('strict-legacy', []);
    expect(strict.status).not.toBe(0);
    expect(strict.stderr).toContain('Selected section is absent or ambiguous: /us/usc/t18/s1');
    const partial = direct('bounded-actual', ['--purpose', 'bounded-audit']);
    expect(partial.status, partial.stdout + partial.stderr).toBe(0);
    const manifest = JSON.parse(await readFile(join(root, 'bounded-actual/candidate-manifest.json'), 'utf8')) as {
      files: Array<{ section: string; path: string }>; heldSections: Array<{ section: string; reason: string }>;
    };
    expect(manifest.files).toEqual([expect.objectContaining({ section: '1', path: 'statutes/title-18/chapter-2/section-1.md' }),
      expect.objectContaining({ section: '31', path: 'statutes/title-18/chapter-2/section-31.md' })]);
    expect(manifest.heldSections).toEqual([{ section: '3', reason: 'owner-not-emitted' }, { section: '4', reason: 'owner-ambiguous' }]);
    const genuine = await readFile(join(root, 'bounded-actual/statutes/title-18/chapter-2/section-1.md'), 'utf8');
    expect(genuine).toContain('Genuine invented repealed heading');
    expect(genuine).not.toContain('En dash owner must never become s1');

    const result = run('literal-cohort', ['--all']);
    expect(result.status, result.stdout + result.stderr).toBe(1);
    const report = JSON.parse(await readFile(join(root, 'literal-cohort/audit-manifest.json'), 'utf8')) as {
      selectedFragmentQualified: boolean; operationalFailures: boolean; records: Array<Record<string, unknown>>;
    };
    expect(report.selectedFragmentQualified).toBe(false);
    expect(report.operationalFailures).toBe(false);
    expect(report.records).toHaveLength(7);
    expect(report.records.find(row => row.section === '1')).toMatchObject({
      candidatePath: 'batch-0000-candidate/statutes/title-18/chapter-2/section-1.md',
      candidateSha256: expect.any(String), candidateWitness: expect.any(Object),
    });
    expect(report.records.find(row => row.section === '3')).toMatchObject({
      classification: 'producer_held', producerHoldReason: 'owner-not-emitted', candidatePass: false,
      candidatePath: null, candidateWitness: null, storedComparison: 'not-examined-producer-held',
    });
    expect(report.records.filter(row => row.identityState === 'noncanonical_group_or_range')).toHaveLength(2);
    expect(report.records.filter(row => row.identityState === 'duplicate_identity')).toHaveLength(2);
    expect(report.records.find(row => row.section === '31')).toMatchObject({ candidateWitness: expect.any(Object) });
    // Same exact prior report can be read for resume; held rows never seed
    // the staging cache, and no partial accepted scope may become eligible.
    const previous = await readFile(join(root, 'literal-cohort/audit-manifest.json'));
    const resumed = run('literal-cohort-resumed', ['--all', '--resume-from', join(root, 'literal-cohort'), '--resume-sha256', digest(previous)]);
    expect(resumed.status, resumed.stdout + resumed.stderr).toBe(1);
    expect(await readFile(join(root, 'literal-cohort-resumed/audit-manifest.json'), 'utf8')).toBe(previous.toString('utf8'));

    const priorPath = join(root, 'literal-cohort/audit-manifest.json');
    for (const [name, mutate, error] of [
      ['duplicate-held', (rows: Array<Record<string, unknown>>) => {
        const success = rows.find(row => row.section === '1')!;
        const held = rows.find(row => row.section === '3')!;
        rows.unshift({ ...held, identifier: success.identifier, section: success.section,
          chapter: success.chapter, path: success.path, stagingKey: success.stagingKey });
      }, 'Ambiguous resume staging record'],
      ['malformed-held', (rows: Array<Record<string, unknown>>) => {
        rows.find(row => row.section === '3')!.stagingKey = 'not-a-digest';
      }, 'Invalid canonical resume identity'],
    ] as const) {
      const forged = JSON.parse(previous.toString('utf8')) as { records: Array<Record<string, unknown>> };
      mutate(forged.records);
      const bytes = JSON.stringify(forged, null, 2) + '\n';
      await writeFile(priorPath, bytes);
      const rejected = run(name, ['--all', '--resume-from', join(root, 'literal-cohort'), '--resume-sha256', digest(bytes)]);
      expect(rejected.status, rejected.stdout + rejected.stderr).toBe(2);
      expect(rejected.stderr).toContain(error);
    }
    // Coherently repin the producer receipt and transport, but remove the
    // section binding. A same-recipe staging key must not revive legacy bytes.
    const forged = JSON.parse(previous.toString('utf8')) as {
      batches: Array<{ name: string; candidate: { files: Array<{ section?: string }> } }>;
      transport: Array<{ path: string; sha256: string; byteLength: number }>;
    };
    const batch = forged.batches[0]!;
    delete batch.candidate.files[0]!.section;
    const manifestPath = `${batch.name}-candidate-manifest.json`;
    const manifestBytes = JSON.stringify(batch.candidate, null, 2) + '\n';
    await writeFile(join(root, 'literal-cohort', manifestPath), manifestBytes);
    const transport = forged.transport.find(item => item.path === manifestPath)!;
    transport.sha256 = digest(manifestBytes); transport.byteLength = Buffer.byteLength(manifestBytes);
    const bytes = JSON.stringify(forged, null, 2) + '\n';
    await writeFile(priorPath, bytes);
    const rejected = run('missing-section-pin', ['--all', '--resume-from', join(root, 'literal-cohort'), '--resume-sha256', digest(bytes)]);
    expect(rejected.status, rejected.stdout + rejected.stderr).toBe(2);
    expect(rejected.stderr).toContain('Resume staging section differs from its producer manifest');
  }, 120_000);


  it('qualifies one native plain editorial signature only in the current aggregate audit', async () => {
    const section = (num: number, note: string) => `<section id="section-${num}" identifier="/us/usc/t18/s${num}"><num>${num}.</num><heading>Invented heading</heading><content>Invented operative words.</content><notes>${note}</notes></section>`;
    const note = (id: string, topic = 'executiveOrder', child = '<signature><name>Invented Signer</name></signature>') =>
      `<note id="${id}" style="-uslm-lc:I86" topic="${topic}"><p>Invented editorial text.</p>${child}</note>`;
    const xml = '<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"><meta><docPublicationName>Online@119-142</docPublicationName></meta><main><title identifier="/us/usc/t18"><num>18</num><chapter identifier="/us/usc/t18/ch2"><num>2</num>'
      + section(31, note('valid-note'))
      + section(32, note('other-note', 'general'))
      + section(33, note('duplicate-note') + '<note id="DUPLICATE-NOTE"><p>Shadow identity.</p></note>')
      + '</chapter></title></main></uscDoc>';
    await replaceSource(xml);
    // The older singleton audit purpose has no editorial opt-in.
    expect(run('legacy-signature').status).toBe(1);
    const legacy = JSON.parse(await readFile(join(root, 'legacy-signature/records/31-candidate-witness.json'), 'utf8'));
    expect(legacy.pass).toBe(false);
    await replaceAggregateSource(xml);
    const result = run('aggregate-signature', ['--all']);
    expect(result.status, result.stdout + result.stderr).toBe(1);
    const report = JSON.parse(await readFile(join(root, 'aggregate-signature/audit-manifest.json'), 'utf8'));
    expect(report.records.map((row: { section: string; candidateWitness: { pass: boolean } }) =>
      [row.section, row.candidateWitness.pass])).toEqual([['31', true], ['32', false], ['33', false]]);
    const html = await readFile(join(root, 'aggregate-signature/records/31-candidate.html'), 'utf8');
    expect(html.match(/Invented Signer/g)).toHaveLength(1);
    expect(html.indexOf('Invented Signer')).toBeGreaterThan(html.indexOf('Notes'));
    expect(html).toContain('Invented operative words.');
    expect(html).toContain('Invented editorial text.');
    const optimized = run('aggregate-signature-title', ['--all', '--title-producer']);
    expect(optimized.status, optimized.stdout + optimized.stderr).toBe(result.status);
    expect(await readFile(join(root, 'aggregate-signature-title/audit-manifest.json'), 'utf8')).toBe(
      await readFile(join(root, 'aggregate-signature/audit-manifest.json'), 'utf8'));
    expect(await readFile(join(root, 'aggregate-signature-title/records/31-candidate.html'), 'utf8')).toBe(html);
  }, 120_000);

  it('qualifies both independent native footnote placements through the aggregate audit and leaves unsupported pairs held', async () => {
    const ref = (id: string) => '<ref class="footnoteRef" idref="' + id + '">1</ref><note id="' + id + '" type="footnote"><num>1</num> Invented definition.</note>';
    const wrap = (num: number, body: string) => '<section id="owner-' + num + '" identifier="/us/usc/t18/s' + num + '"><num>' + num + '.</num><heading>Invented heading</heading>' + body + '</section>';
    const direct = wrap(31, '<paragraph id="paragraph-31"><num>(a)</num><content>Before ' + ref('fn31') + ' after.</content></paragraph>');
    const paragraph = (n: number, date: string) => wrap(n, '<content><p class="indent0" style="-uslm-lc:I11">Before ' + ref('fn'+n) + ' on <date date="' + date + '">January 1, 2000</date> (<ref href="/us/stat/1/2">1 Stat. 2</ref>) after.</p></content><notes><note><heading>Other note</heading> preserved.</note></notes>');
    const xml = '<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"><meta><docPublicationName>Online@119-142</docPublicationName></meta><main><title identifier="/us/usc/t18"><num>18</num><chapter identifier="/us/usc/t18/ch2"><num>2</num>'
      + direct + paragraph(32,'2000-01-01') + paragraph(33,'2000-02-30') + '</chapter></title></main></uscDoc>';
    await replaceSource(xml);
    expect(run('legacy-footnote').status).toBe(1);
    const old = JSON.parse(await readFile(join(root, 'legacy-footnote/records/31-candidate-witness.json'), 'utf8'));
    expect(old.pass).toBe(false);
    await replaceAggregateSource(xml);
    const result = run('aggregate-footnote', ['--all']);
    expect(result.status, result.stdout + result.stderr).toBe(1);
    const report = JSON.parse(await readFile(join(root, 'aggregate-footnote/audit-manifest.json'), 'utf8'));
    expect(report.records.map((row: { section: string; candidateWitness: { pass: boolean } }) =>
      [row.section, row.candidateWitness.pass])).toEqual([['31', true], ['32', true], ['33', false]]);
    expect(report.sourceInventory.records.filter((row: { footnote?: unknown }) => !!row.footnote)).toHaveLength(2);
    for (const section of ['31','32']) {
      const html = await readFile(join(root, 'aggregate-footnote/records/' + section + '-candidate.html'), 'utf8');
      expect(html.match(/Invented definition/g)).toHaveLength(1);
      expect(html).toContain('role="doc-noteref"');
      expect(html).toContain('role="doc-footnote"');
      expect(html).toContain('role="doc-backlink"');
      expect(html).toContain('href="#civic-fn-fn' + section + '"');
      expect(html).toContain('href="#civic-fnref-fn' + section + '"');
      expect(html.indexOf('Invented definition')).toBeGreaterThan(html.indexOf('Notes'));
    }
    const paragraphHtml = await readFile(join(root, 'aggregate-footnote/records/32-candidate.html'), 'utf8');
    expect(paragraphHtml).toContain('Other note preserved.');
    expect(paragraphHtml).toContain('January 1, 2000 (1 Stat. 2) after.');
    const optimized = run('aggregate-footnote-title', ['--all', '--title-producer']);
    expect(optimized.status, optimized.stdout + optimized.stderr).toBe(result.status);
    expect(await readFile(join(root, 'aggregate-footnote-title/audit-manifest.json'), 'utf8')).toBe(
      await readFile(join(root, 'aggregate-footnote/audit-manifest.json'), 'utf8'));
    expect(await readFile(join(root, 'aggregate-footnote-title/batch-0000-footnotes.json'), 'utf8')).toBe(
      await readFile(join(root, 'aggregate-footnote/batch-0000-footnotes.json'), 'utf8'));
    const titlePlan = JSON.parse(await readFile(join(root, 'aggregate-footnote-title/title-producer-plan.json'), 'utf8'));
    expect(titlePlan.windows[0].footnotesSha256).toBe(digest(await readFile(join(root, 'aggregate-footnote-title/batch-0000-footnotes.json'))));
    // Actual renderer/witness run again on resumed candidate bytes.
    const previous = await readFile(join(root, 'aggregate-footnote/audit-manifest.json'));
    const resumed = run('aggregate-footnote-resumed', ['--all', '--resume-from', join(root, 'aggregate-footnote'), '--resume-sha256', digest(previous)]);
    expect(resumed.status, resumed.stdout + resumed.stderr).toBe(1);
    expect(await readFile(join(root, 'aggregate-footnote-resumed/audit-manifest.json'), 'utf8')).toBe(previous.toString('utf8'));
  }, 120_000);

  it('qualifies independently placed HNR tables in the real aggregate audit, retaining unsupported and ordinary records', async () => {
    const twoTables="<section identifier=\"/us/usc/t18/s31\" id=\"id00000000-0000-0000-0000-000000000001\"><num>31.</num><heading>Invented heading</heading><content>Invented operative.</content><notes id=\"id00000000-0000-0000-0000-000000000002\" type=\"uscNote\"><note id=\"id00000000-0000-0000-0000-000000000003\" topic=\"historicalAndRevision\"><table xmlns=\"http://www.w3.org/1999/xhtml\" id=\"id00000000-0000-0000-0000-000000000004\" class=\"HNR\" width=\"50%\" style=\"border-collapse:collapse; border-bottom:1px solid black; -uslm-lc:c3,L2,tp7,s10,xls80,xs80,tp7,s10,xls80,xs80;\"><colgroup><col style=\"min-width:38pt;\"/><col style=\"width:84pt; max-width:84pt;\"/><col style=\"width:84pt; max-width:84pt;\"/></colgroup><thead><tr class=\"title\"><th colspan=\"3\"><p><span style=\"font-variant:small-caps\">Invented title</span></p></th></tr><tr class=\"header\"><th><p><i>First</i></p></th><th><p>Second</p></th><th><p>Third</p></th></tr></thead><tbody><tr><td><p>Before &amp; <a href=\"/us/stat/1/2\">Citation</a><span class=\"date\"></span> tail.</p><p class=\"leaders\">More text.</p></td><td><p><span class=\"date\">Invented date</span></p></td><td/></tr></tbody></table><p>Following original note.</p></note><note id=\"id00000000-0000-0000-0000-000000000005\" topic=\"historicalAndRevision\">Between original notes.</note><note id=\"id00000000-0000-0000-0000-000000000006\" topic=\"historicalAndRevision\"><table xmlns=\"http://www.w3.org/1999/xhtml\" id=\"id00000000-0000-0000-0000-000000000007\" class=\"HNR\" width=\"50%\" style=\"border-collapse:collapse; border-bottom:1px solid black; -uslm-lc:c3,L2,tp7,s10,xls80,xs80,tp7,s10,xls80,xs80;\"><colgroup><col style=\"min-width:38pt;\"/><col style=\"width:84pt; max-width:84pt;\"/><col style=\"width:84pt; max-width:84pt;\"/></colgroup><thead><tr class=\"title\"><th colspan=\"3\"><p><span style=\"font-variant:small-caps\">Invented title</span></p></th></tr><tr class=\"title\"><th colspan=\"3\"><p>Another invented title</p></th></tr><tr class=\"header\"><th><p><i>First</i></p></th><th><p>Second</p></th><th><p>Third</p></th></tr></thead><tbody><tr><td><p>Before &amp; <a href=\"/us/stat/1/2\">Citation</a> tail.</p><p class=\"leaders\">More text.</p></td><td><p><span class=\"date\">Invented date</span></p></td><td/></tr></tbody></table><p>Final original note.</p></note></notes></section>";
    const ordinary='<section identifier="/us/usc/t18/s32"><num>32.</num><heading>Plain invented</heading><content>Ordinary unchanged.</content></section>';
    const unsupported=twoTables.replace('/us/usc/t18/s31','/us/usc/t18/s33').replace('<num>31.</num>','<num>33.</num>')
      .replace(/id00000000-0000-0000-0000-00000000000([1-7])/g,'id10000000-0000-0000-0000-00000000000$1')
      .replace(/-uslm-lc:c3,L2,tp7,s10,xls80,xs80,tp7,s10,xls80,xs80;/g,'');
    const xml='<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"><meta><docPublicationName>Online@119-142</docPublicationName></meta><main><title identifier="/us/usc/t18"><num>18</num><chapter identifier="/us/usc/t18/ch2"><num>2</num>'
      +twoTables+ordinary+unsupported+'</chapter></title></main></uscDoc>';
    await replaceSource(xml);
    const legacy=run('legacy-hnr',['--all']);
    expect(legacy.status,legacy.stdout+legacy.stderr).toBe(1);
    const legacyManifest=JSON.parse(await readFile(join(root,'legacy-hnr/audit-manifest.json'),'utf8'));
    expect(legacyManifest.records.map((row:{candidateWitness:{pass:boolean}})=>row.candidateWitness.pass)).toEqual([false,true,false]);
    await replaceAggregateSource(xml);
    const bounded=run('aggregate-hnr',['--all']);
    expect(bounded.status,bounded.stdout+bounded.stderr).toBe(1);
    const prior=await readFile(join(root,'aggregate-hnr/audit-manifest.json'));
    const report=JSON.parse(prior.toString('utf8'));
    expect(report.records.map((row:{candidateWitness:{pass:boolean}})=>row.candidateWitness.pass)).toEqual([true,true,false]);
    expect(report.sourceInventory.records.filter((row:{notesTables?:unknown})=>row.notesTables)).toHaveLength(1);
    expect(report.dataAccepted).toBe(false);
    expect(report.publisherAcquisitionVerified).toBe(false);
    const html=await readFile(join(root,'aggregate-hnr/records/31-candidate.html'),'utf8');
    expect(html.match(/<table /g)).toHaveLength(2);
    expect(html.indexOf('<table ')).toBeGreaterThan(html.indexOf('Notes'));
    expect(html).toContain('data-source-locator-sha256="'+digest('/us/stat/1/2')+'"');
    expect(html).not.toContain('href="/us/stat/1/2"');
    expect(html).toContain('<span data-source-variant="date"></span> tail.');
    expect(await readFile(join(root,'aggregate-hnr/records/32-candidate.html'),'utf8')).toBe(await readFile(join(root,'legacy-hnr/records/32-candidate.html'),'utf8'));
    const fast=run('title-hnr',['--all','--title-producer']);
    expect(fast.status,fast.stdout+fast.stderr).toBe(1);
    expect(await readFile(join(root,'title-hnr/audit-manifest.json'),'utf8')).toBe(prior.toString('utf8'));
    const resumed=run('resumed-hnr',['--all','--resume-from',join(root,'aggregate-hnr'),'--resume-sha256',digest(prior)]);
    expect(resumed.status,resumed.stdout+resumed.stderr).toBe(1);
    expect(await readFile(join(root,'resumed-hnr/audit-manifest.json'),'utf8')).toBe(prior.toString('utf8'));
    const sidecar=join(root,'aggregate-hnr/batch-0000-candidate/statutes/title-18/chapter-2/section-31.md.tables.json');
    await writeFile(sidecar,(await readFile(sidecar,'utf8'))+' ');
    expect(run('corrupt-hnr',['--all','--resume-from',join(root,'aggregate-hnr'),'--resume-sha256',digest(prior)]).status).toBe(2);
  },120_000);

  it('composes the existing native signature and HNR table witnesses for the same owner without laundering mixed holds', async()=>{
    const valid="<section identifier=\"/us/usc/t18/s31\" id=\"id00000000-0000-0000-0000-000000000001\"><num>31.</num><heading>Invented heading</heading><content>Invented operative.</content><notes id=\"id00000000-0000-0000-0000-000000000002\" type=\"uscNote\"><note id=\"id00000000-0000-0000-0000-000000000003\" topic=\"historicalAndRevision\"><table xmlns=\"http://www.w3.org/1999/xhtml\" id=\"id00000000-0000-0000-0000-000000000004\" class=\"HNR\" width=\"50%\" style=\"border-collapse:collapse; border-bottom:1px solid black; -uslm-lc:c3,L2,tp7,s10,xls80,xs80,tp7,s10,xls80,xs80;\"><colgroup><col style=\"min-width:38pt;\"/><col style=\"width:84pt; max-width:84pt;\"/><col style=\"width:84pt; max-width:84pt;\"/></colgroup><thead><tr class=\"title\"><th colspan=\"3\"><p><span style=\"font-variant:small-caps\">Invented title</span></p></th></tr><tr class=\"header\"><th><p><i>First</i></p></th><th><p>Second</p></th><th><p>Third</p></th></tr></thead><tbody><tr><td><p>Before &amp; <a href=\"/us/stat/1/2\">Citation</a><span class=\"date\"></span> tail.</p><p class=\"leaders\">More text.</p></td><td><p><span class=\"date\">Invented date</span></p></td><td/></tr></tbody></table><p>Following original note.</p></note><note id=\"id00000000-0000-0000-0000-000000000005\" topic=\"historicalAndRevision\">Between original notes.</note><note id=\"id00000000-0000-0000-0000-000000000006\" topic=\"historicalAndRevision\"><table xmlns=\"http://www.w3.org/1999/xhtml\" id=\"id00000000-0000-0000-0000-000000000007\" class=\"HNR\" width=\"50%\" style=\"border-collapse:collapse; border-bottom:1px solid black; -uslm-lc:c3,L2,tp7,s10,xls80,xs80,tp7,s10,xls80,xs80;\"><colgroup><col style=\"min-width:38pt;\"/><col style=\"width:84pt; max-width:84pt;\"/><col style=\"width:84pt; max-width:84pt;\"/></colgroup><thead><tr class=\"title\"><th colspan=\"3\"><p><span style=\"font-variant:small-caps\">Invented title</span></p></th></tr><tr class=\"title\"><th colspan=\"3\"><p>Another invented title</p></th></tr><tr class=\"header\"><th><p><i>First</i></p></th><th><p>Second</p></th><th><p>Third</p></th></tr></thead><tbody><tr><td><p>Before &amp; <a href=\"/us/stat/1/2\">Citation</a> tail.</p><p class=\"leaders\">More text.</p></td><td><p><span class=\"date\">Invented date</span></p></td><td/></tr></tbody></table><p>Final original note.</p></note><note id=\"id00000000-0000-0000-0000-000000000008\" style=\"-uslm-lc:I86\" topic=\"executiveOrder\"><p>Invented editorial signature note.</p><signature><name>Invented Mixed Signer</name></signature></note></notes></section>";
    const distinct=(n:number)=>valid.replace('/us/usc/t18/s31','/us/usc/t18/s'+n).replace('<num>31.</num>','<num>'+n+'.</num>')
      .replace(/id00000000-0000-0000-0000-00000000000([1-8])/g,'id'+n+'000000-0000-0000-0000-00000000000$1');
    const wrongTopic=distinct(32).replace('topic="executiveOrder"','topic="general"');
    const duplicate=distinct(33).replace('</notes>','<note ID="ID33000000-0000-0000-0000-000000000008" topic="historicalAndRevision"><p>Shadow identity.</p></note></notes>');
    const otherUnknown=distinct(34).replace('</signature>','</signature><unsupported>Unknown authored content.</unsupported>');
    const xml='<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"><meta><docPublicationName>Online@119-142</docPublicationName></meta><main><title identifier="/us/usc/t18"><num>18</num><chapter identifier="/us/usc/t18/ch2"><num>2</num>'
      +valid+wrongTopic+duplicate+otherUnknown+'</chapter></title></main></uscDoc>';
    await replaceSource(xml);
    expect(run('legacy-mixed-hnr-signature',['--all']).status).toBe(1);
    const legacy=JSON.parse(await readFile(join(root,'legacy-mixed-hnr-signature/audit-manifest.json'),'utf8'));
    expect(legacy.records.every((row:{candidateWitness:{pass:boolean}})=>!row.candidateWitness.pass)).toBe(true);
    await replaceAggregateSource(xml);
    const result=run('mixed-hnr-signature',['--all']);
    expect(result.status,result.stdout+result.stderr).toBe(1);
    const prior=await readFile(join(root,'mixed-hnr-signature/audit-manifest.json'));
    const report=JSON.parse(prior.toString('utf8'));
    expect(report.records.map((row:{section:string;candidateWitness:{pass:boolean}})=>[row.section,row.candidateWitness.pass]))
      .toEqual([['31',true],['32',false],['33',false],['34',false]]);
    expect(report.sourceInventory.records.filter((row:{notesTables?:unknown})=>!!row.notesTables)).toHaveLength(1);
    expect(report.dataAccepted).toBe(false);
    const html=await readFile(join(root,'mixed-hnr-signature/records/31-candidate.html'),'utf8');
    expect(html.match(/Invented Mixed Signer/g)).toHaveLength(1);
    expect(html.match(/<table /g)).toHaveLength(2);
    expect(html.indexOf('Invented Mixed Signer')).toBeGreaterThan(html.indexOf('Notes'));
    expect(html.indexOf('<table ')).toBeGreaterThan(html.indexOf('Notes'));
    expect(html).toContain('data-source-locator-sha256="'+digest('/us/stat/1/2')+'"');
    // Actual independent original-source/HTML witness for each coherent
    // mixed-role mutation, in both Python modes. No generated expectation
    // substitutes for the original authored fixture.
    const firstTable=html.indexOf('<table '),tableEnd=html.indexOf('</table>',firstTable)+8;
    const mutations=[html, html.replace('Invented Mixed Signer','Other Mixed Signer'),
      html.replace('colspan="3"','colspan="2"'),
      html.replace('data-source-locator-sha256="','data-source-locator-sha256="0'),
      html.slice(0,firstTable)+html.slice(firstTable,tableEnd)+html.slice(firstTable),
      html.slice(0,firstTable)+html.slice(tableEnd)+html.slice(firstTable,tableEnd)];
    const mutationRoot=join(root,'mixed-hnr-signature-mutations');await mkdir(mutationRoot);
    const checks=[];
    for(const [index,variant] of mutations.entries()){
      const page='case-'+index+'.html';expect(index===0||variant!==html).toBe(true);
      await writeFile(join(mutationRoot,page),variant);
      checks.push({id:'case-'+index,section:'/us/usc/t18/s31',html:page,fragment:true});
    }
    const checkFile=join(mutationRoot,'checks.json');
    await writeFile(checkFile,JSON.stringify({schemaVersion:'usct.fidelity-batch/v1',checks}));
    for(const mode of ['-B','-BO']){
      const witness=spawnSync('python3',[mode,resolve('scripts/python/uslm_fidelity_batch.py'),'--xml',join(root,'replacement.xml'),
        '--expected-source-sha256',digest(xml),'--manifest',checkFile,'--aggregate-editorial','--aggregate-notes-tables'],
        {encoding:'utf8',timeout:10000,maxBuffer:2*1024**2});
      expect(witness.status,witness.stdout+witness.stderr).toBe(1);
      expect(JSON.parse(witness.stdout).checks.map((row:{exitCode:number})=>row.exitCode)).toEqual([0,1,1,1,1,1]);
    }
    const fast=run('mixed-hnr-signature-title',['--all','--title-producer']);
    expect(fast.status,fast.stdout+fast.stderr).toBe(1);
    expect(await readFile(join(root,'mixed-hnr-signature-title/audit-manifest.json'),'utf8')).toBe(prior.toString('utf8'));
  },120_000);
  it('qualifies one native plain content paragraph pair direct or nested, not foreign or mixed owners',async()=>{
    const pair=(n:number)=>'<ref class="footnoteRef" idref="plain-fn'+n+'">1</ref><note id="plain-fn'+n+'" type="footnote"><num>1</num> Invented definition.</note>';
    const p=(n:number,attrs='')=>'<p'+attrs+'>Before '+pair(n)+' after.</p>';
    const wrap=(n:number,body:string,attrs='')=>'<section id="plain-owner-'+n+'" identifier="/us/usc/t18/s'+n+'"'+attrs+'><num>'+n+'.</num><heading>Invented heading</heading>'+body+'</section>';
    const direct=(n:number,attrs='')=>wrap(n,'<content>'+p(n,attrs)+'</content>');
    const nested=(n:number)=>wrap(n,'<subsection id="plain-sub-'+n+'"><num>(a)</num><paragraph id="plain-par-'+n+'"><num>(1)</num><content>'+p(n,' class="indent0" style="-uslm-lc:I11"')+'</content></paragraph></subsection>');
    const xml='<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0" xmlns:f="urn:invented:foreign"><meta><docPublicationName>Online@119-142</docPublicationName></meta><main><title identifier="/us/usc/t18"><num>18</num><chapter identifier="/us/usc/t18/ch2"><num>2</num>'
      +direct(31)+nested(32)
      +wrap(33,'<content>'+p(33).replace('<p>','<f:p>').replace('</p>','</f:p>')+'</content>')
      +wrap(34,'<chapeau>'+p(34)+'</chapeau>')
      +wrap(35,'<content>'+p(35)+'<p>Extra invented paragraph.</p></content>')
      +direct(36,' class="unsupported"')
      +direct(37)+direct(43)
      +wrap(38,'<content>'+p(38).replace(' after.</p>',' after. '+pair(39)+' tail.</p>')+'</content>')
      +wrap(40,'<content>'+p(40)+'</content>',' f:status="active"')
      +wrap(41,'<content>'+p(41).replace('<num>1</num>','<num>2</num>')+'</content>')
      +wrap(42,'<content>'+p(42).replace(' after.</p>',' after. <ref href="/us/stat/1/2">Citation</ref></p>')+'</content>')
      +wrap(44,'<content>'+p(44)+'</content>',' f:id="other-owner" f:identifier="/us/usc/t18/s98"')
      +nested(45).replace('<paragraph id="plain-par-45"','<paragraph f:id="other-parent" f:identifier="/us/usc/t18/s99" id="plain-par-45"')
      +'</chapter><f:chapter identifier="/us/usc/t18/ch3">'+direct(46)+'</f:chapter>'
      +'<chapter identifier="/us/usc/t19/ch3">'+direct(47)+'</chapter>'
      +'<f:division><chapter identifier="/us/usc/t18/ch4">'+direct(48)+'</chapter></f:division>'
      +'</title><f:shadow f:ID=" PLAIN-FN37 " f:IDREF=" PLAIN-FN43 "/></main></uscDoc>';
    await replaceSource(xml);
    expect(run('legacy-plain-paragraph',['--all']).status).toBe(1);
    const legacy=JSON.parse(await readFile(join(root,'legacy-plain-paragraph/audit-manifest.json'),'utf8'));
    expect(legacy.records.filter((r:{section:string})=>['31','32'].includes(r.section)).every((r:{candidateWitness:{pass:boolean}})=>!r.candidateWitness.pass)).toBe(true);
    await replaceAggregateSource(xml);
    const result=run('plain-paragraph',['--all']);
    expect(result.status,result.stdout+result.stderr).toBe(1);
    const raw=await readFile(join(root,'plain-paragraph/audit-manifest.json'));
    const report=JSON.parse(raw.toString('utf8'));
    expect(report.sourceInventory.records.filter((r:{footnote?:unknown})=>!!r.footnote).map((r:{section:string;footnote:{profile:string}})=>[r.section,r.footnote.profile]))
      .toEqual([['31','paragraph-plain'],['32','paragraph-plain']]);
    const scope=report.sourceInventory.records.find((r:{section:string})=>r.section==='32').footnote;
    expect(()=>auditFootnote({...scope,contentPath:[...scope.contentPath.slice(0,-1),1]})).toThrow();
    expect(()=>auditFootnote({...scope,occurrenceLocator:scope.occurrenceLocator.replace('/content[','/heading[')})).toThrow();
    expect(()=>auditFootnote({...scope,parentPublisherId:scope.publisherId})).toThrow();
    expect(report.records.filter((r:{section:string})=>['31','32'].includes(r.section)).map((r:{candidateWitness:{pass:boolean}})=>r.candidateWitness.pass)).toEqual([true,true]);
    expect(report.records.filter((r:{section:string})=>!['31','32'].includes(r.section)).every((r:{candidatePass:boolean})=>!r.candidatePass)).toBe(true);
    expect(report).toMatchObject({dataAccepted:false,buildCompleted:false,deploymentVerified:false,publisherAcquisitionVerified:false});
    const html=await readFile(join(root,'plain-paragraph/records/32-candidate.html'),'utf8');
    expect(html).toContain('href="#civic-fn-plain-fn32"');expect(html).toContain('role="doc-backlink"');expect(html.match(/Invented definition/g)).toHaveLength(1);
    const mutations=[html,html.replace('href="#civic-fn-plain-fn32"','href="#civic-fn-other"'),
      html.replace('role="doc-noteref"','role="link"'),html.replace('Invented definition.','Other definition.'),
      html.replace('aria-label="Back to reference 1"','aria-label="Back to reference 2"')];
    const mutationRoot=join(root,'plain-paragraph-mutations');await mkdir(mutationRoot);
    const checks=[];
    for(const [i,variant] of mutations.entries()){
      const page='case-'+i+'.html';expect(i===0||variant!==html).toBe(true);
      await writeFile(join(mutationRoot,page),variant);
      checks.push({id:'case-'+i,section:'/us/usc/t18/s32',html:page,fragment:true});
    }
    const checkFile=join(mutationRoot,'checks.json');
    await writeFile(checkFile,JSON.stringify({schemaVersion:'usct.fidelity-batch/v1',checks}));
    for(const mode of ['-B','-BO']){
      const witness=spawnSync('python3',[mode,resolve('scripts/python/uslm_fidelity_batch.py'),'--xml',join(root,'replacement.xml'),
        '--expected-source-sha256',digest(xml),'--manifest',checkFile,'--aggregate-footnotes'],
        {encoding:'utf8',timeout:10000,maxBuffer:2*1024**2});
      expect(witness.status,witness.stdout+witness.stderr).toBe(1);
      expect(JSON.parse(witness.stdout).checks.map((row:{exitCode:number})=>row.exitCode)).toEqual([0,1,1,1,1]);
    }
    const fast=run('plain-paragraph-title',['--all','--title-producer']);
    expect(fast.status,fast.stdout+fast.stderr).toBe(1);
    expect(await readFile(join(root,'plain-paragraph-title/audit-manifest.json'),'utf8')).toBe(raw.toString('utf8'));
    expect(await readFile(join(root,'plain-paragraph-title/batch-0000-footnotes.json'),'utf8')).toBe(
      await readFile(join(root,'plain-paragraph/batch-0000-footnotes.json'),'utf8'));
  },120_000);

});
