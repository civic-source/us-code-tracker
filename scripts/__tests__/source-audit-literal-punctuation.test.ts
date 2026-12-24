import { spawnSync, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { expect, it } from 'vitest';
import { LITERAL_CURRENT_PROFILE, withSubsectionAnchors } from '../../apps/web/src/lib/anchored-entry.js';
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


it('preserves independently authored dense plain legal-like text and punctuation with bounded real render/witness parity',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'civic-invented-dense-ordinary-'));
  try{
    // Bounded synthetic stress, not a timing guarantee for any publisher title.
    const citation='Section 101 of title 99, United States Code, and section 102 of title 98, United States Code, apply. ';
    const dense=citation.repeat(1024).trim();
    const punctuation=(ascii+' '+curly+' ').repeat(256).trim();
    for(const [name,text] of [['citations',dense],['punctuation',punctuation]] as const){
      const markdown=body(text),source=xml(text);
      const start=performance.now();
      const old=await withSubsectionAnchors({body:markdown,rendered:{html:''}});
      const legacyMs=performance.now()-start;expect(old.ok).toBe(true);if(!old.ok)throw old.error;
      const literalStart=performance.now();
      const literal=await renderLiteralAuditCandidate({profile:LITERAL_AUDIT_PROFILE,lane:'candidate',body:markdown});
      const literalMs=performance.now()-literalStart;
      // These finite measurements are observations only; don't impose a
      // flaky performance ratio on shared hosted CI workers.
      expect(Number.isFinite(legacyMs)&&Number.isFinite(literalMs)).toBe(true);
      expect(literal.html.includes(text)).toBe(true);
      if(name==='citations')expect(literal.html).toBe(old.value.rendered.html);
      else expect(literal.html).not.toBe(old.value.rendered.html);
      const input=join(dir,name+'.xml');await writeFile(input,source);
      for(const [lane,html,expected] of [['legacy',old.value.rendered.html,name==='citations'?0:1],['literal',literal.html,0]] as const){
        const file=join(dir,name+'-'+lane+'.html');await writeFile(file,html);
        for(const flags of [['-IB'],['-IBO']]){
          const run=spawnSync('python3',[...flags,'scripts/python/uslm_fidelity.py','--xml',input,'--expected-source-sha256',hash(source),'--section','/us/usc/t1/s1','--html',file,'--fragment'],{encoding:'utf8',timeout:15000,maxBuffer:64*1024});
          expect(run.status,run.stderr).toBe(expected);expect(JSON.parse(run.stdout).accepted).toBe(expected===0);
        }
      }
    }
  }finally{await rm(dir,{recursive:true,force:true});}
},60000);

it('binds literal ordinary candidate scope in both actual aggregate producer modes without changing stored or table-only lanes',async()=>{
  const root=await mkdtemp(join(tmpdir(),'civic-invented-ordinary-profile-'));
  try{
    const H=(x:string|Buffer)=>createHash('sha256').update(x).digest('hex');
    const generatedAt='2026-12-24T00:00:00.000Z';
    const text=(ascii+' '+curly+' ').repeat(128).trim();
    const plain='Invented section 101 of title 99, United States Code, remains valid. '.repeat(512).trim();
    const section=(n:number,t:string)=>'<section identifier="/us/usc/t1/s'+n+'" id="id00000000-0000-0000-0000-00000000000'+n+'"><num value="'+n+'">'+n+'.</num><heading>Invented section</heading><content>'+t+'</content><subsection><num>(a)</num><content>Invented nested words.</content></subsection></section>';
    const full='<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"><meta><docPublicationName>Online@119-162not155</docPublicationName></meta><main><title identifier="/us/usc/t1"><num value="1">1</num><heading>Invented title</heading><chapter identifier="/us/usc/t1/ch1"><num value="1">1</num><heading>Invented chapter</heading>'+section(1,text)+section(2,plain)+section(3,curly)+'</chapter></title></main></uscDoc>';
    const input=join(root,'input.xml'),archive=join(root,'archive.zip'),inventory=join(root,'inventory.json');
    await writeFile(input,full,{flag:'wx',mode:0o600});
    const crc=execFileSync('python3',['-c','import sys,zipfile,zlib\nb=open(sys.argv[1],"rb").read()\nwith zipfile.ZipFile(sys.argv[2],"x") as z:z.writestr("usc01.xml",b);z.writestr("usc54.xml",b"invented control")\nprint(f"{zlib.crc32(b):08x}")',input,archive],{encoding:'utf8'}).trim();
    const zip=await readFile(archive);
    await writeFile(inventory,JSON.stringify({schemaVersion:'usct.retained-source-inventory/v2',title:'1',releaseLabel:'PL 119-162not155',archive:{url:'https://uscode.house.gov/download/releasepoints/us/pl/119/162not155/xml_uscAll@119-162not155.zip',sha256:H(zip),byteLength:zip.length},member:{name:'usc01.xml',sha256:H(full),byteLength:Buffer.byteLength(full)},listing:{url:'https://uscode.house.gov/download.html',sha256:H('invented listing'),byteLength:16},selection:{archiveEntries:2,memberCrc32:crc}}));
    const repo=join(root,'data');await mkdir(repo);
    execFileSync('git',['init','--quiet',repo]);
    const stored=join(repo,'statutes/title-1/chapter-1');await mkdir(stored,{recursive:true});
    await writeFile(join(stored,'section-1.md'),'---\ncurrent_through: PL 119-162not155\n---\n'+body(text));
    execFileSync('git',['-C',repo,'add','statutes']);
    execFileSync('git',['-C',repo,'-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','commit.gpgsign=false','commit','--quiet','-m','invented stored fixture']);
    const ref=execFileSync('git',['-C',repo,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
    const cli=(name:string,extra:string[])=>spawnSync(process.execPath,['--import','tsx',resolve('scripts/audit-source-correction.ts'),'--inventory',inventory,'--archive',archive,'--data-repo',repo,'--accepted-ref',ref,'--generated-at',generatedAt,'--output',join(root,name),'--all',...extra],{encoding:'utf8',timeout:120000,maxBuffer:2*1024**2});
    const read=async(name:string)=>await readFile(join(root,name,'audit-manifest.json'),'utf8');
    const old=cli('legacy',[]),ordinary=cli('ordinary',['--literal-candidate-ordinary']),optimized=cli('optimized',['--literal-candidate-ordinary','--title-producer']);
    expect(old.status,old.stderr).toBe(1);for(const run of [ordinary,optimized]){expect(run.status,run.stderr).toBe(0);expect(run.stderr).toBe('');}
    const prior=await read('legacy'),next=await read('ordinary');expect(await read('optimized')).toBe(next);expect(JSON.parse(ordinary.stdout)).toEqual(JSON.parse(optimized.stdout));
    const before=JSON.parse(prior),report=JSON.parse(next);
    expect(before.recipe.candidateOrdinaryTypography).toBeUndefined();
    expect(report).toMatchObject({operationalFailures:false,selectedFragmentQualified:true,completeInventoryFragmentQualified:true,publisherAcquisitionVerified:false,dataAccepted:false,buildCompleted:false,deploymentVerified:false,scope:{candidateOrdinaryTypography:LITERAL_CURRENT_PROFILE},recipe:{candidateOrdinaryTypography:LITERAL_CURRENT_PROFILE}});
    expect(report.recipe.candidateTableTypography).toBeUndefined();
    expect(before.records.map((r:{candidatePass:boolean})=>r.candidatePass)).toEqual([false,true,true]);
    expect(report.records.map((r:{candidatePass:boolean;candidateOrdinaryTypography?:string})=>[r.candidatePass,r.candidateOrdinaryTypography])).toEqual(Array.from({length:3},()=>[true,LITERAL_CURRENT_PROFILE]));
    expect(report.records.map((r:{candidateSha256:string})=>r.candidateSha256)).toEqual(before.records.map((r:{candidateSha256:string})=>r.candidateSha256));
    expect(report.records[0].stagingKey).not.toBe(before.records[0].stagingKey);
    for(const file of ['records/1-stored.html','records/2-candidate.html','records/3-candidate.html'])expect(await readFile(join(root,'ordinary',file),'utf8')).toBe(await readFile(join(root,'legacy',file),'utf8'));
    const tableOnly=cli('table-only',['--literal-candidate-tables']);expect(tableOnly.status,tableOnly.stderr).toBe(1);
    const tableReport=JSON.parse(await read('table-only'));expect(tableReport.recipe.candidateOrdinaryTypography).toBeUndefined();expect(tableReport.records[0].candidatePass).toBe(false);
    const combined=cli('combined',['--literal-candidate-tables','--literal-candidate-ordinary']);expect(combined.status,combined.stderr).toBe(0);
    const both=JSON.parse(await read('combined'));expect(both.recipe).toMatchObject({candidateOrdinaryTypography:LITERAL_CURRENT_PROFILE,candidateTableTypography:LITERAL_CURRENT_PROFILE});expect(both.records.every((r:{candidateTableTypography?:string})=>!r.candidateTableTypography)).toBe(true);
    const resumed=cli('resumed',['--literal-candidate-ordinary','--resume-from',join(root,'legacy'),'--resume-sha256',H(prior)]);
    expect(resumed.status,resumed.stderr).toBe(0);expect(await read('resumed')).toBe(next);
    expect(JSON.parse(await readFile(join(root,'resumed/audit-operation.json'),'utf8'))).toMatchObject({reusedCandidates:0,invalidatedCandidates:3});
    expect(execFileSync('git',['-C',repo,'status','--porcelain'],{encoding:'utf8'})).toBe('');
  }finally{await rm(root,{recursive:true,force:true});}
},500000);

it('keeps native table and footnote candidate routing exclusive and preserves source-credit link DOM across ordinary opt-in',async()=>{
  const root=await mkdtemp(join(tmpdir(),'civic-invented-exclusive-typography-'));
  try{
    const H=(x:string|Buffer)=>createHash('sha256').update(x).digest('hex');
    const uid=(n:number)=>'id00000000-0000-0000-0000-'+String(n).padStart(12,'0');
    const wrap=(n:number,inside:string)=>'<section id="'+uid(n)+'" identifier="/us/usc/t1/s'+n+'"><num>'+n+'.</num><heading>Invented heading</heading>'+inside+'</section>';
    const ordinary=wrap(1,'<content>'+ascii+'</content><sourceCredit>Invented credit <ref href="/us/stat/1/2">1 Stat. 2</ref> and <ref href="/us/usc/t99/s1">inert locator label</ref>.</sourceCredit>');
    const table=wrap(2,'<content>Invented operative.</content><notes id="'+uid(20)+'" type="uscNote"><note id="'+uid(21)+'" topic="historicalAndRevision"><table xmlns="http://www.w3.org/1999/xhtml" id="'+uid(22)+'" class="HNR" width="50%" style="border-collapse:collapse; border-bottom:1px solid black; -uslm-lc:c3,L2,tp7,s10,xls80,xs80,tp7,s10,xls80,xs80;"><colgroup><col style="min-width:38pt;"/><col style="width:84pt; max-width:84pt;"/><col style="width:84pt; max-width:84pt;"/></colgroup><thead><tr class="title"><th colspan="3"><p>Invented table title</p></th></tr><tr class="header"><th><p>First</p></th><th><p>Second</p></th><th><p>Third</p></th></tr></thead><tbody><tr><td><p><a href="/us/stat/1/2">Inert table citation</a></p></td><td><p>Invented second cell.</p></td><td/></tr></tbody></table><p>Invented table dot leaders ... remain.</p></note></notes>');
    const footnote=wrap(3,'<content><p>Before <ref class="footnoteRef" idref="plain-fn3">1</ref><note id="plain-fn3" type="footnote"><num>1</num> Invented definition.</note> after.</p></content>');
    const full='<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"><meta><docPublicationName>Online@119-162not155</docPublicationName></meta><main><title identifier="/us/usc/t1"><num value="1">1.</num><heading>Invented title</heading><chapter identifier="/us/usc/t1/ch1"><num value="1">1.</num><heading>Invented chapter</heading>'+ordinary+table+footnote+'</chapter></title></main></uscDoc>';
    const input=join(root,'input.xml'),archive=join(root,'archive.zip'),inventory=join(root,'inventory.json');
    await writeFile(input,full,{flag:'wx',mode:0o600});
    const crc=execFileSync('python3',['-c','import sys,zipfile,zlib\nb=open(sys.argv[1],"rb").read()\nwith zipfile.ZipFile(sys.argv[2],"x") as z:z.writestr("usc01.xml",b);z.writestr("usc54.xml",b"invented control")\nprint(f"{zlib.crc32(b):08x}")',input,archive],{encoding:'utf8'}).trim();
    const zip=await readFile(archive);
    await writeFile(inventory,JSON.stringify({schemaVersion:'usct.retained-source-inventory/v2',title:'1',releaseLabel:'PL 119-162not155',archive:{url:'https://uscode.house.gov/download/releasepoints/us/pl/119/162not155/xml_uscAll@119-162not155.zip',sha256:H(zip),byteLength:zip.length},member:{name:'usc01.xml',sha256:H(full),byteLength:Buffer.byteLength(full)},listing:{url:'https://uscode.house.gov/download.html',sha256:H('invented listing'),byteLength:16},selection:{archiveEntries:2,memberCrc32:crc}}));
    const repo=join(root,'data');await mkdir(repo);
    execFileSync('git',['init','--quiet',repo]);
    execFileSync('git',['-C',repo,'-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','commit.gpgsign=false','commit','--allow-empty','--quiet','-m','invented empty fixture']);
    const ref=execFileSync('git',['-C',repo,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
    const cli=(name:string,extra:string[])=>spawnSync(process.execPath,['--import','tsx',resolve('scripts/audit-source-correction.ts'),'--inventory',inventory,'--archive',archive,'--data-repo',repo,'--accepted-ref',ref,'--generated-at','2026-12-24T00:00:00.000Z','--output',join(root,name),'--all',...extra],{encoding:'utf8',timeout:120000,maxBuffer:2*1024**2});
    const read=async(name:string)=>JSON.parse(await readFile(join(root,name,'audit-manifest.json'),'utf8'));
    const html=(name:string,n:number)=>readFile(join(root,name,'records/'+n+'-candidate.html'),'utf8');
    type Lane={section:string;candidateWitness:{pass:boolean};candidateOrdinaryTypography?:string;candidateTableTypography?:string;notesTables?:unknown;footnote?:{profile:string}};
    const summary=(report:{records:Lane[]})=>report.records.map(r=>[r.section,r.candidateWitness.pass,r.candidateOrdinaryTypography??null,r.candidateTableTypography??null]);
    const runs=[cli('legacy',[]),cli('ordinary',['--literal-candidate-ordinary']),cli('combined',['--literal-candidate-ordinary','--literal-candidate-tables'])];
    expect(runs.map(r=>r.status)).toEqual([1,1,0]);for(const run of runs)expect(run.stderr).toBe('');
    const legacy=await read('legacy'),lit=await read('ordinary'),both=await read('combined');
    expect(legacy.records[1].notesTables).toBeDefined();
    expect(legacy.records[2].footnote.profile).toBe('paragraph-plain');
    expect(summary(legacy)).toEqual([['1',false,null,null],['2',false,null,null],['3',true,null,null]]);
    expect(summary(lit)).toEqual([['1',true,LITERAL_CURRENT_PROFILE,null],['2',false,null,null],['3',true,null,null]]);
    expect(summary(both)).toEqual([['1',true,LITERAL_CURRENT_PROFILE,null],['2',true,null,LITERAL_CURRENT_PROFILE],['3',true,null,null]]);
    const oldOrdinary=await html('legacy',1),newOrdinary=await html('ordinary',1);
    const link='<a href="https://www.govinfo.gov/link/statute/1/2">1 Stat. 2</a>';
    for(const page of [oldOrdinary,newOrdinary,await html('combined',1)]){
      expect(page).toContain(link);
      expect(page).toContain('inert locator label');
      expect(page).not.toContain('href="/us/usc/t99/s1"');
    }
    // Exclude literal punctuation only; the actual source-credit DOM remains byte-identical.
    const credit=(page:string)=>{const mark=/<h2(?: [^>]*)?>Source Credit<\/h2>/.exec(page);expect(mark).not.toBeNull();return page.slice(mark!.index);};
    expect(credit(newOrdinary)).toBe(credit(oldOrdinary));
    const oldTable=await html('legacy',2),literalTable=await html('combined',2);
    expect(await html('ordinary',2)).toBe(oldTable);
    expect(literalTable).not.toBe(oldTable);
    const tableNode=(page:string)=>page.match(/<table [\s\S]*?<\/table>/g);
    expect(tableNode(literalTable)).toEqual(tableNode(oldTable));
    expect(literalTable).toContain('data-source-locator-sha256="'+H('/us/stat/1/2')+'"');
    expect(literalTable).not.toContain('href="/us/stat/1/2"');
    const oldFootnote=await html('legacy',3);
    expect(oldFootnote).toContain('href="#civic-fn-plain-fn3"');
    expect(oldFootnote).toContain('role="doc-backlink"');
    expect(await html('ordinary',3)).toBe(oldFootnote);
    expect(await html('combined',3)).toBe(oldFootnote);
    for(const report of [legacy,lit,both])expect(report).toMatchObject({operationalFailures:false,publisherAcquisitionVerified:false,dataAccepted:false,buildCompleted:false,deploymentVerified:false});
    expect(execFileSync('git',['-C',repo,'status','--porcelain'],{encoding:'utf8'})).toBe('');
  }finally{await rm(root,{recursive:true,force:true});}
},400000);
