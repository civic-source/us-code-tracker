import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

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
      try { unlinkSync(join(dir, 'pagefind_extended')); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
      rmdirSync(dir);
    } catch (error) {
      if (failed) throw new AggregateError([failure, error], 'Native test and private directory cleanup failed');
      throw error;
    }
  }
}

// Native runs only as an ordinary frozen-lockfile Linux/x64 GitHub CI test.
// Local controlled execution has a separate reviewed launcher and is not this test.
it.skipIf(process.env.GITHUB_ACTIONS !== 'true' || process.platform !== 'linux' || process.arch !== 'x64')(
  'indexes only the seven original owner pages from the exact private nine-page snapshot',
  async () => {
    const fixture = new URL('./fixtures/genuine-olrc/', import.meta.url);
    const manifest = readFileSync(new URL('ch3-50a-native-manifest.json',fixture), 'utf8');
    const seed = readFileSync(new URL('ch3-50a-native-seed.json',fixture), 'utf8');
    const web = fileURLToPath(new URL('../../apps/web/package.json', import.meta.url));
    const input = JSON.stringify({ manifest, seed, web });
    expect(Buffer.byteLength(input)).toBeLessThan(128 * 1024);
    const result = await withPrivateNativeDirectory(dir => new Promise<string>((resolveResult, rejectResult) => {
      // One bounded worker group; never inherit Node preload or binary overrides.
      const child = spawn(process.execPath,
        ['--max-old-space-size=128', fileURLToPath(new URL('./ch3-50a-native-worker.mjs', import.meta.url)), dir],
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
    const observed = JSON.parse(result) as {evidenceScope:string; version:string; nativeUrls:string[]; releaseEligible:boolean; queries: Record<string,string[]>};
    const expected = JSON.parse(manifest) as {expectedResultUrls:string[]};
    expect(observed.evidenceScope).toBe('private-frozen-native-snapshot-only');
    expect(observed.version).toBe('1.5.2');
    expect(observed.nativeUrls).toEqual(expected.expectedResultUrls);
    expect(observed.releaseEligible).toBe(false);
    expect(Object.keys(observed.queries).sort()).toEqual(['citizens','june','notice','october']);
  }, 16000);
