import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const web = new URL('../../apps/web/', import.meta.url);
const source = readFileSync(new URL('src/components/candidate/PrivateBrowseLayout.astro', web), 'utf8');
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
const result = await transform(a.source, {filename:'PrivateBrowseLayout.astro', internalURL:from('astro/runtime/server/index.js').href});
if (result.diagnostics?.length) throw Error('Astro compile diagnostics');
const empty = /export const \$\$metadata = \$\$createMetadata\("[^"]+", \{\s*modules: \[\],\s*hydratedComponents: \[\],\s*clientOnlyComponents: \[\],\s*hydrationDirectives: new Set\(\[\]\),\s*hoisted: \[\]\s*\}\);\n/;
if (!empty.test(result.code)) throw Error('Expected assetless component with empty compiler metadata');
const code=result.code.replace(empty,'').replace(/,\s*createMetadata as \$\$createMetadata/,'');
const {default: Layout} = await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const c=await experimental_AstroContainer.create();
const out=[];
for(const props of a.cases) {
 try {out.push({html:await c.renderToString(Layout,{props, request:new Request('https://candidate.invalid'+props.base+props.route)})});}
 catch(e){out.push({error:e.message});}
}
console.log(JSON.stringify(out));
`;

const base = '/us-code-tracker/';
const edition = 'pl-119-154';
const route = 'browse/title-9/';
const chapter = 'browse/title-9/chapter-1/';
const id = (n: number) => 'id00000000-0000-0000-0000-' + String(n).padStart(12, '0');
const text = (text: string) => ({kind: 'text', text});
const ref = (n: number) => ({kind:'ref',text:'Source ' + n,href:'/us/act/1947-07-30/ch392'});
const input = {base, edition, route, approved:{edition,memberSha256:'a'.repeat(64),routes:{
  [route]:{role:'browse-title',label:'Sample title',heading:'Sample title',links:[chapter],notes:'title-crosswalk',notesId:id(1)},
  [chapter]:{role:'browse-chapter',label:'Sample chapter',heading:'Sample chapter',links:[] as string[],notes:'chapter-amendments',notesId:id(10)},
}},content:{id:id(1),notes:['editorialNotes','amendments','miscellaneous','statutoryNotes','codification','repeals'].map((topic, i) => {
  const note = {id:id(2+i), topic, heading:'Source note ' + i};
  if (i === 0 || i === 3) return {...note,role:'crossHeading'};
  if (i === 2) return {...note,role:null,paragraphs:[[text('Source describes this historic mapping.')]],
    table:{id:id(9),headers:['Former','Acts','New'],rows:[[[text('14')],[ref(1),ref(2)],[text('Rep.')]]]}};
  return {...note,role:null,paragraphs:[[text('Example editorial note.')]]};
})}};
describe('detached private ownerless browse', () => {
  it('renders links and scoped table without owner, search or publication and refuses mismatches', () => {
    const bad = [
      {...input, selected:{role:'statute'}},
      {...input, base:base+base},
      {...input, route:base.slice(1)+route},
      {...input, edition:'pl-119-142'},
      {...input, content:{...input.content, owner:id(9)}},
    ];
    const change = (fn: (x:typeof input) => void) => {const x = structuredClone(input); fn(x); bad.push(x);};
    change(x=>{x.approved.routes[route].role='statute';});
    change(x=>{x.approved.routes[route].links.push(chapter);});
    change(x=>{x.approved.routes[route].links=['browse/title-9/chapter-99/'];});
    change(x=>{x.approved.routes[chapter].role='statute';});
    change(x=>{x.content.notes[2]!.table!.headers[1]='Former';});
    change(x=>{x.content.notes[2]!.table!.rows[0]!.pop();});
    change(x=>{Object.assign(x.content.notes[2]!.table!.rows[0]![1]![0]!,{href:'https://example.invalid/'});});
    change(x=>{x.content.notes[4]!.id=x.content.notes[2]!.id;});
    change(x=>{x.content.notes[4]!.topic='operative';});
    change(x=>{Object.assign(x.content.notes[2]!.table!.rows[0]![1]![0]!,{src:'https://example.invalid/'});});
    const zeroStatute = 'statute/title-9/chapter-1/section-1/';
    const zero = {...input,route:chapter,content:null,approved:{...input.approved,routes:{
      ...input.approved.routes,[chapter]:{...input.approved.routes[chapter],notes:'none',notesId:null,links:[zeroStatute]},
      [zeroStatute]:{role:'statute',label:'Source statute'},
    }}};
    bad.push({...zero,content:input.content}, {...zero,content:{hidden:true}}, {...input,content:null});
    const falseZero = structuredClone(zero);
    falseZero.approved.routes[chapter].notesId=id(10);
    bad.push(falseZero);
    const result = spawnSync(process.execPath,['--input-type=module','-e',worker],{encoding:'utf8',
      input:JSON.stringify({web:fileURLToPath(web),source,cases:[input,zero,...bad]})});
    expect(result.status,result.stderr).toBe(0);
    const [good,none,...errors] = JSON.parse(result.stdout);
    expect(good.error).toBeUndefined();
    expect(good.html).toContain('<th scope="col"><p><i>Former</i></p></th>');
    expect(good.html).toContain('href="'+base+chapter+'"');
    expect(good.html).toContain('aria-describedby="'+id(9)+'-description"');
    expect(good.html).not.toMatch(/<article|<script|data-pagefind|data-publisher|accepted-release|rel="canonical"/);
    expect(none.error).toBeUndefined();
    expect(none.html).toContain('href="'+base+zeroStatute+'"');
    expect(none.html).not.toMatch(/<section|data-note|data-pagefind|<article/);
    expect(errors).toHaveLength(19);
    for (const failure of errors) expect(failure.error).toMatch(/^Private browse:/);
  });
});
