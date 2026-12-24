import { constants } from 'node:fs';
import { createHash } from 'node:crypto';
import { open, mkdir, lstat, statfs, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { performance } from 'node:perf_hooks';

export const auditSha = (bytes: string | Buffer): string => createHash('sha256').update(bytes).digest('hex');
export const auditJson = (value: unknown): string => JSON.stringify(value, null, 2) + '\n';
const reserve = 2n * 1024n ** 3n;
const quota = 16 * 1024 ** 3;

export async function readAuditInput(path: string, limit: number): Promise<Buffer> {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await file.stat();
    if (!info.isFile() || info.nlink !== 1 || info.size > limit) throw new Error('Audit input is linked, special or oversized');
    const bytes = Buffer.alloc(info.size + 1);
    let length = 0;
    while (length < bytes.length) {
      const read = await file.read(bytes, length, bytes.length - length, length);
      if (!read.bytesRead) break;
      length += read.bytesRead;
    }
    if (length !== info.size) throw new Error('Audit input changed size while reading');
    return bytes.subarray(0, length);
  } finally { await file.close(); }
}

async function capacity(path: string, additional: number): Promise<void> {
  const fs = await statfs(path, { bigint: true });
  if (fs.bavail * fs.bsize < reserve + BigInt(additional)) throw new Error('Audit requires a 2 GiB free-space reserve');
}

export interface AuditWriter {
  root: string; write: (path: string, bytes: string | Buffer) => Promise<void>;
  reserve: (bytes: number) => Promise<void>; adopt: (path: string) => Promise<void | number>;
  remaining?: () => number;
}

async function childUsage(path: string): Promise<number> {
  const info = await lstat(path);
  if (info.isSymbolicLink()) throw new Error('Linked audit worker output');
  if (info.isFile() && info.nlink === 1) return info.size;
  if (!info.isDirectory()) throw new Error('Special audit worker output');
  let total = 0;
  for (const entry of await readdir(path)) total += await childUsage(join(path, entry));
  return total;
}

export async function freshAuditWriter(root: string): Promise<AuditWriter> {
  const parent = await lstat(dirname(root));
  if (!parent.isDirectory() || parent.isSymbolicLink() || parent.uid !== process.getuid?.() || (parent.mode & 0o022)) {
    throw new Error('Audit output parent must be owned and not group/world writable');
  }
  await capacity(dirname(root), 0);
  await mkdir(root, { mode: 0o700 });
  let written = 0;
  const adopted = new Set<string>();
  const reserveBytes = async (bytes: number) => {
    if (!Number.isSafeInteger(bytes) || bytes < 0 || written + bytes > quota) throw new Error('Audit output exceeds 16 GiB quota');
    await capacity(root, bytes);
  };
  return { root, reserve: reserveBytes, remaining: () => quota - written, async adopt(path) {
    if ((!/^[A-Za-z0-9_-]+$/.test(path) && path !== 'input.xml') || adopted.has(path)) throw new Error('Invalid or duplicate audit worker adoption');
    try { await lstat(join(root, path)); }
    catch (error: unknown) { if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return; throw error; }
    const bytes = await childUsage(join(root, path));
    if (written + bytes > quota) throw new Error('Audit worker exceeded the 16 GiB quota');
    written += bytes; adopted.add(path); return bytes;
  }, async write(path, bytes) {
    if (!/^[A-Za-z0-9_./-]+$/.test(path) || path.startsWith('/') || path.split('/').includes('..')) throw new Error('Unsafe audit output path');
    const size = Buffer.byteLength(bytes);
    await reserveBytes(size);
    const target = join(root, path);
    await mkdir(dirname(target), { recursive: true, mode: 0o700 });
    const file = await open(target, 'wx', 0o600);
    try { await file.writeFile(bytes); await file.sync(); } finally { await file.close(); }
    written += size;
  } };
}

type AuditPhase = 'accepted-git' | 'stage' | 'candidate-read' | 'candidate-hash' | 'sidecar-read-hash' |
  'body-decode' | 'render' | 'html-write' | 'html-hash' | 'witness';
type AuditPhaseScope = { section: string; lane: 'candidate' | 'stored' };
interface AuditPhaseRow { phase: AuditPhase; section: string | null; lane: 'candidate' | 'stored' | null;
  elapsedMs: number; inputBytes: number | null; outputBytes: number | null }
interface AuditGitWindowRow { phase:'accepted-git-window';section:null;lane:null;elapsedMs:number;inputBytes:null;outputBytes:number;
  records:number;presentRecords:number;gitInvocations:number }
interface AuditGitWindowObservation {readonly gitInvocations:number;readonly records:number;readonly blobBytes:number;readonly elapsedNs:bigint}
export interface AuditPhaseMetrics {
  mark(phase: AuditPhase, started: number, scope?: AuditPhaseScope, inputBytes?: number, outputBytes?: number): void;
  markAcceptedGitWindow(observation:AuditGitWindowObservation,presentRecords:number):void;
  write(writer: AuditWriter, completed: boolean): Promise<void>;
}
export const auditClock = (): number => performance.now();

const PHASES = new Set<AuditPhase>(['accepted-git','stage','candidate-read','candidate-hash','sidecar-read-hash',
  'body-decode','render','html-write','html-hash','witness']);
const MAX_MARKDOWN = 2 * 1024 ** 2;
const MAX_HTML = 16 * 1024 ** 2;
const boundedWidth = (n: unknown, cap: number): boolean =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= cap;

function phaseShape(phase: AuditPhase, scope: AuditPhaseScope | undefined, input: number | undefined,
  output: number | undefined): boolean {
  if (!PHASES.has(phase)) return false;
  if (phase === 'stage' || phase === 'witness') return scope === undefined && input === undefined && output === undefined;
  if (!scope || typeof scope.section !== 'string' || scope.section.length > 64 ||
      !/^[0-9]+[A-Za-z]*$/.test(scope.section) || !['candidate','stored'].includes(scope.lane)) return false;
  switch (phase) {
    case 'accepted-git': return scope.lane === 'stored' && input === undefined &&
      (output === undefined || boundedWidth(output, MAX_MARKDOWN));
    case 'candidate-read': return scope.lane === 'candidate' && input === undefined && boundedWidth(output, MAX_MARKDOWN);
    case 'candidate-hash': return scope.lane === 'candidate' && boundedWidth(input, MAX_MARKDOWN) && output === undefined;
    case 'sidecar-read-hash': return scope.lane === 'candidate' && input === undefined && boundedWidth(output, 256 * 1024);
    case 'body-decode': return boundedWidth(input, MAX_MARKDOWN) && boundedWidth(output, MAX_MARKDOWN);
    case 'render': return boundedWidth(input, MAX_MARKDOWN) && boundedWidth(output, MAX_HTML);
    case 'html-write': case 'html-hash': return boundedWidth(input, MAX_HTML) && output === undefined;
    default: return false;
  }
}

/** Required diagnostic operation telemetry; not source fidelity or release evidence.
 * Quota/IO failure on an otherwise successful batch is an operational hold.
 * Timing bytes never participate in canonical transport.
 */
export function auditPhaseMetrics(batch: string,acceptedGitBatch?:true): AuditPhaseMetrics {
  if (!/^batch-\d{4}$/.test(batch) || (acceptedGitBatch!==undefined&&acceptedGitBatch!==true)) throw new Error('Invalid audit metrics batch');
  const rows: (AuditPhaseRow|AuditGitWindowRow)[] = [];
  return {
    mark(phase, started, scope, inputBytes, outputBytes) {
      if (rows.length >= 1300 || typeof started !== 'number' || !Number.isFinite(started) || started < 0 ||
          (acceptedGitBatch&&phase==='accepted-git') || !phaseShape(phase, scope, inputBytes, outputBytes)) throw new Error('Audit phase metrics bound exceeded');
      const elapsedMs = Math.round((auditClock() - started) * 1000) / 1000;
      if (!Number.isFinite(elapsedMs) || elapsedMs < 0) throw new Error('Audit phase metrics bound exceeded');
      rows.push({ phase, section: scope?.section ?? null, lane: scope?.lane ?? null, elapsedMs,
        inputBytes: inputBytes ?? null, outputBytes: outputBytes ?? null });
    },
    markAcceptedGitWindow(observation,presentRecords){
      const {gitInvocations,records,blobBytes,elapsedNs}=observation;
      if(!acceptedGitBatch||rows.length!==0||!Number.isSafeInteger(records)||records<1||records>100||
         !boundedWidth(presentRecords,records)||gitInvocations!==2+Math.ceil(presentRecords/8)||
         !boundedWidth(blobBytes,presentRecords*MAX_MARKDOWN)||typeof elapsedNs!=='bigint'||elapsedNs<0n||elapsedNs>1800000000000n)
        throw new Error('Audit accepted Git window metrics bound exceeded');
      const elapsedMs=Math.round(Number(elapsedNs)/1000)/1000;
      rows.push({phase:'accepted-git-window',section:null,lane:null,elapsedMs,inputBytes:null,outputBytes:blobBytes,
        records,presentRecords,gitInvocations});
    },
    async write(writer, completed) {
      if (typeof completed !== 'boolean'||(acceptedGitBatch&&completed&&rows[0]?.phase!=='accepted-git-window')) throw new Error('Invalid audit metrics completion');
      const value = auditJson({ schema: acceptedGitBatch?'usct.private-source-audit-phase-metrics/v2':'usct.private-source-audit-phase-metrics/v1', batch, completed,
        ...(acceptedGitBatch?{acceptedGitReadProfile:'git-object-batch/v1'}:{}),rows, releaseAuthority: false });
      if (Buffer.byteLength(value) > 512 * 1024) throw new Error('Audit phase metrics byte cap');
      await writer.write(`${batch}-phase-metrics.json`, value);
    },
  };
}
