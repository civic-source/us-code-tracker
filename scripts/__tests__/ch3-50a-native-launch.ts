import { spawn } from 'node:child_process';
import { closeSync, constants, fstatSync, lstatSync, mkdtempSync, openSync, readdirSync, rmdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

type NativeShape = ReadonlyMap<string, NativeShape | null>;
const nativeLeaves: NativeShape = new Map<string, NativeShape | null>([
  ['pagefind_extended', null],
  ['verified-esm', new Map<string, NativeShape | null>([
    ['package.json', null],
    ['lib', new Map(['index.js', 'service.js', 'encoding.js', 'resolveBinary.js'].map(name => [name, null]))],
  ])],
]);

// Linux-only runner. Anchor traversal to O_NOFOLLOW directory descriptors,
// even when a failed worker left an incomplete or unexpected tree.
export function cleanPrivateNativeDirectory(root: string): void {
  function clean(path: string, allowed: NativeShape): void {
    const fd = openSync(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    try {
      const held = '/proc/self/fd/' + fd;
      const entries = readdirSync(held);
      for (const name of entries) {
        if (!allowed.has(name)) throw new Error('Unexpected native scratch entry');
        const leaf = join(held, name);
        const shape = allowed.get(name);
        if (shape instanceof Map) clean(leaf, shape);
        else {
          const st = lstatSync(leaf);
          if (!st.isFile() || st.nlink !== 1) throw new Error('Unexpected native scratch leaf');
          unlinkSync(leaf);
        }
      }
      const opened = fstatSync(fd, {bigint:true});
      const named = lstatSync(path, {bigint:true});
      if (!named.isDirectory() || opened.dev !== named.dev || opened.ino !== named.ino) {
        throw new Error('Native scratch directory custody changed');
      }
      rmdirSync(path);
    } finally { closeSync(fd); }
  }
  clean(root, nativeLeaves);
}

async function withPrivateNativeDirectory<T>(run: (dir: string) => Promise<T>): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), 'usct-native-search-'));
  let failure: unknown;
  let failed = false;
  try {
    return await run(dir);
  } catch (error) {
    failure = error;
    failed = true;
    throw error;
  } finally {
    try {
      cleanPrivateNativeDirectory(dir);
    } catch (error) {
      if (failed) throw new AggregateError([failure, error], 'Native test and private directory cleanup failed');
      throw error;
    }
  }
}

// Native runs only as an ordinary frozen-lockfile Linux/x64 GitHub CI test.
// Local controlled execution has a separate reviewed launcher and is not this helper.
export const canRunChapterNative = process.env.GITHUB_ACTIONS === 'true'
  && process.platform === 'linux' && process.arch === 'x64';

type NativeInvocation =
  | { kind: 'legacy'; fresh: boolean }
  | { kind: 'current-ch2'; physicalReceiptSha256: string; retainAssets?: true; appendixPair?: true };
type NativeResult = { report: string; assetPacket: Buffer };

export function runChapterNative(input: string, fresh = false): Promise<string> {
  return runBoundedNative(input, { kind: 'legacy', fresh }).then(value => value.report);
}

export function runCurrentChapterNative(input: string, detachedPhysicalReceiptSha256: string): Promise<string> {
  return runBoundedNative(input, currentInvocation(detachedPhysicalReceiptSha256)).then(value => value.report);
}

export function runCurrentChapterNativeWithAssets(input: string, detachedPhysicalReceiptSha256: string): Promise<NativeResult> {
  return runBoundedNative(input, {...currentInvocation(detachedPhysicalReceiptSha256), retainAssets:true});
}


export function runCurrentChapterAppendixPairNative(
  input: string, detachedPhysicalReceiptSha256: string, retainAssets: boolean,
): Promise<NativeResult> {
  return runBoundedNative(input, {...currentInvocation(detachedPhysicalReceiptSha256), appendixPair:true,
    ...(retainAssets ? { retainAssets:true as const } : {}) });
}

function currentInvocation(detachedPhysicalReceiptSha256: string): Extract<NativeInvocation,{kind:'current-ch2'}> {
  if (typeof detachedPhysicalReceiptSha256 !== 'string' || detachedPhysicalReceiptSha256.length !== 64
      || !/^[0-9a-f]{64}$/.test(detachedPhysicalReceiptSha256)) {
    throw new Error('Current native test requires a detached physical receipt pin');
  }
  return { kind: 'current-ch2', physicalReceiptSha256: detachedPhysicalReceiptSha256 };
}

function runBoundedNative(input: string, invocation: NativeInvocation): Promise<NativeResult> {
  if (!canRunChapterNative || Buffer.byteLength(input) >= 128 * 1024) {
    throw new Error('Native worker is restricted to its bounded ordinary CI fixture');
  }
  return withPrivateNativeDirectory(dir => new Promise<NativeResult>((resolveResult, rejectResult) => {
      // One bounded worker group; never inherit Node preload or binary overrides.
      const args = invocation.kind === 'legacy'
        ? [fileURLToPath(new URL('./ch3-50a-native-worker.mjs', import.meta.url)), dir,
          ...(invocation.fresh ? ['--fresh-static-verified'] : [])]
        : [fileURLToPath(new URL('./ch2-current-native-worker.mjs', import.meta.url)), dir,
          invocation.physicalReceiptSha256,
          fileURLToPath(new URL('../../apps/web/package.json', import.meta.url)),
          ...(invocation.retainAssets ? ['--emit-validated-assets-fd3'] : []),
          ...(invocation.appendixPair ? ['--current-appendix-pair'] : [])];
      const retainAssets = invocation.kind === 'current-ch2' && invocation.retainAssets === true;
      const child = spawn(process.execPath, ['--max-old-space-size=128', ...args],
        { detached:true, stdio:retainAssets ? ['pipe','pipe','pipe','pipe'] : ['pipe','pipe','pipe'], env:{ LANG:'C.UTF-8', TZ:'UTC', PATH:'/usr/bin:/bin' } });
      const stdin = child.stdin!, out = child.stdout!, stderrStream = child.stderr!;
      const stdout: Buffer[] = [], stderr: Buffer[] = [];
      const assetPipe=child.stdio[3]; const assetChunks: Buffer[]=[]; let assetBytes=0;
      let outBytes=0, errBytes=0, settled=false, fault: Error | undefined;
      let deadline: ReturnType<typeof setTimeout> | undefined;
      let grace: ReturnType<typeof setTimeout> | undefined;
      const settle = (error: Error | undefined, value = '') => {
        if (settled) return;
        settled = true;
        if (deadline) clearTimeout(deadline);
        if (grace) clearTimeout(grace);
        if (error) rejectResult(error);
        else resolveResult({report:value,assetPacket:Buffer.concat(assetChunks,assetBytes)});
      };
      const signalGroup = (signal: 0 | 'SIGKILL') => {
        if (child.pid === undefined) return false;
        try { return process.kill(-child.pid, signal); }
        catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false;
          throw error;
        }
      };
      const asError = (e: unknown) => e instanceof Error ? e : new Error(String(e));
      const stop = (reason: Error) => {
        if (settled || fault) return;
        fault = reason;
        try { signalGroup('SIGKILL'); }
        catch (e) { fault = new AggregateError([reason, asError(e)], 'Native group termination failed'); }
        // A child can fail to produce close, e.g. a stuck descendant holds a pipe.
        grace = setTimeout(() => {
          if (settled) return;
          const failed: Error[] = [];
          for (const attempt of [
            () => stdin.destroy(), () => out.destroy(), () => stderrStream.destroy(),
            () => assetPipe?.destroy(), () => child.unref(),
          ]) {
            try { attempt(); } catch (e) { failed.push(asError(e)); }
          }
          const cause = fault ?? reason;
          settle(failed.length ? new AggregateError([cause, ...failed], 'Native stream teardown failed') : cause);
        }, 1000);
      };
      deadline = setTimeout(() => stop(new Error('Native snapshot deadline')), 12000);
      out.on('data',(b: Buffer) => {
        if (settled || fault) return;
        outBytes += b.length;
        if (outBytes > 32768) stop(new Error('Native snapshot output cap'));
        else stdout.push(b);
      });
      stderrStream.on('data',(b: Buffer) => {
        if (settled || fault) return;
        errBytes += b.length;
        if (errBytes > 16384) stop(new Error('Native snapshot stderr cap'));
        else stderr.push(b);
      });
      assetPipe?.on('data',(b: Buffer) => {
        if (settled || fault) return;
        assetBytes += b.length;
        if (assetBytes > 2 * 1024 * 1024 + 16 * 1024 + 4) stop(new Error('Native asset pipe cap'));
        else assetChunks.push(b);
      });
      assetPipe?.on('error', e => stop(asError(e)));
      for (const stream of [stdin, out, stderrStream]) {
        stream.on('error', e => stop(asError(e)));
      }
      child.once('error', e => stop(asError(e)));
      child.once('close',(code, signal) => {
        if (settled) return;
        const workerFailure = code !== 0 || signal !== null || errBytes !== 0 || (retainAssets && assetBytes < 5)
          ? new Error('Native snapshot worker failed: '+String(code)+' '+String(signal)+' '+Buffer.concat(stderr).toString())
          : undefined;
        const preserveGroupFailure = (reason: Error) => {
          const causes = [fault, workerFailure, reason].filter((error): error is Error => error !== undefined);
          const failure = causes.length > 1 ? new AggregateError(causes, 'Native worker and group cleanup failed') : reason;
          if (fault) fault = failure; // Existing stop already owns the bounded grace timer.
          else stop(failure);
        };
        try {
          if (signalGroup(0)) {
            // close only covers stdio, not an unobserved descendant.
            preserveGroupFailure(new Error('Native child process group did not drain'));
            return;
          }
          const combined = fault && workerFailure && code !== null && signal === null
            ? new AggregateError([fault, workerFailure], 'Native worker and supervision failed')
            : fault ?? workerFailure;
          settle(combined, Buffer.concat(stdout).toString());
        } catch (e) {
          preserveGroupFailure(asError(e));
        }
      });
      try { stdin.end(input); }
      catch (e) { stop(asError(e)); }
    }));
}
