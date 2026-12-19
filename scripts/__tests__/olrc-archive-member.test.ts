import { afterEach, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { extractArchiveMember } from '../lib/olrc-archive-member.js';
const exec = promisify(execFile); const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map((p) => rm(p, { recursive: true, force: true }))); });
const pin = (value: Buffer) => ({ sha256: createHash('sha256').update(value).digest('hex'), byteLength: value.length });

it.each(['usc18.xml', 'usc05.xml'])('extracts exact pinned %s from a streaming ZIP data-descriptor entry', async memberName => {
  const root = await mkdtemp(join(tmpdir(), 'olrc-member-')); roots.push(root); const archive = join(root, 'source.zip');
  await exec('python3', ['-c', `import io,sys,zipfile
class Streaming(io.BytesIO):
 def seekable(self): return False
 def seek(self,*a): raise io.UnsupportedOperation()
b=Streaming()
with zipfile.ZipFile(b,'w',compression=zipfile.ZIP_DEFLATED) as z:z.writestr(sys.argv[2],b'<uscDoc/>')
open(sys.argv[1],'wb').write(b.getvalue())`, archive, memberName]);
  const bytes = await readFile(archive);
  expect(bytes.readUInt16LE(6) & 8).toBe(8);
  const result = await extractArchiveMember({ archivePath: archive, archivePin: pin(bytes),
    memberPin: { name: memberName, ...pin(Buffer.from('<uscDoc/>')) } });
  expect(result.ok).toBe(true);
  if (!result.ok) throw result.error;
  expect(result.value.toString()).toBe('<uscDoc/>');
});

it('opts into one exact member in a mixed archive through the real Python helper', async () => {
  const root = await mkdtemp(join(tmpdir(), 'olrc-member-selected-'));
  roots.push(root);
  const archivePath = join(root, 'source.zip');
  const body = Buffer.from('<uscDoc/>');
  const { stdout } = await exec('python3', ['-c', `import sys,zipfile,zlib
member=b'<uscDoc/>'
with zipfile.ZipFile(sys.argv[1],'w',compression=zipfile.ZIP_DEFLATED) as z:
 z.writestr('usc09.xml',member)
 z.writestr('usc50A.xml',b'<appendix/>')
print(format(zlib.crc32(member),'08x'))`, archivePath]);
  const expectedCrc = stdout.trim();
  expect(expectedCrc).toMatch(/^[a-f0-9]{8}$/);
  const options = { archivePath, archivePin: pin(await readFile(archivePath)),
    memberPin: { name: 'usc09.xml', ...pin(body) } };
  const legacy = await extractArchiveMember(options);
  expect(legacy.ok).toBe(false);
  if (!legacy.ok) expect(legacy.error.message).toMatch(/Unexpected or duplicate archive members/);

  const selected = await extractArchiveMember({ ...options,
    selection: { archiveEntries: 2, memberCrc32: expectedCrc } });
  if (!selected.ok) throw selected.error;
  expect(selected.value).toEqual(body);

  const wrongCrc = expectedCrc === '00000000' ? '00000001' : '00000000';
  const crc = await extractArchiveMember({ ...options,
    selection: { archiveEntries: 2, memberCrc32: wrongCrc } });
  expect(crc.ok).toBe(false);
  if (!crc.ok) expect(crc.error.message).toMatch(/Selected member CRC pin mismatch/);

  const count = await extractArchiveMember({ ...options,
    selection: { archiveEntries: 3, memberCrc32: expectedCrc } });
  expect(count.ok).toBe(false);
  if (!count.ok) expect(count.error.message).toMatch(/Unsupported or oversized selected archive directory/);
});

it('refuses malformed selection before the child can open the archive path', async () => {
  const options = { archivePath: '', archivePin: pin(Buffer.from('archive')),
    memberPin: { name: 'usc09.xml', ...pin(Buffer.from('<uscDoc/>')) } };
  for (const selection of [
    { archiveEntries: 1, memberCrc32: '00000000' },
    { archiveEntries: 65, memberCrc32: '00000000' },
    { archiveEntries: 2.5, memberCrc32: '00000000' },
    { archiveEntries: 2, memberCrc32: 'ABCD1234' },
    { archiveEntries: 2, memberCrc32: 'abcdef0' },
  ]) {
    const result = await extractArchiveMember({ ...options, selection });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.message).toBe('Invalid selected archive/member pins');
  }
});
