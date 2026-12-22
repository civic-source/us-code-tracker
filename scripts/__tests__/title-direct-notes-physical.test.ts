import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

import { withOnePrivateStaticRoute } from './private-static-fixture-host.js';

const web = new URL('../../apps/web/', import.meta.url);
const runner = fileURLToPath(new URL('./title-direct-notes-physical-fixture.py', import.meta.url));
const route = 'browse/title-3/';

function fixture(mode: '--props' | '--readback', raw?: Buffer) {
  const result = spawnSync('python3', ['-I', '-BO', runner, mode], {
    encoding: 'utf8',
    input: raw,
    maxBuffer: 64 * 1024,
    timeout: 5000,
    killSignal: 'SIGKILL',
    env: { PATH: process.env.PATH ?? '/usr/bin:/bin', LC_ALL: 'C.UTF-8' },
  });
  if (result.error) throw result.error;
  expect(result.status, result.stderr.slice(-2000)).toBe(0);
  return result.stdout;
}

it('verifies direct and compound ownerless title Notes from captured static Astro HTML', () => {
  const props = fixture('--props');
  expect(JSON.parse(props).route).toBe(route);
  const layout = readFileSync(new URL('src/components/candidate/PrivateBrowseLayout.astro', web), 'utf8');
  withOnePrivateStaticRoute(route, (_root, put) => {
    put('package.json', '{"private":true,"type":"module"}');
    put('astro.config.mjs', "export default {base:'/us-code-tracker/',output:'static',trailingSlash:'always',compressHTML:true,build:{format:'directory'}};");
    put('src/components/PrivateBrowseLayout.astro', layout);
    put('src/inputs/title-root.json', props);
    put('src/pages/browse/title-3/index.astro', [
      '---',
      "import Layout from '../../../components/PrivateBrowseLayout.astro';",
      "import input from '../../../inputs/title-root.json';",
      '---',
      '<Layout {...input} />',
    ].join('\n'));
  }, (raw) => {
    const readback = fixture('--readback', raw);
    expect(readback).toContain('direct Notes and 22 controls; no full-source or release authority');
    expect(readback).toContain('compound Notes and 20 controls; no full-source or release authority');
  }, [`${route}index.html`]);
}, 25_000);
