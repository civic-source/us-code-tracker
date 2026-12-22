import { execFileSync } from 'node:child_process';

/** Read checked-out objects, not an environment-selected repository or replacement tree. */
export function trackedBuildGit(directory: string, args: string[], maxBuffer = 256 * 1024): string {
  return readBuildGit(directory, args, maxBuffer, false);
}

/** Require already-held Git objects; even configured promisor remotes are out of scope. */
export function trackedLocalBuildGit(directory: string, args: string[], maxBuffer = 256 * 1024): string {
  return readBuildGit(directory, args, maxBuffer, true);
}

function readBuildGit(directory: string, args: string[], maxBuffer: number, localOnly: boolean): string {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
  if (localOnly) {
    env.GIT_NO_LAZY_FETCH = '1';
    env.GIT_ALLOW_PROTOCOL = ''; // Refuse all transports if older Git ignores NO_LAZY_FETCH.
  }
  return execFileSync('git', ['--no-replace-objects', '--no-optional-locks', '-C', directory, ...args], {
    encoding: 'utf8', maxBuffer, timeout: 30_000, env, stdio: ['ignore', 'pipe', 'pipe'],
  });
}
