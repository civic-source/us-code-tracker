import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

const source = (path: string) => fileURLToPath(new URL(path, import.meta.url));

test('private single-owner prepare binds the full nine-file synthetic stage', () => {
  const replay = spawnSync('python3', ['-I', '-S', '-BO',
    source('./prepare-private-single-owner-fixture.py'),
    source('../prepare-private-single-owner.py'),
    source('../private_single_owner_prepare.py'),
    source('../render-private-reader-capsule.py'),
    source('../private-single-owner-route.astro'),
  ], { encoding: 'utf8', timeout: 15000 });
  expect(replay.error).toBeUndefined();
  expect(replay.status, replay.stderr).toBe(0);
  expect(replay.stderr).toBe('');
  expect(replay.stdout.trim()).toBe(
    'synthetic CLI: python -I -S -BO, 9 actual byte-exact files, five negatives no stdout/allocation\n' +
    'tracked writer: same-UID stage pathname replacement cannot redirect or overwrite leaf',
  );
});

test('independently pinned synthetic mixed Notes roles at the existing pure prepare gate', () => {
  const replay = spawnSync('python3', ['-I', '-S', '-BO',
    source('./prepare-private-mixed-owner-fixture.py'),
    source('../private_single_owner_prepare.py'),
  ], { encoding: 'utf8', timeout: 15000 });
  expect(replay.error).toBeUndefined();
  expect(replay.status, replay.stderr).toBe(0);
  expect(replay.stderr).toBe('');
  expect(replay.stdout.trim()).toBe('synthetic mixed profile: nine in-memory leaves, eight negatives, no stage');
});

async function runFrontmatter(path: string, globals: Record<string, unknown>, returned: string): Promise<unknown> {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(readFileSync(source(path), 'utf8'))?.[1];
  if (frontmatter === undefined) throw new Error('Missing exact Astro frontmatter');
  const script = frontmatter.replace(/^import .*;$/gm, '').replace(/^export /gm, '');
  const compiled = ts.transpileModule('(async()=>{'+script+'\n'+returned+'\n})()', {
    compilerOptions: { target: ts.ScriptTarget.ES2022 }, reportDiagnostics: true,
  });
  expect(compiled.diagnostics).toEqual([]);
  return await runInNewContext(compiled.outputText, {
    ...globals, Symbol, TextEncoder, crypto: webcrypto,
  }, { timeout: 1500 }) as unknown;
}

test('real private route and layout frontmatter reject uninstalled or substituted mixed Notes grants', async () => {
  const replay = spawnSync('python3', ['-I', '-S', '-BO',
    source('./prepare-private-mixed-owner-fixture.py'), source('../private_single_owner_prepare.py'),
    '--frontmatter-fixture',
  ], { encoding: 'utf8', timeout: 15000 });
  expect(replay.error).toBeUndefined();
  expect(replay.status, replay.stderr).toBe(0);
  expect(replay.stderr).toBe('');
  type Fixture = {
    input: { base: string; route: string; content: { children: unknown[] }[] };
    policy: { profile: string; notesPosition: number };
    grant: { profile: string };
  };
  type AppGrant = { token: symbol; position: number; wrapper: unknown };
  const { input, policy, grant } = JSON.parse(replay.stdout) as Fixture;
  const runRoute = (p: Fixture['policy'], g: Fixture['grant'] | null) =>
    runFrontmatter('../private-single-owner-route.astro', {
      input, policy: p, grant: g, Astro: { url: { pathname: input.base+input.route } },
    }, 'return sourceNotesWrapper;');
  const runLayout = (g?: AppGrant, content = input.content) =>
    runFrontmatter('../../apps/web/src/components/candidate/PrivateOwnerLayout.astro', {
      Astro: { props: { ...input, content, readerFrame: 'capsule-single-private-owner-v1',
        ...(g ? { sourceNotesWrapper: g } : {}) } },
    }, 'return true;');
  const installed = await runRoute(policy,grant) as AppGrant;
  await expect(runLayout(installed)).resolves.toBe(true);
  await expect(runRoute(policy,null)).rejects.toThrow('Unbound private single-owner route');
  await expect(runRoute({...policy,profile:'private-single-owner-v1'},grant)).rejects.toThrow('Unbound private single-owner route');
  await expect(runRoute(policy,{...grant,profile:'private-single-owner-v1'})).rejects.toThrow('Unbound private single-owner route');
  await expect(runLayout()).rejects.toThrow('exact installed Notes and owner scope');
  await expect(runLayout({...installed,wrapper:structuredClone(installed.wrapper)})).rejects.toThrow('Unapproved source Notes wrapper placement');
  const moved = [...input.content];
  [moved[0],moved[installed.position]] = [moved[installed.position]!,moved[0]!];
  await expect(runLayout(installed,moved)).rejects.toThrow('Unapproved source Notes wrapper placement');
  await expect(runLayout({...installed,token:Symbol.for('usct.private-reader-app-owned-source-notes/v1')}))
    .rejects.toThrow('Unapproved source Notes wrapper placement');
});
