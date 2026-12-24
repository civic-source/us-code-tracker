import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { expect, it } from 'vitest';
import { withSubsectionAnchors } from '../../apps/web/src/lib/anchored-entry.js';
import { LITERAL_AUDIT_PROFILE, renderLiteralAuditCandidate } from '../../apps/web/src/lib/private-audit-literal-punctuation.js';

const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const ascii='The "sample" -- remains ... and it\'s literal.';
const curly='The “sample” — remains … and it’s literal.';
const body=(text:string)=>'# 1. Invented section\n\n'+text+'\n\n- **(a)** Invented nested words.\n';
const xml=(text:string)=>'<section xmlns="http://xml.house.gov/schemas/uslm/1.0" identifier="/us/usc/t1/s1"><num>1.</num><heading>Invented section</heading><content>'+
  text.replaceAll('&','&amp;').replaceAll('<','&lt;')+'</content><subsection><num>(a)</num><content>Invented nested words.</content></subsection></section>';

it('keeps literal candidate punctuation source-exact without changing default render or safety', async ()=>{
  const dir=await mkdtemp(join(tmpdir(),'civic-invented-literal-punctuation-'));
  try {
    async function witness(name:string,source:string,html:string,exit:number) {
      const x=join(dir,name+'.xml'),h=join(dir,name+'.html');
      await writeFile(x,source);await writeFile(h,html);
      const run=spawnSync('python3',['-B','scripts/python/uslm_fidelity.py','--xml',x,'--expected-source-sha256',hash(source),
        '--section','/us/usc/t1/s1','--html',h,'--fragment'],{encoding:'utf8',timeout:10000,maxBuffer:64*1024});
      expect(run.status,run.stdout+run.stderr).toBe(exit);
      return JSON.parse(run.stdout) as {accepted:boolean;issues:Array<{reason:string;lane?:string}>};
    }
    const original=await withSubsectionAnchors({body:body(ascii),rendered:{html:''}});
    if(!original.ok)throw original.error;
    const literal=await renderLiteralAuditCandidate({profile:LITERAL_AUDIT_PROFILE,lane:'candidate',body:body(ascii)});
    expect(literal).toMatchObject({candidateOnly:true,actualPublicRendererMatched:false,releaseAuthority:false});
    expect(original.value.rendered.html).toContain(curly);
    expect(literal.html).toContain(ascii);
    expect((await witness('original',xml(ascii),original.value.rendered.html,1)).issues)
      .toContainEqual(expect.objectContaining({reason:'text_mismatch',lane:'operative'}));
    expect((await witness('literal',xml(ascii),literal.html,0)).accepted).toBe(true);
    const authoredCurly=await renderLiteralAuditCandidate({profile:LITERAL_AUDIT_PROFILE,lane:'candidate',body:body(curly)});
    expect((await witness('curly',xml(curly),authoredCurly.html,0)).accepted).toBe(true);
    const changed=literal.html.replace('"sample"','“sample”');
    expect(changed).not.toBe(literal.html);
    expect((await witness('punctuation-mutation',xml(ascii),changed,1)).issues)
      .toContainEqual(expect.objectContaining({reason:'text_mismatch',lane:'operative'}));
    const unsafe='[unsafe target](javascript:invalid)\n\n<script>invented inert marker</script>\n';
    const secured=await renderLiteralAuditCandidate({profile:LITERAL_AUDIT_PROFILE,lane:'candidate',body:unsafe});
    expect(secured.html).not.toContain('javascript:');
    expect(secured.html).not.toContain('<script');
    expect(literal.html).toContain('id="subsec-a"');
    expect(original.value.rendered.html).toContain('id="subsec-a"');
    const after=await withSubsectionAnchors({body:body(ascii),rendered:{html:''}});
    expect(after).toEqual(original);
    await expect(renderLiteralAuditCandidate({profile:LITERAL_AUDIT_PROFILE,lane:'stored' as never,body:body(ascii)})).rejects.toThrow('scope held');
  } finally { await rm(dir,{recursive:true,force:true}); }
},30000);
