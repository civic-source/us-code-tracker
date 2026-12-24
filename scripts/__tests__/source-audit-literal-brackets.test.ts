/** Source-free literal bracket projection, exact existing renderer and ET witness. */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp,writeFile,rm } from 'node:fs/promises';
import { join,resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { expect,it } from 'vitest';
import { parseUslmXml,findElements,generateSectionBody,generateMarkdownForSection } from '@civic-source/transformer';
import { projectLiteralBracketBody } from '../lib/source-audit-literal-brackets.js';
import { renderLiteralAuditCandidate,LITERAL_AUDIT_PROFILE } from '../../apps/web/src/lib/private-audit-literal-punctuation.js';

const H=(x:string|Buffer)=>createHash('sha256').update(x).digest('hex');
const xml=(body:string)=>`<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"><meta><docPublicationName>Online@120-1</docPublicationName></meta><main><title identifier="/us/usc/t18"><num>18</num><chapter identifier="/us/usc/t18/ch1"><num>1</num><section identifier="/us/usc/t18/s1"><num>1.</num><heading>Invented heading</heading>${body}</section></chapter></title></main></uscDoc>`;
function owner(source:string){
  const result=parseUslmXml(source);if(!result.ok)throw result.error;
  let nodes=result.value.root;for(const tag of ['uscDoc','main','title','chapter','section'])nodes=findElements(nodes,tag)[0]!.children;
  return nodes;
}
const render=(body:string)=>renderLiteralAuditCandidate({profile:LITERAL_AUDIT_PROFILE,lane:'candidate',body});
it('projects only source text brackets and preserves actual links, native list and Notes',async()=>{
  const root=await mkdtemp(join(tmpdir(),'invented-bracket-projection-'));
  try{
    const source=xml('<content>Literal [reference](not-a-link) and [ordinary] plus <ref href="/us/usc/t18/s2">section [2]</ref>.</content><subsection identifier="/us/usc/t18/s1/a"><num>(a)</num><content>List [literal].</content></subsection><sourceCredit>(<ref href="/us/pl/119/1">Pub. L. 119–1</ref>.)</sourceCredit><notes><note topic="general"><p>Invented note [literal].</p></note></notes>');
    const children=owner(source),immutable=JSON.stringify(children),old=generateSectionBody(children);
    const projected=projectLiteralBracketBody(children);
    expect(JSON.stringify(children)).toBe(immutable);
    expect(projected.glyphs).toBe(10);expect(projected.body.replaceAll('&#91;','[').replaceAll('&#93;',']')).toBe(old);
    expect(projected.body.split('## Source Credit')[1]?.split('## Notes')[0]).toBe(old.split('## Source Credit')[1]?.split('## Notes')[0]);
    expect(projected.body).not.toContain('[reference](not-a-link)');
    const oldFull=generateMarkdownForSection(children,'18','1','1','PL 120-1');
    expect(oldFull.content).toContain(old); // Caller will splice body only; old metadata untouched.
    const result=await render(projected.body);
    expect(result.html).toContain('[reference](not-a-link)');expect(result.html).toContain('[ordinary]');expect(result.html).toContain('section [2]');
    expect(result.html).toContain('id="subsec-a"');expect(result.html).toContain('List [literal].');expect(result.html).toContain('Invented note [literal].');
    expect(result.html).not.toContain('href="not-a-link"');expect(result.html).toContain('govinfo.gov/link/plaw/119/public/1');
    const sourcePath=join(root,'invented.xml'),html=join(root,'candidate.html'),manifest=join(root,'checks.json');
    await writeFile(sourcePath,source);await writeFile(html,result.html);
    await writeFile(manifest,JSON.stringify({schemaVersion:'usct.fidelity-batch/v1',checks:[{id:'invented',section:'/us/usc/t18/s1',html:'candidate.html',fragment:true}]}));
    const raw=execFileSync('python3',['-B',resolve('scripts/python/uslm_fidelity_batch.py'),'--xml',sourcePath,'--expected-source-sha256',H(source),'--manifest',manifest,
      '--aggregate-editorial','--aggregate-footnotes','--aggregate-notes-tables'],{encoding:'utf8',timeout:15000,maxBuffer:2*1024**2});
    const witness=JSON.parse(raw).checks[0];expect(witness.exitCode).toBe(0);expect(witness.result.accepted).toBe(true);
    expect(witness.result.issues).toEqual([]);expect(witness.result.unknown_elements).toEqual([]);
  }finally{await rm(root,{recursive:true,force:true});}
});
it('preserves exact unmodified ordinary candidate and holds unsafe literal encodings',async()=>{
  const children=owner(xml('<content>Plain invented text.</content><sourceCredit>(<ref href="/us/pl/119/1">Pub. L. 119–1</ref>.)</sourceCredit>'));
  const old=generateSectionBody(children),p=projectLiteralBracketBody(children);expect(p).toEqual({body:old,glyphs:0});
  expect((await render(p.body)).html).toBe((await render(old)).html);
  const unchangedUnknown=owner(xml('<content>Plain <unknown>invented fallback</unknown>.</content>'));
  const directPlain=owner(xml('Direct unscoped text <content>Plain content.</content>'));
  expect(projectLiteralBracketBody(directPlain)).toEqual({body:generateSectionBody(directPlain),glyphs:0});
  expect(projectLiteralBracketBody(unchangedUnknown)).toEqual({body:generateSectionBody(unchangedUnknown),glyphs:0});
  for(const bad of ['<content>Adjacent \\[literal].</content>','<content>Literal &amp;#91; and [bracket].</content>',
    '<content>Example <unknown>[literal]</unknown>.</content>','<content>[bracket] <unknown>plain unknown text</unknown>.</content>',
    'Direct plain unscoped <content>[eligible]</content>','Direct [unscoped] <content>[eligible]</content>',
    '<subsection><num>(a)</num>Direct plain unscoped <content>[eligible]</content></subsection>',
    '<subsection><num>(a)</num>Direct [unscoped] <content>[eligible]</content></subsection>','<content>[bracket]</content><table><tr><td>Invented.</td></tr></table>',
    '<content>[bracket] <ref class="footnoteRef" idref="fn1">1</ref>.</content>','<content>[bracket]</content><note type="footnote" id="fn1">Invented.</note>']){
    expect(()=>projectLiteralBracketBody(owner(xml(bad)))).toThrow('projection held');
  }
});
