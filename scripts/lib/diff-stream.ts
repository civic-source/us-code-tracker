/**
 * Streaming `git diff` reader for precomputed release diffs.
 *
 * Git stdout is consumed incrementally with backpressure, so memory is bounded
 * by the largest single section diff rather than the whole release-pair diff.
 * Any Git failure, malformed diff framing or oversized section is returned as
 * an error; callers must never treat a failed read as "no changes".
 */

import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';

import { err, ok, type Result } from '@civic-source/types';

import { gitEnv } from './diff-release-tags.js';

export interface DiffLine {
  type: 'add' | 'del' | 'context';
  content: string;
}

export interface SectionDiff {
  from: string;
  to: string;
  lines: DiffLine[];
}

export interface StreamSectionDiffsOptions {
  repo: string;
  /** Release labels recorded in each section diff. */
  from: string;
  to: string;
  /** Exact commits compared; tags are resolved once by the caller so the pair cannot drift. */
  fromCommit: string;
  toCommit: string;
  /** Upper bound on the content bytes buffered for one file's diff. */
  maxSectionDiffBytes: number;
  /** Called once per file with meaningful body changes, in Git output order. */
  onSection: (filePath: string, diff: SectionDiff) => Promise<void>;
}

export interface StreamSummary {
  /** Files Git reported as changed, including frontmatter-only changes. */
  changedFiles: number;
}

/** Frontmatter fields that change on every regeneration and are not meaningful diffs. */
const FRONTMATTER_NOISE = ['current_through', 'generated_at', 'classification'];
const STDERR_TAIL_BYTES = 4096;

/**
 * Pin every `git diff` option that user or system config could otherwise
 * change, so identical commits always yield identical output.
 */
export function gitDiffArgs(fromCommit: string, toCommit: string): string[] {
  return [
    '-c', 'core.quotePath=false',
    '-c', 'diff.suppressBlankEmpty=false',
    '-c', 'diff.interHunkContext=0',
    'diff', '-O/dev/null', '--no-color', '--no-ext-diff', '--no-textconv', '--no-renames', '--no-relative',
    '--diff-algorithm=myers', '--indent-heuristic', '--src-prefix=a/', '--dst-prefix=b/',
    '--unified=3', fromCommit, toCommit, '--', 'statutes/',
  ];
}

function isFrontmatterNoise(content: string): boolean {
  return FRONTMATTER_NOISE.some((field) => content.trimStart().startsWith(`${field}:`));
}

/** Parse `diff --git a/<p> b/<p>`; renames are disabled, so both sides are identical. */
function parseFileHeader(line: string): string | null {
  const rest = line.slice('diff --git a/'.length);
  if (rest.startsWith('"')) return null;
  const pathLength = (rest.length - ' b/'.length) / 2;
  if (!Number.isInteger(pathLength) || pathLength <= 0) return null;
  const path = rest.slice(0, pathLength);
  if (rest !== `${path} b/${path}`) return null;
  // Copy out of the stdout chunk: V8 slices keep their parent string alive, and
  // callers retain paths for the whole run, which would pin every chunk in memory.
  return Buffer.from(path, 'utf8').toString('utf8');
}

class SectionDiffParser {
  private path = '';
  private inHunk = false;
  private lines: DiffLine[] = [];
  private bytes = 0;
  changedFiles = 0;

  constructor(private readonly opts: StreamSectionDiffsOptions) {}

  async push(line: string): Promise<void> {
    if (line.startsWith('diff --git ')) {
      await this.flush();
      const path = parseFileHeader(line);
      if (path === null) throw new Error(`unparseable diff header: ${line.slice(0, 200)}`);
      this.path = path;
      this.changedFiles++;
      return;
    }
    if (!this.path) throw new Error(`diff output before any file header: ${line.slice(0, 200)}`);
    if (line.startsWith('@@')) { this.inHunk = true; return; }
    if (!this.inHunk) {
      if (line.startsWith('Binary files ')) throw new Error(`binary change in ${this.path}`);
      return;
    }
    this.pushHunkLine(line);
  }

  private pushHunkLine(line: string): void {
    const marker = line[0];
    if (marker === '\\') return;
    const type = marker === '+' ? 'add' : marker === '-' ? 'del' : marker === ' ' ? 'context' : null;
    if (type === null) throw new Error(`unexpected hunk line in ${this.path}: ${line.slice(0, 200)}`);
    this.bytes += Buffer.byteLength(line);
    if (this.bytes > this.opts.maxSectionDiffBytes) {
      throw new Error(`diff for ${this.path} exceeds ${this.opts.maxSectionDiffBytes} bytes`);
    }
    this.lines.push({ type, content: line.slice(1) });
  }

  async flush(): Promise<void> {
    const { path, lines } = this;
    this.path = '';
    this.inHunk = false;
    this.lines = [];
    this.bytes = 0;
    const meaningful = lines.some((l) => l.type !== 'context' && !isFrontmatterNoise(l.content));
    if (!path || !meaningful) return;
    const body = lines.filter((l) => l.type === 'context' || !isFrontmatterNoise(l.content));
    await this.opts.onSection(path, { from: this.opts.from, to: this.opts.to, lines: body });
  }
}

/** Stream `git diff from..to -- statutes/`, emitting one parsed diff per meaningfully changed file. */
export async function streamSectionDiffs(opts: StreamSectionDiffsOptions): Promise<Result<StreamSummary, Error>> {
  const label = `git diff ${opts.from}..${opts.to}`;
  const child = spawn('git', gitDiffArgs(opts.fromCommit, opts.toCommit), {
    cwd: opts.repo, stdio: ['ignore', 'pipe', 'pipe'], env: gitEnv(),
  });
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk: string) => { stderr = (stderr + chunk).slice(-STDERR_TAIL_BYTES); });
  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null; spawnError?: Error }>((resolve) => {
    child.once('error', (spawnError) => resolve({ code: null, signal: null, spawnError }));
    child.once('close', (code, signal) => resolve({ code, signal }));
  });

  const parser = new SectionDiffParser(opts);
  const decoder = new StringDecoder('utf8');
  let pending = '';
  try {
    for await (const chunk of child.stdout as AsyncIterable<Buffer>) {
      pending += decoder.write(chunk);
      let newline = pending.indexOf('\n');
      while (newline !== -1) {
        await parser.push(pending.slice(0, newline));
        pending = pending.slice(newline + 1);
        newline = pending.indexOf('\n');
      }
      if (Buffer.byteLength(pending) > opts.maxSectionDiffBytes) {
        throw new Error(`a single diff line exceeds ${opts.maxSectionDiffBytes} bytes`);
      }
    }
    pending += decoder.end();
    if (pending) await parser.push(pending);
  } catch (error: unknown) {
    child.kill('SIGTERM');
    await exited;
    return err(new Error(`${label} aborted: ${error instanceof Error ? error.message : String(error)}`));
  }

  const { code, signal, spawnError } = await exited;
  if (spawnError) return err(new Error(`${label} could not start: ${spawnError.message}`));
  if (code !== 0) {
    const why = signal ? `signal ${signal}` : `exit ${String(code)}`;
    return err(new Error(`${label} failed (${why}): ${stderr.trim() || 'no stderr'}`));
  }
  try {
    await parser.flush();
  } catch (error: unknown) {
    return err(new Error(`${label} aborted: ${error instanceof Error ? error.message : String(error)}`));
  }
  return ok({ changedFiles: parser.changedFiles });
}
