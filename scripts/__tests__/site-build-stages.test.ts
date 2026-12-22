import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const posix = process.platform === 'linux' || process.platform === 'darwin';

// Test-only foreground commands validate the exact arguments and environment,
// then delegate their exit to real tiny POSIX child processes.
const tiny = String.raw`
astro() {
  [ "$#" -eq 1 ] && [ "$1" = build ] && [ "$NODE_OPTIONS" = '--max-old-space-size=16384' ] || exit 91
  printf '%s\n' astro-invoked
  /bin/sh -c 'exit "$1"' stub "$ASTRO_STUB_CODE"
}
pagefind() {
  [ "$1" = --site ] && [ "$2" = dist ] && [ "$NODE_OPTIONS" = '--trace-warnings' ] || exit 92
  shift 2
  if [ "$PAGEFIND_STUB_EXTRA" = yes ]; then
    [ "$#" -eq 3 ] && [ "$1" = --glob ] && [ "$2" = 'directory with spaces/**/*.html' ] && [ "$3" = --verbose ] || exit 93
  else
    [ "$#" -eq 0 ] || exit 94
  fi
  printf '%s\n' pagefind-invoked
  /bin/sh -c 'exit "$1"' stub "$PAGEFIND_STUB_CODE"
}
`;

// Close the pipe reader before starting the shell: the diagnostic writer
// sees an actual disconnected pipe rather than a missing descriptor.
const brokenPipe = String.raw`
import os, subprocess, sys
read_fd, write_fd = os.pipe()
os.close(read_fd)
try:
    child = subprocess.run(["/bin/sh", "-c", sys.argv[1], "stages", *sys.argv[2:]], stderr=write_fd, timeout=2)
finally:
    os.close(write_fd)
raise SystemExit(child.returncode)
`;

it.skipIf(!posix)('reports distinct site build stages while preserving chain and exit status', () => {
  const app = new URL('../../apps/web/', import.meta.url);
  const { scripts } = JSON.parse(readFileSync(new URL('package.json', app), 'utf8')) as { scripts: { build: string } };
  expect(scripts.build).toBe('sh scripts/build-site.sh');
  const script = readFileSync(new URL('scripts/build-site.sh', app), 'utf8');
  expect(Buffer.byteLength(script)).toBeLessThan(4096);
  const run = (astro: number, pagefind: number, sink: 'normal' | 'closed' | 'broken-pipe' = 'normal', extra: string[] = []) => {
    const body = tiny + (sink === 'closed' ? '\nexec 2>&-\n' : '\n') + script;
    const pipe = sink === 'broken-pipe';
    const argv = pipe ? ['-I', '-B', '-c', brokenPipe, body, ...extra] : ['-c', body, 'stages', ...extra];
    const result = spawnSync(pipe ? 'python3' : '/bin/sh', argv, {
      encoding: 'utf8', timeout: 3000, maxBuffer: 4096,
      env: { PATH: process.env.PATH ?? '/usr/bin:/bin', NODE_OPTIONS: '--trace-warnings',
        ASTRO_STUB_CODE: String(astro), PAGEFIND_STUB_CODE: String(pagefind),
        PAGEFIND_STUB_EXTRA: extra.length ? 'yes' : 'no' },
    });
    if (result.error) throw result.error;
    expect(result.signal).toBeNull();
    return { code: result.status, invocations: result.stdout.trim().split('\n'), diagnostics: result.stderr.trim() };
  };
  const success = run(0, 0);
  expect(success.code).toBe(0);
  expect(success.invocations).toEqual(['astro-invoked', 'pagefind-invoked']);
  expect(success.diagnostics.split('\n')).toEqual([
    '[site-build] stage=astro outcome=started reason=command-start status=pending',
    '[site-build] stage=astro outcome=success reason=command-exit status=0',
    '[site-build] stage=pagefind outcome=started reason=command-start status=pending',
    '[site-build] stage=pagefind outcome=success reason=command-exit status=0',
  ]);

  const astroFailed = run(23, 0);
  expect(astroFailed.code).toBe(23);
  expect(astroFailed.invocations).toEqual(['astro-invoked']);
  expect(astroFailed.diagnostics.split('\n')).toEqual([
    '[site-build] stage=astro outcome=started reason=command-start status=pending',
    '[site-build] stage=astro outcome=failure reason=command-exit status=23',
    '[site-build] stage=pagefind outcome=skipped reason=astro-failed status=not-run',
  ]);

  const pagefindFailed = run(0, 37);
  expect(pagefindFailed.code).toBe(37);
  expect(pagefindFailed.invocations).toEqual(['astro-invoked', 'pagefind-invoked']);
  expect(pagefindFailed.diagnostics.split('\n').slice(-2)).toEqual([
    '[site-build] stage=pagefind outcome=started reason=command-start status=pending',
    '[site-build] stage=pagefind outcome=failure reason=command-exit status=37',
  ]);

  const high = run(137, 0);
  expect(high.code).toBe(137);
  expect(high.invocations).toEqual(['astro-invoked']);
  expect(high.diagnostics).toContain('[site-build] stage=astro outcome=failure reason=signal-or-high-exit status=137');
  expect(high.diagnostics).not.toMatch(/oom/i);

  const additional = run(0, 0, 'normal', ['--glob', 'directory with spaces/**/*.html', '--verbose']);
  expect(additional.code).toBe(0);
  expect(additional.invocations).toEqual(['astro-invoked', 'pagefind-invoked']);

  for (const sink of ['closed', 'broken-pipe'] as const) {
    const noDiagnostics = run(0, 37, sink);
    expect(noDiagnostics.code).toBe(37);
    expect(noDiagnostics.invocations).toEqual(['astro-invoked', 'pagefind-invoked']);
    expect(noDiagnostics.diagnostics).toBe('');
  }
}, 12_000);

// Test-compatible GNU CLI with real Linux child wait4 values. This covers the
// wrapper's shell boundary without requiring a GNU time package in local tests.
const timeDouble = String.raw`#!/usr/bin/env python3
import os, sys, time
opts = sys.argv[1:]
if len(opts) < 7 or opts[:3] != ["-q", "-f", "%e %M"] or opts[3] != "-o" or opts[5] != "--":
    raise SystemExit(90)
command = opts[6:]
if command == ["/bin/true"] and os.environ.get("PROBE_FAIL"):
    raise SystemExit(93)
before = time.monotonic()
pid = os.fork()
if pid == 0:
    os.execvp(command[0], command)
_, status, usage = os.wait4(pid, 0)
elapsed = time.monotonic() - before
with open(opts[4], "w", encoding="ascii") as f:
    if command == ["/bin/true"]:
        report = os.environ.get("PROBE_REPORT") or "valid"
    else:
        report = os.environ.get("COMMAND_REPORT") or "valid"
    line = f"{elapsed:.2f} {usage.ru_maxrss}"
    f.write({
        "valid": line + "\n",
        "raw": "/private/path/without/valid/fields\n",
        "unterminated": line,
        "trailing": line + "\n\n",
        "oversized": line + "\n" + ("a" * 120) + "\n",
        "stale": "",
    }[report])
code = os.waitstatus_to_exitcode(status)
raise SystemExit(code if code >= 0 else 128 - code)
`;

type StageReadMode = 'raw' | 'unterminated' | 'trailing' | 'oversized' | 'stale';
type Options = {
  off?: true; skip?: 'absent' | 'invalid-temp' | 'probe'; probeReport?: StageReadMode;
  commandReport?: StageReadMode; pipe?: true; childSignal?: true;
};

function checkLinuxMeasurements(actualTime: boolean) {
  const stage = mkdtempSync(join(tmpdir(), 'civic-site-usage-'));
  try {
    const commandDir = join(stage, 'bin');
    const measurementDir = join(stage, 'metrics');
    mkdirSync(commandDir);
    mkdirSync(measurementDir);
    const timer = join(commandDir, 'time');
    writeFileSync(timer, timeDouble, { mode: 0o700 });
    const targetScript = readFileSync(new URL('../../apps/web/scripts/build-site.sh', import.meta.url), 'utf8');
    const script = actualTime ? targetScript : targetScript.replace('time_binary=/usr/bin/time', 'time_binary="$TEST_TIMER"');
    const entry = tiny.slice(tiny.indexOf('astro()'));
    for (const name of ['astro', 'pagefind'] as const) {
      // Execute a real leaf process via PATH, not an inherited shell function.
      const signalAstro = name === 'astro' ? '[ "${KILL_ASTRO:-}" != 1 ] || kill -KILL $$\n' : '';
      // A bounded real child touches memory; a sub-tick /bin/true can report zero.
      const useMemory = 'python3 -I -B -c "import time; p=bytearray(8*1024*1024); p[::4096]=bytes([1])*len(p[::4096]); time.sleep(.025)" || exit 96\n';
      writeFileSync(join(commandDir, name), '#!/bin/sh\n' + entry
        + '\n[ "$LC_ALL" = C.UTF-8 ] || exit 95\n' + signalAstro + useMemory + name + ' "$@"\n', { mode: 0o700 });
    }
    function run(astro: number, pagefind: number, opts: Options = {}) {
      const extra = ['--glob', 'directory with spaces/**/*.html', '--verbose'];
      const argv = opts.pipe ? ['-I', '-B', '-c', brokenPipe, script, ...extra] : ['-c', script, 'stages', ...extra];
      const result = spawnSync(opts.pipe ? 'python3' : '/bin/sh', argv, {
        encoding: 'utf8', timeout: 4000, maxBuffer: 4096,
        env: { PATH: commandDir + ':' + (process.env.PATH ?? '/usr/bin:/bin'), NODE_OPTIONS: '--trace-warnings',
          ASTRO_STUB_CODE: String(astro), PAGEFIND_STUB_CODE: String(pagefind), PAGEFIND_STUB_EXTRA: 'yes',
          GITHUB_ACTIONS: opts.off ? 'false' : 'true', LC_ALL: 'C.UTF-8', TEST_TIMER: opts.skip === 'absent' ? timer + '-missing' : timer,
          RUNNER_TEMP: opts.skip === 'invalid-temp' ? measurementDir + '/missing' : measurementDir,
          ...(opts.skip === 'probe' ? { PROBE_FAIL: '1' } : {}),
          ...(opts.probeReport ? { PROBE_REPORT: opts.probeReport } : {}),
          ...(opts.commandReport ? { COMMAND_REPORT: opts.commandReport } : {}),
          ...(opts.childSignal ? { KILL_ASTRO: '1' } : {}),
        },
      });
      if (result.error) throw result.error;
      expect(result.signal).toBeNull();
      expect(readdirSync(measurementDir)).toEqual([]);
      return { code: result.status, calls: result.stdout.trim().split('\n'), diagnostics: result.stderr };
    }
    const success = run(0, 0);
    expect(success.code).toBe(0);
    expect(success.calls).toEqual(['astro-invoked', 'pagefind-invoked']);
    for (const name of ['astro', 'pagefind']) {
      const usage = new RegExp('^\\[site-build\\] stage=' + name + ' elapsed_seconds=(\\d+\\.\\d{2}) wait4_maxrss_kib=([0-9]+)$', 'm').exec(success.diagnostics);
      expect(Number(usage?.[1])).toBeGreaterThan(0);
      expect(Number(usage?.[2])).toBeGreaterThan(0);
    }

    const astroFailure = run(137, 0);
    expect(astroFailure.code).toBe(137);
    expect(astroFailure.calls).toEqual(['astro-invoked']);
    expect(astroFailure.diagnostics).toContain('stage=astro outcome=failure reason=signal-or-high-exit status=137');
    expect(astroFailure.diagnostics).toContain('stage=pagefind outcome=skipped');
    expect(astroFailure.diagnostics).not.toMatch(/oom|cancel/i);
    const signaled = run(0, 0, { childSignal: true });
    expect(signaled.code).toBe(137);
    expect(signaled.calls).toEqual(['']);
    expect(signaled.diagnostics).toContain('stage=astro outcome=failure reason=signal-or-high-exit status=137');
    expect(signaled.diagnostics).not.toMatch(/oom|cancel/i);
    expect(run(0, 37).code).toBe(37);

    const modes = ['raw', 'unterminated', 'trailing', 'oversized', 'stale'] as const;
    const unavailable: Options[] = actualTime ? [{ off: true }, { skip: 'invalid-temp' }] :
      [{ off: true }, { skip: 'absent' }, { skip: 'invalid-temp' }, { skip: 'probe' },
        ...modes.flatMap(report => [{ probeReport: report }, { commandReport: report }])];
    for (const opts of unavailable) {
      const absent = run(0, 37, opts);
      expect(absent.code).toBe(37);
      expect(absent.calls).toEqual(['astro-invoked', 'pagefind-invoked']);
      expect(absent.diagnostics).not.toMatch(/wait4_maxrss_kib|private\/path/);
    }

    const disconnected = run(0, 37, { pipe: true });
    expect(disconnected.code).toBe(37);
    expect(disconnected.calls).toEqual(['astro-invoked', 'pagefind-invoked']);
    expect(disconnected.diagnostics).toBe('');
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}
it.skipIf(process.platform !== 'linux')('validates optional Linux measurements with a deterministic wait4 timer double',
  () => checkLinuxMeasurements(false), 16_000);

// Ubuntu GitHub-hosted images include GNU time. On lean local Linux images
// only this real-binary check is skipped; the deterministic check remains.
it.skipIf(process.platform !== 'linux' || !existsSync('/usr/bin/time'))(
  'validates the installed GNU time format, real child status, and closed diagnostics',
  () => checkLinuxMeasurements(true), 16_000);
