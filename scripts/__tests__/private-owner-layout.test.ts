import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, opendirSync, readdirSync, readFileSync, readSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { adaptIssuedForests, renderSingleUndatedActCredit } from '../../packages/transformer/src/candidate-private-list-forest.js';
import { projectCourtRuleWithCandidateBookmarks } from '../../packages/transformer/src/candidate-court-rule-bookmarks.js';
import { projectPinnedAppendixInertRefParagraphs } from '../../packages/transformer/src/candidate-appendix-inert-ref-paragraphs.js';
import { projectOwnedAppendixNotice } from '../../packages/transformer/src/owned-appendix.js';
import { pin as noticePin, source as noticeXml } from '../../packages/transformer/src/__tests__/fixtures/owned-appendix-50a.js';
import { check as checkNotice, expected as expectedNotice, path as noticePath } from './private-appendix-notice-witness.js';
import { canRunChapterNative, runChapterNative } from './ch3-50a-native-launch.js';
import { stagedLatestRule2Layout, stagedRule2Layout } from './rule2-staged-layout.js';

const web = new URL('../../apps/web/', import.meta.url);
const source = readFileSync(new URL('src/components/candidate/PrivateOwnerLayout.astro', web), 'utf8');
const frameSource = readFileSync(new URL('src/components/ReaderStatuteBody.astro', web), 'utf8');
const slotSource = readFileSync(new URL('src/components/candidate/ContentNodes.astro', web), 'utf8');
const chapterSearchInstaller = "import { createHash } from 'node:crypto';\n// Inside the existing private-owner-layout.test.ts worker only. Run only after the\n// unchanged genuine public witness prep (not an ordinary-route or caller-data option).\nconst markPreparedChapter = (source, capsule, envelope) => {\n  const canonical = value => JSON.stringify(value, (_, node) =>\n    node && typeof node === 'object' && !Array.isArray(node)\n      ? Object.fromEntries(Object.entries(node).sort(([x],[y]) => x < y ? -1 : x > y ? 1 : 0))\n      : node);\n  const sha = value => createHash('sha256').update(canonical(value)).digest('hex');\n  if (sha(capsule) !== 'eb9df94df7da8e25bc1894b1e204ea5207fb6e915b73c66953f9bdc917560ee8'\n      || sha(envelope) !== '99a358a66c8258d8c090392b8f4ad15580cce1f707678bf0e83b009b506af806'\n      || Object.keys(capsule.bodies).length !== 7) throw Error('Wrong test-only Chapter 3 installation');\n  const boundary = '\\n---\\n{sourceDatedHeading && sourceNotesWrapper';\n  if (source.split(boundary).length !== 2) throw Error('Protected route boundary drift');\n  const arm = `\nif (frame !== 'capsule-chapter-statute-v1' || !paired || !sourceNotesWrapper\n    || !grant || grant.owner !== input.selected.owner || grant.identifier !== input.selected.identifier\n    || grant.edition !== input.edition || grant.memberSha256 !== input.selected.memberSha256\n    || Astro.url.pathname !== input.base + input.route) {\n  throw new Error('Wrong test-only installed statute identity');\n}\nconst sourceChapterSearchProof = Object.freeze({token: Symbol.for('usct.test-only-installed-chapter-search/v1'),\n  selected: input.selected, content: input.content, route: input.route, edition: input.edition});\n`;\n  const scoped = source.replace(boundary, '\\n' + arm + boundary);\n  const props = '<PrivateOwnerLayout {...input} readerFrame={frame}';\n  if (scoped.split(props).length !== 4) throw Error('Protected layout invocation drift');\n  return scoped.split(props).join(props + ' sourceChapterSearchProof={sourceChapterSearchProof}');\n};\n// Worker needs candidate-only builtin import: import { createHash } from 'node:crypto';\n// Transform only this separately returned source for the new positive test, linking\n// exactly the same unchanged capsule/grant pure modules and actual revised owner layout.\n// Preserve the existing getStaticPaths and full-partial:false render; do not index here.\n";
const worker = chapterSearchInstaller + String.raw`
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const a = JSON.parse(readFileSync(0, 'utf8'));
const req = createRequire(a.web);
const from = name => pathToFileURL(req.resolve(name));
const astroRequire = createRequire(req.resolve('astro/package.json'));
const { transform } = await import(pathToFileURL(astroRequire.resolve('@astrojs/compiler-rs')));
const { experimental_AstroContainer } = await import(from('astro/container'));
const internalURL=from('astro/runtime/server/index.js').href;
const asModule=code=>'data:text/javascript;base64,'+Buffer.from(code).toString('base64');
const frame=await transform(a.frameSource,{filename:'ReaderStatuteBody.astro',internalURL});
const slot=await transform(a.slotSource,{filename:'ContentNodes.astro',internalURL});
const result=await transform(a.source,{filename:'PrivateOwnerLayout.astro',internalURL});
if (result.diagnostics?.length || frame.diagnostics?.length || slot.diagnostics?.length) throw Error('Astro compile diagnostics');
const empty = /export const \$\$metadata = \$\$createMetadata\("[^"]+", \{\s*modules: \[\],\s*hydratedComponents: \[\],\s*clientOnlyComponents: \[\],\s*hydrationDirectives: new Set\(\[\]\),\s*hoisted: \[\]\s*\}\);\n/;
const entry = /export const \$\$metadata = \$\$createMetadata\("[^"]+", \{\s*modules: \[\{\s*module: \$\$module1,\s*specifier: "\.\/ContentNodes\.astro",\s*assert: \{\}\s*\}, \{\s*module: \$\$module2,\s*specifier: "\.\.\/ReaderStatuteBody\.astro",\s*assert: \{\}\s*\}\],\s*hydratedComponents: \[\],\s*clientOnlyComponents: \[\],\s*hydrationDirectives: new Set\(\[\]\),\s*hoisted: \[\]\s*\}\);\n/;
const strip=(code,pattern)=> code.replace(pattern,'').replace(/,\s*createMetadata as \$\$createMetadata/,'');
if (!entry.test(result.code) || !empty.test(frame.code) || !empty.test(slot.code)) {
 throw Error('Unexpected Astro component metadata');
}
for (const child of [frame,slot]) {
 if ((child.code.match(/^import [^\n]+/gm) ?? []).length !== 1) throw Error('Child has unexpected imports');
}
const guardedSlot=/\(\) => \$\$render\x60\$\{\$\$renderComponent\(\$\$result, "ContentNodes", ContentNodes, \{ "content": content \}\)\}\x60 \}\)\}/;
if (!guardedSlot.test(result.code)) throw Error('Native content slot gained whitespace or a wrapper');
if ((slot.code.match(/\$\$renderComponent\(\$\$result, "Tag", Tag/g) ?? []).length!==10
    || !/n9\.children\.map\(renderLeaf\)/.test(slot.code)
    || !/function renderLeaf\(node\) \{\s*if \(!\("text" in node\)\) throw new Error\("Candidate renderer exceeded content depth limit"\);\s*return node\.text;\s*\}/.test(slot.code)
    || /set:html|current-statute-body|data-pagefind-body|data-publisher-id/.test(a.slotSource)) {
 throw Error('Native content slot departed from the closed serializer boundary');
}
const frameUrl=asModule(strip(frame.code,empty));
const slotUrl=asModule(strip(slot.code,empty));
const frameImport='from "../ReaderStatuteBody.astro";';
const slotImport='from "./ContentNodes.astro";';
if (result.code.split(frameImport).length!==3 || result.code.split(slotImport).length!==3
    || (result.code.match(/^import [^\n]+/gm) ?? []).length!==5) {
 throw Error('Expected exactly two child Astro modules');
}
const code=strip(result.code,entry).replaceAll(frameImport,'from "'+frameUrl+'";').replaceAll(slotImport,'from "'+slotUrl+'";');
const {default: Layout} = await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const c=await experimental_AstroContainer.create();
const out=[];
for(const props of a.cases) {
 try {out.push({html:await c.renderToString(Layout,{props, request:new Request('https://candidate.invalid'+props.base+props.route)})});}
 catch(e){out.push({error:e.message});}
}
const routeMetadata=/export const \$\$metadata = \$\$createMetadata\("[^"]+", \{\s*modules: \[([\s\S]*?)\],\s*hydratedComponents: \[\],\s*clientOnlyComponents: \[\],\s*hydrationDirectives: new Set\(\[\]\),\s*hoisted: \[\]\s*\}\);\n/;
const modulePattern=/\{\s*module: (\$\$module[1-9][0-9]*),\s*specifier: "([^"]+)",\s*assert: \{\}\s*\}/g;
const brief=e=>String(e?.message ?? e).replace(/data:[^\s)'"]+/g,'<module>').slice(0,240);
function routeLinker(route, inputs, layoutPath, exactAliases=false) {
 const metadata=route.code.match(routeMetadata);
 if (route.diagnostics?.length || !metadata) throw Error('Unexpected staged route compiler metadata');
 const aliases=new Map();
 for(const m of metadata[1].matchAll(modulePattern)) {
   if (!inputs.has(m[2]) || aliases.has(m[1]) || [...aliases.values()].includes(m[2])) {
     throw Error('Unexpected staged route metadata module');
   }
   aliases.set(m[1],m[2]);
 }
 if (metadata[1].replace(modulePattern,'').replace(/[\s,]/g,'') || ![...aliases.values()].includes(layoutPath)
     || (exactAliases && aliases.size!==inputs.size)) {
   throw Error('Unexpected staged route metadata module roster');
 }
 return async modules => {
   const bindingSeen=new Set(),aliasSeen=new Set();
   let runtimeCount=0;
   const linked=strip(route.code,routeMetadata).replace(/^import ([^\n]+) from "(.*?)";$/gm,(whole,binding,specifier)=>{
     if(specifier===internalURL && binding.startsWith('{')) {runtimeCount++;return whole;}
     if(inputs.get(specifier)===binding && !bindingSeen.has(specifier)) bindingSeen.add(specifier);
     else if(binding.startsWith('* as ') && aliases.get(binding.slice(5))===specifier && !aliasSeen.has(binding)) aliasSeen.add(binding);
     else throw Error('Unexpected staged route static import');
     return 'import '+binding+' from "'+modules.get(specifier)+'";';
   });
   if(bindingSeen.size!==inputs.size || aliasSeen.size!==aliases.size || runtimeCount!==1
      || (linked.match(/^import\b/gm) ?? []).length!==runtimeCount+bindingSeen.size+aliasSeen.size) {
     throw Error('Unexpected staged route static import roster');
   }
   let rendered, paths;
   try {rendered=await import(asModule(linked));}
   catch(e) {throw Error('Staged route import: '+brief(e));}
   try {paths=rendered.getStaticPaths();}
   catch(e) {throw Error('Staged route getStaticPaths: '+brief(e));}
   return {rendered,paths};
 };
}
async function privateBrowseModule(source) {
 const layout=await transform(source,{filename:'PrivateBrowseLayout.astro',internalURL});
 if (layout.diagnostics?.length || !empty.test(layout.code)
     || (layout.code.match(/^import [^\n]+/gm) ?? []).length!==1
     || !layout.code.includes('from "'+internalURL+'";')) {
   throw Error('Unexpected private browse component metadata or import');
 }
 return asModule(strip(layout.code,empty));
}
if (a.routeFixture) {
 const { routeSource, capsule, grants, envelope, datedRoute, publicChapterOnly, positiveChapterSearch } = a.routeFixture;
 if (positiveChapterSearch && !publicChapterOnly) throw Error('Search test requires the exact public chapter witness');
 const layoutPath='../../components/candidate/PrivateOwnerLayout.astro';
 const capsulePath='../../inputs/capsule.json';
 const notesPath='../../inputs/source-notes-grant.json';
 const capsuleModule=asModule('export default '+JSON.stringify(capsule)+';');
 const route=await transform(positiveChapterSearch ? markPreparedChapter(routeSource,capsule,envelope) : routeSource,
   {filename:'private-reader-capsule-route.astro',internalURL});
 const statuteLinker=routeLinker(route,new Map([[layoutPath,'PrivateOwnerLayout'],[capsulePath,'capsule'],
   [notesPath,'stagedNotes']]),layoutPath);
 const pairs=Object.entries(grants);
 if (publicChapterOnly && !envelope) throw Error("Missing public Chapter 3 admission envelope");
 const fixtures=publicChapterOnly ? [envelope] : envelope ? [envelope,
   {schema:'usct.private-chapter-paired-notes-grants/v1',grants:envelope.grants},
   {...envelope,datedHeadings:{...envelope.datedHeadings,[datedRoute]:null}}]
   : [grants,Object.fromEntries(pairs.slice(1)),{...grants,[pairs[0][0]]:null}]
       .map(grant=>({schema:'usct.private-chapter-paired-notes-grants/v1',grants:grant}));
 for (const staged of fixtures) {
   const {rendered,paths}=await statuteLinker(new Map([[layoutPath,asModule(code)],
     [capsulePath,capsuleModule],
     [notesPath,asModule('export default '+JSON.stringify(staged)+';')]]));
   for(const {props} of paths) {
     try {out.push({html:await c.renderToString(rendered.default,{props,
                    ...(publicChapterOnly ? {partial:false} : {}),
                    request:new Request('https://candidate.invalid'+props.input.base+props.input.route)})});}
     catch(e){out.push({error:brief(e)});}
   }
 }
 if (publicChapterOnly) {
   const browseLayoutPath='../../components/candidate/PrivateBrowseLayout.astro';
   const browseModule=await privateBrowseModule(a.browseLayoutSource);
   const browseRoute=await transform(a.browseRouteSource,{filename:'private-reader-capsule-browse-route.astro',internalURL});
   const browseLinker=routeLinker(browseRoute,
     new Map([[browseLayoutPath,'PrivateBrowseLayout'],[capsulePath,'capsule']]),browseLayoutPath,true);
   const {rendered,paths}=await browseLinker(new Map([
     [browseLayoutPath,browseModule],[capsulePath,capsuleModule]]));
   if (paths.length!==1 || Object.keys(paths[0].params).join()!=='slug'
       || paths[0].params.slug!=='title-9/chapter-3'
       || Object.keys(paths[0].props).join()!=='browse'
       || JSON.stringify(paths[0].props.browse)!==JSON.stringify(capsule.browse)) {
     throw Error('Unexpected staged public Chapter 3 browse route');
   }
   const {props}=paths[0];
   try {out.push({html:await c.renderToString(rendered.default,{props,partial:false,
                 request:new Request('https://candidate.invalid'+props.browse.base+props.browse.route)})});}
   catch(e){out.push({error:brief(e)});}
 }
}
if (a.browseCases) {
 const {default: Browse}=await import(await privateBrowseModule(a.browseLayoutSource));
 for (const props of a.browseCases) {
   try {out.push({html:await c.renderToString(Browse,{props,partial:false,
                  request:new Request('https://candidate.invalid'+props.base+props.route)})});}
   catch(e){out.push({error:brief(e)});}
 }
}
if (a.editorialFragments) {
 const {default:ContentNodes}=await import(slotUrl);
 for (const content of a.editorialFragments) {
   out.push({html:await c.renderToString(ContentNodes,{props:{content},partial:true})});
 }
}
if (a.ordinaryChapterFixture) {
 const { routeSource, capsule, installation } = a.ordinaryChapterFixture;
 const sha = x => createHash('sha256').update(x,'utf8').digest('hex');
 if (sha(routeSource)!=='2b7a9ff95d202aca2dff847d6b0a15fd3b3cf4ea2dfb396cd5fef00f2eaa04ca'
     || sha(JSON.stringify(capsule))!=='d22a1851a91d21d0f4955c24e6172c2ea8e6120d64b7fd43062f6fcfbe8ec3dd'
     || sha(JSON.stringify(installation))!=='53fbe210428da720f7b8e0527c7398af71de0fc4207c461193be4c86ba3786ab') {
   throw Error('Chapter 4 test-only route, prepared capsule or derived installation differs');
 }
 const dormant='function requiredOrdinaryContext(): string | null { return null; }';
 const selected='function requiredOrdinaryContext(): string | null { return "d7c08d37fe1109855dd312f579506b3ba260e49175e57a19c7ec4e8e091162ff"; }';
 if (routeSource.split(dormant).length!==2) throw Error('Chapter 4 test selector is not unique');
 const selectedSource=routeSource.replace(dormant,selected);
 if (sha(selectedSource)!=='d802ef53dc7cabb20d517b228b8ee2dee7202314c1b8a8df93f4dcbfb50f37db') {
   throw Error('Chapter 4 selected test route differs');
 }
 const routes=['statute/title-9/chapter-4/section-401/','statute/title-9/chapter-4/section-402/'];
 const browsePath='browse/title-9/chapter-4/';
 const layoutPath='../../components/candidate/PrivateOwnerLayout.astro';
 const capsulePath='../../inputs/capsule.json';
 const notesPath='../../inputs/source-notes-grant.json';
 const browseLayoutPath='../../components/candidate/PrivateBrowseLayout.astro';
 const inputs=new Map([[layoutPath,'PrivateOwnerLayout'],[capsulePath,'capsule'],[notesPath,'stagedNotes']]);
 const capsuleModule=asModule('export default '+JSON.stringify(capsule)+';');
 const staged=src=>transform(src,{filename:'private-reader-capsule-route.astro',internalURL});
 const selectedLinker=routeLinker(await staged(selectedSource),inputs,layoutPath,true);
 const dormantLinker=routeLinker(await staged(routeSource),inputs,layoutPath,true);
 const got={}, negatives=[];
 const render=async (linker,map,reason=null)=>{
   const {rendered,paths}=await linker(new Map([[layoutPath,asModule(code)],[capsulePath,capsuleModule],
       [notesPath,asModule('export default '+JSON.stringify(map)+';')]]));
   if (paths.length!==routes.length || paths.some(({props,params},i)=>
       params.slug!==routes[i].slice('statute/'.length,-1)
       || props.input.route!==routes[i] || JSON.stringify(props.input)!==JSON.stringify(capsule.bodies[routes[i]]))) {
     throw Error('Chapter 4 staged statute paths differ');
   }
   for (const {props} of reason ? paths.slice(0,1) : paths) {
     const route=props.input.route;
     let html;
     try {html=await c.renderToString(rendered.default,{props,partial:false,
                 request:new Request('https://candidate.invalid'+props.input.base+route)});}
     catch(e) {
       if (!reason || brief(e)!==reason) throw Error('Chapter 4 staged statute: '+brief(e));
       negatives.push(brief(e)); continue;
     }
     if (reason) throw Error('Chapter 4 wrong staged map unexpectedly rendered');
     got[route]=html;
   }
 };
 await render(selectedLinker,installation);
 const wrongRole=structuredClone(installation);
 wrongRole.grants[routes[0]].profile='chapter-owned-mixed-notes-v1';
 const wrongOwner=structuredClone(installation);
 wrongOwner.grants[routes[0]]=wrongOwner.grants[routes[1]];
 await render(selectedLinker,wrongRole,'Required independent ordinary paired Notes roster differs');
 await render(selectedLinker,wrongOwner,'Required independent ordinary paired Notes roster differs');
 await render(selectedLinker,null,'Required independent ordinary paired Notes proof differs');
 await render(dormantLinker,installation,'Required independent ordinary paired Notes proof differs');
 if (sha(a.browseLayoutSource)!=='2e77eb690cedf65789657889ac9f12737d8235fdfa131f7253fc43be3d8a6cff') throw Error('Chapter 4 checked-in browse layout differs');
 const browseModule=await privateBrowseModule(a.browseLayoutSource);
 const browseRoute=await transform(a.browseRouteSource,{filename:'private-reader-capsule-browse-route.astro',internalURL});
 const browseLinker=routeLinker(browseRoute,new Map([[browseLayoutPath,'PrivateBrowseLayout'],
   [capsulePath,'capsule']]),browseLayoutPath,true);
 const {rendered,paths}=await browseLinker(new Map([[browseLayoutPath,browseModule],[capsulePath,capsuleModule]]));
 if (paths.length!==1 || paths[0].params.slug!=='title-9/chapter-4'
     || paths[0].props.browse.route!==browsePath
     || JSON.stringify(paths[0].props.browse)!==JSON.stringify(capsule.browse)) {
   throw Error('Chapter 4 staged browse path differs');
 }
 const {props}=paths[0];
 got[browsePath]=await c.renderToString(rendered.default,{props,partial:false,
     request:new Request('https://candidate.invalid'+props.browse.base+browsePath)});
 console.log(JSON.stringify({got,negatives}));
} else {
 console.log(JSON.stringify(out));
}
`;

const base = '/us-code-tracker/';
const edition = 'pl-119-154';
const statute = 'statute/title-9/chapter-1/section-1/';
const appendix = 'appendix/pl-119-154/title-28a/civil-rules/rule-22/';
const criminal = 'appendix/pl-119-154/title-18a/criminal-procedure/rule-31/';
const caseRows = {
  [statute]: { role: 'statute', owner: 'id7c9e5681-76cd-11f0-b8ae-e369934592a4',
    identifier: '/us/usc/t9/s1', memberSha256: 'a'.repeat(64), label: 'Regular sample' },
  [appendix]: { role: 'appendix-rule', owner: 'id9f4efa92-f24e-11f1-9014-adf3bfa43731',
    identifier: '/us/usc/t28a/courtRules/Civil/rule22',
    memberSha256: 'b53a496849bb81beb50d02a7052907a2b9858284c2fe26f68547f1424553dd16', label: 'Appendix sample' },
  [criminal]: { role: 'appendix-rule', owner: 'id9a022aea-f24e-11f1-841c-9e54cabf3cf6',
    identifier: '/us/usc/t18a/courtRules/Crim/rule31',
    memberSha256: 'fcc5809f248e3b1cea51546bf65c2d961b2c5bf4ca567a76012f64aa38e6eda1', label: 'Criminal sample' },
};
const heading = { tag: 'h1', attrs: { id: 'heading' }, children: [{ text: 'Typed source content' }] };
const operative = { tag: 'p', attrs: {}, children: [{ text: 'Operative words.' }] };
const content = [heading, operative];
const fixtureHrefs = [
  'https://uscode.house.gov/us/usc/119-154/t5/s580/', 'https://uscode.house.gov/us/usc/119-154/t5/s572/',
  'https://uscode.house.gov/us/usc/119-154/t9/s3/', 'https://uscode.house.gov/us/usc/119-154/t9/s4/',
  'https://uscode.house.gov/us/usc/119-154/t9/s206/', 'https://uscode.house.gov/us/usc/119-154/t9/s3/',
  'https://uscode.house.gov/us/usc/119-154/t9/s4/', 'https://uscode.house.gov/us/usc/119-154/t9/s206/',
  'https://uscode.house.gov/us/usc/119-154/t9/s2/', 'https://uscode.house.gov/us/usc/119-154/t28/s460/',
  'https://uscode.house.gov/us/usc/119-154/t9/s203/', 'https://uscode.house.gov/us/usc/119-154/t5/s553/',
  'https://uscode.house.gov/us/usc/119-154/t18/s2246/',
];
const link = (href: string) => ({ tag: 'a', attrs: { href }, children: [{ text: 'Source reference' }] });
// Small, pinned publisher identity rows; source text stays in the separate readback fixture.
// This layout unit exercises consumption of an already-approved route map. It cannot
// authenticate a different valid UUID supplied by an issuer that controls the map.
const civilContext = {
  kind: 'required', family: 'civil-rules', memberSha256: caseRows[appendix].memberSha256,
  owner: 'id9f4cb041-f24e-11f1-9014-adf3bfa43731', heading: 'FEDERAL RULES OF CIVIL PROCEDURE',
} as const;
const criminalContext = {
  kind: 'none', family: 'criminal-procedure', memberSha256: caseRows[criminal].memberSha256,
} as const;
const approvedRoutes = {
  [statute]: { ...caseRows[statute], externalHrefs: [...new Set(fixtureHrefs)] },
  [appendix]: { ...caseRows[appendix], externalHrefs: [], appendixContext: civilContext },
  [criminal]: { ...caseRows[criminal], externalHrefs: [], appendixContext: criminalContext },
};
const regular = { base, edition, route: statute, peerRoute: appendix, selected: caseRows[statute], approvedRoutes, content };
const rule = { ...regular, route: appendix, peerRoute: statute, selected: caseRows[appendix] };
const quote = { tag: 'span', attrs: { class: 'publisher-editorial-quote', role: 'group',
  'aria-label': 'Publisher editorial quotation', 'data-source-origin': '/us/pl/117/90/s3' },
  children: [{ text: 'Scoped editorial quote.' }] };
const credit = { tag: 'div', attrs: { 'data-editorial-lane': 'credit', 'data-pagefind-ignore': 'all' },
  children: [{ tag: 'section', attrs: { 'aria-label': 'Source Credit' }, children: [operative] }] };
const notes = { tag: 'div', attrs: { 'data-editorial-lane': 'notes', 'data-pagefind-ignore': 'all' },
  children: [{ tag: 'section', attrs: { 'aria-label': 'Editorial Notes' },
    children: [{ tag: 'p', attrs: {}, children: [quote] }] }] };
const caps = { tag: 'span', attrs: { class: 'publisher-inline-heading' }, children: [{ text: 'Defined term' }] };
const definitions = { tag: 'ul', attrs: {}, children: [{ tag: 'li', attrs: {}, children: [caps, { text: ': A definition.' }] }] };
const withCaps = { ...approvedRoutes, [statute]: {
  ...approvedRoutes[statute], presentation: 'publisher-inline-smallcaps',
} };

describe('private owner layout, real Astro compiler and container', () => {
  it('renders two distinct approved roles and rejects all unsafe scope mutations', () => {
    const cases = [
      regular, rule, { ...regular, content: [...content, ...fixtureHrefs.map(link)] },
      { ...regular, content: [...content, link('https://uscode.house.gov/us/usc/119-154/t9/s6/')] },
      { ...rule, content: [...content, link(fixtureHrefs[0]!)] },
      { ...regular, selected: { ...regular.selected, externalHrefs: ['https://uscode.house.gov/us/usc/119-154/t9/s6/'] } },
      ...['https://uscode.house.gov/us//usc/t9/s3/', 'https://uscode.house.gov/us/usc/t9/s3//',
        'https://uscode.house.gov/us/%2f%2fredirect/', 'https://uscode.house.gov.evil.example/us/usc/t9/s3/',
        'https://uscode.house.gov/us/../usc/t9/s3/', 'https://uscode.house.gov/us/%2e%2e/usc/t9/s3/'].map(href => ({
        ...regular, content: [...content, link(href)], approvedRoutes: {
          ...approvedRoutes, [statute]: { ...approvedRoutes[statute], externalHrefs: [href] },
        },
      })),
      { ...regular, base: '/' },
      { ...regular, route: base.slice(1) + statute },
      { ...regular, acceptedRelease: 'pl-119-142' },
      { ...regular, content: [{ tag: 'meta', attrs: { name: 'accepted-release' }, children: [] }] },
      { ...regular, selected: { ...regular.selected, owner: rule.selected.owner } },
      { ...rule, edition: 'pl-119-153' },
      { ...regular, peerRoute: 'statute/title-9/chapter-1/section-10/' },
      { ...regular, content: [{ tag: 'a', attrs: { href: '/us-code-tracker/missing/' }, children: [{ text: 'bad' }] }] },
      { ...regular, content: [{ tag: 'a', attrs: { href: '#missing' }, children: [{ text: 'bad' }] }] },
      { ...regular, content: [] },
      { ...regular, content: [heading] },
      { ...regular, content: [{ ...heading, children: [{ text: ' ' }] }, operative] },
      { ...regular, content: [...content, { ...heading, attrs: { id: 'second' } }] },
      { ...regular, content: [...content, { tag: 'a', attrs: {}, children: [{ text: 'bad' }] }] },
      { ...regular, content: [...content, { tag: 'a', attrs: { href: '#heading' }, children:
        [{ tag: 'a', attrs: { href: '#heading' }, children: [{ text: 'bad' }] }] }] },
      { ...regular, content: [...content, { tag: 'a', attrs: { href: 'https://www.govinfo.gov/link/%2e%2e/private' },
        children: [{ text: 'bad' }] }] },
      { ...regular, content: [heading, { tag: 'div', attrs: { 'data-editorial-lane': 'notes', 'data-pagefind-ignore': 'all' }, children: [operative] }] },
      { ...regular, content: [heading, { tag: 'div', attrs: { class: 'hidden' }, children: [operative] }] },
      { ...regular, approvedRoutes: withCaps, content: [heading, definitions, credit, notes] },
      { ...regular, content: [...content, quote] },
      { ...regular, content: [...content, { ...credit, children: [{ ...credit.children[0]!, attrs: { 'aria-label': 'Editorial Notes' } }] }] },
      { ...regular, content: [...content, { ...notes, attrs: { 'data-editorial-lane': 'notes' } }] },
      { ...regular, content: [...content, { ...notes, children: [{ ...notes.children[0]!, children: [{ tag: 'p', attrs: {},
        children: [{ ...quote, attrs: { ...quote.attrs, 'data-source-origin': 'https://example.com/forged' } }] }] }] }] },
      { ...regular, content: [heading, definitions] },
      { ...rule, approvedRoutes: { ...approvedRoutes, [appendix]: { ...approvedRoutes[appendix], presentation: 'publisher-inline-smallcaps' } },
        content: [heading, definitions] },
      { ...regular, approvedRoutes: withCaps, content: [heading, definitions, { tag: 'style', attrs: {}, children: [{ text: 'body{display:none}' }] }] },
      { ...regular, content: [...content, { tag: 'span', attrs: { role: 'alert' }, children: [{ text: 'forged role' }] }] },
    ];
    const p = spawnSync(process.execPath, ['--input-type=module', '-e', worker], { encoding: 'utf8',
      input: JSON.stringify({ source, frameSource, slotSource, cases, web: fileURLToPath(new URL('package.json', web)) }) });
    expect(p.status, p.stderr).toBe(0);
    const out = JSON.parse(p.stdout) as Array<{html?: string; error?: string}>;
    const positive = out.slice(0, 2);
    for (const [idx, entry] of positive.entries()) {
      expect(entry.html).toContain('name="candidate-edition" content="pl-119-154"');
      expect(entry.html).toContain('name="robots" content="noindex,nofollow"');
      expect(entry.html).toContain(`data-candidate-role="${idx === 0 ? 'statute' : 'appendix-rule'}"`);
      expect(entry.html).toContain(`href="${base}${idx === 0 ? appendix : statute}"`);
      expect(entry.html).toContain('<h1 id="heading">Typed source content</h1>');
      expect(entry.html).not.toMatch(/accepted-release|<link|<script/);
    }
    for (const href of fixtureHrefs) expect(out[2]?.html).toContain(`href="${href}"`);
    expect(out[2]?.html?.match(/>Source reference<\/a>/g)).toHaveLength(13);
    expect(out.slice(3, 12).map(x => x.error)).toEqual([
      'Candidate external href absent from trusted owner registry',
      'Candidate external href absent from trusted owner registry',
      'Invalid typed source owner',
      ...Array(6).fill('Unproved candidate reference destination'),
    ]);
    expect(out.slice(12, -9).map(x => x.error)).toEqual([
      'Unexpected candidate Pages base', 'Candidate route must be relative to the fixed Pages base',
      'Unexpected candidate layout props', 'Unsupported candidate content element',
      'Candidate route and source owner mismatch', 'Invalid candidate appendix route or edition',
      'Missing distinct approved peer routes', 'Unproved candidate reference destination', 'Missing candidate bookmark target',
      'Expected one nonempty root-owned heading', 'Missing visible candidate operative body',
      'Expected one nonempty root-owned heading', 'Expected one nonempty root-owned heading',
      'Candidate anchor requires a target and cannot nest', 'Candidate anchor requires a target and cannot nest',
      'Unproved candidate reference destination', 'Missing visible candidate operative body', 'Unsupported candidate content class',
    ]);
    expect(out.at(-9)?.html).toContain('.publisher-inline-heading{font-variant-caps:small-caps}');
    expect(out.at(-9)?.html).toContain('data-source-origin="/us/pl/117/90/s3"');
    expect(out.slice(-8).map(x => x.error)).toEqual([
      'Unexpected editorial quotation position or metadata', 'Incompatible editorial section role',
      'Editorial lane requires hard search exclusion', 'Unexpected editorial quotation position or metadata',
      'Unproved publisher inline heading', 'Unsupported candidate presentation',
      'Unsupported candidate content element', 'Unproved candidate semantic attribute',
    ]);
  });
});

describe('private candidate official owner with reciprocal ownerless browse', () => {
  it('preserves actual destination roles and rejects invented or unscoped routes', () => {
    const title = 'browse/title-9/';
    const chapter = title+'chapter-1/';
    const selected = Object.fromEntries(Object.entries(caseRows[statute]).filter(([k]) => k !== 'externalHrefs'));
    const navigation = {edition,memberSha256:caseRows[statute].memberSha256,titleLabel:'Title 9',
      chapterLabel:'Chapter 1',routes:{
        [title]:{role:'browse-title',links:[chapter]},
        [chapter]:{role:'browse-chapter',links:[statute]},
      }};
    const good = {base,edition,route:statute,selected,approvedRoutes,navigation,content:[
      {tag:'h1',attrs:{id:'heading'},children:[{text:'Typed source content'}]},
      {tag:'p',attrs:{},children:[{text:'Legal body'}]},
    ]};
    const negatives = [
      {...good,navigation:{...navigation,edition:'pl-119-142'}},
      {...good,navigation:{...navigation,memberSha256:'0'.repeat(64)}},
      {...good,navigation:{...navigation,titleLabel:'Wrong title'}},
      {...good,navigation:{...navigation,routes:{...navigation.routes,[chapter]:{role:'statute',links:[statute]}}}},
      {...good,navigation:{...navigation,routes:{...navigation.routes,[chapter]:{role:'browse-chapter',links:[statute,statute]}}}},
      {...good,navigation:{...navigation,routes:{...navigation.routes,[chapter]:{role:'browse-chapter',links:[statute,'statute/title-9/chapter-1/section-99/']}}}},
      {...good,navigation:{...navigation,routes:{...navigation.routes,[chapter]:{role:'browse-chapter',links:[statute],owner:selected.owner}}}},
      {...good,peerRoute:appendix},
    ];
    const p = spawnSync(process.execPath,['--input-type=module','-e',worker],{encoding:'utf8',
      input:JSON.stringify({source, frameSource, slotSource, cases:[good,...negatives],web:fileURLToPath(new URL('package.json',web))})});
    expect(p.status,p.stderr).toBe(0);
    const [first,...bad] = JSON.parse(p.stdout);
    expect(first.html).toContain('<nav aria-label="Source edition browse"><a href="'+base+title+'">Title 9</a> <a href="'+base+chapter+'">Chapter 1</a></nav>');
    expect(first.html).not.toContain('Other verified sample');
    expect(bad.map(x => x.error)).toEqual([
      'Unproved browse context or role','Unproved browse context or role',
      ...Array(5).fill('Missing authenticated reciprocal browse relation'),'Unexpected candidate layout props',
    ]);
  });
});

describe('publisher rule-set context on an approved route', () => {
  it('admits only the source-bound Civil sibling and explicit Criminal absence', () => {
    const criminalRule = { ...rule, route: criminal, selected: caseRows[criminal] };
    const withCivil = (context?: object) => ({
      ...rule,
      approvedRoutes: {
        ...approvedRoutes,
        [appendix]: context === undefined
          ? { ...caseRows[appendix], externalHrefs: [] }
          : { ...approvedRoutes[appendix], appendixContext: context },
      },
    });
    const forgedCriminal = {
      ...criminalRule, approvedRoutes: {
        ...approvedRoutes,
        [criminal]: { ...approvedRoutes[criminal],
          appendixContext: { ...civilContext, memberSha256: caseRows[criminal].memberSha256 } },
      },
    };
    const negatives = [
      [withCivil(), 'Missing required appendix context disposition'],
      [withCivil({ ...civilContext, kind: 'none' }), 'Invalid appendix context disposition or family'],
      [withCivil({ ...civilContext, family: 'criminal-procedure' }), 'Invalid appendix context disposition or family'],
      [withCivil({ ...civilContext, memberSha256: caseRows[criminal].memberSha256 }), 'Invalid appendix context disposition or family'],
      [withCivil({ ...civilContext, owner: rule.selected.owner }), 'Invalid appendix context disposition or family'],
      [withCivil({ ...civilContext, heading: 'Other publisher heading' }), 'Invalid appendix context disposition or family'],
      [withCivil({ ...civilContext, href: 'https://example.test/' }), 'Invalid appendix context disposition or family'],
      [forgedCriminal, 'Invalid appendix context disposition or family'],
      [{ ...rule, selected: { ...rule.selected, identifier: caseRows[criminal].identifier } }, 'Candidate route and source owner mismatch'],
      [{ ...rule, selected: { ...rule.selected, appendixContext: civilContext } }, 'Invalid typed source owner'],
      [{ ...rule, shellContext: civilContext }, 'Unexpected candidate layout props'],
      [{ ...rule, content: [...content, { tag: 'aside', attrs: { 'data-source-context-owner': civilContext.owner },
        children: [{ text: civilContext.heading }] }] }, 'Unsupported candidate content attribute'],
    ] as const;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', worker], { encoding: 'utf8',
      input: JSON.stringify({ source, frameSource, slotSource, cases: [rule, criminalRule, ...negatives.map(([negative]) => negative)],
        web: fileURLToPath(new URL('package.json', web)) }) });
    expect(result.status, result.stderr).toBe(0);
    const [civil, crim, ...errors] = JSON.parse(result.stdout) as Array<{ html?: string; error?: string }>;
    expect(civil?.html).toMatch(/<\/article>\s*<aside aria-label="Publisher rule-set context" data-pagefind-ignore="all" data-source-context-owner="id9f4cb041-f24e-11f1-9014-adf3bfa43731"><p>FEDERAL RULES OF CIVIL PROCEDURE<\/p><\/aside>\s*<\/main>/);
    expect(civil?.html?.match(/data-source-context-owner=/g)).toHaveLength(1);
    expect(crim?.html).toContain('data-candidate-role="appendix-rule"');
    expect(crim?.html).not.toMatch(/Publisher rule-set context|data-source-context-owner|FEDERAL RULES OF CIVIL PROCEDURE/);
    expect(errors.map(row => row.error)).toEqual(negatives.map(([, error]) => error));
  });
});

describe('literal printed decimal appendix rules', () => {
  it('admits exact Civil and Criminal 4.1 without inventing an alternate URL', () => {
    const criminalPoint = 'appendix/pl-119-154/title-18a/criminal-procedure/rule-4.1/';
    const civilPoint = 'appendix/pl-119-154/title-28a/civil-rules/rule-4.1/';
    // Identity-only publisher facts from pinned PL119-154; law text stays in the detached readback.
    const civil = { ...caseRows[appendix], owner: 'id9f399d6c-f24e-11f1-9014-adf3bfa43731',
      identifier: '/us/usc/t28a/courtRules/Civil/rule4.1', label: 'Civil Rule 4.1' };
    const crim = { ...caseRows[criminal], owner: 'id99d749e3-f24e-11f1-841c-9e54cabf3cf6',
      identifier: '/us/usc/t18a/courtRules/Crim/rule4.1', label: 'Criminal Rule 4.1' };
    const routes = {
      [civilPoint]: { ...civil, externalHrefs: [],
        appendixContext: { ...civilContext, owner: 'id9f3271f8-f24e-11f1-9014-adf3bfa43731' } },
      [criminalPoint]: { ...crim, externalHrefs: [], appendixContext: criminalContext },
    };
    const good = { base, edition, route: civilPoint, peerRoute: criminalPoint, selected: civil, approvedRoutes: routes, content };
    const other = { ...good, route: criminalPoint, peerRoute: civilPoint, selected: crim };
    const alias = (spelling: string) => {
      const route = civilPoint.replace('rule-4.1/', 'rule-' + spelling + '/');
      const row = { ...civil, identifier: '/us/usc/t28a/courtRules/Civil/rule' + spelling };
      return { ...good, route, selected: row, approvedRoutes: { ...routes, [route]: { ...routes[civilPoint], ...row } } };
    };
    const negatives = [
      ...['0.1', '4.0', '04.1', '4.01', '4..1', '4%2e1'].map(spelling =>
        [alias(spelling), 'Candidate route must be relative to the fixed Pages base'] as const),
      [{ ...good, route: base.slice(1) + civilPoint }, 'Candidate route must be relative to the fixed Pages base'],
      [{ ...good, route: civilPoint.replace('4.1', '4.2') }, 'Missing independently approved route'],
      [{ ...good, selected: { ...civil, identifier: civil.identifier.replace('4.1', '4.2') } }, 'Invalid typed source owner'],
      [{ ...good, selected: { ...civil, identifier: crim.identifier } }, 'Invalid typed source owner'],
      [{ ...good, selected: { ...civil, memberSha256: crim.memberSha256 } }, 'Candidate route and source owner mismatch'],
      [{ ...good, edition: 'pl-119-142' }, 'Invalid candidate appendix route or edition'],
    ] as const;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', worker], { encoding: 'utf8',
      input: JSON.stringify({ source, frameSource, slotSource, cases: [good, other, ...negatives.map(([test]) => test)],
        web: fileURLToPath(new URL('package.json', web)) }) });
    expect(result.status, result.stderr).toBe(0);
    const [renderCivil, renderCrim, ...bad] = JSON.parse(result.stdout) as Array<{ html?: string; error?: string }>;
    expect(renderCivil?.html).toContain(`data-served-path="${base}${civilPoint}"`);
    expect(renderCivil?.html).toContain(`href="${base}${criminalPoint}"`);
    expect(renderCivil?.html).toContain(`data-publisher-identifier="${civil.identifier}"`);
    expect(renderCivil?.html).toContain(`data-source-sha256="${civil.memberSha256}"`);
    expect(renderCivil?.html).toContain('data-source-context-owner="id9f3271f8-f24e-11f1-9014-adf3bfa43731"');
    expect(renderCrim?.html).toContain(`data-served-path="${base}${criminalPoint}"`);
    expect(renderCrim?.html).toContain(`href="${base}${civilPoint}"`);
    expect(renderCrim?.html).not.toContain('data-source-context-owner');
    expect(bad.map(row => row.error)).toEqual(negatives.map(([, error]) => error));
  });
});

it('only the admitted numeric capsule profile may select the shared reader frame', () => {
  const title = 'browse/title-9/';
  const chapter = title + 'chapter-1/';
  const selected = caseRows[statute];
  const navigation = {
    edition, memberSha256: selected.memberSha256, titleLabel: 'Title 9', chapterLabel: 'Chapter 1',
    routes: {
      [title]: { role: 'browse-title', links: [chapter] },
      [chapter]: { role: 'browse-chapter', links: [statute] },
    },
  };
  const good = { base, edition, route: statute, selected, approvedRoutes, navigation, content };
  const readerFrame = 'capsule-statute-v1';
  const mismatched = { ...good, route: 'statute/title-9/chapter-1/section-2/', readerFrame };
  const nonNumeric = { ...good, route: 'statute/title-9/chapter-1/section-1a/', readerFrame };
  const colliding = { ...good, readerFrame, content: [
    { ...heading, attrs: { id: 'current-statute-body' } }, operative,
  ] };
  const appendixOnly = { base, edition, route: appendix, peerRoute: statute, selected: caseRows[appendix],
    approvedRoutes, content, readerFrame };
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', worker], {
    encoding: 'utf8',
    input: JSON.stringify({ source, frameSource, slotSource, cases: [
      good, { ...good, readerFrame }, mismatched, nonNumeric, appendixOnly, { ...good, readerFrame: true }, colliding,
    ], web: fileURLToPath(new URL('package.json', web)) }),
  });
  expect(result.status, result.stderr).toBe(0);
  const [plain, framed, ...red] = JSON.parse(result.stdout) as Array<{ html?: string; error?: string }>;
  expect(plain?.html).not.toContain('id="current-statute-body"');
  expect(framed?.html).toContain('id="current-statute-body" data-base="/us-code-tracker/" data-title="9" data-chapter="1"');
  expect(framed?.html).toContain('Operative words.');
  expect(framed?.html).not.toContain('accepted-release');
  expect(framed?.html).not.toContain('astro-island');
  expect(red.map((item) => item.error)).toEqual([...Array(4).fill('Reader frame requires an admitted numeric capsule statute'), 'Reader frame bookmark is reserved']);
});

it('the physical capsule CLI refuses a re-pinned publication claim before Astro', () => {
  const cli = fileURLToPath(new URL('../render-private-reader-capsule.py', import.meta.url));
  const context = 'a'.repeat(64);
  const bytes = JSON.stringify({
    bodies: {}, contextSha256: context, partition: 'a',
    releaseEligible: true, schema: 'usct.private-reader-shard-capsule/v1',
  });
  const pin = createHash('sha256').update(bytes).digest('hex');
  const result = spawnSync('python3', ['-BO', cli, '--capsule-sha256', pin,
    '--context-sha256', context, '--scratch-dir', '/not-a-scratch-directory'], {
    input: bytes, encoding: 'utf8', timeout: 3000,
  });
  expect(result.status).toBe(1);
  expect(result.stdout).toBe('');
  expect(result.stderr).toMatch(/not an admitted dry capsule/);
});

it('accepts independently scoped §9500 Subtitle I ownership and the retained native Credit projection', () => {
  const title = 'browse/title-26/';
  const route = 'statute/title-26/section-9500/';
  // Partial PL119-154 projection from independently retained usc26.xml owner and Credit evidence.
  // This fixture intentionally omits Notes; it does not establish their absence in publisher source.
  const selected = { ...caseRows[statute], identifier: '/us/usc/t26/s9500',
    owner: 'id024c4a87-df8e-11f1-b1d7-c57e5e20f994',
    memberSha256: '6f352050ca855d7ff28ffafdb5da3a3c5b6242b563946324660c16d06b348acf' };
  const pl = { tag: 'span', attrs: { 'data-source-locator': '/us/pl/97/119/tI/s103/a' },
    children: [{ text: 'Pub. L. 97–119, title I, § 103(a)' }] };
  const locator = { tag: 'span', attrs: { 'data-source-locator': '/us/stat/95/1636' },
    children: [{ text: '95 Stat. 1636' }] };
  const when = { tag: 'time', attrs: { datetime: '1981-12-29' }, children: [{ text: 'Dec. 29, 1981' }] };
  const creditRuns = [{ text: '(Added ' }, pl, { text: ', ' }, when, { text: ', ' }, locator, { text: '.)' }];
  const body = [heading, operative, { ...credit, children: [{ tag: 'p', attrs: {}, children: creditRuns }] }];
  const sha = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const placement = { role: 'chapterless-active-v1', chapter: null, sourceStatus: null,
    expectedRoute: route, subtitle: '/us/usc/t26/stI', contentSha256: sha(body) };
  const trusted = { ...selected, externalHrefs: [], chapterlessPlacement: placement };
  const approve = (value: unknown) => ({ [route]: value });
  const routes = { [title]: { role: 'browse-title', outsideChapterLinks: [route] } };
  const navigation = { edition, memberSha256: selected.memberSha256, titleLabel: 'Title 26', chapterLabel: null, routes };
  const good = { base, edition, route, selected, approvedRoutes: approve(trusted), content: body, navigation };
  const rebind = (v: unknown) => approve({ ...trusted, chapterlessPlacement: { ...placement, ...Object(v) } });
  // Stale-hash control: checks exact content binding, not generic source locator semantics.
  const wrongCredit = [...body.slice(0, -1), { ...credit, children: [{ tag: 'p', attrs: {}, children: [
    ...creditRuns.slice(0, 5), { ...locator, attrs: { 'data-source-locator': '/us/stat/95/1637' } }, creditRuns[6],
  ] }] }];
  // Re-pinned body, same visible citation: the chapterless inert-role guard must refuse a link.
  const activeCredit = [...body.slice(0, -1), { ...credit, children: [{ tag: 'p', attrs: {}, children: [
    ...creditRuns.slice(0, 5),
    { tag: 'a', attrs: { href: 'https://www.govinfo.gov/content/pkg/STATUTE-95/pdf/STATUTE-95-Pg1636.pdf' }, children: locator.children },
    creditRuns[6],
  ] }] }];
  const notesBody = [...body, notes];
  const cases = [
    good,
    { ...good, approvedRoutes: rebind({ chapter: '1' }) },
    { ...good, approvedRoutes: rebind({ subtitle: '/us/usc/t17/stI' }) },
    { ...good, approvedRoutes: rebind({ subtitle: [placement.subtitle] }) },
    { ...good, approvedRoutes: rebind({ contentSha256: [placement.contentSha256] }) },
    { ...good, approvedRoutes: rebind({ sourceStatus: 'repealed' }) },
    { ...good, approvedRoutes: rebind({ expectedRoute: 'statute/title-26/chapter-0/section-9500/' }) },
    { ...good, navigation: { ...navigation, routes: { [title]: { role: 'browse-title', links: [route] } } } },
    { ...good, navigation: { ...navigation, edition: 'pl-119-142' } },
    { ...good, selected: { ...selected, owner: caseRows[appendix].owner } },
    { ...good, content: wrongCredit },
    { ...good, content: activeCredit, approvedRoutes: rebind({ contentSha256: sha(activeCredit) }) },
    { ...good, content: notesBody, approvedRoutes: rebind({ contentSha256: sha(notesBody) }) },
    { ...good, readerFrame: 'capsule-statute-v1' },
  ];
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', worker], { encoding: 'utf8',
    input: JSON.stringify({ source, frameSource, slotSource, cases, web: fileURLToPath(new URL('package.json', web)) }) });
  expect(result.status, result.stderr).toBe(0);
  const [rendered, ...bad] = JSON.parse(result.stdout) as Array<{ html?: string; error?: string }>;
  expect(rendered?.html).toContain(`data-served-path="${base}${route}" data-source-subtitle="/us/usc/t26/stI"`);
  expect(rendered?.html).toContain(`href="${base}${title}"`);
  const renderedCreditMarkers = [...(rendered?.html ?? '').matchAll(/\b(data-source-locator|datetime)="([^"]*)"/g)]
    .map(([, role, value]) => [role, value]);
  expect(renderedCreditMarkers).toEqual([
    ['data-source-locator', '/us/pl/97/119/tI/s103/a'],
    ['datetime', '1981-12-29'],
    ['data-source-locator', '/us/stat/95/1636'],
  ]);
  expect(rendered?.html).not.toMatch(/href="[^"]*(?:97\/119|95\/1636)/);
  expect(rendered?.html).not.toMatch(/chapter-0|data-chapter|data-pagefind-body/);
  expect(bad.map(row => row.error)).toEqual([
    ...Array(8).fill('Unproved title-only owner, source ancestry or reciprocal browse placement'),
    'Candidate route and source owner mismatch',
    'Independent chapterless content digest mismatch',
    'Unsupported chapterless link, Notes or search role',
    'Unsupported chapterless link, Notes or search role',
    'Reader frame requires an admitted numeric capsule statute',
  ]);
});

function title27CapsuleFixture() {
  const dir = 'statute/title-27/chapter-8/';
  const literal = dir + 'section-219a/';
  const numeric = dir + 'section-219/';
  const title = 'browse/title-27/';
  const chapter = title + 'chapter-8/';
  const letteredFrame = 'capsule-lettered-statute-v1';
  const numericFrame = 'capsule-statute-v1';
  const owner = { role: 'statute', owner: 'idf185429c-d790-11f0-bdae-a8987afac842',
    identifier: '/us/usc/t27/s219a', memberSha256: '3fb529fc14e35bc45fe4e80d7e3118434f435bb210acb45bc3ed2a6711b70d6e',
    label: '§ 219a. Severability' };
  const make = (route: string, selected: typeof owner, readerFrame: string) => ({
    base, edition, route, selected, readerFrame, content,
    approvedRoutes: { [route]: { ...selected, externalHrefs: [] } },
    navigation: { edition, memberSha256: selected.memberSha256, titleLabel: 'Title 27', chapterLabel: 'Chapter 8',
      routes: { [title]: { role: 'browse-title', links: [chapter] },
        [chapter]: { role: 'browse-chapter', links: [route] } } },
  });
  const lettered = make(literal, owner, letteredFrame);
  const regular = make(numeric, { ...owner, identifier: '/us/usc/t27/s219' }, numericFrame);
  const footnote = make(literal.replace('chapter-8/section-219a', 'chapter-6/section-122b'), {
    ...owner, owner: 'idf17bccd3-d790-11f0-bdae-a8987afac842', identifier: '/us/usc/t27/s122b',
  }, letteredFrame);
  const malformedRoutes = [
    'chapter-08/section-219a', 'chapter-8/section-0219a', 'chapter-8/section-219A',
    'chapter-8/section-219ab', 'chapter-8/section-219%61',
  ].map(s => make(`statute/title-27/${s}/`, owner, letteredFrame));
  const mutations = [
    { ...lettered, readerFrame: numericFrame },
    { ...regular, readerFrame: letteredFrame },
    ...malformedRoutes,
    { ...lettered, route: [literal] },
    { ...lettered, readerFrame: [letteredFrame] },
    { ...lettered, edition: [edition] },
    { ...lettered, selected: { ...owner, owner: [owner.owner] } },
    { ...lettered, selected: { ...owner, identifier: '/us/usc/t27/s219b' } },
    { ...footnote, footnoteEvidence: { id: 'fn002000', marker: '1',
      locator: '/us/usc/t27/s122b/xml/3/3/1/ref-1',
      proofSha256: '4809f790f059dd50ef1bad9a8f6aaa1756d5619a5333b295388fed21f4e7b2da' } },
  ];
  return { literal, numeric, lettered, regular, malformedRoutes, mutations };
}

it('keeps numeric and opted-in literal Title 27 lettered layout modes disjoint', () => {
  const { literal, numeric, lettered, regular, malformedRoutes, mutations } = title27CapsuleFixture();
  const currentEdition = 'pl-119-162not155';
  const current = { ...regular, edition: currentEdition, navigation: { ...regular.navigation, edition: currentEdition } };
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', worker], {
    encoding: 'utf8', timeout: 4500,
    input: JSON.stringify({ source, frameSource, slotSource, cases: [lettered, regular, current, { ...current, edition: 'pl-119-162not0155' }, ...mutations],
      web: fileURLToPath(new URL('package.json', web)) }),
  });
  if (result.error) throw result.error;
  expect(result.status, result.stderr).toBe(0);
  const [a, b, latest, malformedEdition, ...red] = JSON.parse(result.stdout) as Array<{ html?: string; error?: string }>;
  expect(a?.html).toContain(`data-served-path="${base}${literal}"`);
  expect(b?.html).toContain(`data-served-path="${base}${numeric}"`);
  expect(a?.html).toContain('data-title="27" data-chapter="8"');
  expect(latest?.html).toContain('name="candidate-edition" content="pl-119-162not155"');
  expect(malformedEdition?.error).toBe('Invalid candidate edition');
  const badLetter = 'Reader frame requires an admitted literal lettered statute';
  const badNumeric = 'Reader frame requires an admitted numeric capsule statute';
  expect(red.map(x => x.error)).toEqual([
    badNumeric, badLetter, ...Array(malformedRoutes.length).fill(badLetter),
    badLetter, badNumeric, badLetter, badLetter, badLetter, 'Unexpected candidate layout props',
  ]);
});

const title27CliCases = ((): Array<[string, string, string, unknown, boolean, RegExp]> => {
  const { literal, numeric, lettered, regular, malformedRoutes } = title27CapsuleFixture();
  const schemas = ['usct.private-reader-shard-capsule/v1', 'usct.private-reader-lettered-capsule/v1'] as const;
  return [
    ['numeric schema default', schemas[0], numeric, regular, false, /inaccessible private input/],
    ['numeric scope with exact OLRC exclusion', schemas[0], numeric, { ...regular, edition: 'pl-119-162not155' },
      false, /inaccessible private input/],
    ['numeric scope with malformed OLRC exclusion', schemas[0], numeric, { ...regular, edition: 'pl-119-162not0155' },
      false, /unapproved capsule route or edition/],
    ['literal schema opted in', schemas[1], literal, lettered, true, /inaccessible private input/],
    ['numeric schema with opt-in', schemas[0], numeric, regular, true, /not an admitted dry capsule/],
    ['literal schema without opt-in', schemas[1], literal, lettered, false, /not an admitted dry capsule/],
    ['numeric route in literal schema', schemas[1], numeric, regular, true, /unapproved capsule route or edition/],
    ['array route in literal schema', schemas[1], literal, { ...lettered, route: [literal] }, true, /unapproved capsule route or edition/],
    ...malformedRoutes.map((row): [string, string, string, unknown, boolean, RegExp] =>
      [`malformed literal route ${row.route}`, schemas[1], row.route, row, true, /unapproved capsule route or edition/]),
  ];
})();

it.each(title27CliCases)('keeps Title 27 CLI modes disjoint: %s', (_name, schema, route, row, optedIn, diagnostic) => {
  // Run the actual launcher to its pin/schema/coordinate gate, with no writable build directory.
  const cli = fileURLToPath(new URL('../render-private-reader-capsule.py', import.meta.url));
  const context = 'a'.repeat(64);
  const stable = (value: unknown): unknown => Array.isArray(value) ? value.map(stable)
    : value && typeof value === 'object'
      ? Object.fromEntries(Object.entries(value).sort(([k], [l]) => k < l ? -1 : k > l ? 1 : 0)
        .map(([k, v]) => [k, stable(v)]))
      : value;
  const bytes = JSON.stringify(stable({
    schema, contextSha256: context, partition: 'fixture', releaseEligible: false, bodies: { [route]: row },
  }));
  const pin = createHash('sha256').update(bytes).digest('hex');
  const run = spawnSync('python3', ['-BO', cli, '--capsule-sha256', pin, '--context-sha256', context,
    '--scratch-dir', '/not-a-scratch-directory', ...(optedIn ? ['--lettered-title27'] : [])], {
    input: bytes, encoding: 'utf8', timeout: 3000,
  });
  if (run.error) throw run.error;
  expect(run.status).toBe(1);
  expect(run.stdout).toBe('');
  expect(run.stderr).toMatch(diagnostic);
});

it('renders only the exact independently supplied §305 native dated heading', () => {
  // Only the exact authenticated heading is source data; the body is a layout-test sentinel.
  const dated = {"tag":"h1","attrs":{"id":"-305-relationship-between-the-inter-american-convention-and-the-convention-on-the-recognition-and-enforcement-of-foreign-arbitral-awards-of-june-10-1958"},"children":[{"text":"§ 305. Relationship between the Inter-American Convention and the Convention on the Recognition and Enforcement of Foreign Arbitral Awards of "},{"tag":"time","attrs":{"datetime":"1958-06-10"},"children":[{"text":"June 10, 1958"}]}]};
  const route = 'statute/title-9/chapter-3/section-305/';
  const chapterRoute = 'browse/title-9/chapter-3/';
  const printed = '§ 305. Relationship between the Inter-American Convention and the Convention on the Recognition and Enforcement of Foreign Arbitral Awards of June 10, 1958';
  const selected = { role: 'statute', owner: 'id7ca58228-76cd-11f0-b8ae-e369934592a4',
    identifier: '/us/usc/t9/s305', memberSha256: '817af17f4d426b6fa4a3c561cb4a22591cb6ff53f7c7ca5101ca4a587589ca2e',
    label: printed };
  const layout = { base, edition, route, selected, readerFrame: 'capsule-chapter-statute-v1',
    approvedRoutes: { [route]: { ...selected, externalHrefs: [] } },
    navigation: { edition, memberSha256: selected.memberSha256, titleLabel: 'Title 9', chapterLabel: 'Chapter 3',
      routes: { [chapterRoute]: { role: 'browse-chapter', links: [route] } } } };
  const flat = { ...dated, children: [{ text: selected.label }] };
  const sourceDatedHeading = { edition, route, owner: selected.owner, identifier: selected.identifier,
    memberSha256: selected.memberSha256, bookmark: dated.attrs.id,
    lead: '§ 305. Relationship between the Inter-American Convention and the Convention on the Recognition and Enforcement of Foreign Arbitral Awards of ',
    iso: '1958-06-10', literal: 'June 10, 1958', followingTail: '\n' };
  const accepted = { ...layout, sourceDatedHeading, content: [dated, { text: '\n' }, operative] };
  const wrongDate = JSON.parse(JSON.stringify(accepted)) as typeof accepted;
  const wrongDateNode = wrongDate.content[0] as typeof dated;
  wrongDateNode.children[1] = { tag: 'time', attrs: { datetime: '1958-06-11' }, children: [{ text: 'June 10, 1958' }] };
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', worker], {
    encoding: 'utf8', timeout: 4500,
    input: JSON.stringify({ source, frameSource, slotSource,
      cases: [{ ...layout, content: [flat, operative] }, { ...layout, content: [dated, operative] }, accepted,
        wrongDate, { ...accepted, sourceDatedHeading: { ...sourceDatedHeading, owner: caseRows[statute].owner } },
        { ...accepted, content: [dated, { text: ' ' }, operative] }],
      web: fileURLToPath(new URL('package.json', web)) }),
  });
  if (result.error) throw result.error;
  expect(result.status, result.stderr).toBe(0);
  const [control, held, green, ...reds] = JSON.parse(result.stdout) as Array<{ html?: string; error?: string }>;
  expect(control?.html).toContain(`<h1 id="${dated.attrs.id}">${selected.label}</h1>`);
  expect(held).toEqual({ error: 'Unsupported candidate heading structure' });
  expect(green?.html).toContain(`<h1 id="${dated.attrs.id}">${sourceDatedHeading.lead}<time datetime="1958-06-10">June 10, 1958</time></h1>`);
  expect(reds.map(x => x.error)).toEqual(Array(3).fill('Unproved candidate native dated heading'));
});

it('renders the exact staged paired Notes route through the Astro container', () => {
  const collector = fileURLToPath(new URL('../render-private-reader-capsule.py', import.meta.url));
  const fixture = fileURLToPath(new URL('./chapter-mixed-fixture.py', import.meta.url));
  const prep = spawnSync('python3', ['-I', '-S', '-BO', fixture, collector, '--container-inputs'], {
    encoding: 'utf8', timeout: 4500,
  });
  if (prep.error) throw prep.error;
  expect(prep.status, prep.stderr).toBe(0);
  const routeFixture = JSON.parse(prep.stdout.trimEnd().split('\n').at(-1)!) as {
    capsule: { bodies: Record<string, { selected: { owner: string } }> };
    grants: Record<string, { wrapper: string }>;
  };
  const routeSource = readFileSync(new URL('../private-reader-capsule-route.astro', import.meta.url), 'utf8');
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', worker], {
    encoding: 'utf8', timeout: 4500,
    input: JSON.stringify({ source, frameSource, slotSource, cases: [],
      routeFixture: { ...routeFixture, routeSource }, web: fileURLToPath(new URL('package.json', web)) }),
  });
  if (result.error) throw result.error;
  expect(result.status, result.stderr).toBe(0);
  const [ordinary, mixed, ...red] = JSON.parse(result.stdout) as Array<{ html?: string; error?: string }>;
  for (const [index, rendered] of [ordinary, mixed].entries()) {
    const [route, body] = Object.entries(routeFixture.capsule.bodies)[index]!;
    expect(rendered?.html).toContain(`data-publisher-id="${body.selected.owner}"`);
    expect(rendered?.html).toContain(`data-served-path="${base}${route}"`);
    expect(rendered?.html).toContain(`id="${routeFixture.grants[route]!.wrapper}"`);
    expect(rendered?.html).toContain('data-editorial-lane="notes" data-pagefind-ignore="all"');
  }
  expect(ordinary?.html).toContain('datetime="2026-03-05"');
  expect(ordinary?.html).not.toContain('data-editorial-notes');
  expect(mixed?.html).toContain('data-editorial-notes');
  expect(red.map(x => x.error)).toEqual([
    'Required independent paired Notes roster differs', 'Required independent paired Notes roster differs',
    'Required paired Notes owner grant differs', undefined,
  ]);
}, 12_000);

it('renders the installed v2 dated owner with the exact direct TIME and following LF', () => {
  const collector = fileURLToPath(new URL('../render-private-reader-capsule.py', import.meta.url));
  const fixture = fileURLToPath(new URL('./chapter-mixed-fixture.py', import.meta.url));
  const prep = spawnSync('python3', ['-I', '-S', '-BO', fixture, collector, '--container-dated-inputs'], {
    encoding: 'utf8', timeout: 4500,
  });
  if (prep.error) throw prep.error;
  expect(prep.status, prep.stderr).toBe(0);
  const routeFixture = JSON.parse(prep.stdout.trimEnd().split('\n').at(-1)!) as {
    datedRoute: string; envelope: { grants: Record<string,{position:number;wrapper:string}> };
  };
  expect(routeFixture.envelope.grants[routeFixture.datedRoute]?.position).toBe(3);
  const routeSource = readFileSync(new URL('../private-reader-capsule-route.astro', import.meta.url), 'utf8');
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', worker], {
    encoding: 'utf8', timeout: 4500,
    input: JSON.stringify({ source, frameSource, slotSource, cases: [],
      routeFixture: { ...routeFixture, grants: routeFixture.envelope.grants, routeSource },
      web: fileURLToPath(new URL('package.json', web)) }),
  });
  if (result.error) throw result.error;
  expect(result.status, result.stderr).toBe(0);
  const [ordinary, mixed, missing, mixedV1, refused, mixedV2] = JSON.parse(result.stdout) as
    Array<{ html?: string; error?: string }>;
  expect(ordinary?.html).toContain('<h1 id="fixture-date">Fixture <time datetime="2026-03-05">1</time></h1>\n');
  expect(ordinary?.html).toContain(`id="${routeFixture.envelope.grants[routeFixture.datedRoute]!.wrapper}"`);
  expect(mixed?.html).toBe(mixedV1?.html);
  expect(mixed?.html).toBe(mixedV2?.html);
  expect(mixed?.html).toContain('data-editorial-notes');
  expect(missing?.error).toBe('Unsupported candidate heading structure');
  expect(refused?.error).toBe('Required independent dated heading roster differs');
}, 12_000);

const ch1EditorialOracle = String.raw`
import hashlib,json,runpy,sys
from html.parser import HTMLParser
g=runpy.run_path(sys.argv[1])
raw=sys.stdin.buffer.read(24*1024+1)
need=g["need"]
need(0<len(raw)<=24*1024,"oversize private Editorial fixture")
x=json.loads(raw)
f=x["fixture"].encode()
need(hashlib.sha256(f).hexdigest()=="f23f7dfed4e617c9095b803353cd0094bd24bbf7c11f21fface027c05f9bf9fb","independent Editorial fixture differs")
v=json.loads(f)
need(v["candidateOnly"] is True and v["releaseEligible"] is False and v["stageEligible"] is False
     and v["edition"]=="PL 119-162not155","noncandidate Editorial fixture")
notes=[]; negatives=0
for row in v["rows"]:
    m=row["notes"]
    need(m["owner"]==row["owner"] and m["identifier"]==row["identifier"] and m["edition"]==v["edition"]
         and m["memberSha256"]==v["memberSha256"],"independently pinned Derivation owner differs")
    notes.append(g["source_notes_lane"](m,derivation_sha256=row["notesSha"]))
    for mode in ("default","foreign-owner","extra-wrapper"):
        altered=json.loads(json.dumps(m))
        if mode=="foreign-owner": altered["owner"]=v["rows"][-1 if row!=v["rows"][-1] else 0]["owner"]
        if mode=="extra-wrapper": altered["notes"].append(altered["notes"][0])
        try:
            g["source_notes_lane"](altered,**({} if mode=="default" else {"derivation_sha256":row["notesSha"]}))
        except g["Refused"] as exc:
            expected="unsupported source Notes wrapper" if mode=="default" else "independent Derivation Notes model byte envelope or independent pin mismatch"
            need(str(exc)==expected,"unexpected Derivation negative")
            negatives+=1
        else: raise AssertionError("unexpected Derivation acceptance")
control=g["source_notes_lane"](v["control"]["notes"])
need(g["digest"](g["wire"](control))==v["control"]["expectedLaneSha"],"existing statutory Notes changed")
if "html" not in x:
    print(json.dumps({"notes":notes,"control":control,"negatives":negatives},ensure_ascii=False))
    raise SystemExit(0)

class Fragment(HTMLParser):
    def __init__(self,html):
        super().__init__(convert_charrefs=True);self.events=[];self.stack=[]
        self.feed(html);self.close();need(not self.stack,"unbalanced Editorial fragment")
    def handle_starttag(self,t,a):
        attrs=dict(a)
        need(len(attrs)==len(a) and t in {"div","section","h2","h3","h4","b","p","span","time"}
             and not {"href","data-pagefind-body"} & attrs.keys(),"active or unexpected Editorial fragment element")
        self.stack.append(t);self.events.append(("start",t,attrs))
    def handle_endtag(self,t):
        need(bool(self.stack) and self.stack.pop()==t,"noncanonical Editorial fragment end")
        self.events.append(("end",t))
    def handle_data(self,x):self.events.append(("text",x))
    def reject(self,*_):raise AssertionError("unexpected Editorial fragment token")
    handle_startendtag=handle_comment=handle_decl=handle_pi=unknown_decl=reject

def emit(tag,attrs,children):
    return [("start",tag,attrs),*children,("end",tag)]
def native_atoms(atoms):
    out=[]
    for a in atoms:
        if a["kind"]=="text":out.append(("text",a["text"]))
        elif a["kind"]=="date":out.extend(emit("time",{"datetime":a["date"]},[("text",a["text"])]))
        else:
            need(a["kind"] in ("locator","inert-locator"),"unsupported independently observed source atom")
            out.extend(emit("span",{"data-source-locator":a["locator"]},[("text",a["text"])]))
    return out
def credit_events(credit):
    return emit("div",{"id":credit["id"],"data-editorial-lane":"credit","data-pagefind-ignore":"all"},
                emit("h2",{"id":"source-credit"},[("text","Source Credit")])+emit("p",{},native_atoms(credit["atoms"])))
def derivation_events(m):
    d,=m["notes"]
    return emit("div",{"data-editorial-lane":"notes","data-pagefind-ignore":"all"},
                emit("section",{"aria-label":d["heading"]["text"],"id":m["wrapper"]},
                     emit("div",{"id":d["id"],"data-note-role":d["topic"]},
                          emit("h3",{},[("text",d["heading"]["text"])])+emit("p",{},native_atoms(d["paragraph"])))))
for row,html in zip(v["rows"],x["html"][:-1],strict=True):
    expected=credit_events(row["credit"])+derivation_events(row["notes"])
    need(Fragment(html).events==expected,"exact ACT Credit and Derivation editorial sequence differs")
# Compare the entire unchanged control, not just its dated Credit prefix.
# The statutory AST was independently pin-checked before render.
control_html=Fragment(x["html"][-1]).events
dated=credit_events(v["control"]["credit"])
need(control_html==dated+g["typed_dom_events"](control),"existing dated Credit or statutory Notes physical events changed")
need(len(x["html"])==len(v["rows"])+1,"wrong Editorial fragment count")
print("three exact private ACT/Derivation fragments; one unchanged dated/statutory control; no release")
`;

it('preserves independently pinned undated ACT Credit and single Derivation Notes as inert fragments', () => {
  const fixture = readFileSync(new URL('./fixtures/genuine-olrc/title9-act-derivation-public-test-only.json', import.meta.url), 'utf8');
  expect(createHash('sha256').update(fixture).digest('hex')).toBe('f23f7dfed4e617c9095b803353cd0094bd24bbf7c11f21fface027c05f9bf9fb');
  const v = JSON.parse(fixture) as { memberSha256: string; rows: Array<{
    credit: Parameters<typeof renderSingleUndatedActCredit>[0]; creditSha: string;
  }>; control: { credit: { id: string; atoms: Array<{ kind: string; text: string; date?: string; locator?: string }> };
    notes: { owner: string; identifier: string }; titleId: string; chapterId: string } };
  const verifier = fileURLToPath(new URL('../render-private-reader-capsule.py', import.meta.url));
  const oracle = (message: object) => spawnSync('python3', ['-I', '-S', '-BO', '-c', ch1EditorialOracle, verifier], {
    input: JSON.stringify(message), encoding: 'utf8', timeout: 4000, maxBuffer: 24 * 1024,
  });
  const prepared = oracle({ fixture });
  if (prepared.error) throw prepared.error;
  expect(prepared.status, prepared.stderr.slice(-500)).toBe(0);
  const { notes, control, negatives } = JSON.parse(prepared.stdout) as { notes: unknown[]; control: unknown; negatives: number };
  expect(negatives).toBe(9);
  const editorial = v.rows.map((row, i) => {
    const wrong = structuredClone(row.credit);
    const act = wrong.atoms[1];
    if (act?.kind !== 'inert-locator') throw Error('missing original ACT role');
    act.locator = act.locator.replace('1947-07-30', '1947-07-31');
    expect(() => renderSingleUndatedActCredit(wrong, row.creditSha)).toThrow('Independent undated Act Credit pin');
    return [renderSingleUndatedActCredit(row.credit, row.creditSha), notes[i]];
  });
  const { control: dated } = v;
  const ancestry: [['title', string, string], ['chapter', string, string]] =
    [['title', '/us/usc/t9', dated.titleId], ['chapter', '/us/usc/t9/ch4', dated.chapterId]];
  const controlModel = {
    owner: dated.notes.owner, identifier: dated.notes.identifier, ancestors: ancestry, number: '§ 402.', heading: ' No validity or enforceability',
    creditId: dated.credit.id, credit: dated.credit.atoms.map(a => a.kind === 'date'
      ? { kind: 'date', iso: a.date, text: a.text } : a.kind === 'inert-locator'
      ? { kind: 'locator', locator: a.locator, text: a.text } : a),
    // Structural test stub, not §402 law; only the fixed dated Credit child is rendered here.
    blocks: [{ kind: 'paragraph', runs: [{ kind: 'text', text: 'Dated Credit control only.' }] }],
  };
  const model = Buffer.from(JSON.stringify([controlModel]), 'utf8');
  const [legacy] = adaptIssuedForests(model, { modelSha256: createHash('sha256').update(model).digest('hex'),
    memberSha256: v.memberSha256, positions: [{ owner: dated.notes.owner, identifier: dated.notes.identifier,
      route: 'statute/title-9/chapter-4/section-402/', ancestors: ancestry }] });
  const credit = legacy?.content.at(-1);
  if (!credit) throw Error('missing unchanged dated Credit control');
  editorial.push([credit, control]);
  const rendered = spawnSync(process.execPath, ['--input-type=module', '-e', worker], {
    encoding: 'utf8', timeout: 5000, maxBuffer: 24 * 1024, input: JSON.stringify({
      source, frameSource, slotSource, cases: [], editorialFragments: editorial, web: fileURLToPath(new URL('package.json', web)),
    }),
  });
  if (rendered.error) throw rendered.error;
  expect(rendered.status, rendered.stderr.slice(-500)).toBe(0);
  const html = (JSON.parse(rendered.stdout) as Array<{ html: string }>).map(row => row.html);
  const checked = oracle({ fixture, html });
  if (checked.error) throw checked.error;
  expect(checked.status, checked.stderr.slice(-500)).toBe(0);
  expect(checked.stdout.trim()).toBe('three exact private ACT/Derivation fragments; one unchanged dated/statutory control; no release');
}, 14_000);

it('readbacks the exact three ordinary-only public Chapter 4 fixture routes', () => {
  const collector = fileURLToPath(new URL('../render-private-reader-capsule.py', import.meta.url));
  const bridge = fileURLToPath(new URL('./chapter-mixed-fixture.py', import.meta.url));
  const witness = fileURLToPath(new URL('./fixtures/genuine-olrc/title9-ch4-ordinary-public-test-only.json', import.meta.url));
  const args = ['-I', '-S', '-BO', bridge, collector];
  const prep = spawnSync('python3', [...args, '--public-ch4-container-inputs', witness], {
    encoding: 'utf8', timeout: 4500, maxBuffer: 24 * 1024,
  });
  if (prep.error) throw prep.error;
  expect(prep.status, prep.stderr.slice(-500)).toBe(0);
  const routeSource = readFileSync(new URL('../private-reader-capsule-route.astro', import.meta.url), 'utf8');
  const browseRouteSource = readFileSync(new URL('../private-reader-capsule-browse-route.astro', import.meta.url), 'utf8');
  const browseLayoutSource = readFileSync(new URL('src/components/candidate/PrivateBrowseLayout.astro', web), 'utf8');
  const rendered = spawnSync(process.execPath, ['--input-type=module', '-e', worker], {
    encoding: 'utf8', timeout: 5000, maxBuffer: 24 * 1024,
    input: JSON.stringify({ source, frameSource, slotSource, browseRouteSource, browseLayoutSource, cases: [],
      ordinaryChapterFixture: { ...JSON.parse(prep.stdout), routeSource }, web: fileURLToPath(new URL('package.json', web)) }),
  });
  if (rendered.error) throw rendered.error;
  expect(rendered.status, rendered.stderr.slice(-500)).toBe(0);
  const checked = spawnSync('python3', [...args, '--public-ch4-container-readback', witness], {
    encoding: 'utf8', timeout: 2500, maxBuffer: 24 * 1024, input: rendered.stdout,
  });
  if (checked.error) throw checked.error;
  expect(checked.status, checked.stderr.slice(-500)).toBe(0);
  expect(checked.stdout.trim()).toBe('three private Chapter 4 Container pages; four exact route refusals; no release');
}, 14_000);


it('replays the exact current Chapter 3 public-source parity delta in private Astro', () => {
  const collector = fileURLToPath(new URL('../render-private-reader-capsule.py', import.meta.url));
  const bridge = fileURLToPath(new URL('./chapter-mixed-fixture.py', import.meta.url));
  const witness = fileURLToPath(new URL('./fixtures/genuine-olrc/title9-ch3-current-source-parity-test-only.json', import.meta.url));
  const args = ['-I', '-S', '-BO', bridge, collector];
  const prep = spawnSync('python3', [...args, '--current-ch3-container-inputs', witness], {
    encoding: 'utf8', timeout: 5000, maxBuffer: 96 * 1024,
  });
  if (prep.error) throw prep.error;
  expect(prep.status, prep.stderr.slice(-500)).toBe(0);
  const admitted = JSON.parse(prep.stdout) as { capsule: { bodies: Record<string, unknown> }; envelope: {
    grants: Record<string, unknown>;
  }; datedRoute: string };
  const routeSource = readFileSync(new URL('../private-reader-capsule-route.astro', import.meta.url), 'utf8');
  const browseRouteSource = readFileSync(new URL('../private-reader-capsule-browse-route.astro', import.meta.url), 'utf8');
  const browseLayoutSource = readFileSync(new URL('src/components/candidate/PrivateBrowseLayout.astro', web), 'utf8');
  const rendered = spawnSync(process.execPath, ['--input-type=module', '-e', worker], {
    encoding: 'utf8', timeout: 5000, maxBuffer: 64 * 1024,
    input: JSON.stringify({ source, frameSource, slotSource, browseRouteSource, browseLayoutSource, cases: [],
      routeFixture: { ...admitted, grants: admitted.envelope.grants, routeSource, publicChapterOnly: true },
      web: fileURLToPath(new URL('package.json', web)) }),
  });
  if (rendered.error) throw rendered.error;
  expect(rendered.status, rendered.stderr.slice(-500)).toBe(0);
  const checked = spawnSync('python3', [...args, '--current-ch3-container-readback', witness], {
    encoding: 'utf8', timeout: 5000, maxBuffer: 64 * 1024, input: rendered.stdout,
  });
  if (checked.error) throw checked.error;
  expect(checked.status, checked.stderr.slice(-500)).toBe(0);
  expect(checked.stdout.trim()).toBe('eight current private Chapter 3 pages; fourteen reciprocal links; no unapproved search roots; no release');
}, 16_000);

it('readbacks the exact eight staged public Chapter 3 routes through Astro Container', () => {
  const collector = fileURLToPath(new URL('../render-private-reader-capsule.py', import.meta.url));
  const bridge = fileURLToPath(new URL('./chapter-mixed-fixture.py', import.meta.url));
  const witness = fileURLToPath(new URL('./fixtures/genuine-olrc/title9-ch3-paired-public-test-only.json', import.meta.url));
  const args = ['-I', '-S', '-BO', bridge, collector];
  const prep = spawnSync('python3', [...args, '--public-ch3-container-inputs', witness], {
    encoding: 'utf8', timeout: 4500, maxBuffer: 128 * 1024,
  });
  if (prep.error) throw prep.error;
  expect(prep.status, prep.stderr).toBe(0);
  const admitted = JSON.parse(prep.stdout) as {
    capsule: { bodies: Record<string, unknown> };
    envelope: { grants: Record<string, unknown> }; datedRoute: string;
  };
  const routeSource = readFileSync(new URL('../private-reader-capsule-route.astro', import.meta.url), 'utf8');
  const browseRouteSource = readFileSync(new URL('../private-reader-capsule-browse-route.astro', import.meta.url), 'utf8');
  const browseLayoutSource = readFileSync(new URL('src/components/candidate/PrivateBrowseLayout.astro', web), 'utf8');
  const rendered = spawnSync(process.execPath, ['--input-type=module', '-e', worker], {
    encoding: 'utf8', timeout: 5000, maxBuffer: 128 * 1024,
    input: JSON.stringify({ source, frameSource, slotSource, browseRouteSource, browseLayoutSource, cases: [],
      routeFixture: { ...admitted, grants: admitted.envelope.grants, routeSource, publicChapterOnly: true },
      web: fileURLToPath(new URL('package.json', web)) }),
  });
  if (rendered.error) throw rendered.error;
  expect(rendered.status, rendered.stderr).toBe(0);
  const output = JSON.parse(rendered.stdout) as Array<{ html?: string; error?: string }>;
  const routes = Object.keys(admitted.capsule.bodies);
  expect(routes).toHaveLength(7);
  const allRoutes = [...routes, 'browse/title-9/chapter-3/'];
  expect(output).toHaveLength(8);
  expect(output.map(x => x.error)).toEqual(Array(8).fill(undefined));
  for (const { html } of output) {
    expect(html).toMatch(/^<!doctype html>/i);
    expect(html?.match(/<!doctype html>/gi)).toHaveLength(1);
  }
  const pages = Object.fromEntries(allRoutes.map((r, i) => [r, output[i]!.html]));
  const check = spawnSync('python3', [...args, '--public-ch3-container-readback', witness], {
    encoding: 'utf8', timeout: 2500, maxBuffer: 128 * 1024,
    input: JSON.stringify({ envelope: admitted.envelope, pages }),
  });
  if (check.error) throw check.error;
  expect(check.status, check.stderr).toBe(0);
  expect(check.stdout.trim()).toBe('eight public Chapter 3 Astro Container routes; 7 owner backlinks and 7 ordered browse links; unapproved search marker rejected; no release');
}, 14_000);

it('renders private browse exclusion editions without weakening exact edition authority', () => {
  // Shape-only props for the layout boundary, not a source, stage or release authority.
  const route = 'browse/title-9/chapter-2/';
  const section = 'statute/title-9/chapter-2/section-207/';
  const routes = {
    [route]: { role: 'browse-chapter', label: 'Fixture chapter', heading: 'Fixture chapter',
      links: [section], notesId: null, notes: 'none' },
    [section]: { role: 'statute', label: 'Fixture section' },
  };
  const make = (edition: string, approvedEdition = edition) => ({
    base, edition, route, content: null,
    approved: { edition: approvedEdition, memberSha256: 'a'.repeat(64), routes },
  });
  const current = 'pl-119-162not155';
  const multiple = 'pl-119-162not155and153';
  const valid = [edition, current, multiple];
  const missing = make(current);
  const browseCases = [...valid.map(value => make(value)),
    make('pl-119-162not0155'), make('pl-119-162NOT155'), make('pl-119-162not155and'),
    make(current, 'pl-119-162not154'),
    { ...missing, approved: { ...missing.approved, routes: { [section]: routes[section] } } },
  ];
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', worker], {
    encoding: 'utf8', timeout: 4500, maxBuffer: 64 * 1024,
    input: JSON.stringify({ source, frameSource, slotSource, cases: [], browseCases,
      browseLayoutSource: readFileSync(new URL('src/components/candidate/PrivateBrowseLayout.astro', web), 'utf8'),
      web: fileURLToPath(new URL('package.json', web)) }),
  });
  if (result.error) throw result.error;
  expect(result.status, result.stderr).toBe(0);
  const output = JSON.parse(result.stdout) as Array<{ html?: string; error?: string }>;
  expect(output).toHaveLength(browseCases.length);
  const legacyMarker = 'name="candidate-edition" content="' + edition + '"';
  for (const [index, value] of valid.entries()) {
    const rendered = output[index]!;
    const marker = 'name="candidate-edition" content="' + value + '"';
    expect(rendered.error).toBeUndefined();
    expect(rendered.html).toMatch(/^<!doctype html>/i);
    expect(rendered.html).toContain('<meta name="robots" content="noindex,nofollow"');
    expect(rendered.html).toContain('href="' + base + section + '"');
    expect(rendered.html).toContain(marker);
    expect(rendered.html?.replace(marker, legacyMarker)).toBe(output[0]!.html);
  }
  expect(output.slice(valid.length)).toEqual(Array(5).fill({
    error: 'Private browse: base, edition or route authority',
  }));
});

it('installs search only on seven fresh exact public Chapter 3 owner articles', () => {
  const collector = fileURLToPath(new URL('../render-private-reader-capsule.py', import.meta.url));
  const bridge = fileURLToPath(new URL('./chapter-mixed-fixture.py', import.meta.url));
  const witness = fileURLToPath(new URL('./fixtures/genuine-olrc/title9-ch3-paired-public-test-only.json', import.meta.url));
  const args = ['-I', '-S', '-BO', bridge, collector];
  const prep = spawnSync('python3', [...args, '--public-ch3-container-inputs', witness], {
    encoding: 'utf8', timeout: 4500, maxBuffer: 128 * 1024,
  });
  if (prep.error) throw prep.error;
  expect(prep.status, prep.stderr).toBe(0);
  const admitted = JSON.parse(prep.stdout) as {
    capsule: { bodies: Record<string, unknown> };
    envelope: { grants: Record<string, unknown> }; datedRoute: string;
  };
  const routeSource = readFileSync(new URL('../private-reader-capsule-route.astro', import.meta.url), 'utf8');
  const browseRouteSource = readFileSync(new URL('../private-reader-capsule-browse-route.astro', import.meta.url), 'utf8');
  const browseLayoutSource = readFileSync(new URL('src/components/candidate/PrivateBrowseLayout.astro', web), 'utf8');
  const render = (positiveChapterSearch: boolean) => spawnSync(process.execPath, ['--input-type=module', '-e', worker], {
    encoding: 'utf8', timeout: 5000, maxBuffer: 128 * 1024,
    input: JSON.stringify({ source, frameSource, slotSource, browseRouteSource, browseLayoutSource, cases: [],
      routeFixture: { ...admitted, grants: admitted.envelope.grants, routeSource, publicChapterOnly: true, positiveChapterSearch },
      web: fileURLToPath(new URL('package.json', web)) }),
  });
  const rendered = render(true);
  if (rendered.error) throw rendered.error;
  expect(rendered.status, rendered.stderr).toBe(0);
  const output = JSON.parse(rendered.stdout) as Array<{ html?: string; error?: string }>;
  const routes = Object.keys(admitted.capsule.bodies);
  expect(routes).toHaveLength(7);
  const allRoutes = [...routes, 'browse/title-9/chapter-3/'];
  expect(output).toHaveLength(8);
  expect(output.map(x => x.error)).toEqual(Array(8).fill(undefined));
  for (const { html } of output) {
    expect(html).toMatch(/^<!doctype html>/i);
    expect(html?.match(/<!doctype html>/gi)).toHaveLength(1);
  }
  const pages = Object.fromEntries(allRoutes.map((r, i) => [r, output[i]!.html]));
  const check = spawnSync('python3', [...args, '--public-ch3-container-search-readback', witness], {
    encoding: 'utf8', timeout: 2500, maxBuffer: 128 * 1024,
    input: JSON.stringify({ envelope: admitted.envelope, pages }),
  });
  if (check.error) throw check.error;
  expect(check.status, check.stderr).toBe(0);
  expect(check.stdout.trim()).toBe('eight public Chapter 3 Astro Container routes; 7 owner backlinks and 7 ordered browse links; exact seven owned search roots; no release');
  const ordinary = render(false);
  if (ordinary.error) throw ordinary.error;
  expect(ordinary.status, ordinary.stderr).toBe(0);
  const baseline = JSON.parse(ordinary.stdout) as Array<{ html?: string; error?: string }>;
  expect(baseline).toHaveLength(8);
  expect(baseline.map(v => v.error)).toEqual(Array(8).fill(undefined));
  for (let i = 0; i < routes.length; i++) {
    // This comparison does not change what the protected readback checks.
    expect(output[i]!.html!.replace('<article data-pagefind-body ', '<article ')).toBe(baseline[i]!.html);
  }
  expect(output.at(-1)?.html).toBe(baseline.at(-1)?.html);
  const route = routes[0]!;
  const tampered = { ...pages, [route]: pages[route]!.replace(
    '<article data-pagefind-body ', '<article data-pagefind-body="unexpected" ') };
  const red = spawnSync('python3', [...args, '--public-ch3-container-search-readback', witness], {
    encoding: 'utf8', timeout: 2500, maxBuffer: 128 * 1024,
    input: JSON.stringify({ envelope: admitted.envelope, pages: tampered }),
  });
  if (red.error) throw red.error;
  expect(red.status).toBe(1);
  expect(red.stderr).toContain('search marker outside exact visible owner article');
}, 22_000);

// Shared one-route static host; the independent nine-route archive/native test below is unchanged.
function withOnePrivateStaticRoute(route: string, stage: (root: string, put: (path: string, bytes: string) => void) => void,
  verify: (raw: Buffer, root: string) => void, fixturePaths?: string[]) {
  const astro = realpathSync(new URL('node_modules/astro/', web));
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'astro-one-private-static-'));
  try {
    const put = (path: string, bytes: string) => {
      const dest = join(root, path);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, bytes, { flag: 'wx' });
    };
    if (!fixturePaths) {
      put('package.json', '{"private":true,"type":"module"}');
      put('astro.config.mjs', "export default {base:'/us-code-tracker/',output:'static',trailingSlash:'always',compressHTML:true,build:{format:'directory'}};");
      put('src/components/candidate/PrivateOwnerLayout.astro', source);
      put('src/components/ReaderStatuteBody.astro', frameSource);
      put('src/components/candidate/ContentNodes.astro', slotSource);
    }
    stage(root, put);
    mkdirSync(join(root, 'node_modules'));
    symlinkSync(astro, join(root, 'node_modules/astro'), 'dir');
    const run = spawnSync(process.execPath, [join(astro, 'bin/astro.mjs'), 'build', '--root', root], {
      cwd: root, encoding: 'utf8', timeout: 12_000, killSignal: 'SIGKILL', maxBuffer: 512 * 1024,
      env: { PATH: process.env.PATH, HOME: root, XDG_CACHE_HOME: join(root, '.cache'), TMPDIR: root,
        CI: 'true', ASTRO_TELEMETRY_DISABLED: '1', DO_NOT_TRACK: '1', NPM_CONFIG_OFFLINE: 'true' },
    });
    if (run.error) throw run.error;
    expect(run.status, run.stderr.slice(-1500)).toBe(0);
    const dist = join(root, 'dist');
    const output = readdirSync(dist, { withFileTypes: true, recursive: true });
    expect(output.every(e => e.isDirectory() || e.isFile())).toBe(true);
    expect(output.filter(e => e.isFile()).map(e => relative(dist, join(e.parentPath, e.name))).sort()).toEqual((fixturePaths ?? [`${route}index.html`]).slice().sort());
    const fd = openSync(join(dist, route, 'index.html'), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const before = fstatSync(fd);
      if (!before.isFile() || before.nlink !== 1 || before.size <= 0 || before.size > 16 * 1024) {
        throw new Error('Invalid single private HTML output');
      }
      const data = Buffer.alloc(before.size + 1);
      let total = 0;
      while (total < data.length) {
        const count = readSync(fd, data, total, data.length - total, null);
        if (count === 0) break;
        total += count;
      }
      const after = fstatSync(fd);
      if (total !== before.size || before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size
          || before.ctimeMs !== after.ctimeMs || before.mtimeMs !== after.mtimeMs) {
        throw new Error('Single private HTML output changed during readback');
      }
      verify(data.subarray(0, total), root);
    } finally {
      closeSync(fd);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

it('reads the exact current eight-owner Chapter 2 and its scoped browse through real private Astro output', () => {
  const fixture = fileURLToPath(new URL('./current-title9-chapter2-fixture.py', import.meta.url));
  const run = (...args: string[]) => spawnSync('python3', ['-I', '-S', '-B', fixture, ...args], {
    encoding: 'utf8', timeout: 5000, maxBuffer: 256 * 1024,
  });
  const prepared = run('--inputs');
  if (prepared.error) throw prepared.error;
  expect(prepared.status, prepared.stderr).toBe(0);
  const payloads = JSON.parse(prepared.stdout) as Record<string, string>;
  const browse = 'browse/title-9/chapter-2/';
  const expected = [`${browse}index.html`, ...Array.from({length: 8}, (_, i) =>
    `statute/title-9/chapter-2/section-${201 + i}/index.html`)];
  withOnePrivateStaticRoute(browse, (_root, put) => {
    for (const [path, value] of Object.entries(payloads)) put(path, value);
  }, (_raw, root) => {
    const result = run('--readback', root);
    if (result.error) throw result.error;
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout.trim()).toBe('nine private Astro output pages; exact V1 Notes and Credit; no search or release');
  }, expected);
}, 22000);

it('renders only the three detached inert-ref source paragraphs through ContentNodes', () => {
  const fixtures = new URL('../../packages/transformer/src/__tests__/fixtures/', import.meta.url);
  const native = readFileSync(new URL('crim-rule27-ref-native.json', fixtures));
  const expectedPath = fileURLToPath(new URL('crim-rule27-ref-expected.json', fixtures));
  const expectedRaw = readFileSync(expectedPath);
  const sha = (raw: Uint8Array) => createHash('sha256').update(raw).digest('hex');
  const nativePin = '6b42833f474d40a79b1fecad3a9ae06dc556ad3e432acebe534fa9eff1612943';
  expect(native.length).toBe(3167);
  expect(sha(native)).toBe(nativePin);
  expect(expectedRaw.length).toBe(2333);
  expect(sha(expectedRaw)).toBe('29bbcf5d2fadfc44a790f2bd78d75a59a01215d8dc34da7f9937333b88105403');
  const expected = JSON.parse(expectedRaw.toString('utf8')) as { expected: {
    paragraphSlot: [number, number, number]; atoms: ({kind:'text'}|{kind:'inert-locator';locator:string})[];
  }[] };
  // Verified expectation supplies only exact admitted coordinates here. Its AST
  // is never staged; the actual candidate projector provides all render content.
  const content = projectPinnedAppendixInertRefParagraphs(native, {
    profile: 'detached-indent4-inert-usc-notes-v1', edition: 'Online@119-154', memberName: 'usc18a.xml',
    memberSha256: 'fcc5809f248e3b1cea51546bf65c2d961b2c5bf4ca567a76012f64aa38e6eda1',
    receiptSha256: nativePin, owner: 'id99ffe0bf-f24e-11f1-841c-9e54cabf3cf6', ordinal: [2,8,10,10],
    parentId: 'id99fd6f50-f24e-11f1-841c-9e54cabf3cf6', parentIdentifier: '/us/usc/t18a/courtRules/Crim/tVI',
    wrapperId: 'id99ffe0c1-f24e-11f1-841c-9e54cabf3cf6', wrapperSlot: 5,
    nativeObservationSha256: '6f3350df66785db154dbc9cad279841a45b08101185dbfd454ae653519a5d8dd',
    wholeLaneNativeWireSha256: 'bc223dcad902d5238a9ca6a3abdb36ffe2f296dc98a7f9f375a7b4e949286bde',
    wholeLaneNativeWireBytes: 16503, noteId: 'id99ffe0c2-f24e-11f1-841c-9e54cabf3cf6', noteSlot: 1,
    orderedParagraphs: expected.expected.map(p => ({
      slot: p.paragraphSlot[2], locators: p.atoms.flatMap(a => a.kind === 'inert-locator' ? [a.locator] : []),
    })),
  });
  expect(content).toHaveLength(3);
  const route = 'fixture/appendix-ref-paragraphs/';
  const auditPath = fileURLToPath(new URL('./appendix-ref-fragment-readback.py', import.meta.url));
  withOnePrivateStaticRoute(route, (_root, put) => {
    put('src/inputs/ref-fragment.json', JSON.stringify(content));
    // Private scratch fixture only: no owner route or layout capability.
    put('src/pages/' + route + 'index.astro', [
      '---',
      "import ContentNodes from '../../../components/candidate/ContentNodes.astro';",
      "import content from '../../../inputs/ref-fragment.json';",
      '---',
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"></head>',
      '<body><main id="appendix-ref-fragment"><ContentNodes {content} /></main></body></html>',
    ].join('\n'));
  }, raw => {
    const audit = (bytes: Buffer | string) => spawnSync('python3', ['-I', '-S', '-BO', auditPath, expectedPath], {
      input: bytes, encoding: 'utf8', timeout: 1500, maxBuffer: 4096,
    });
    const checked = audit(raw);
    if (checked.error) throw checked.error;
    expect(checked.status, checked.stderr).toBe(0);
    expect(checked.stderr).toBe('');
    expect(checked.stdout.trim()).toBe('three detached source paragraphs; five exact inert refs; no owner, search or release');
    const html = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw);
    const spans = [...html.matchAll(/<span(?:\s[^<>]*)?>/g)];
    expect(spans).toHaveLength(5);
    const range = spans[1]!;
    const start = range.index!;
    const body = start + range[0].length;
    const end = html.indexOf('</span>', body);
    expect(end).toBeGreaterThan(body);
    expect(html.slice(end, end + '</span>6; '.length)).toBe('</span>6; ');
    const literal = html.slice(body, end);
    const replaceRange = (left: string, inside: string, right: string, tailOffset = 0) =>
      html.slice(0, start) + left + inside + right + html.slice(end + '</span>'.length + tailOffset);
    const denied = [
      [replaceRange('<a href="#candidate">', literal, '</a>'), 'unexpected active fragment surface'],
      [replaceRange('<span data-source-locator="/us/usc/t18/s3491-349">', literal, '</span>'),
        'decoded inert fragment sequence differs'],
      [replaceRange(range[0], literal + '6', '</span>', 1), 'decoded inert fragment sequence differs'],
      [replaceRange(range[0].slice(0,-1) + ' />', '', ''), 'unexpected self-closing fragment element'],
    ] as const;
    for (const [candidate, why] of denied) {
      expect(candidate).not.toBe(html);
      const result = audit(candidate);
      if (result.error) throw result.error;
      expect(result.status).toBe(1);
      expect(result.stderr.trimEnd().split('\n').at(-1)).toBe('ValueError: ' + why);
    }
  });
}, 28_000);

it('preserves the dated owner TIME and literal LF in one final compressed Astro file', () => {
  const collector = fileURLToPath(new URL('../render-private-reader-capsule.py', import.meta.url));
  const fixture = fileURLToPath(new URL('./chapter-mixed-fixture.py', import.meta.url));
  const prep = spawnSync('python3', ['-I', '-S', '-BO', fixture, collector, '--container-dated-inputs'], {
    encoding: 'utf8', timeout: 4500,
  });
  if (prep.error) throw prep.error;
  expect(prep.status, prep.stderr).toBe(0);
  const data = JSON.parse(prep.stdout.trimEnd().split('\n').at(-1)!) as {
    datedRoute: string; capsule: { bodies: Record<string, unknown> };
    envelope: { grants: Record<string, { position: number }>; datedHeadings: Record<string, unknown> };
  };
  const route = data.datedRoute;
  const grant = data.envelope.grants[route]!;
  expect(grant.position).toBe(3);
  withOnePrivateStaticRoute(route, (root, put) => {
    put('src/inputs/fixture.json', JSON.stringify({
      input: data.capsule.bodies[route], heading: data.envelope.datedHeadings[route], position: grant.position,
    }));
    // One-page physical serializer check. The staged dynamic route is covered separately:
    // its complete-roster contract intentionally cannot be trimmed to this one page.
    put(`src/pages/${route}index.astro`, [
      '---',
      "import Layout from " + JSON.stringify(relative(join(root, 'src/pages', route), join(root, 'src/components/candidate/PrivateOwnerLayout.astro'))),
      "import fixture from " + JSON.stringify(relative(join(root, 'src/pages', route), join(root, 'src/inputs/fixture.json'))),
      'const { input, heading, position } = fixture;',
      "const sourceNotesWrapper = Object.freeze({ token: Symbol.for('usct.private-reader-app-owned-source-notes/v1'), position, wrapper: input.content[position].children[0] });",
      '---',
      '<Layout {...input} readerFrame="capsule-chapter-statute-v1" sourceDatedHeading={heading} sourceNotesWrapper={sourceNotesWrapper} />',
    ].join('\n'));
  }, bytes => {
    const raw = bytes.toString('utf8');
    const exact = (html: string) => (html.match(/<h1(?:\s|>)/g) ?? []).length === 1 &&
      html.includes('<h1 id="fixture-date">Fixture <time datetime="2026-03-05">1</time></h1>\n<p>');
    expect(exact(raw)).toBe(true);
    for (const [from, to] of [
      ['<time datetime="2026-03-05">1</time>', '1'], ['datetime="2026-03-05"', 'datetime="2026-03-06"'],
      ['id="fixture-date"', 'id="other"'], ['</h1>\n<p>', '</h1> <p>'],
    ] as const) {
      expect(raw).toContain(from);
      expect(exact(raw.replace(from, to))).toBe(false);
    }
  });
}, 20_000);

it('renders one genuine nonindexed Appendix Rule 2 through the existing shared private owner layout', () => {
  const route = 'appendix/pl-119-154/title-18a/criminal-procedure/rule-2/';
  const dir = new URL('./fixtures/genuine-olrc/', import.meta.url);
  const fixture = fileURLToPath(new URL('rule2-typed-evidence.json', dir));
  const routeSource = readFileSync(new URL('rule2-static-test-route.astro', dir), 'utf8');
  const packet = readFileSync(fixture, 'utf8');
  const readback = fileURLToPath(new URL('./rule2-static-readback.py', import.meta.url));
  withOnePrivateStaticRoute(route, (_root, put) => {
    put('src/components/candidate/PrivateRule2TestOwnerLayout.astro', stagedRule2Layout(source));
    put('src/inputs/rule2-typed-evidence.json', JSON.stringify(packet));
    put('src/pages/' + route + 'index.astro', routeSource);
  }, raw => {
    const audit = (bytes: Buffer | string) => spawnSync('python3', ['-I', '-S', '-BO', readback, fixture], {
      input: bytes, encoding:'utf8', timeout: 2000, maxBuffer: 16 * 1024,
    });
    const passed = audit(raw);
    if (passed.error) throw passed.error;
    expect(passed.status, passed.stderr).toBe(0);
    expect(passed.stdout.trim()).toBe('exact owned Appendix Rule 2 semantic DOM; lexical law/Credit/Notes; no search or release');
    const html = raw.toString('utf8');
    for (const [from, to] of [
      ['2002-04-29', '2002-04-30'],
      ['<article ', '<article data-pagefind-body '],
      ['<main>', '<main inert>'],
      ['noindex,nofollow', 'index,follow'],
      ['Committee Notes on Rules—2002 Amendment', 'Committee Notes on Rules—2003 Amendment'],
    ] as const) {
      expect(html).toContain(from);
      const rejected = audit(html.replace(from, to));
      if (rejected.error) throw rejected.error;
      expect(rejected.status).toBe(1);
    }
  });
}, 28_000);

it('renders authentic candidate Appendix Rule 8 bookmarks through the existing staged owner role', () => {
  const dir = new URL('./fixtures/genuine-olrc/', import.meta.url);
  const witness = fileURLToPath(new URL('rule8-bookmark-candidate-witness.json', dir));
  const expected = readFileSync(witness, 'utf8');
  const expectedPin = 'fb6c7d9eea5a0ca1e6a15b92c092660d9f60e723a69ac6ee31279f13f51337a0';
  const hash = (bytes: string) => createHash('sha256').update(bytes, 'utf8').digest('hex');
  expect(Buffer.byteLength(expected)).toBe(3656);
  expect(hash(expected)).toBe(expectedPin);
  const observed = JSON.parse(readFileSync(new URL(
    '../../packages/transformer/src/__tests__/fixtures/court-rule-ordered-observations.json', import.meta.url,
  ), 'utf8')) as { rule: string; nativeObservation: string }[];
  const selectedNative = observed.filter(x => x.rule === '8');
  expect(selectedNative).toHaveLength(1);
  const route = 'appendix/pl-119-154/title-18a/criminal-procedure/rule-8/';
  const member = 'fcc5809f248e3b1cea51546bf65c2d961b2c5bf4ca567a76012f64aa38e6eda1';
  const fresh = projectCourtRuleWithCandidateBookmarks(selectedNative[0]!.nativeObservation, {
    edition: 'Online@119-154', memberName: 'usc18a.xml', memberSha256: member,
    observationSha256: 'cf960e99879fe11165e9e3a1a7135fa3436bcee7bc9c2c6dbd43266de2f31bd4',
    shape: 'ordered-direct-subsections-and-inline-notes-v1',
  }, route, "{\"schema\":\"usct.appendix-native-candidate-bookmarks/v1\",\"edition\":\"Online@119-154\",\"memberSha256\":\"fcc5809f248e3b1cea51546bf65c2d961b2c5bf4ca567a76012f64aa38e6eda1\",\"observationSha256\":\"cf960e99879fe11165e9e3a1a7135fa3436bcee7bc9c2c6dbd43266de2f31bd4\",\"route\":\"appendix/pl-119-154/title-18a/criminal-procedure/rule-8/\",\"owner\":\"id99e3309a-f24e-11f1-841c-9e54cabf3cf6\",\"identifier\":\"/us/usc/t18a/courtRules/Crim/rule8\",\"contextOwner\":\"id99dc0541-f24e-11f1-841c-9e54cabf3cf6\",\"ordinal\":[2,8,7,5],\"bookmarks\":[{\"slot\":3,\"owner\":\"id99e3309b-f24e-11f1-841c-9e54cabf3cf6\",\"identifier\":\"/us/usc/t18a/courtRules/Crim/rule8/a\",\"label\":\"(a)\",\"id\":\"subsec-a\"},{\"slot\":4,\"owner\":\"id99e3309c-f24e-11f1-841c-9e54cabf3cf6\",\"identifier\":\"/us/usc/t18a/courtRules/Crim/rule8/b\",\"label\":\"(b)\",\"id\":\"subsec-b\"}]}", 'd93c9288eed7a4a851dddfbe2171b02f6d2a7a6553961cb48eb78b74adf7ae89');
  expect(fresh.candidateOnly).toBe(true);
  expect(fresh.releaseEligible).toBe(false);
  const src = fresh.source;
  const packet = JSON.stringify({
    route, selected: { role: 'appendix-rule', owner: src.publisherId, identifier: src.identifier,
      memberSha256: src.memberSha256, label: 'Rule 8. Joinder of Offenses or Defendants' },
    content: fresh.content, sourceNotesWrapper: src.notesWrapper, sourceNoteIds: src.noteIds,
    // Existing fixture/presentation heading, not the observed native parent heading.
    sourceContext: { owner: src.contextOwner, heading: 'FEDERAL RULES OF CRIMINAL PROCEDURE',
      requiresSeparateShellAside: false },
  });
  // Separate positive candidate oracle authored from the original native
  // observation, not the current projector or renderer. Never stage expected.
  expect(packet).toBe(expected);
  expect(hash(packet)).toBe(expectedPin);

  let carrier = readFileSync(new URL('rule2-static-test-route.astro', dir), 'utf8');
  expect(hash(carrier)).toBe('3fdfd49c634ba98b569c7db8ea2183d61cc5372bc7ba2699aec7f634e3f2ef2f');
  for (const [from, to] of [
    ['ecfabcf6c62ca8e7fcce4e55e0fc0db12022ee9a48384179b4a69277daf7e9d5', expectedPin],
    ['!== 2757', '!== 3656'],
    ['/rule-2/', '/rule-8/'],
    ['id99d4d8a9-f24e-11f1-841c-9e54cabf3cf6', 'id99e3309a-f24e-11f1-841c-9e54cabf3cf6'],
    ['/Crim/rule2', '/Crim/rule8'],
    ['id99d4d877-f24e-11f1-841c-9e54cabf3cf6', 'id99dc0541-f24e-11f1-841c-9e54cabf3cf6'],
  ] as const) {
    const pair = carrier.split(from);
    expect(pair).toHaveLength(2);
    carrier = pair.join(to);
  }
  const readback = fileURLToPath(new URL('./rule2-static-readback.py', import.meta.url));
  withOnePrivateStaticRoute(route, (_root, put) => {
    // Same audited appendix owner-role installer; only the test carrier's
    // independently pinned identity literals differ, not the role hook.
    put('src/components/candidate/PrivateRule2TestOwnerLayout.astro', stagedRule2Layout(source));
    put('src/inputs/rule2-typed-evidence.json', JSON.stringify(packet));
    put('src/pages/' + route + 'index.astro', carrier);
  }, raw => {
    const audit = (bytes: Buffer | string) => spawnSync('python3',
      ['-I', '-S', '-BO', readback, witness, '--candidate-bookmarks'], {
        input: bytes, encoding:'utf8', timeout: 2000, maxBuffer: 16 * 1024,
      });
    const passed = audit(raw);
    if (passed.error) throw passed.error;
    expect(passed.status, passed.stderr).toBe(0);
    expect(passed.stdout.trim()).toBe('exact owned Appendix candidate bookmark semantic DOM; lexical law/Credit/Notes; no search or release');
    const html = raw.toString('utf8');
    // Astro may emit quoted or unquoted safe IDs. Count only actual h2 opens.
    const a = /<h2 id=(?:"subsec-a"|subsec-a)>/g;
    const b = /<h2 id=(?:"subsec-b"|subsec-b)>/g;
    expect([...html.matchAll(a)]).toHaveLength(1);
    expect([...html.matchAll(b)]).toHaveLength(1);
    const invalid = [
      [html.replace(a, '<h2 id="candidate-swap">').replace(b, '<h2 id="subsec-a">')
        .replace('id="candidate-swap"', 'id="subsec-b"'), 'wrong physical candidate bookmark census'],
      [html.replace(a, '<h2 id="subsec-a"><a href="#subsec-b">').replace('</h2>', '</a></h2>'),
        'unapproved physical search/link/visibility surface'],
      [html.replace('2002-04-29', '2002-04-30'), 'wrong physical candidate Credit lane'],
    ] as const;
    for (const [candidate, reason] of invalid) {
      expect(candidate).not.toBe(html);
      const denied = audit(candidate);
      if (denied.error) throw denied.error;
      expect(denied.status).toBe(1);
      expect(denied.stderr.trimEnd().split('\n').at(-1)).toBe('ValueError: ' + reason);
    }
  });
}, 28_000);

it('checks the same private static Chapter 3 and Title 50A generation', async () => {
  const collector = fileURLToPath(new URL('../render-private-reader-capsule.py', import.meta.url));
  const fixture = fileURLToPath(new URL('./chapter-mixed-fixture.py', import.meta.url));
  const witness = fileURLToPath(new URL('./fixtures/genuine-olrc/title9-ch3-paired-public-test-only.json', import.meta.url));
  const sourceRoot = fileURLToPath(new URL('../../', import.meta.url));
  const bridge = ['-I', '-S', '-B', fixture, collector];
  const prep = spawnSync('python3', [...bridge, '--public-ch3-container-inputs', witness], {
    cwd: sourceRoot, encoding: 'utf8', timeout: 4500, maxBuffer: 128 * 1024,
  });
  if (prep.error) throw prep.error;
  expect(prep.status, prep.stderr).toBe(0);
  const data = JSON.parse(prep.stdout) as {
    capsule: { bodies: Record<string, unknown>; browse: { route: string } };
    envelope: unknown;
  };
  const routeSource = readFileSync(new URL('../private-reader-capsule-route.astro', import.meta.url), 'utf8');
  const browseSource = readFileSync(new URL('../private-reader-capsule-browse-route.astro', import.meta.url), 'utf8');
  const routes = Array.from({ length: 7 }, (_, i) => 'statute/title-9/chapter-3/section-' + (301 + i) + '/');
  const browse = 'browse/title-9/chapter-3/';
  expect(Object.keys(data.capsule.bodies)).toEqual(routes);
  expect(data.capsule.browse.route).toBe(browse);

  // Exactly the same test-only installer as the positive Container test. It
  // checks both independent input pins and original route boundaries before
  // returning source for this isolated build, not for a real staged route.
  const install = spawnSync(process.execPath, ['--input-type=module', '-e',
    chapterSearchInstaller +
    "\nimport {readFileSync} from 'node:fs';\n" +
    "const i=JSON.parse(readFileSync(0,'utf8')); process.stdout.write(markPreparedChapter(i.source,i.capsule,i.envelope));",
  ], {
    input: JSON.stringify({ source: routeSource, capsule: data.capsule, envelope: data.envelope }),
    encoding: 'utf8', timeout: 2500, maxBuffer: 16 * 1024,
  });
  if (install.error) throw install.error;
  expect(install.status, install.stderr).toBe(0);
  expect(install.stdout.length).toBeGreaterThan(routeSource.length);

  const notice = projectOwnedAppendixNotice(noticeXml, noticePin);
  const noticeSource = readFileSync(new URL('src/components/candidate/PrivateAppendixNotice.astro', web), 'utf8');
  const noticeEntry = [
    '---',
    "import Notice from '../../../../components/candidate/PrivateAppendixNotice.astro';",
    "import candidate from '../../../../inputs/notice.json';",
    '---',
    '<Notice path=' + JSON.stringify(noticePath) + ' candidate={candidate} />',
  ].join('\n');
  const astro = realpathSync(new URL('node_modules/astro/', web));
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'astro-ch3-50a-static-'));
  try {
    const put = (rel: string, bytes: string) => {
      const dest = join(root, rel);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, bytes, { flag: 'wx' });
    };
    put('package.json', '{"private":true,"type":"module"}');
    put('astro.config.mjs', "export default {base:'/us-code-tracker/',output:'static',trailingSlash:'always',compressHTML:true,build:{format:'directory'}};");
    put('src/components/candidate/ContentNodes.astro', slotSource);
    put('src/components/ReaderStatuteBody.astro', frameSource);
    put('src/components/candidate/PrivateOwnerLayout.astro', source);
    put('src/components/candidate/PrivateBrowseLayout.astro', readFileSync(new URL('src/components/candidate/PrivateBrowseLayout.astro', web), 'utf8'));
    put('src/components/candidate/PrivateAppendixNotice.astro', noticeSource);
    put('src/inputs/capsule.json', JSON.stringify(data.capsule));
    put('src/inputs/source-notes-grant.json', JSON.stringify(data.envelope));
    put('src/inputs/notice.json', JSON.stringify(notice));
    put('src/pages/statute/[...slug].astro', install.stdout);
    put('src/pages/browse/[...slug].astro', browseSource);
    put('src/pages/' + noticePath.replace(/\.html$/, '.astro'), noticeEntry);
    mkdirSync(join(root, 'node_modules'));
    symlinkSync(astro, join(root, 'node_modules/astro'), 'dir');
    const run = spawnSync(process.execPath, [join(astro, 'bin/astro.mjs'), 'build', '--root', root], {
      cwd: root, encoding: 'utf8', timeout: 12_000, killSignal: 'SIGKILL', maxBuffer: 512 * 1024,
      env: { PATH: process.env.PATH, HOME: root, XDG_CACHE_HOME: join(root, '.cache'), TMPDIR: root,
        CI: 'true', ASTRO_TELEMETRY_DISABLED: '1', DO_NOT_TRACK: '1', NPM_CONFIG_OFFLINE: 'true' },
    });
    if (run.error) throw run.error;
    expect(run.status, run.stderr.slice(-1500)).toBe(0);
    const dist = join(root, 'dist');
    expect(lstatSync(dist).isDirectory()).toBe(true);
    const chapter = [...routes, browse];
    const expected = [...chapter.map(r => r + 'index.html'), noticePath];
    const directories = new Set<string>();
    for (const path of expected) {
      for (let parent = dirname(path); parent !== '.'; parent = dirname(parent)) directories.add(parent);
    }
    const seen = new Set<string>();
    const files = new Set(expected);
    const walk = (parent: string) => {
      const dir = opendirSync(join(dist, parent));
      try {
        for (let e = dir.readSync(); e !== null; e = dir.readSync()) {
          const path = parent ? parent + '/' + e.name : e.name;
          if (seen.has(path) || seen.size >= files.size + directories.size ||
              !(e.isDirectory() ? directories.has(path) :
                e.isFile() && files.has(path))) throw new Error('Unexpected static fixture output: ' + path);
          seen.add(path);
          if (e.isDirectory()) walk(path);
        }
      } finally {
        dir.closeSync();
      }
    };
    walk('');
    expect(seen.size).toBe(files.size + directories.size);

    let total = 0;
    const readHtml = (rel: string) => {
      const fd = openSync(join(dist, rel), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      try {
        const before = fstatSync(fd);
        if (!before.isFile() || before.nlink !== 1 || before.size <= 0 || before.size > 16 * 1024 ||
            (total += before.size) > 96 * 1024) throw new Error('Invalid static public fixture output envelope');
        const buffer = Buffer.alloc(before.size + 1);
        let size = 0;
        for (let n = 0; size < buffer.length; size += n) {
          n = readSync(fd, buffer, size, buffer.length - size, null);
          if (n === 0) break;
        }
        const value = buffer.subarray(0, size);
        const after = fstatSync(fd);
        expect([after.dev, after.ino, after.size, after.mtimeMs, after.ctimeMs]).toEqual(
          [before.dev, before.ino, before.size, before.mtimeMs, before.ctimeMs]);
        expect(value.length).toBe(before.size);
        const html = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(value);
        expect(html).toMatch(/^<!doctype html>/i);
        expect(html.match(/<!doctype html>/gi)).toHaveLength(1);
        return html;
      } finally {
        closeSync(fd);
      }
    };
    const pages = Object.fromEntries(chapter.map(r => [r, readHtml(r + 'index.html')]));
    const noticeHtml = readHtml(noticePath);
    const readbackMode = canRunChapterNative ? '--public-ch3-fresh-static-search-readback' : '--public-ch3-container-search-readback';
    const checked = spawnSync('python3', [...bridge, readbackMode, witness], {
      cwd: sourceRoot, encoding: 'utf8', timeout: 3000, maxBuffer: 128 * 1024,
      input: JSON.stringify({ envelope: data.envelope, pages }),
    });
    if (checked.error) throw checked.error;
    expect(checked.status, checked.stderr).toBe(0);
    const chapterReadback = checked.stdout.trimEnd().split('\n');
    expect(chapterReadback).toHaveLength(canRunChapterNative ? 2 : 1);
    expect(chapterReadback[0]).toBe('eight public Chapter 3 Astro Container routes; 7 owner backlinks and 7 ordered browse links; exact seven owned search roots; no release');

    const ownerless = spawnSync('python3', ['-I', '-B', '-c', checkNotice,
      ...(canRunChapterNative ? ['--fresh-static-verified'] : [])], {
      cwd: sourceRoot, encoding: 'utf8', timeout: 3000, maxBuffer: 128 * 1024,
      input: JSON.stringify({ path: noticePath, html: noticeHtml, expected: {
        memberSha256: noticePin.memberSha256,
        notice: { displayLabel: expectedNotice.number, heading: expectedNotice.heading, paragraphs: expectedNotice.paragraphs },
      } }),
    });
    if (ownerless.error) throw ownerless.error;
    expect(ownerless.status, ownerless.stderr).toBe(0);

    if (canRunChapterNative) {
      // The graph/role/operative and literal Notice checkers just admitted these
      // buffers against fixed source inputs. No frozen snapshot HTML or asset is
      // passed here. The frozen manifest provides only path roles/query oracle.
      const manifest = readFileSync(new URL('./fixtures/genuine-olrc/ch3-50a-native-manifest.json', import.meta.url), 'utf8');
      const freshPages = Object.fromEntries([
        ...chapter.map(r => [r + 'index.html', pages[r]!] as const), [noticePath, noticeHtml] as const,
      ]);
      const chapterReceipt = JSON.parse(chapterReadback[1]!) as Record<string, { bytes: number; sha256: string }>;
      const noticeReceipt = JSON.parse(ownerless.stdout) as typeof chapterReceipt;
      expect(Object.keys(chapterReceipt).sort()).toEqual(chapter.map(r => r + 'index.html').sort());
      expect(Object.keys(noticeReceipt)).toEqual([noticePath]);
      const checkedReadback = Object.freeze(Object.fromEntries(Object.entries({ ...chapterReceipt, ...noticeReceipt })
        .map(([path, row]) => {
          expect(Object.keys(row).sort()).toEqual(['bytes','sha256']);
          expect(Number.isSafeInteger(row.bytes) && row.bytes > 0).toBe(true);
          expect(row.sha256).toMatch(/^[0-9a-f]{64}$/);
          return [path, Object.freeze(row)] as const;
        })));
      const physical = spawnSync('python3', ['-I', '-B',
        fileURLToPath(new URL('./ch3-50a-fresh-static-archive.py', import.meta.url)), root], {
        cwd: sourceRoot, encoding: 'utf8', timeout: 3000, maxBuffer: 16 * 1024,
        input: JSON.stringify({ checkedReadback, pages: freshPages }),
      });
      if (physical.error) throw physical.error;
      expect(physical.status, physical.stderr).toBe(0);
      expect(JSON.parse(physical.stdout)).toMatchObject({
        scope: 'usct.reader-partitions-physical/v1', fileCount: 9, ownerCount: 7,
        fileBytesVerified: true, sourceIdentityChecked: false, htmlFidelityChecked: false, releaseEligible: false,
      });
      const seed = JSON.stringify({
        profile: 'private-nine-page-ch3-50a-fresh-static-fixture/v1',
        sourceWitness: { capsule: data.capsule, envelope: data.envelope, noticeMemberSha256: noticePin.memberSha256 },
        checkedReadback, pages: freshPages,
      });
      const result = await runChapterNative(JSON.stringify({
        manifest, seed, web: fileURLToPath(new URL('package.json', web)),
      }), true);
      const observed = JSON.parse(result) as {
        evidenceScope: string; releaseEligible: boolean; nativeUrls: string[]; version: string;
        queries: Record<string, string[]>; freshPageBytes: Record<string, { bytes: number; sha256: string }>;
      };
      const oracle = JSON.parse(manifest) as { expectedResultUrls: string[] };
      expect(observed.evidenceScope).toBe('private-fresh-static-native-fixture-only');
      expect(observed.version).toBe('1.5.2');
      expect(observed.releaseEligible).toBe(false);
      expect(observed.nativeUrls).toEqual(oracle.expectedResultUrls);
      expect(Object.keys(observed.queries).sort()).toEqual(['citizens','june','notice','october']);
      expect(observed.freshPageBytes).toEqual(checkedReadback);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 45_000);

it('readbacks the scoped PL 119-162 except 155 Rule 2 through the private static shell', () => {
  const fixtures = new URL('./fixtures/genuine-olrc/', import.meta.url);
  const pin = (name: string, bytes: number, digest: string) => {
    const at = fileURLToPath(new URL(name, fixtures));
    const data = readFileSync(at);
    expect(data).toHaveLength(bytes);
    expect(createHash('sha256').update(data).digest('hex')).toBe(digest);
    return { at, data: data.toString('utf8') };
  };
  const facts = pin('rule2-latest-source-facts.json', 1609,
    '7f520fda2d6864ecc7dd92948e463f20b7870f2e818707a02851f9aa1821ab3c');
  const tape = pin('rule2-latest-source-tape.json', 3102,
    '943e50e1163c4e01b76b272ee5ccad246b094e97fb97d7dcb6304a9b81162bc3');
  const packetSha256 = '493919d73b051f4728ba329fd556b28d3bde73fadc4e74d78d013505b71f3817';
  const packet = pin('rule2-latest-typed-evidence.json', 2912, packetSha256);
  const routeSource = pin('rule2-latest-static-test-route.astro', 3745,
    '31a8325d9c5b9afbb16e0e5553208d77b7fe83e26d0fb2e3adaaea4c7c2a7722');
  const fields = JSON.parse(facts.data) as {
    ownerId: string; parentIds: [string, string, string]; route: string;
    roleFacts: { role: string; ids: string[] }[];
  };
  const native = JSON.parse(tape.data) as { directRoles: [string, Record<string, string>, string][] };
  const label = native.directRoles[0]![2] + native.directRoles[1]![2];
  const [creditId] = fields.roleFacts[3]!.ids;
  const [notesWrapper, ...noteIds] = fields.roleFacts[4]!.ids;
  expect(fields.roleFacts.map(x => x.role)).toEqual(['num','heading','content','sourceCredit','notes']);
  expect(noteIds).toHaveLength(2);
  const seal = {
    contextOwner: fields.parentIds[2], creditId, expectedFieldsSha256:
      '7f520fda2d6864ecc7dd92948e463f20b7870f2e818707a02851f9aa1821ab3c',
    expectedTapeSha256: '943e50e1163c4e01b76b272ee5ccad246b094e97fb97d7dcb6304a9b81162bc3',
    label, noteIds, notesWrapper, observationSha256: '8c5d01a6574eed1a03fa40749601cdff0f018a2b38d77b2412393d12cf9a0c57',
    owner: fields.ownerId, packetBytes: 2912, packetSha256,
  };
  const route = 'appendix/pl-119-162not155/title-18a/criminal-procedure/rule-2/';
  expect(fields.route).toBe(route);
  const readback = fileURLToPath(new URL('./rule2-static-readback.py', import.meta.url));
  withOnePrivateStaticRoute(route, (_root, put) => {
    put('src/components/candidate/PrivateRule2TestOwnerLayout.astro', stagedLatestRule2Layout(source));
    put('src/inputs/latest-rule2-packet.json', JSON.stringify(packet.data));
    put('src/inputs/latest-rule2-seal.json', JSON.stringify(seal));
    put('src/pages/' + route + 'index.astro', routeSource.data);
  }, raw => {
    const audit = (bytes: Buffer | string) => spawnSync('python3',
      ['-I', '-S', '-BO', readback, '--latest-source-tape', facts.at, tape.at],
      { input: bytes, encoding: 'utf8', timeout: 2000, maxBuffer: 16 * 1024 });
    const passed = audit(raw);
    if (passed.error) throw passed.error;
    expect(passed.status, passed.stderr).toBe(0);
    expect(passed.stderr).toBe('');
    expect(passed.stdout).toBe('exact latest private Rule 2 source-derived physical readback; no search or release\n');
    const html = raw.toString('utf8');
    const changedIso = html.replace(/datetime=(["']?)(\d{4}-\d{2}-\d{2})\1/, (_whole, quote: string, iso: string) =>
      'datetime=' + quote + (iso === '2000-01-01' ? '2000-01-02' : '2000-01-01') + quote);
    const changedEdition = html.replace(/(name=["']?candidate-edition["']?\s+content=["']?)pl-119-162not155/, '$1pl-119-154');
    const header = html.replace('Private candidate. Not published or accepted.', 'Wrong publisher.');
    for (const altered of [changedIso, changedEdition, header, html.replace('<article ', '<article data-pagefind-body ')]) {
      expect(altered).not.toBe(html);
      const rejected = audit(altered);
      if (rejected.error) throw rejected.error;
      expect(rejected.status).toBe(1);
      expect(rejected.stdout).toBe('');
    }
  });
}, 28_000);

it('preserves the official latest Rule 27 edition at the integer Appendix route gate', () => {
  // Native source element ordinals [1, 7, 9, 9] in pinned usc18a.xml;
  // identity only, not a publisher-context or physical-render admission.
  const edition = 'pl-119-162not155';
  const root = 'appendix/' + edition + '/title-18a/criminal-procedure/rule-27/';
  const selected = {
    role: 'appendix-rule',
    owner: 'id97890ae8-f306-11f1-9eac-8d1822c3cc36',
    identifier: '/us/usc/t18a/courtRules/Crim/rule27',
    memberSha256: '06bbd4cf1ce9b567d85a5a34a723fd00d2f94c2b8830750b9ab1af7b52bde388',
    label: 'Rule 27',
  };
  const props = (route: string) => ({
    base, edition, route, selected, peerRoute: route, content: [],
    approvedRoutes: { [route]: { ...selected, externalHrefs: [] } },
  });
  const cases = [root, root.replace('not155', ''), root.replace('not155', 'not154')].map(props);
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', worker], {
    encoding: 'utf8', timeout: 4500,
    input: JSON.stringify({ source, frameSource, slotSource, cases,
      web: fileURLToPath(new URL('package.json', web)) }),
  });
  if (run.error) throw run.error;
  expect(run.status, run.stderr).toBe(0);
  expect((JSON.parse(run.stdout) as Array<{ error?: string }>).map(row => row.error)).toEqual([
    'Missing required appendix context disposition',
    'Invalid candidate appendix route or edition',
    'Invalid candidate appendix route or edition',
  ]);
});
