import { createReadStream } from 'node:fs';
import { lstat, opendir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

async function assertNoLegacyDiffs(directory) {
  try {
    await lstat(join(directory, 'diffs'));
  } catch (error) {
    if (error?.code === 'ENOENT') return;
    throw error;
  }
  throw new Error('Tracker reader artifact contains legacy comparison assets');
}

async function assertNoLegacyMount(file) {
  const mount = /component-url="[^"<>\s]*\/_astro\/DiffViewer\.[A-Za-z0-9_-]+\.js"/;
  let carry = '';
  for await (const chunk of createReadStream(file, { encoding: 'utf8' })) {
    const text = carry + chunk;
    if (mount.test(text)) throw new Error('Tracker reader artifact contains a legacy comparison mount');
    // The known Astro-emitted attribute fits well inside this overlap.
    carry = text.slice(-512);
  }
}

async function checkStatuteRoutes(directory) {
  let count = 0;
  for await (const entry of await opendir(directory)) {
    const path = join(directory, entry.name);
    if (entry.isSymbolicLink()) throw new Error('Unexpected link in Tracker statute artifact');
    if (entry.isDirectory()) count += await checkStatuteRoutes(path);
    if (entry.isFile() && entry.name === 'index.html') {
      await assertNoLegacyMount(path);
      count++;
    }
  }
  return count;
}

/** Legacy diff products belong to Compare, never to a Tracker reader artifact. */
export async function assertReaderArtifact(directory) {
  const dir = fileURLToPath(directory);
  if (!(await lstat(dir)).isDirectory()) throw new Error('Expected a built Tracker artifact directory');
  await assertNoLegacyDiffs(dir);
  if (!(await lstat(join(dir, 'index.html'))).isFile() ||
      !(await lstat(join(dir, 'publication-receipt.json'))).isFile()) {
    throw new Error('Expected Tracker home and publication receipt');
  }
  const assetDir = join(dir, '_astro');
  if (!(await lstat(assetDir)).isDirectory()) throw new Error('Expected Tracker build assets');
  for await (const entry of await opendir(assetDir)) {
    if (/^DiffViewer(?:[.-]|$)/i.test(entry.name)) throw new Error('Tracker reader artifact contains a legacy comparison bundle');
  }
  const statuteDir = join(dir, 'statute');
  if (!(await lstat(statuteDir)).isDirectory() || await checkStatuteRoutes(statuteDir) < 1) {
    throw new Error('Expected built Tracker statute routes');
  }
}
