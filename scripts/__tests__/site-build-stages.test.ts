import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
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
