/**
 * Release-tag resolution and output-path addressing for precomputed diffs.
 */

import { execFileSync } from 'node:child_process';

import { isPlTag, sortPlTags } from './pl-tags.js';

export interface ReleaseTag { name: string; commit: string }

/**
 * Environment for Git subprocesses: drops variables that would redirect the
 * repository or inject configuration, so `cwd` alone selects the repo, and
 * ignores `refs/replace/*` so output depends only on the bound commit OIDs.
 * System and global config stay readable (e.g. container `safe.directory`);
 * every option that affects diff bytes is pinned on the command line instead.
 */
export function gitEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_NO_REPLACE_OBJECTS: '1' };
  for (const key of Object.keys(env)) {
    if (/^GIT_(DIR|COMMON_DIR|WORK_TREE|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|NAMESPACE|CONFIG_PARAMETERS|CONFIG_COUNT|CONFIG_KEY_\d+|CONFIG_VALUE_\d+|EXTERNAL_DIFF|DIFF_OPTS)$/.test(key)) {
      delete env[key];
    }
  }
  return env;
}

/** Resolve every well-formed `pl-*` tag to the commit it peels to, in release order. */
export function resolveReleaseTags(repo: string): ReleaseTag[] {
  // execFileSync (no shell) + isPlTag/sortPlTags (anchored validation) keep tag
  // names carrying shell metacharacters out of every later Git argument.
  const out = execFileSync('git', [
    'for-each-ref', '--format=%(refname:lstrip=2)%00%(objecttype)%00%(objectname)%00%(*objecttype)%00%(*objectname)',
    'refs/tags/',
  ], { cwd: repo, encoding: 'utf8', env: gitEnv() });
  const commits = new Map<string, string>();
  for (const line of out.split('\n')) {
    const [name, type, oid, peeledType, peeledOid] = line.split('\0');
    if (!name || !isPlTag(name)) continue;
    const commit = type === 'commit' ? oid : peeledType === 'commit' ? peeledOid : undefined;
    if (!commit) throw new Error(`release tag ${name} does not resolve to a commit`);
    commits.set(name, commit);
  }
  return sortPlTags([...commits.keys()]).map((name) => ({ name, commit: commits.get(name) as string }));
}

/** Map `statutes/title-<n>/<chapter>/section-<id>.md` to its web output path `title-<n>/section-<id>.json`. */
export function outputPathFor(filePath: string): string | null {
  const m = /^statutes\/(title-[^/]+)\/[^/]+\/(section-[^/]+)\.md$/.exec(filePath);
  return m?.[1] && m[2] ? `${m[1]}/${m[2]}.json` : null;
}

/**
 * Finds output paths that more than one statute file maps to across a pair's
 * two trees. The web addresses diffs by title and section only, so a diff at
 * such a path would be shown for another chapter's section: this covers both
 * same-numbered sections in different chapters and a section moved between
 * chapters. Only the two most recent tree listings are kept, since adjacent
 * pairs share one tree and a full history would not fit in memory.
 */
interface TreeIndex {
  /** First statute file seen for each output path. */
  first: Map<string, string>;
  /** Output paths that several files map to within this tree. */
  shared: Set<string>;
}

export class OutputPathAmbiguity {
  private readonly trees = new Map<string, TreeIndex>();

  constructor(private readonly repo: string) {}

  ambiguousPaths(fromCommit: string, toCommit: string): Set<string> {
    const from = this.tree(fromCommit);
    const to = this.tree(toCommit);
    const ambiguous = new Set([...from.shared, ...to.shared]);
    for (const [outputPath, file] of from.first) {
      const other = to.first.get(outputPath);
      if (other !== undefined && other !== file) ambiguous.add(outputPath);
    }
    return ambiguous;
  }

  private tree(commit: string): TreeIndex {
    const cached = this.trees.get(commit);
    if (cached) return cached;
    const out = execFileSync('git', ['ls-tree', '-r', '-z', '--name-only', commit, '--', 'statutes/'], {
      cwd: this.repo, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, env: gitEnv(),
    });
    const index: TreeIndex = { first: new Map(), shared: new Set() };
    for (const filePath of out.split('\0')) {
      const outputPath = outputPathFor(filePath);
      if (!outputPath) continue;
      if (index.first.has(outputPath)) index.shared.add(outputPath);
      else index.first.set(outputPath, filePath);
    }
    this.trees.set(commit, index);
    if (this.trees.size > 2) this.trees.delete(this.trees.keys().next().value as string);
    return index;
  }
}
