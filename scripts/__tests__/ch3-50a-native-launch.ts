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

async function withPrivateNativeDirectory(run: (dir: string) => Promise<string>): Promise<string> {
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
  | { kind: 'current-ch2'; physicalReceiptSha256: string };

export function runChapterNative(input: string, fresh = false): Promise<string> {
  return runBoundedNative(input, { kind: 'legacy', fresh });
}

export function runCurrentChapterNative(input: string, detachedPhysicalReceiptSha256: string): Promise<string> {
  if (typeof detachedPhysicalReceiptSha256 !== 'string' || detachedPhysicalReceiptSha256.length !== 64
      || !/^[0-9a-f]{64}$/.test(detachedPhysicalReceiptSha256)) {
    throw new Error('Current native test requires a detached physical receipt pin');
  }
  return runBoundedNative(input, { kind: 'current-ch2', physicalReceiptSha256: detachedPhysicalReceiptSha256 });
}

function runBoundedNative(input: string, invocation: NativeInvocation): Promise<string> {
  if (!canRunChapterNative || Buffer.byteLength(input) >= 128 * 1024) {
    throw new Error('Native worker is restricted to its bounded ordinary CI fixture');
  }
  return withPrivateNativeDirectory(dir => new Promise<string>((resolveResult, rejectResult) => {
      // One bounded worker group; never inherit Node preload or binary overrides.
      const args = invocation.kind === 'legacy'
        ? [fileURLToPath(new URL('./ch3-50a-native-worker.mjs', import.meta.url)), dir,
          ...(invocation.fresh ? ['--fresh-static-verified'] : [])]
        : [fileURLToPath(new URL('./ch2-current-native-worker.mjs', import.meta.url)), dir,
          invocation.physicalReceiptSha256,
          fileURLToPath(new URL('../../apps/web/package.json', import.meta.url))];
      const child = spawn(process.execPath, ['--max-old-space-size=128', ...args],
        { detached:true, stdio:['pipe','pipe','pipe'], env:{ LANG:'C.UTF-8', TZ:'UTC', PATH:'/usr/bin:/bin' } });
      const stdout: Buffer[] = [], stderr: Buffer[] = [];
      let outBytes=0, errBytes=0, settled=false, fault: Error | undefined;
      let deadline: ReturnType<typeof setTimeout> | undefined;
      let grace: ReturnType<typeof setTimeout> | undefined;
      const settle = (error: Error | undefined, value = '') => {
        if (settled) return;
        settled = true;
        if (deadline) clearTimeout(deadline);
        if (grace) clearTimeout(grace);
        if (error) rejectResult(error);
        else resolveResult(value);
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
      const stop = (err: Error) => {
        if (settled || fault) return;
        fault = err;
        try { signalGroup('SIGKILL'); }
        catch (e) { fault = new AggregateError([err, asError(e)], 'Native group termination failed'); }
        // A child can fail to produce close, e.g. a stuck descendant holds a pipe.
        grace = setTimeout(() => {
          if (settled) return;
          try {
            child.stdin.destroy();
            child.stdout.destroy();
            child.stderr.destroy();
            child.unref();
          } catch (e) {
            fault = new AggregateError([fault, asError(e)], 'Native stream teardown failed');
          }
          settle(fault ?? new Error('Native worker never closed after kill'));
        }, 1000);
      };
      deadline = setTimeout(() => stop(new Error('Native snapshot deadline')), 12000);
      child.stdout.on('data',(b: Buffer) => {
        if (settled || fault) return;
        outBytes += b.length;
        if (outBytes > 32768) stop(new Error('Native snapshot output cap'));
        else stdout.push(b);
      });
      child.stderr.on('data',(b: Buffer) => {
        if (settled || fault) return;
        errBytes += b.length;
        if (errBytes > 16384) stop(new Error('Native snapshot stderr cap'));
        else stderr.push(b);
      });
      for (const stream of [child.stdin, child.stdout, child.stderr]) {
        stream.on('error', e => stop(asError(e)));
      }
      child.once('error', e => stop(asError(e)));
      child.once('close',(code, signal) => {
        if (settled) return;
        try {
          if (signalGroup(0)) {
            // close only covers stdio, not an unobserved descendant.
            stop(new Error('Native child process group did not drain'));
            return;
          }
          if (fault) settle(fault);
          else if (code !== 0 || signal !== null || errBytes !== 0) settle(new Error(
            'Native snapshot worker failed: '+String(code)+' '+String(signal)+' '+Buffer.concat(stderr).toString()));
          else settle(undefined, Buffer.concat(stdout).toString());
        } catch (e) { stop(asError(e)); }
      });
      try { child.stdin.end(input); }
      catch (e) { stop(asError(e)); }
    }));
}
