/** Source-free standalone reader call-seam regression. Uses real Astro content loader,
 * anchored-entry and render(entry), but NOT the public route, publication or data checkout.
 * All profile selection is explicit fixture-only, not source or release admission. */
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { Buffer } from 'node:buffer';
import { join } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { expect, it } from 'vitest';
import { withPrivateStaticRoutes } from './private-static-fixture-host.js';
import { withSubsectionAnchors, LEGACY_CURRENT_PROFILE, LITERAL_CURRENT_PROFILE } from '../../apps/web/src/lib/anchored-entry.js';
import { renderHistoricalSource } from '../../apps/web/src/lib/historical-source-renderer.js';

const H=(s:string|Buffer)=>createHash('sha256').update(s).digest('hex');
const anchored=fileURLToPath(new URL('../../apps/web/src/lib/anchored-entry.ts',import.meta.url));
const withdrawal=fileURLToPath(new URL('../../apps/web/src/lib/source-withdrawal.ts',import.meta.url));
const oracle=fileURLToPath(new URL('../python/uslm_fidelity.py',import.meta.url));
const ascii='The "sample" -- remains ... and it\'s literal.';
const curly='The “sample” — remains … and it’s literal.';
const body=(s:string)=>'# 1. Invented section\n\n'+s+'\n\n- **(a)** Invented nested words.\n';
const xml=(s:string)=>'<section xmlns="http://xml.house.gov/schemas/uslm/1.0" identifier="/us/usc/t99/s1"><num>1.</num><heading>Invented section</heading><content>'+s+'</content><subsection><num>(a)</num><content>Invented nested words.</content></subsection></section>';
const sourcePins=['037366c9014631a53cf531fa05631791b812df8539759fa9d384317356d1b6db','603ac378a6050dc75b981135179e01d53fc9e14c809bee89ff196be67c424a5a'];
const variants=[
  {key:'legacy',input:'ascii',profile:LEGACY_CURRENT_PROFILE,withdrawn:false},
  {key:'literal',input:'ascii',profile:LITERAL_CURRENT_PROFILE,withdrawn:false},
  {key:'curly',input:'curly',profile:LITERAL_CURRENT_PROFILE,withdrawn:false},
  {key:'withdrawn',input:'ascii',profile:LITERAL_CURRENT_PROFILE,withdrawn:true},
  {key:'unsafe',input:'unsafe',profile:LITERAL_CURRENT_PROFILE,withdrawn:false},
] as const;
const rows=variants.map((v,i)=>({
  owner:'id00000000-0000-0000-0000-'+String(i+1).padStart(12,'0'),scopeSha256:H('invented scope '+i),
  frameSha256:H('invented frame '+i),state:'matched' as const,route:'statute/invented/'+v.key+'/',
}));
function fixtureRoute(v:typeof variants[number]) {
  return `---
import { getEntry, render } from 'astro:content';
import { withSubsectionAnchors } from ${JSON.stringify(anchored)};
import { requiresCurrentSourceFallback } from ${JSON.stringify(withdrawal)};
const entry = await getEntry('statutes',${JSON.stringify(v.input)});
if (!entry) throw new Error('Missing invented entry');
const anchoredEntry=await withSubsectionAnchors(entry,${JSON.stringify(v.profile)});
if (!anchoredEntry.ok) throw anchoredEntry.error;
const { Content }=await render(anchoredEntry.value);
const withdrawn=requiresCurrentSourceFallback({
  dataCommit:${JSON.stringify(v.withdrawn?'7297bf86fe00c0f850e1da9df5af5a03383fea70':'invented')},
  title:${JSON.stringify(v.withdrawn?'18':'99')},section:${JSON.stringify(v.withdrawn?'19':'1')},body:entry.body??''
});
---
<!doctype html><html lang="en" data-pagefind-ignore={withdrawn?'all':undefined}><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><title>Invented source fidelity</title></head><body><main><article data-pagefind-body={withdrawn?undefined:''}>
<div id="current-statute-body" data-statute-route={withdrawn?undefined:${JSON.stringify('statute/invented/'+v.key)}} data-statute-edition={withdrawn?undefined:'PL 120-1'} data-statute-status={withdrawn?undefined:'active'}>
{withdrawn?<section data-current-source-fallback data-pagefind-ignore><h2>Current text temporarily unavailable</h2></section>:<Content/>}
</div></article></main></body></html>`;
}
function verify(root:string,key:string,source:string,pin:string,page:Buffer,expectedStatus:number){
  expect(H(source)).toBe(pin);
  const x=join(root,key+'.xml'),h=join(root,key+'.html');
  writeFileSync(x,source,{flag:'wx'});writeFileSync(h,page,{flag:'wx'});
  const r=spawnSync('python3',['-B',oracle,'--xml',x,'--expected-source-sha256',pin,
    '--section','/us/usc/t99/s1','--html',h],{encoding:'utf8',timeout:10000,maxBuffer:64*1024});
  expect(r.error).toBeUndefined();expect(r.stderr).toBe('');expect(r.status,r.stdout).toBe(expectedStatus);
  const receipt=JSON.parse(r.stdout);
  expect(receipt).toMatchObject({source_xml_sha256:pin,html_sha256:H(page),html_kind:'statute_page',accepted:expectedStatus===0});
  return receipt;
}
it('uses the actual Astro content-render call seam for legacy and literal profile, plus withdrawn and unsafe controls',async()=>{
  const baseline=await withSubsectionAnchors({body:body(ascii),rendered:{html:''}});
  if(!baseline.ok)throw baseline.error;
  const historicBefore=await renderHistoricalSource(body(ascii));
  const pages=new Map<string,string>();
  withPrivateStaticRoutes(rows,(_root,put)=>{
    put('package.json','{"private":true,"type":"module"}');
    put('astro.config.mjs','import {statuteMarkdown} from '+JSON.stringify(anchored)+';export default {output:"static",compressHTML:false,build:{format:"directory"},markdown:{unified:statuteMarkdown}};');
    put('src/content.config.ts','import {defineCollection} from "astro:content";import {z} from "astro/zod";import {glob} from "astro/loaders";export const collections={statutes:defineCollection({loader:glob({pattern:"*.md",base:"./src/data"}),schema:z.object({})})};');
    put('src/data/ascii.md',body(ascii));put('src/data/curly.md',body(curly));
    put('src/data/unsafe.md','[unsafe target](javascript:invalid)\n\n<script>invented inert marker</script>\n');
    for(const [i,v] of variants.entries())put('src/pages/'+rows[i]!.route+'index.astro',fixtureRoute(v));
  },(row,raw,root)=>{
    const i=rows.findIndex(x=>x.owner===row.owner),v=variants[i]!;
    expect(i).toBeGreaterThanOrEqual(0);
    const page=raw.toString('utf8');pages.set(v.key,page);
    expect(page).toContain('noindex,nofollow');
    if(v.key==='withdrawn'){
      expect(page).toContain('data-current-source-fallback');expect(page).toContain('Current text temporarily unavailable');
      expect(page).not.toContain('data-statute-route');expect(page).not.toContain('data-pagefind-body');
      expect(page).not.toContain('Invented nested words');return;
    }
    expect(page).toContain('data-statute-route="statute/invented/'+v.key+'"');
    expect(page).toContain('data-statute-edition="PL 120-1"');expect(page).toContain('data-statute-status="active"');
    if(v.key==='unsafe'){
      expect(page).not.toContain('javascript:');expect(page).not.toContain('<script');return;
    }
    expect(page).toContain('id="subsec-a"');
    const pin=v.key==='curly'?sourcePins[1]!:sourcePins[0]!;
    const source=xml(v.key==='curly'?curly:ascii);
    const receipt=verify(root,v.key,source,pin,raw,v.key==='legacy'?1:0);
    if(v.key==='legacy')expect(receipt.issues).toContainEqual(expect.objectContaining({reason:'text_mismatch',lane:'operative'}));
    else expect(receipt.issues).toEqual([]);
    if(v.key==='literal'){
      const changed=page.replace('"sample"','“sample”');expect(changed).not.toBe(page);
      expect(verify(root,'changed',source,pin,Buffer.from(changed),1).issues)
        .toContainEqual(expect.objectContaining({reason:'text_mismatch',lane:'operative'}));
    }
  });
  expect(pages.size).toBe(5);
  // The only content difference for same ASCII input is the visible punctuation.
  const lit=pages.get('literal')!,old=pages.get('legacy')!;
  expect(lit.replace('statute/invented/literal','statute/invented/legacy').replace(ascii,curly)).toBe(old);
  expect(await withSubsectionAnchors({body:body(ascii),rendered:{html:''}})).toEqual(baseline);
  expect(await renderHistoricalSource(body(ascii))).toBe(historicBefore);
  expect((await withSubsectionAnchors({body:body(ascii),rendered:{html:''}},'invalid' as never)).ok).toBe(false);
},30000);
