/** Actual invented cold title producer integration; no publisher source or data. */
import { createHash } from 'node:crypto';
import { execFileSync,spawnSync } from 'node:child_process';
import { mkdtemp,mkdir,readFile,readdir,rm,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join,resolve } from 'node:path';
import { expect,it } from 'vitest';
const H=(v:string|Buffer)=>createHash('sha256').update(v).digest('hex');
it('binds source-owned brackets to exact ordinary title windows and independent witness, preserving old no-glyph bytes',async()=>{
  const root=await mkdtemp(join(tmpdir(),'invented-literal-bracket-cli-'));
  try{
    const rows=Array.from({length:101},(_,i)=>{
      const n=i+1;
      const body=n===1?'<content>Literal [reference](not-a-link) and [ordinary].</content><subsection identifier="/us/usc/t18/s1/a"><num>(a)</num><content>List [literal].</content></subsection><sourceCredit>(<ref href="/us/pl/119/1">Pub. L. 119–1</ref>.)</sourceCredit><notes><note topic="general"><p>Invented note [literal].</p></note></notes>'
        :n===3?'<content>[eligible] <unknown>plain unqualified text</unknown>.</content>':n===101?'<content>Second window [literal].</content>':'<content>Unchanged invented plain body.</content>';
      return `<section identifier="/us/usc/t18/s${n}"><num>${n}.</num><heading>Invented heading</heading>${body}</section>`;
    }).join('');
    const source='<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"><meta><docPublicationName>Online@120-1</docPublicationName></meta><main><title identifier="/us/usc/t18"><num>18</num><chapter identifier="/us/usc/t18/ch1"><num>1</num>'+rows+'</chapter></title></main></uscDoc>';
    const input=join(root,'invented.xml'),archive=join(root,'invented.zip'),inventory=join(root,'inventory.json');
    await writeFile(input,source);
    const crc=execFileSync('python3',['-B','-c','import sys,zipfile,zlib\nb=open(sys.argv[1],"rb").read()\nwith zipfile.ZipFile(sys.argv[2],"x",compression=zipfile.ZIP_DEFLATED) as z:z.writestr("usc18.xml",b);z.writestr("usc54.xml",b"invented control")\nprint(f"{zlib.crc32(b):08x}")',input,archive],{encoding:'utf8'}).trim();
    const zip=await readFile(archive);
    await writeFile(inventory,JSON.stringify({schemaVersion:'usct.retained-source-inventory/v2',title:'18',releaseLabel:'PL 120-1',
      archive:{url:'https://uscode.house.gov/download/releasepoints/us/pl/120/1/xml_uscAll@120-1.zip',sha256:H(zip),byteLength:zip.length},
      member:{name:'usc18.xml',sha256:H(source),byteLength:Buffer.byteLength(source)},
      listing:{url:'https://uscode.house.gov/download.html',sha256:H('invented listing'),byteLength:16},selection:{archiveEntries:2,memberCrc32:crc}}));
    const repo=join(root,'data');await mkdir(repo);
    execFileSync('git',['init','--quiet',repo]);const accepted=join(repo,'statutes/title-18/chapter-1');await mkdir(accepted,{recursive:true});
    await writeFile(join(accepted,'section-2.md'),'---\ncurrent_through: PL 120-1\n---\n# 2. Invented heading\n\nUnchanged invented plain body.\n');
    execFileSync('git',['-C',repo,'add','.']);execFileSync('git',['-C',repo,'-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','commit.gpgsign=false','commit','--quiet','-m','invented']);
    const ref=execFileSync('git',['-C',repo,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
    const run=(name:string,scope:string[],extra:string[])=>spawnSync(process.execPath,['--import','tsx',resolve('scripts/audit-source-correction.ts'),
      '--inventory',inventory,'--archive',archive,'--data-repo',repo,'--accepted-ref',ref,'--generated-at','2026-12-24T00:00:00.000Z','--output',join(root,name),...scope,...extra],{encoding:'utf8',timeout:120000,maxBuffer:2*1024**2});
    const scope=['--all','--title-producer','--literal-candidate-ordinary'];
    const old=run('old',scope,[]),fresh=run('projected',scope,['--literal-source-brackets']);
    expect([0,1]).toContain(old.status);expect(fresh.status,fresh.stdout+fresh.stderr).toBe(1);
    const priorRaw=await readFile(join(root,'old/audit-manifest.json')),raw=await readFile(join(root,'projected/audit-manifest.json'));
    const a=JSON.parse(priorRaw.toString('utf8')),b=JSON.parse(raw.toString('utf8'));
    expect(b.sourceInventory).toEqual(a.sourceInventory);expect(b.recipe.literalBracketProjectionProfile).toBe('source-owned-literal-brackets/v1');expect(a.recipe.literalBracketProjectionProfile).toBeUndefined();
    expect(b.scope.literalBracketProjectionProfile).toBe(b.recipe.literalBracketProjectionProfile);expect(b.recipe.files['scripts/lib/source-audit-literal-brackets.ts']).toMatch(/^[a-f0-9]{64}$/);
    expect(b.batches).toHaveLength(2);expect(b.records).toHaveLength(101);
    const row=(section:string)=>b.records.find((x:{section:string})=>x.section===section);
    expect(row('1').candidateWitness.pass).toBe(true);expect(row('101').candidateWitness.pass).toBe(true);
    expect(row('1').candidateLiteralBracketProjection).toMatchObject({profile:'source-owned-literal-brackets/v1',glyphs:8,independentWitnessPass:true});
    expect(row('101').candidateLiteralBracketProjection).toMatchObject({profile:'source-owned-literal-brackets/v1',glyphs:2,independentWitnessPass:true});
    expect(row('2').candidateLiteralBracketProjection).toBeUndefined();
    expect(row('3')).toMatchObject({classification:'producer_held',candidatePass:false,candidateWitness:null});expect(row('3').candidateLiteralBracketProjection).toBeUndefined();
    for(const batch of b.batches)expect(batch.candidate.literalBracketProfile).toBe(b.recipe.literalBracketProjectionProfile);
    const marker=b.batches[0].candidate.files.find((x:{section:string})=>x.section==='1').literalBracketProjection;
    expect(row('1').candidateLiteralBracketProjection).toEqual({...marker,independentWitnessPass:true});
    expect(b.batches[0].candidate.files.find((x:{section:string})=>x.section==='2').literalBracketProjection).toBeUndefined();
    const plan=JSON.parse(await readFile(join(root,'projected/title-producer-plan.json'),'utf8'));
    expect(plan.literalBracketProfile).toBe(b.recipe.literalBracketProjectionProfile);expect(plan.windows.map((w:{literalBracketSections:string[]})=>w.literalBracketSections.length)).toEqual([100,1]);
    const p2='batch-0000-candidate/statutes/title-18/chapter-1/section-2.md';
    expect((await readFile(join(root,'projected',p2))).equals(await readFile(join(root,'old',p2)))).toBe(true);
    expect((await readFile(join(root,'projected/records/2-stored.html'))).equals(await readFile(join(root,'old/records/2-stored.html')))).toBe(true);
    const html=await readFile(join(root,'projected/records/1-candidate.html'),'utf8');
    expect(html).toContain('[reference](not-a-link)');expect(html).not.toContain('href="not-a-link"');expect(html).toContain('govinfo.gov/link/plaw/119/public/1');expect(html).toContain('id="subsec-a"');expect(html).toContain('Invented note [literal].');
    expect(b).toMatchObject({publisherAcquisitionVerified:false,dataAccepted:false,buildCompleted:false,deploymentVerified:false});
    expect(run('reverse-resume',['--sections','2'],['--resume-from',join(root,'projected'),'--resume-sha256',H(raw)]).status).toBe(2);
    expect(run('bad-scope',['--all','--title-producer'],['--literal-source-brackets']).status).toBe(2);
    expect(run('sharded-held',scope,['--literal-source-brackets','--sharded-report']).status).toBe(2);
    expect(await readdir(root)).not.toContain('sharded-held');expect(await readdir(root)).not.toContain('bad-scope');
  }finally{await rm(root,{recursive:true,force:true});}
},300000);
