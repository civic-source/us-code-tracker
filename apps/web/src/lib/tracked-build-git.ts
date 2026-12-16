import { execFileSync } from 'node:child_process';

/** Read checked-out objects, not an environment-selected repository or replacement tree. */
export function trackedBuildGit(directory: string, args: string[], maxBuffer = 256 * 1024): string {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
  return execFileSync('git', ['--no-replace-objects', '--no-optional-locks', '-C', directory, ...args], {
    encoding: 'utf8', maxBuffer, timeout: 30_000, env, stdio: ['ignore', 'pipe', 'pipe'],
  });
}
