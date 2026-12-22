import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { expect, test } from 'vitest';
import { withOnePrivateStaticRoute } from './private-static-fixture-host.js';

const layout = readFileSync(new URL('../../apps/web/src/components/candidate/PrivateBrowseLayout.astro', import.meta.url), 'utf8');
const routeSource = readFileSync(new URL('../private-reader-capsule-browse-route.astro', import.meta.url), 'utf8');
const fixture = fileURLToPath(new URL('./title-composition-fixture.py', import.meta.url));
const preparer = fileURLToPath(new URL('../render-private-reader-capsule.py', import.meta.url));
type DirectNote = { id: string; topic: string; sourceSlot: number; paragraph: Array<{kind:string; text:string; href?:string}> };
type Prepared = { input: {content: { id: string }}; directNotes: DirectNote[] };
function prepared() {
  const child = spawnSync('python3', ['-I','-S','-B','-c', `
import contextlib, io, json, runpy, sys
sys.argv = sys.argv[1:]
with contextlib.redirect_stdout(io.StringIO()):
    data = runpy.run_path(sys.argv[0])
print(json.dumps([data["title_route"], data["prepared"]["browseInputs"][data["title_route"]]]))
`, fixture, preparer], { encoding:'utf8', timeout:6500, maxBuffer:32*1024, killSignal:'SIGKILL',
    env: {PATH:process.env.PATH ?? '/usr/bin:/bin', LC_ALL:'C.UTF-8'} });
  if (child.error) throw child.error;
  expect(child.status, child.stderr).toBe(0);
  expect(child.stderr).toBe('');
  return JSON.parse(child.stdout) as [string, Prepared];
}
function render(route: string, props: object) {
  let html = '';
  withOnePrivateStaticRoute(route, (_root, put) => {
    put('src/components/candidate/PrivateBrowseLayout.astro', layout);
    put('src/pages/browse/[...slug].astro', routeSource);
    put('src/inputs/capsule.json', JSON.stringify({browse:props}));
  }, bytes => { html = bytes.toString('utf8'); });
  return html;
}

test('prepared title direct Notes render ordered source atoms, only under the explicit private sidecar', () => {
  const [route,row] = prepared();
  const ordinary = render(route,row.input);
  const props = {...row.input,directNotes:row.directNotes};
  const output = render(route,props);
  // Independently authored expected DOM, not reconstructed from the prepared DTO.
  const expected = '<div id="id00000064-0000-0000-0000-000000000000" data-title-direct-note="enacting" data-source-slot="2"><p>Enacted by <span data-source-locator="/us/act/2025-01-02/ch1/s1">Synthetic Act</span>, <span data-source-locator="/us/stat/139/1">139 Stat. 1</span></p></div>'
    + '<div id="id00000065-0000-0000-0000-000000000000" data-title-direct-note="miscellaneous" data-source-slot="3"><p>Current through\u2000synthetic edition</p></div>';
  const direct = (html: string) => [...html.matchAll(/<div id="[^"]+" data-title-direct-note="[^"]+" data-source-slot="[^"]+">[\s\S]*?<\/div>/gu)].map(m=>m[0]).join('');
  expect(direct(output)).toBe(expected);
  expect(direct(ordinary)).toBe('');
  expect(output.replace(expected,'')).toBe(ordinary);
  expect(output).toContain('<h1>SYNTHETIC TITLE</h1>');
  expect(output).toContain('<meta name="robots" content="noindex,nofollow">');
  expect(output).not.toMatch(/data-pagefind-|href="\/us\/(?:act|stat)\//u);
  const wrong = structuredClone(props);
  wrong.directNotes[0]!.paragraph[1]!.href='/us/act/2025-01-02/ch1/s2';
  const edited = direct(render(route,wrong));
  expect(edited).not.toBe(expected);
  expect(edited.replace('/ch1/s2','/ch1/s1')).toBe(expected);
}, 45_000);

test('title direct Notes refuse ambiguous order, IDs, locators, and attributes', () => {
  const [,row] = prepared();
  const initial = {...row.input,directNotes:row.directNotes};
  const front = layout.split(/^---$/mu)[1]!;
  const {outputText} = ts.transpileModule(front, {compilerOptions:{target:ts.ScriptTarget.ES2022}});
  const run = (props: object) => runInNewContext(outputText,{Astro:{props}},{timeout:1000});
  const order = structuredClone(initial);
  order.directNotes.reverse();
  expect(()=>run(order)).toThrow(/ordered ownerless title direct Notes/u);
  const collision = structuredClone(initial);
  collision.directNotes[0]!.id = initial.content.id;
  expect(()=>run(collision)).toThrow(/distinct publisher note or table id/u);
  const slot = structuredClone(initial);
  slot.directNotes[1]!.sourceSlot = slot.directNotes[0]!.sourceSlot;
  expect(()=>run(slot)).toThrow(/ordered ownerless title direct Notes/u);
  const family = structuredClone(initial);
  family.directNotes[0]!.paragraph[1]!.href='/us/stat/139/1';
  expect(()=>run(family)).toThrow(/ownerless title direct Note atom role/u);
  const extra = structuredClone(initial);
  Object.assign(extra.directNotes[0]!,{extra:true});
  expect(()=>run(extra)).toThrow(/ordered ownerless title direct Notes/u);
});
