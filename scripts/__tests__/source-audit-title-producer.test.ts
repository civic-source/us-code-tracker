import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import process from 'node:process';
import { afterEach, describe, expect, it, vi } from 'vitest';

const calls = vi.hoisted(() => ({ parses: 0 }));
vi.mock('@civic-source/transformer', async (original) => {
  const actual = await original<typeof import('@civic-source/transformer')>();
  return { ...actual, parseUslmXml: (...args: Parameters<typeof actual.parseUslmXml>) => {
    calls.parses++;
    return actual.parseUslmXml(...args);
  } };
});
import { prepareAuditTitleWindows, prepareSourceCorrection, type AuditProducerWindow } from '../lib/source-correction-candidate.js';
import { auditJson, auditSha } from '../lib/source-audit-io.js';
import { main } from '../prepare-source-correction-windows.js';

const hash = (value: Buffer|string) => createHash('sha256').update(value).digest('hex');
const generatedAt = '2026-12-24T00:00:00.000Z';
const section = (n: number) => `<section identifier="/us/usc/t18/s${n}" id="owner${n}"><num value="${n}">${n}</num><heading>Invented heading ${n}</heading><content>Invented body ${n}.</content></section>`;
const xml = (count: number, duplicate?: number) => Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"><meta><docPublicationName>Online@119-162not155</docPublicationName></meta><main><title identifier="/us/usc/t18"><num value="18">18</num><heading>Invented title</heading><chapter identifier="/us/usc/t18/ch2"><num value="2">2</num><heading>Invented chapter</heading>${Array.from({length:count},(_,i)=>section(i+1)).join('')}${duplicate ? section(duplicate) : ''}</chapter></title></main></uscDoc>`);
const window = (index: number, sections: string[]): AuditProducerWindow => ({ name: `batch-${String(index).padStart(4,'0')}`, sections });
let dirs: string[] = [];
afterEach(async () => { for(const p of dirs) await rm(p,{recursive:true,force:true}); dirs=[]; });
async function fixture(data:Buffer) {
  const root=await mkdtemp(join(tmpdir(),'civic-title-producer-invented-'));dirs.push(root);
  await writeFile(join(root,'input.xml'),data,{mode:0o600,flag:'wx'});
  return { root, sourceXml:join(root,'input.xml'), expectedSha256:hash(data), sourceBytes:data.length, title:'18',
    releaseLabel:'PL 119-162not155', generatedAt, maxCandidateBytes:1024**3 };
}
async function bytes(root:string):Promise<Map<string,Buffer>> {
  const results=new Map<string,Buffer>();
  async function visit(p:string, prefix:string) {
    for (const e of await readdir(p,{withFileTypes:true})) {
      const path=join(p,e.name), relative=prefix+e.name;
      if (e.isDirectory()) await visit(path,relative+'/');
      else { expect(e.isFile()).toBe(true); results.set(relative,await readFile(path)); }
    }
  }
  await visit(root,'');return results;
}

describe('one-title opt-in producer exact per-window bytes',()=>{
  it('one parse for three actual physical windows, exact old bounded producer bytes and held rows',async()=>{
    const data=xml(201,101), shared=await fixture(data), old=await fixture(data);
    const sections=Array.from({length:202},(_,i)=>String(i+1));
    const windows=[window(0,sections.slice(0,100)),window(1,sections.slice(100,200)),window(2,sections.slice(200))];
    calls.parses=0;
    const started=performance.now();
    const results=await prepareAuditTitleWindows({...shared,windows});
    const newMs=performance.now()-started;
    expect(calls.parses).toBe(1);
    calls.parses=0;const oldStart=performance.now();
    for(const w of windows) {
      const r=await prepareSourceCorrection({...old,sections:w.sections,outputDirectory:join(old.root,w.name+'-candidate'),purpose:'bounded-audit-aggregate-v2'});
      expect(r.ok).toBe(true);
    }
    const oldMs=performance.now()-oldStart;expect(calls.parses).toBe(6);
    expect(results.map(r=>r.name)).toEqual(windows.map(w=>w.name));
    for(const w of windows) {
      const a=await bytes(join(shared.root,w.name+'-candidate')), b=await bytes(join(old.root,w.name+'-candidate'));
      expect([...a.keys()].sort()).toEqual([...b.keys()].sort());
      for(const [k,v] of a) expect(v.equals(b.get(k)!)).toBe(true);
      const result=results.find(r=>r.name===w.name)!;
      expect(result.manifestSha256).toBe(hash(a.get('candidate-manifest.json')!));
      expect(result.bytes).toBe([...a.values()].reduce((n,v)=>n+v.length,0));
    }
    const m1=JSON.parse((await readFile(join(shared.root,'batch-0001-candidate/candidate-manifest.json'))).toString());
    const m2=JSON.parse((await readFile(join(shared.root,'batch-0002-candidate/candidate-manifest.json'))).toString());
    expect(m1.heldSections).toEqual([{section:'101',reason:'owner-ambiguous'}]);
    expect(m2.heldSections).toEqual([{section:'202',reason:'owner-not-emitted'}]);
    console.log(JSON.stringify({inventedSections:202,windowCount:3,newMs:Math.round(newMs),oldMs:Math.round(oldMs),parseCallsNew:1,parseCallsOld:6,combinedProcessPeakRssBytes:process.resourceUsage().maxRSS*1024}));
  },30000);

  it('rejects coherent invalid window scope, source pin/width and quota before candidate output',async()=>{
    const options=await fixture(xml(2));
    for(const delta of [
      {windows:[window(0,['1']),window(1,['1'])]},
      {windows:[window(1,['2']),window(0,['1'])]},
      {windows:[window(0,['1'])],expectedSha256:'0'.repeat(64)},
      {windows:[window(0,['1'])],sourceBytes:options.sourceBytes+1},
      {windows:[window(0,['1'])],maxCandidateBytes:1},
      {windows:[{...window(0,['1']),footnotesSha256:'0'.repeat(64)}]},
      {windows:[{...window(0,['1']),footnotesSha256:'x'}]},
    ]) {
      await expect(prepareAuditTitleWindows({...options,...delta})).rejects.toThrow();
      expect(await readdir(options.root)).toEqual(['input.xml']);
    }
  });

  it('rejects a coherently pinned footnote sidecar belonging to a different window',async()=>{
    const options=await fixture(xml(2));
    const row={ownerIdentifier:'/us/usc/t18/s2',publisherId:'owner2',parentPublisherId:'owner2',contentPath:[2,0],
      profile:'paragraph-date-stat',noteId:'fn2',marker:'1',occurrenceLocator:'/us/usc/t18/s2/content[3]/p[1]/ref[1]'};
    const raw=auditJson({schemaVersion:'usct.audit-footnote-plan/v1',sourceSha:options.expectedSha256,edition:options.releaseLabel,rows:[row]});
    await writeFile(join(options.root,'batch-0000-footnotes.json'),raw,{mode:0o600,flag:'wx'});
    calls.parses=0;
    await expect(prepareAuditTitleWindows({...options,windows:[{...window(0,['1']),footnotesSha256:auditSha(raw)}]})).rejects.toThrow('unselected');
    expect(calls.parses).toBe(0);
    expect((await readdir(options.root)).sort()).toEqual(['batch-0000-footnotes.json','input.xml']);
  });

  it('holds the same explicit DTD/entity exclusion before any optimized output',async()=>{
    const data=Buffer.from(xml(2).toString().replace('?><uscDoc','?><!DOCTYPE uscDoc [<!ENTITY x "invented">]><uscDoc'));
    const options=await fixture(data);
    await expect(prepareAuditTitleWindows({...options,windows:[window(0,['1'])]})).rejects.toThrow('DTD and entity declarations');
    expect(await readdir(options.root)).toEqual(['input.xml']);
  });

  it('late quota failure retains prior private window but cannot return completion',async()=>{
    const options=await fixture(xml(2));
    await expect(prepareAuditTitleWindows({...options,windows:[window(0,['1']),window(1,['2'])],maxCandidateBytes:4*1024**2})).rejects.toThrow();
    expect((await readdir(options.root)).sort()).toEqual(['batch-0000-candidate','input.xml']);
  });

  it('actual fixed CLI plan pin, one small window exact receipt, no arbitrary output path',async()=>{
    const options=await fixture(xml(1));
    const plan=auditJson({schemaVersion:'usct.private-audit-title-producer-plan/v1',sourceSha:options.expectedSha256,
      sourceBytes:options.sourceBytes,title:options.title,releaseLabel:options.releaseLabel,generatedAt,windows:[window(0,['1'])],
      maxCandidateBytes:options.maxCandidateBytes});
    await writeFile(join(options.root,'title-producer-plan.json'),plan,{flag:'wx',mode:0o600});
    expect(await main([options.root,'0'.repeat(64)])).toBe(1);
    expect((await readdir(options.root)).sort()).toEqual(['input.xml','title-producer-plan.json']);
    const run = spawnSync(process.execPath,['--import','tsx',resolve('scripts/prepare-source-correction-windows.ts'),options.root,auditSha(plan)],
      {encoding:'utf8',timeout:30000,maxBuffer:2*1024**2});
    expect(run.status,run.stderr).toBe(0);
    expect(run.stderr).toBe('');
    // Real parser logs exist but are not the completion receipt.
    expect(run.stdout).toContain('"component":"parser"');
    expect(run.stdout).not.toContain('planSha256');
    const raw=await readFile(join(options.root,'title-producer-result/receipt.json'),'utf8');
    const out=JSON.parse(raw);
    expect(raw).toBe(auditJson(out));
    expect(out.planSha256).toBe(auditSha(plan));expect(out.candidateOnly).toBe(true);expect(out.releaseAuthority).toBe(false);
    expect(out.windows[0].manifestSha256).toBe(hash(await readFile(join(options.root,'batch-0000-candidate/candidate-manifest.json'))));
  });
  it.each([4,102])('actual cold aggregate CLI parity (%i invented distinct sections)',async(count)=>{
    let raw=xml(count,count>100?101:undefined).toString().replace(/<num value="(\d+)">(\d+)<\/num>/g,'<num value="$1">$2.</num>');
    const pub='id00000000-0000-0000-0000-000000000001';
    const plain='Signed ____name_ end.';
    if(count===4){
      raw=raw.replace('id="owner1"',`id="${pub}"`).replace('Invented body 1.',plain);
      for(const [n,label] of [[2,'32A'],[3,'34AB'],[4,'0']] as const){
        raw=raw.replace(`<section identifier="/us/usc/t18/s${n}" id="owner${n}"><num value="${n}">${n}.</num>`,
          `<section identifier="/us/usc/t18/s${label}" id="owner${n}"><num value="${label}">${label}.</num>`);
      }
    }
    const options=await fixture(Buffer.from(raw));
    const archive=join(options.root,'archive.zip');
    const crc=execFileSync('python3',['-c','import sys,zipfile,zlib\nb=open(sys.argv[1],"rb").read()\nwith zipfile.ZipFile(sys.argv[2],"x") as z:z.writestr("usc18.xml",b);z.writestr("usc54.xml",b"invented control")\nprint(f"{zlib.crc32(b):08x}")',options.sourceXml,archive],{encoding:'utf8'}).trim();
    const zip=await readFile(archive);
    const inventory=join(options.root,'inventory.json');
    await writeFile(inventory,JSON.stringify({schemaVersion:'usct.retained-source-inventory/v2',title:'18',releaseLabel:options.releaseLabel,
      archive:{url:'https://uscode.house.gov/download/releasepoints/us/pl/119/162not155/xml_uscAll@119-162not155.zip',sha256:hash(zip),byteLength:zip.length},
      member:{name:'usc18.xml',sha256:options.expectedSha256,byteLength:options.sourceBytes},
      listing:{url:'https://uscode.house.gov/download.html',sha256:hash('invented listing'),byteLength:16},
      selection:{archiveEntries:2,memberCrc32:crc}}));
    const repo=join(options.root,'data');await mkdir(repo);
    execFileSync('git',['init','--quiet',repo]);
    execFileSync('git',['-C',repo,'-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','commit.gpgsign=false','commit','--allow-empty','--quiet','-m','invented empty fixture']);
    const ref=execFileSync('git',['-C',repo,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
    function run(name:string,opt:boolean,extra:string[]=[]) {
      return spawnSync(process.execPath,['--import','tsx',resolve('scripts/audit-source-correction.ts'),
        '--inventory',inventory,'--archive',archive,'--data-repo',repo,'--accepted-ref',ref,'--generated-at',generatedAt,
        '--output',join(options.root,name),'--all',...(opt?['--title-producer']:[]),...extra],
        {encoding:'utf8',timeout:120000,maxBuffer:2*1024**2});
    }
    const old=run('old',false),next=run('next',true);
    expect(old.status,old.stderr).toBe(count>100?1:0);
    expect(next.status,next.stderr).toBe(old.status);
    expect(next.stderr).toBe('');
    const prior=await readFile(join(options.root,'old/audit-manifest.json'));
    const after=await readFile(join(options.root,'next/audit-manifest.json'));
    expect(after.equals(prior)).toBe(true);
    expect(JSON.parse(next.stdout)).toEqual(JSON.parse(old.stdout));
    const manifest=JSON.parse(after.toString());
    expect(manifest).toMatchObject({selectedFragmentQualified:count<=100,operationalFailures:false,publisherAcquisitionVerified:false,
      dataAccepted:false,buildCompleted:false,deploymentVerified:false});
    expect(manifest.batches).toHaveLength(count>100?2:1);
    expect(manifest.records).toHaveLength(count>100?count+1:count);
    if(count>100) expect(manifest.records.filter((row:{classification:string})=>row.classification==='identity_unresolved')).toHaveLength(2);
    const receipt=JSON.parse(await readFile(join(options.root,'next/title-producer-result/receipt.json'),'utf8'));
    expect(receipt.windows).toHaveLength(manifest.batches.length);
    expect(await readFile(join(options.root,'next/title-producer.stdout.txt'),'utf8')).toContain('"component":"parser"');
    if(count===4){
      const row=manifest.records.find((r:{section:string})=>r.section==='1');
      expect(row).toMatchObject({candidatePass:true,candidateWitness:{pass:true},operativeBlank:{ownerIdentifier:'/us/usc/t18/s1',publisherId:pub,path:[2],textSha256:hash(plain),blankWidths:[4,1]}});
      for(const label of ['32A','34AB','0'])expect(manifest.records.find((r:{section:string})=>r.section===label)).toMatchObject({candidatePass:true});
      expect(manifest.records.filter((r:{operativeBlank?:unknown})=>r.operativeBlank)).toHaveLength(1);
      expect(await readFile(join(options.root,'next/records/1-candidate.html'),'utf8')).toContain(plain);
      const blankPlan=await readFile(join(options.root,'next/batch-0000-operative-blanks.json'),'utf8');
      const plan=JSON.parse(blankPlan);
      expect(plan.rows).toEqual([row.operativeBlank]);
      const titlePlan=JSON.parse(await readFile(join(options.root,'next/title-producer-plan.json'),'utf8'));
      expect(titlePlan.windows[0].operativeBlanksSha256).toBe(hash(blankPlan));
      const resumed=run('resumed',false,['--resume-from',join(options.root,'old'),'--resume-sha256',hash(prior)]);
      expect(resumed.status,resumed.stderr).toBe(0);
      expect(await readFile(join(options.root,'resumed/audit-manifest.json'),'utf8')).toBe(prior.toString('utf8'));
      expect(JSON.parse(await readFile(join(options.root,'resumed/audit-operation.json'),'utf8')).reusedCandidates).toBe(4);
      const direct={...options,sections:['1'],purpose:'bounded-audit-aggregate-v2' as const,outputDirectory:join(options.root,'no-plan')};
      const uncorrected=await prepareSourceCorrection(direct);expect(uncorrected.ok).toBe(true);
      if(uncorrected.ok)expect(await readFile(join(direct.outputDirectory,uncorrected.value.files[0]!.path),'utf8')).toContain(plain);
      const foreign=auditJson({...plan,rows:[{...row.operativeBlank,ownerIdentifier:'/us/usc/t18/s2'}]});
      const badPath=join(options.root,'foreign-plan.json');await writeFile(badPath,foreign,{flag:'wx'});
      const wrong=await prepareSourceCorrection({...direct,outputDirectory:join(options.root,'wrong'),operativeBlankPlan:{path:badPath,sha256:hash(foreign)}});
      expect(wrong.ok).toBe(false);
      const stale=await prepareSourceCorrection({...direct,outputDirectory:join(options.root,'stale'),operativeBlankPlan:{path:join(options.root,'next/batch-0000-operative-blanks.json'),sha256:'0'.repeat(64)}});
      expect(stale.ok).toBe(false);
      for(const [label,altered] of [['status',raw.replace(`id="${pub}"`,`id="${pub}" status="active"`)],['mixed',raw.replace('</content></section>','</content><notes><note>Other _ text.</note></notes></section>')]] as const){
        const held=await fixture(Buffer.from(altered));
        const coherent=auditJson({...plan,sourceSha:held.expectedSha256});
        const path=join(held.root,'plan.json');await writeFile(path,coherent,{flag:'wx'});
        const candidate=await prepareSourceCorrection({...held,sections:['1'],purpose:'bounded-audit-aggregate-v2',outputDirectory:join(held.root,label),operativeBlankPlan:{path,sha256:hash(coherent)}});
        expect(candidate.ok).toBe(true);
        if(candidate.ok)expect(candidate.value.heldSections).toEqual([{section:'1',reason:'owner-not-emitted'}]);
      }
    }
    expect(execFileSync('git',['-C',repo,'status','--porcelain'],{encoding:'utf8'})).toBe('');
  },260000);
  it('explicit accepted Git window reader keeps actual invented CLI witnesses and canonical payload parity',async()=>{
    const count=102;
    const options=await fixture(Buffer.from(xml(count).toString().replace(/<num value="(\d+)">(\d+)<\/num>/g,'<num value="$1">$2.</num>')));
    const archive=join(options.root,'archive.zip');
    const crc=execFileSync('python3',['-c','import sys,zipfile,zlib\nb=open(sys.argv[1],"rb").read()\nwith zipfile.ZipFile(sys.argv[2],"x") as z:z.writestr("usc18.xml",b);z.writestr("usc54.xml",b"invented control")\nprint(f"{zlib.crc32(b):08x}")',options.sourceXml,archive],{encoding:'utf8'}).trim();
    const zip=await readFile(archive),inventory=join(options.root,'inventory.json');
    await writeFile(inventory,JSON.stringify({schemaVersion:'usct.retained-source-inventory/v2',title:'18',releaseLabel:options.releaseLabel,
      archive:{url:'https://uscode.house.gov/download/releasepoints/us/pl/119/162not155/xml_uscAll@119-162not155.zip',sha256:hash(zip),byteLength:zip.length},
      member:{name:'usc18.xml',sha256:options.expectedSha256,byteLength:options.sourceBytes},
      listing:{url:'https://uscode.house.gov/download.html',sha256:hash('invented listing'),byteLength:16},selection:{archiveEntries:2,memberCrc32:crc}}));
    const repo=join(options.root,'data');await mkdir(repo);
    execFileSync('git',['init','--quiet',repo]);
    const stored=new Map([1,101].map(n=>[String(n),Buffer.from(`---\ncurrent_through: "PL 119-162not155"\n---\n\nInvented body ${n}.\n`)]));
    const folder=join(repo,'statutes/title-18/chapter-2');await mkdir(folder,{recursive:true});
    for(const [n,b] of stored)await writeFile(join(folder,`section-${n}.md`),b,{flag:'wx'});
    execFileSync('git',['-C',repo,'add','--all']);
    execFileSync('git',['-C',repo,'-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','commit.gpgsign=false','commit','--quiet','-m','invented stored fixture']);
    const ref=execFileSync('git',['-C',repo,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
    const run=(name:string,args:string[])=>spawnSync(process.execPath,['--import','tsx',resolve('scripts/audit-source-correction.ts'),
      '--inventory',inventory,'--archive',archive,'--data-repo',repo,'--accepted-ref',ref,'--generated-at',generatedAt,
      '--output',join(options.root,name),...args],{encoding:'utf8',timeout:120000,maxBuffer:2*1024**2});
    const old=run('old-git',['--all','--title-producer']),batched=run('batch-git',['--all','--title-producer','--accepted-git-batch']);
    expect([0,1]).toContain(old.status);expect(batched.status,batched.stderr).toBe(old.status);expect(batched.stderr).toBe('');
    const oldManifest=JSON.parse(await readFile(join(options.root,'old-git/audit-manifest.json'),'utf8'));
    const newManifest=JSON.parse(await readFile(join(options.root,'batch-git/audit-manifest.json'),'utf8'));
    expect(oldManifest.operationalFailures).toBe(false);expect(newManifest.operationalFailures).toBe(false);
    expect(newManifest.recipe.acceptedGitReadProfile).toBe('git-object-batch/v1');
    expect(newManifest.scope.acceptedGitReadProfile).toBe('git-object-batch/v1');
    expect(oldManifest.recipe).not.toHaveProperty('acceptedGitReadProfile');expect(oldManifest.scope).not.toHaveProperty('acceptedGitReadProfile');
    const {sha256:oldSha,...oldRecipe}=oldManifest.recipe,{sha256:newSha,acceptedGitReadProfile,...newRecipe}=newManifest.recipe;
    expect(oldSha).toBe(hash(JSON.stringify(oldRecipe)));expect(newSha).toBe(hash(JSON.stringify({ ...newManifest.recipe,sha256:undefined })));
    expect(newSha).not.toBe(oldSha);
    expect(acceptedGitReadProfile).toBe('git-object-batch/v1');
    const helper='scripts/lib/source-audit-accepted-batch.ts';
    expect(newRecipe.files[helper]).toBe(hash(await readFile(resolve(helper))));
    delete newRecipe.files[helper];expect(newRecipe).toEqual(oldRecipe);
    expect(newManifest.records).toHaveLength(count);expect(oldManifest.records).toHaveLength(count);
    for(const [i,oldRow] of oldManifest.records.entries()){
      const {stagingKey:oldKey,...a}=oldRow,{stagingKey:newKey,...b}=newManifest.records[i];
      expect(newKey).not.toBe(oldKey);expect(b).toEqual(a);
      expect(a.storedSha256).toBe(stored.has(a.section)?hash(stored.get(a.section)!):null);
      if(stored.has(a.section))expect(a.storedWitness).not.toBeNull();
    }
    const {recipe:_ar,scope:oldScope,records:_ao,...a}=oldManifest;
    const {recipe:_br,scope:{acceptedGitReadProfile:_bp,...newScope},records:_bo,...b}=newManifest;
    expect(newScope).toEqual(oldScope);expect(b).toEqual(a); // all canonical payload/transport hashes exact
    for(const [i,records] of [100,2].entries()){
      const file=`batch-${String(i).padStart(4,'0')}-phase-metrics.json`;
      const prior=JSON.parse(await readFile(join(options.root,'old-git',file),'utf8'));
      const next=JSON.parse(await readFile(join(options.root,'batch-git',file),'utf8'));
      expect(prior.schema).toBe('usct.private-source-audit-phase-metrics/v1');
      expect(prior.rows.filter((row:{phase:string})=>row.phase==='accepted-git')).toHaveLength(records);
      expect(next).toMatchObject({schema:'usct.private-source-audit-phase-metrics/v2',completed:true,acceptedGitReadProfile:'git-object-batch/v1',releaseAuthority:false});
      const aggregate=next.rows.filter((row:{phase:string})=>row.phase==='accepted-git-window');
      expect(aggregate).toHaveLength(1);expect(next.rows[0]).toBe(aggregate[0]);
      expect(aggregate[0]).toMatchObject({section:null,lane:null,inputBytes:null,outputBytes:stored.get(i===0?'1':'101')!.length,
        records,presentRecords:1,gitInvocations:3});
      expect(aggregate[0].elapsedMs).toBeGreaterThanOrEqual(0);
      expect(next.rows.some((row:{phase:string})=>row.phase==='accepted-git')).toBe(false);
    }
    for(const [name,args] of [['no-title',['--all','--accepted-git-batch']],['resume',['--all','--title-producer','--accepted-git-batch','--resume-from',join(options.root,'old-git'),'--resume-sha256',hash(auditJson(oldManifest))]]] as const){
      const held=run(name,[...args]);expect(held.status).toBe(2);expect(held.stderr).toContain('Accepted Git batch requires cold');
      expect(await readdir(options.root)).not.toContain(name);
    }
    const reverse=run('reverse-resume',['--all','--resume-from',join(options.root,'batch-git'),'--resume-sha256',hash(await readFile(join(options.root,'batch-git/audit-manifest.json')))]);
    expect(reverse.status).toBe(2);expect(reverse.stderr).toContain('Accepted Git batch report is not resumable');
    expect(await readdir(options.root)).not.toContain('reverse-resume');
    expect(execFileSync('git',['-C',repo,'status','--porcelain'],{encoding:'utf8'})).toBe('');
  },260000);
});
