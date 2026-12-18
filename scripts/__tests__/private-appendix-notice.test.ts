import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { projectOwnedAppendixNotice } from '../../packages/transformer/src/owned-appendix.js';
import { pin, source as xml } from '../../packages/transformer/src/__tests__/fixtures/owned-appendix-50a.js';
import { check, expected, path } from './private-appendix-notice-witness.js';

const web = new URL('../../apps/web/', import.meta.url);
const source = readFileSync(new URL('src/components/candidate/PrivateAppendixNotice.astro', web), 'utf8');
const worker = String.raw`
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const a = JSON.parse(readFileSync(0, 'utf8'));
const req = createRequire(a.web);
const from = name => pathToFileURL(req.resolve(name));
const astroRequire = createRequire(req.resolve('astro/package.json'));
const { transform } = await import(pathToFileURL(astroRequire.resolve('@astrojs/compiler-rs')));
const { experimental_AstroContainer } = await import(from('astro/container'));
const result = await transform(a.source, {filename:'PrivateAppendixNotice.astro', internalURL:from('astro/runtime/server/index.js').href});
if (result.diagnostics?.length) throw Error('Astro compile diagnostics');
const empty = /export const \$\$metadata = \$\$createMetadata\("[^"]+", \{\s*modules: \[\],\s*hydratedComponents: \[\],\s*clientOnlyComponents: \[\],\s*hydrationDirectives: new Set\(\[\]\),\s*hoisted: \[\]\s*\}\);\n/;
if (!empty.test(result.code)) throw Error('Expected assetless component with empty compiler metadata');
const code=result.code.replace(empty,'').replace(/,\s*createMetadata as \$\$createMetadata/,'');
const {default: Layout} = await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const c=await experimental_AstroContainer.create();
const out=[];
for(const props of a.cases) {
 try {out.push({html:await c.renderToString(Layout,{props, partial:false, request:new Request('https://candidate.invalid'+'/us-code-tracker/'+props.path)})});}
 catch(e){out.push({error:e.message});}
}
console.log(JSON.stringify(out));
`;
const cwd = fileURLToPath(new URL('../../', import.meta.url));
function run(command: string, args: string[], input: unknown) {
  return spawnSync(command, args, { cwd, input: JSON.stringify(input), maxBuffer: 128 * 1024, timeout: 4000, encoding: 'utf8' });
}
it('renders the exact ownerless, non-indexed publisher notice through Astro and the archive checker', () => {
  const candidate = projectOwnedAppendixNotice(xml, pin);
  const cases = [{ path, candidate }, { path: path.replace('50a', '50'), candidate }];
  const rendered = run(process.execPath, ['--input-type=module', '-e', worker], { web: new URL('package.json',web).href, source, cases });
  expect(rendered.error).toBeUndefined();
  expect(rendered.status, rendered.stderr).toBe(0);
  const [actual, wrong] = JSON.parse(rendered.stdout) as [{ html: string }, { error: string }];
  expect(wrong.error).toMatch(/identity or destination/);
  expect(actual.html).toMatch(/^<!doctype html>/i);
  const notice = { memberSha256: pin.memberSha256, notice: { displayLabel: expected.number, heading: expected.heading, paragraphs: expected.paragraphs } };
  const inspect = (html: string, location = path) => run('python3', ['-B', '-c', check], { path: location, html, expected: notice });
  const passed = inspect(actual.html);
  expect(passed.status, passed.stderr).toBe(0);
  const normalized = inspect(actual.html.replaceAll('\u2000', ' '));
  expect(normalized.status).toBe(1);
  expect(normalized.stderr).toContain('literal decoded notice differs');
  expect(inspect(actual.html, path.replace('50a', '50')).stderr).toContain('wrong notice path');
  expect(inspect(actual.html.replace(pin.memberSha256, '0'.repeat(64))).status).toBe(1);
}, 14000);
