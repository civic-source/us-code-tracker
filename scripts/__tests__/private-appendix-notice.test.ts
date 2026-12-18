import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { projectOwnedAppendixNotice } from '../../packages/transformer/src/owned-appendix.js';
import { pin, source as xml } from '../../packages/transformer/src/__tests__/fixtures/owned-appendix-50a.js';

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
const check = `import json, runpy, sys
from html.parser import HTMLParser
from pathlib import Path
gate = runpy.run_path(str(Path('scripts/verify-appendix-candidate-archive.py')))
p = json.load(sys.stdin)
if p['path'] != gate['NOTICE_PATH']:
    raise ValueError('wrong notice path')
gate['check_page'](p['html'].encode(), p['path'], [], p['expected'])
class Literal(gate['OwnerMarkup']):
    def start(self, tag, attrs, push):
        if tag in {'a','script','link','base','iframe','form'} or any(
            k in {'href','src','data-publisher-id','data-publisher-identifier','data-pagefind-body','data-pagefind-meta','data-reader-body'}
            or k.startswith('on') or k == 'class' and 'operative' in (v or '').split() for k,v in attrs):
            raise ValueError('notice has unauthorized markup')
        super().start(tag, attrs, push)
doc = Literal({})
doc.feed(p['html'])
doc.finish()
s = p['expected']['notice']
if ''.join(doc.notice_h1) != s['displayLabel'] + ' ' + s['heading'] or [''.join(x) for x in doc.notice_paragraphs] != s['paragraphs']:
    raise ValueError('literal decoded notice differs')
`;
const expected = { number: 'Title 50—APPENDIX',
        heading: 'WAR AND NATIONAL DEFENSE [ELIMINATED] Current\u2000through\u2000114–86u1',
        paragraphs: [
          'Current\u2000through\u2000115–442',
          'Title 50, Appendix, War and National Defense, has been eliminated. For disposition of provisions of former Title 50, Appendix, in Title 50, War and National Defense, and other titles, see Table II and editorial notes set out preceding section 1 of Title 50. Provisions that appeared under the heading “Proclamations, Executive Orders, Joint Resolutions and Treaties Respecting War, Neutrality and Peace” in material preceding section 1 of Title 50, Appendix, can be found under the same heading in material preceding section 1 of Title 50.',
        ] };
const path = 'appendix/pl-119-154/title-50a/index.html';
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
