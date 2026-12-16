import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { devNull, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import type { AnnotationCandidate } from '../promote-publication.js';

const run = promisify(execFile);
const oidPattern = /^[0-9a-f]{40}$/;
const recordPattern = /^100644 blob ([0-9a-f]{40}) +([0-9]+)\t(annotations\/title-[0-9]+[a-z]?\/section-[0-9a-z-]+\.yaml)$/;
const maxBlob = 1024 * 1024;
const maxTotal = 32 * maxBlob;
const maxFiles = 10_000;
const commandPath = process.env['PATH'] ?? '/usr/bin:/bin';
const schemaPath = 'apps/web/src/content.config.ts';
const pageSource = "import { getCollection } from 'astro:content';\n" +
  "export async function GET() {\n" +
  "  const paths = (await getCollection('annotations')).map((entry) => entry.filePath).sort();\n" +
  "  return new Response(JSON.stringify(paths));\n}\n";

type TreeEntry = { path: string; gitBlob: string; bytes: number };
type Entry = TreeEntry & { sha256: string };
const gitEnv = {
  PATH: commandPath, LC_ALL: 'C', GIT_NO_LAZY_FETCH: '1', GIT_OPTIONAL_LOCKS: '0',
  GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: devNull,
};

async function git(repo: string, args: string[], maxBuffer = maxBlob): Promise<Buffer> {
  const { stdout } = await run('git', ['--no-replace-objects', ...args], {
    cwd: repo, encoding: 'buffer', timeout: 20_000, maxBuffer,
    env: gitEnv,
  });
  return stdout;
}

function sha(bytes: string | Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

async function readBatch(repo: string, blobs: readonly TreeEntry[], bytes: number): Promise<Buffer> {
  return new Promise((resolveBatch, rejectBatch) => {
    const child = execFile('git', ['--no-replace-objects', 'cat-file', '--batch'], {
      cwd: repo, encoding: 'buffer', timeout: 20_000, maxBuffer: bytes + blobs.length * 80,
      env: gitEnv,
    }, (error, stdout) => {
      if (error) rejectBatch(new Error('Cannot read exact candidate annotation blobs', { cause: error }));
      else resolveBatch(stdout);
    });
    if (!child.stdin) {
      child.kill();
      rejectBatch(new Error('Cannot send the annotation object list to Git'));
      return;
    }
    child.stdin.on('error', (error) => {
      child.kill();
      rejectBatch(new Error('Cannot send the annotation object list to Git', { cause: error }));
    });
    child.stdin.end(blobs.map(({ gitBlob }) => gitBlob + '\n').join(''));
  });
}

function parseTree(listing: Buffer) {
  if (listing.some((character) => character > 127)) throw new Error('Unsupported annotation path encoding');
  const rows = listing.toString().split('\0');
  if (rows.pop() !== '') throw new Error('Unterminated annotation tree listing');
  if (!rows.length) throw new Error('Empty annotation inventory has no approved coverage policy');
  if (rows.length > maxFiles) throw new Error('Annotation file count exceeds check budget');
  const paths = new Set<string>();
  const entries: TreeEntry[] = [];
  let bytes = 0;
  for (const row of rows) {
    const match = recordPattern.exec(row);
    const gitBlob = match?.[1];
    const path = match?.[3];
    if (!gitBlob || !path || paths.has(path)) throw new Error('Unsupported or duplicate annotation tree entry');
    const size = Number(match?.[2]);
    bytes += size;
    if (!Number.isSafeInteger(size) || size < 1 || size > maxBlob || bytes > maxTotal) {
      throw new Error('Annotation bytes exceed check budget or candidate contains an empty blob');
    }
    paths.add(path);
    entries.push({ path, gitBlob, bytes: size });
  }
  return { entries, bytes };
}

async function materialize(blobs: Buffer, entries: readonly TreeEntry[], target: string): Promise<Entry[]> {
  let offset = 0;
  const staged: Entry[] = [];
  for (const info of entries) {
    const header = info.gitBlob + ' blob ' + info.bytes + '\n';
    if (!blobs.subarray(offset, offset + header.length).equals(Buffer.from(header))) {
      throw new Error('Candidate annotation batch returned the wrong object header');
    }
    const start = offset + header.length;
    const end = start + info.bytes;
    const body = blobs.subarray(start, end);
    const computed = createHash('sha1').update('blob ' + body.length + '\0').update(body).digest('hex');
    if (body.length !== info.bytes || blobs[end] !== 10 || computed !== info.gitBlob) {
      throw new Error('Candidate annotation blob identity mismatch');
    }
    offset = end + 1;
    const dest = join(target, info.path);
    await mkdir(dirname(dest), { recursive: true });
    await writeFile(dest, body, { flag: 'wx' });
    staged.push({ path: info.path, gitBlob: info.gitBlob, sha256: sha(body), bytes: info.bytes });
  }
  if (offset !== blobs.length) throw new Error('Unexpected extra candidate annotation bytes');
  return staged.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}

async function readCandidateEntries(repo: string, identity: AnnotationCandidate, target: string): Promise<Entry[]> {
  const { commitSha, treeSha } = identity;
  if (!oidPattern.test(commitSha) || !oidPattern.test(treeSha)) throw new Error('Require exact candidate commit and tree');
  const commit = (await git(repo, ['rev-parse', '--verify', commitSha + '^{commit}'])).toString().trim();
  const tree = (await git(repo, ['rev-parse', '--verify', commitSha + '^{tree}'])).toString().trim();
  if (commit !== commitSha || tree !== treeSha) throw new Error('Candidate commit and tree differ');
  const listing = await git(repo, ['ls-tree', '-rlz', tree, '--', 'annotations'], 2 * maxBlob);
  const { entries, bytes } = parseTree(listing);
  return materialize(await readBatch(repo, entries, bytes), entries, target);
}

async function stageApp(tracker: string, app: string) {
  const trackerCommit = (await git(tracker, ['rev-parse', '--verify', 'HEAD^{commit}'])).toString().trim();
  if (!oidPattern.test(trackerCommit)) throw new Error('Tracker checkout is not an exact revision');
  const [schema, manifest, lock] = await Promise.all([
    git(tracker, ['show', trackerCommit + ':' + schemaPath]),
    git(tracker, ['show', trackerCommit + ':apps/web/package.json']),
    git(tracker, ['show', trackerCommit + ':pnpm-lock.yaml'], 4 * maxBlob),
  ]);
  if (!(await readFile(join(tracker, 'apps/web/package.json'))).equals(manifest) ||
      !(await readFile(join(tracker, 'pnpm-lock.yaml'))).equals(lock)) {
    throw new Error('Tracker dependency inputs differ from the checked-in revision');
  }
  for (const directory of ['statutes', 'annotations', 'regulations', 'legislative']) {
    await mkdir(join(app, 'content-data', directory), { recursive: true });
  }
  await mkdir(join(app, 'src/pages'), { recursive: true });
  await Promise.all([
    writeFile(join(app, 'src/content.config.ts'), schema),
    writeFile(join(app, 'src/pages/annotation-paths.json.ts'), pageSource),
    writeFile(join(app, 'package.json'), manifest),
    writeFile(join(app, 'astro.config.mjs'), "export default { cacheDir: './isolated-cache' };\n"),
    symlink(await realpath(join(tracker, 'apps/web/node_modules')), join(app, 'node_modules'), 'dir'),
  ]);
  return { trackerCommit, schemaSha256: sha(schema), lockSha256: sha(lock) };
}

async function runAstro(app: string) {
  try {
    await run('./node_modules/.bin/astro', ['build'], {
      cwd: app, timeout: 30_000, maxBuffer: maxBlob,
      env: { PATH: commandPath, LC_ALL: 'C', CI: '1', TZ: 'UTC', ASTRO_TELEMETRY_DISABLED: '1', HOME: app },
    });
  } catch (error: unknown) {
    const stderr: unknown = (error as { stderr?: unknown } | null)?.stderr;
    const kind = typeof stderr === 'string'
      ? stderr.match(/\[(InvalidContentEntryDataError|DataCollectionEntryParseError)\]/)?.[1]
      : undefined;
    throw new Error('Astro annotation preflight failed' + (kind ? ' (' + kind + ')' : ''), { cause: error });
  }
}

/** Stage only exact candidate Git blobs beside trusted Tracker schema and verify actual loader coverage. */
export async function checkAnnotationCollection(
  trackerRepoPath: string, dataRepoPath: string, candidate: AnnotationCandidate
) {
  const app = await mkdtemp(join(tmpdir(), 'civic-annotation-admission-'));
  try {
    const tracker = await stageApp(resolve(trackerRepoPath), app);
    const entries = await readCandidateEntries(resolve(dataRepoPath), candidate, join(app, 'content-data'));
    await runAstro(app);
    const output: unknown = JSON.parse(await readFile(join(app, 'dist/annotation-paths.json'), 'utf8'));
    const required = entries.map(({ path }) => 'content-data/' + path);
    if (!Array.isArray(output) || output.length !== required.length || !required.every((path, index) => path === output[index])) {
      throw new Error('Astro loaded a different annotation inventory');
    }
    return { ...candidate, ...tracker, annotations: entries.length, inventorySha256: sha(JSON.stringify(entries)) };
  } finally {
    await rm(app, { recursive: true, force: true });
  }
}
