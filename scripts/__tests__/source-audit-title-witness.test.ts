/** Real private CLI parity, invented native title and accepted Git only. */
import { createHash } from 'node:crypto';
import { execFileSync,spawnSync } from 'node:child_process';
import { mkdtemp,mkdir,readFile,lstat,readdir,rm,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join,resolve } from 'node:path';
import { expect,it } from 'vitest';
import { auditTransport } from '../lib/source-audit-transport.js';

const H=(v:string|Buffer)=>createHash('sha256').update(v).digest('hex');
it('uses one retained title witness for ordered candidate and stored windows without changing old witness bytes',async()=>{
  const root=await mkdtemp(join(tmpdir(),'invented-title-witness-cli-'));
  try{
    const sections=Array.from({length:101},(_,i)=>`<section identifier="/us/usc/t18/s${i+1}"><num>${i+1}.</num><heading>Invented heading</heading><content>Invented body.</content></section>`).join('');
    const xml='<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"><meta><docPublicationName>Online@120-1</docPublicationName></meta><main><title identifier="/us/usc/t18"><num>18</num><chapter identifier="/us/usc/t18/ch1"><num>1</num>'+sections+
      '<section identifier="/us/usc/t18/s102-103"><num>102-103.</num><content>Invented grouped held.</content></section></chapter></title></main></uscDoc>';
    const input=join(root,'invented.xml'),archive=join(root,'invented.zip'),inventory=join(root,'inventory.json');
    await writeFile(input,xml);
    const crc=execFileSync('python3',['-B','-c','import sys,zipfile,zlib\nb=open(sys.argv[1],"rb").read()\nwith zipfile.ZipFile(sys.argv[2],"x",compression=zipfile.ZIP_DEFLATED) as z:z.writestr("usc18.xml",b);z.writestr("usc54.xml",b"invented control")\nprint(f"{zlib.crc32(b):08x}")',input,archive],{encoding:'utf8'}).trim();
    const zip=await readFile(archive);
    await writeFile(inventory,JSON.stringify({schemaVersion:'usct.retained-source-inventory/v2',title:'18',releaseLabel:'PL 120-1',
      archive:{url:'https://uscode.house.gov/download/releasepoints/us/pl/120/1/xml_uscAll@120-1.zip',sha256:H(zip),byteLength:zip.length},
      member:{name:'usc18.xml',sha256:H(xml),byteLength:Buffer.byteLength(xml)},
      listing:{url:'https://uscode.house.gov/download.html',sha256:H('invented listing'),byteLength:16},selection:{archiveEntries:2,memberCrc32:crc}}));
    const repo=join(root,'data');await mkdir(repo);
    execFileSync('git',['init','--quiet',repo]);
    const accepted=join(repo,'statutes/title-18/chapter-1');
    await mkdir(accepted,{recursive:true});
    await writeFile(join(accepted,'section-1.md'),'---\ncurrent_through: PL 120-1\n---\n# 1. Invented heading\n\nInvented body.\n');
    await writeFile(join(accepted,'section-101.md'),'---\ncurrent_through: PL 120-1\n---\n# 101. Invented heading\n\nDifferent invented body.\n');
    execFileSync('git',['-C',repo,'add','.']);
    execFileSync('git',['-C',repo,'-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','commit.gpgsign=false','commit','--quiet','-m','invented']);
    const ref=execFileSync('git',['-C',repo,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
    const s=await lstat(archive,{bigint:true}),stamp=[s.dev,s.ino,s.mode,s.uid,s.gid,s.nlink,s.size,s.mtimeNs,s.ctimeNs].map(String);
    const run=(name:string,extra:string[])=>spawnSync(process.execPath,['--import','tsx',resolve('scripts/audit-source-correction.ts'),
      '--inventory',inventory,'--archive',archive,'--data-repo',repo,'--accepted-ref',ref,'--generated-at','2026-12-24T00:00:00.000Z',
      '--output',join(root,name),'--all','--title-producer',...extra],{encoding:'utf8',timeout:120000,maxBuffer:2*1024**2});
    const stream=['--stream-archive-stamp',JSON.stringify(stamp)];
    const old=run('old',stream),fresh=run('once',[...stream,'--parse-once-title-witness']);
    expect([0,1]).toContain(old.status);expect(fresh.status,fresh.stdout+fresh.stderr).toBe(old.status);
    const a=JSON.parse(await readFile(join(root,'old/audit-manifest.json'),'utf8')),b=JSON.parse(await readFile(join(root,'once/audit-manifest.json'),'utf8'));
    expect(a.sourceInventory).toEqual(b.sourceInventory);expect(a.batches).toEqual(b.batches);
    const withoutStage=(row:Record<string,unknown>)=>{const copy={...row};delete copy.stagingKey;return copy;};
    expect(a.records.map(withoutStage)).toEqual(b.records.map(withoutStage));
    expect(b.records).toHaveLength(102);expect(b.records[101].classification).toBe('identity_unresolved');
    expect(b.recipe.titleWitnessProfile).toBe('prepared-source-title/v1');expect(a.recipe.titleWitnessProfile).toBeUndefined();
    expect(b.scope.titleWitnessProfile).toBe(b.recipe.titleWitnessProfile);
    const op=await readFile(join(root,'once/title-witness-operation.json')),receipt=await readFile(join(root,'once/title-witness-result/receipt.json'));
    expect(b.scope.titleWitnessOperationSha256).toBe(H(op));expect(b.scope.titleWitnessReceiptSha256).toBe(H(receipt));
    const parsed=JSON.parse(receipt.toString('utf8'));const observed=JSON.parse(op.toString('utf8'));
    expect(parsed.exitCode).toBe(observed.exitCode);expect(observed.stdout.bytes).toBe(0);expect(observed.stderr.bytes).toBe(0);
    for(const [i,n] of ['batch-0000','batch-0001'].entries()){
      const left=await readFile(join(root,'old',n+'.stdout.json')),right=await readFile(join(root,'once',n+'.stdout.json'));
      expect(right.equals(left)).toBe(true);expect((await readFile(join(root,'once/title-witness-result',n+'.stdout.json'))).equals(left)).toBe(true);
      expect(parsed.windows[i].sha256).toBe(H(left));
      const checks=JSON.parse(await readFile(join(root,'once',n+'-checks.json'),'utf8')).checks;
      expect(checks[0].id).toBe(i===0?'1-candidate':'101-candidate');expect(checks[1].id).toBe(i===0?'1-stored':'101-stored');
      expect(parsed.windows[i].checks).toBe(i===0?101:2);
    }
    const extra=new Set(b.transport.filter((p:{path:string})=>p.path.startsWith('title-witness-')||p.path.endsWith('-witness-pins.json')).map((p:{path:string})=>p.path));
    expect(b.transport.filter((p:{path:string})=>!extra.has(p.path))).toEqual(a.transport);
    expect(b).toMatchObject({publisherAcquisitionVerified:false,dataAccepted:false,buildCompleted:false,deploymentVerified:false});
    const sharded=run('sharded',[...stream,'--parse-once-title-witness','--sharded-report']);
    expect(sharded.status,sharded.stdout+sharded.stderr).toBe(fresh.status);
    const shardRoot=join(root,'sharded'),indexRaw=await readFile(join(shardRoot,'audit-report-v2-index.json'));
    const idx=JSON.parse(indexRaw.toString('utf8')),terminal=JSON.parse(sharded.stdout.trim());
    expect(terminal.indexSha256).toBe(H(indexRaw));expect(terminal.reportSchema).toBe('usct.private-sharded-source-audit/v2');
    expect(terminal.manifestSha256).toBeUndefined();expect(await readdir(shardRoot)).not.toContain('audit-manifest.json');
    expect(idx).toMatchObject({schema:'usct.private-sharded-source-audit/v2',selectedFragmentQualified:b.selectedFragmentQualified,operationalFailures:false,
      candidateOnly:true,releaseAuthority:false,publisherAcquisitionVerified:false,dataAccepted:false,buildCompleted:false,deploymentVerified:false});
    expect(idx.counts.canonical).toBe(101);expect(idx.counts.identityHeld).toBe(1);
    const recovered=[];const recoveredBatches=[];const recoveredTransport=[];
    for(const descriptor of idx.shards){
      const raw=await readFile(join(shardRoot,descriptor.path));expect(raw.length).toBe(descriptor.byteLength);expect(H(raw)).toBe(descriptor.sha256);
      const value=JSON.parse(raw.toString('utf8'));
      if(descriptor.kind==='canonical'){recovered.push(...value.records);recoveredBatches.push(value.batch);}
      else if(descriptor.kind==='identity')recovered.push(...value.records);
      else recoveredTransport.push(...value.rows);
    }
    recovered.sort((left,right)=>left.index-right.index);
    expect(recovered.map(withoutStage)).toEqual(b.records.map(withoutStage));expect(recoveredBatches).toEqual(b.batches);
    expect(recoveredTransport.filter((p:{path:string})=>!p.path.startsWith('title-witness-')&&!p.path.endsWith('-witness-pins.json')&&!['audit-source-inventory.json','audit-recipe.json','accepted-audit-inventory.json'].includes(p.path))).toEqual(a.transport);
    for(const n of ['batch-0000','batch-0001'])expect((await readFile(join(shardRoot,n+'.stdout.json'))).equals(await readFile(join(root,'once',n+'.stdout.json')))).toBe(true);
    expect(idx.header.acceptedInventorySha256).toBe(H(await readFile(join(shardRoot,'accepted-audit-inventory.json'))));
    expect(idx.header.sourceInventorySha256).toBe(H(await readFile(join(shardRoot,'audit-source-inventory.json'))));
    const recipeRaw=await readFile(join(shardRoot,'audit-recipe.json'));expect(idx.header.recipeFileSha256).toBe(H(recipeRaw));
    const recipe=JSON.parse(recipeRaw.toString('utf8'));
    expect(recipe.reportProfile).toBe('sharded-title-report/v2');expect(idx.header.recipeSha256).toBe(recipe.sha256);
    const gitProfile=run('sharded-git',[...stream,'--parse-once-title-witness','--sharded-report','--accepted-git-batch']);
    expect(gitProfile.status,gitProfile.stdout+gitProfile.stderr).toBe(sharded.status);
    const gitRoot=join(root,'sharded-git'),gitIndexRaw=await readFile(join(gitRoot,'audit-report-v2-index.json'));
    const gitIndex=JSON.parse(gitIndexRaw.toString('utf8'));expect(JSON.parse(gitProfile.stdout.trim()).indexSha256).toBe(H(gitIndexRaw));
    expect(gitIndex.header.acceptedGitReadProfile).toBe('git-object-batch/v1');expect(idx.header.acceptedGitReadProfile).toBeUndefined();
    expect(gitIndex.counts).toEqual(idx.counts);
    const gitRecipe=JSON.parse(await readFile(join(gitRoot,'audit-recipe.json'),'utf8'));
    expect(gitRecipe.acceptedGitReadProfile).toBe('git-object-batch/v1');expect(gitRecipe.files['scripts/lib/source-audit-accepted-batch.ts']).toMatch(/^[a-f0-9]{64}$/);
    expect(recipe.files['scripts/lib/source-audit-accepted-batch.ts']).toBeUndefined();
    const gitRows=[];const gitBatches=[];const gitTransport=[];
    for(const descriptor of gitIndex.shards){
      const raw=await readFile(join(gitRoot,descriptor.path));expect(raw.length).toBe(descriptor.byteLength);expect(H(raw)).toBe(descriptor.sha256);
      const value=JSON.parse(raw.toString('utf8'));
      if(descriptor.kind==='canonical'){gitRows.push(...value.records);gitBatches.push(value.batch);}
      else if(descriptor.kind==='identity')gitRows.push(...value.records);
      else gitTransport.push(...value.rows);
    }
    gitRows.sort((left,right)=>left.index-right.index);expect(gitRows.map(withoutStage)).toEqual(recovered.map(withoutStage));expect(gitBatches).toEqual(recoveredBatches);
    const oldCanonical=(p:{path:string})=>!p.path.startsWith('title-witness-')&&!p.path.endsWith('-witness-pins.json')&&!['audit-source-inventory.json','audit-recipe.json','accepted-audit-inventory.json'].includes(p.path);
    expect(gitTransport.filter(oldCanonical)).toEqual(a.transport);
    for(const [i,n] of ['batch-0000','batch-0001'].entries()){
      expect((await readFile(join(gitRoot,n+'.stdout.json'))).equals(await readFile(join(shardRoot,n+'.stdout.json')))).toBe(true);
      const metrics=JSON.parse(await readFile(join(gitRoot,n+'-phase-metrics.json'),'utf8'));
      expect(metrics).toMatchObject({schema:'usct.private-source-audit-phase-metrics/v2',acceptedGitReadProfile:'git-object-batch/v1',completed:true,releaseAuthority:false});
      expect(metrics.rows[0]).toMatchObject({phase:'accepted-git-window',section:null,lane:null,records:i===0?100:1,presentRecords:1,gitInvocations:3,inputBytes:null});
      expect(metrics.rows.filter((x:{phase:string})=>x.phase==='accepted-git-window')).toHaveLength(1);
      expect(metrics.rows.some((x:{phase:string})=>x.phase==='accepted-git')).toBe(false);
    }
    expect(run('no-witness-shard',[...stream,'--sharded-report']).status).toBe(2);expect(await readdir(root)).not.toContain('no-witness-shard');
    expect(run('no-stream',['--parse-once-title-witness']).status).toBe(2);expect(await readdir(root)).not.toContain('no-stream');
  } finally{await rm(root,{recursive:true,force:true});}
},540000);

it('sharded transport excludes only its exact expected operational roster',async()=>{
  const root=await mkdtemp(join(tmpdir(),'invented-shard-op-roster-'));
  try{
    const name='batch-0000-phase-metrics.json',expected=new Set([name]);
    await writeFile(join(root,name),'invented metric');
    const scan=()=>auditTransport(root,'',undefined,undefined,undefined,{},expected);
    expect(await scan()).toEqual([]);
    await expect(auditTransport(root,'',undefined,undefined,undefined,{})).rejects.toThrow('Missing exact sharded operational roster');
    for(const rogue of ['batch-9999-phase-metrics.json','audit-manifest.json','batch-0000-producer.stdout.txt']){
      await writeFile(join(root,rogue),'invented unexpected');
      await expect(scan()).rejects.toThrow('Unexpected sharded operational artifact');
      await rm(join(root,rogue));
    }
    await mkdir(join(root,'audit-manifest.json'));
    await expect(scan()).rejects.toThrow('Unexpected sharded operational directory');
    await rm(join(root,'audit-manifest.json'),{recursive:true});
    await mkdir(join(root,'unexpected-empty'));
    await expect(scan()).rejects.toThrow('Unexpected empty sharded directory');
    await rm(join(root,'unexpected-empty'),{recursive:true});
    await rm(join(root,name));await expect(scan()).rejects.toThrow('Sharded operational roster missing artifact');
  }finally{await rm(root,{recursive:true,force:true});}
});
