import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { assertReaderArtifact } from '../assert-reader-artifact.mjs';

let fixture;
beforeEach(async () => {
  fixture = await mkdtemp(join(tmpdir(), 'civic-reader-'));
});
afterEach(async () => {
  await rm(fixture, { recursive: true, force: true });
});

it('allows static current law and retained historical pages', async () => {
  await mkdir(join(fixture, 'history'));
  await scaffold();
  await expect(assertReaderArtifact(pathToFileURL(fixture))).resolves.toBeUndefined();
});

it('rejects an actual cached catalog and a later direct comparison payload', async () => {
  const pair = join(fixture, 'diffs/pl-119-142_pl-119-154/title-26');
  await mkdir(pair, { recursive: true });
  await writeFile(join(pair, 'section-1.json'), '{}');
  await writeFile(join(fixture, 'diffs/manifest.json'), '{}');
  await expect(assertReaderArtifact(pathToFileURL(fixture))).rejects.toThrow('contains legacy comparison assets');
});

it('rejects even a dangling legacy comparison link', async () => {
  await symlink(join(fixture, 'absent'), join(fixture, 'diffs'));
  await expect(assertReaderArtifact(pathToFileURL(fixture))).rejects.toThrow('contains legacy comparison assets');
});

it('does not qualify a nonexistent output directory', async () => {
  await expect(assertReaderArtifact(pathToFileURL(join(fixture, 'absent')))).rejects.toMatchObject({ code: 'ENOENT' });
});


async function scaffold() {
  const section = join(fixture, 'statute/title-18/chapter-1/section-2');
  await mkdir(section, { recursive: true });
  await mkdir(join(fixture, '_astro'));
  await writeFile(join(fixture, 'index.html'), '<h1>Current United States Code</h1>');
  await writeFile(join(fixture, 'publication-receipt.json'), '{}');
  await writeFile(join(section, 'index.html'), '<h1>Section 2</h1>');
  return section;
}

it('rejects a previous Astro comparison bundle even without any diff data', async () => {
  await scaffold();
  await writeFile(join(fixture, '_astro/DiffViewer.old.js'), '');
  await expect(assertReaderArtifact(pathToFileURL(fixture))).rejects.toThrow('legacy comparison bundle');
});

it('rejects a previous reader mount, including one crossing a stream chunk boundary', async () => {
  const section = await scaffold();
  const old = '<astro-island component-url="/us-code-tracker/_astro/DiffViewer.old.js"></astro-island>';
  await writeFile(join(section, 'index.html'), ' '.repeat(65_508) + old);
  await expect(assertReaderArtifact(pathToFileURL(fixture))).rejects.toThrow('legacy comparison mount');
});

it('does not qualify an empty artifact', async () => {
  await expect(assertReaderArtifact(pathToFileURL(fixture))).rejects.toMatchObject({ code: 'ENOENT' });
});
