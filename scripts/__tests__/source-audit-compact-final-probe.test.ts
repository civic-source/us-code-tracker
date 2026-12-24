/** Invented actual compact top-level probe vs original loose witness. */
import {createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtemp,mkdir,readFile,lstat,readdir,rm,writeFile,rename} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {expect,it} from 'vitest';
import {verifyCompactOuterResult,type CompactExternalCapture} from '../lib/source-audit-compact-outer-postflight.js';
import {sourceAuditRecipe} from '../lib/source-audit-recipe.js';
import {withCompactLogicalTransport,type CompactLogicalSpec} from '../lib/source-audit-compact-logical-transport.mjs';
const H=(v:string|Buffer)=>createHash('sha256').update(v).digest('hex');
it('runs explicit invented compact final V3 with actual loose witness parity and independent physical postflight',async()=>{
  const root=await mkdtemp(join(tmpdir(),'invented-compact-title-probe-'));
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

    const old=run('loose',[...stream,'--parse-once-title-witness','--sharded-report','--accepted-git-batch']);
    expect([0,1],old.stdout+old.stderr).toContain(old.status);expect(old.signal).toBeNull();
    const python=process.env.COMPACT_TEST_PYTHON??'python3';
    const executable=execFileSync(python,['-ISB','-c','import os,sys;print(os.path.realpath(sys.executable))'],{encoding:'utf8'}).trim();
    const rawExe=await readFile(executable),pythonFiles:Record<string,{byteLength:number;sha256:string}>={};
    for(const p of ['private_audit_title_witness.py','private_audit_compact_title_windows.py','private_audit_compact_witness_window.py','private_audit_compact_window_reader.py','private_audit_compact_evidence.py','uslm_fidelity.py','uslm_fidelity_batch.py','uslm_fidelity_inventory.py','uslm_fidelity_notes_tables.py','uslm_fidelity_deep_items.py','uslm_fidelity_operative_blanks.py','uslm_fidelity_footnotes.py']){
      const b=await readFile(resolve('scripts/python',p));pythonFiles[p]={byteLength:b.length,sha256:H(b)};
    }
    const outputDirectory=join(root,'compact');
    const control={schema:'usct.private-compact-title-final-proof-control/v1',purpose:'invented-only-private-compact-final-proof/v1',
      options:{inventory,archive,dataRepository:repo,acceptedRef:ref,generatedAt:'2026-12-24T00:00:00.000Z',outputDirectory,all:true,titleProducer:true,acceptedGitBatch:true,parseOnceTitleWitness:true,shardedReport:true,streamArchiveStamp:JSON.stringify(stamp)},
      runtime:{executable,executablePin:{byteLength:rawExe.length,sha256:H(rawExe)},pythonFiles},candidateOnly:true,releaseAuthority:false,finalReportHeld:false};
    const controlRaw=Buffer.from(JSON.stringify(control)),controlPath=join(root,'compact-control.json');
    await writeFile(controlPath,controlRaw,{mode:0o400,flag:'wx'});
    // Independently frozen fixture expectations before the compact child:
    // source inventory bytes and environment versions from the separate old
    // loose lane; candidate recipe from exact source-only runtime dependency
    // closure; accepted paths from the two authored fixture files.
    const expectedSourceMeta=H(await readFile(join(root,'loose/audit-source-inventory.json')));
    const expectedInventory=JSON.parse(await readFile(join(root,'loose/inventory.stdout.json'),'utf8'));
    const expectedRecipe=await sourceAuditRecipe(expectedInventory,undefined,undefined,true,'selected-stream-file/v1','prepared-source-compact-title/v1','sharded-title-compact-html/v3');
    const expectedAcceptedPaths=H(JSON.stringify(['statutes/title-18/chapter-1/section-1.md','statutes/title-18/chapter-1/section-101.md']));
    const probe=spawnSync(process.execPath,['--import','tsx',resolve('scripts/audit-compact-title-probe.ts'),controlPath,H(controlRaw)],{encoding:'utf8',timeout:120000,maxBuffer:65536,killSignal:'SIGKILL'});
    expect(probe.error,probe.stdout+probe.stderr).toBeUndefined();expect(probe.signal).toBeNull();expect(probe.status,probe.stdout+probe.stderr).toBe(1);expect(probe.stderr).toBe('');
    const result=JSON.parse(probe.stdout);
    expect(result).toMatchObject({schema:'usct.private-compact-final-report-receipt/v1',reportSchema:'usct.private-sharded-source-audit/v3',candidateOnly:true,releaseAuthority:false,independentOuterWaitRequired:true,finalReportHeld:false,canonical:101,identityHeld:1,operationalFailures:false});
    expect(result.producerHeld+result.witnessPass+result.witnessHeld).toBe(101);
    const names=await readdir(outputDirectory);expect(names).not.toContain('audit-report-v2-index.json');expect(names).not.toContain('compact-probe-held.json');
    const indexRaw=await readFile(join(outputDirectory,'audit-report-v3-index.json'));
    expect(H(indexRaw)).toBe(result.indexSha256);
    const index=JSON.parse(indexRaw.toString('utf8')),oldIndex=JSON.parse(await readFile(join(root,'loose/audit-report-v2-index.json'),'utf8'));
    expect(index).toMatchObject({schema:'usct.private-sharded-source-audit/v3',counts:oldIndex.counts,candidateOnly:true,releaseAuthority:false,publisherAcquisitionVerified:false,dataAccepted:false});
    const manifestRaw=await readFile(join(outputDirectory,'audit-compact-transport.json')),manifest=JSON.parse(manifestRaw.toString('utf8'));
    expect(index.header.compactTransportManifest).toEqual({byteLength:manifestRaw.length,sha256:H(manifestRaw)});
    const logical:CompactLogicalSpec['logical']=[],operational:CompactLogicalSpec['operational']=[];
    for(const d of index.shards){
      const b=await readFile(join(outputDirectory,d.path));expect(b.length).toBe(d.byteLength);expect(H(b)).toBe(d.sha256);
      operational.push({path:d.path,byteLength:b.length,sha256:H(b)});
      if(d.kind==='transport')logical.push(...JSON.parse(b.toString('utf8')).rows);
    }
    for(const path of [...index.operationalPaths,'audit-report-v3-index.json']){
      const b=await readFile(join(outputDirectory,path));operational.push({path,byteLength:b.length,sha256:H(b)});
    }
    operational.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
    const spec:CompactLogicalSpec={profile:'sharded-title-compact-html/v3',logical,operational,packs:manifest.packs};
    expect(H(JSON.stringify(logical))).toBe(manifest.logicalTransportSha256);
    expect(H(JSON.stringify(spec))).toBe(result.physicalRosterCommitmentSha256);
    const post=await withCompactLogicalTransport(outputDirectory,spec,async v=>{
      for(const p of logical.filter(p=>p.path.endsWith('.html')))expect(await v.read(p.path,p)).toEqual(await readFile(join(root,'loose',p.path)));
      return true;
    });
    expect(post.value).toBe(true);expect(post.logicalBytes).toBe(result.logicalBytes);expect(post.logicalFiles).toBe(result.logicalFiles);
    expect(post.physicalBytes).toBe(result.physicalBytes);expect(post.allocatedBytes).toBe(result.allocatedBytes);expect(post.physicalFiles).toBe(result.physicalFiles);expect(post.directories).toBe(result.directories);
    for(const n of ['batch-0000','batch-0001']){
      const a=await readFile(join(root,'loose',n+'.stdout.json')),b=await readFile(join(outputDirectory,n+'.stdout.json'));
      expect(b).toEqual(a);
      const retirement=JSON.parse(await readFile(join(outputDirectory,n+'-compact-html-retirement.json'),'utf8'));
      expect(retirement.releaseAuthority).toBe(false);
    }
    const witness=JSON.parse(await readFile(join(outputDirectory,'title-witness-result/receipt.json'),'utf8'));
    expect(witness.schema).toBe('usct.private-audit-title-witness-result/v2');expect(witness.compactProfile).toBe('compact-html-window/v1');
    const op=JSON.parse(await readFile(join(outputDirectory,'title-witness-operation.json'),'utf8'));expect(op.exitCode).toBe(witness.exitCode);
    for(const suffix of ['0000','0001']){
      expect(await readdir(join(outputDirectory,'compact-evidence/scratch-'+suffix))).toEqual([]);
      expect(await readdir(join(outputDirectory,'compact-witness-scratch/witness-window-'+suffix+'/records'))).toEqual([]);
    }
    // Synthetic outer transport records are explicit invented fixture
    // simulations, not a claim that spawnSync owned/reaped a process group.
    // The physical evidence below is the actual new invented child output.
    // Real adoption still requires the existing owned supervisor to persist
    // true direct wait, terminal and separately observed outer return.
    const makeRaw=(raw:Buffer)=>({raw,pin:{byteLength:raw.length,sha256:H(raw)}});
    const wire=(v:unknown)=>makeRaw(Buffer.from(JSON.stringify(v)));
    const outStat=await lstat(outputDirectory,{bigint:true});
    const outputRootIdentity=[outStat.dev,outStat.ino,outStat.mode,outStat.uid,outStat.gid].map(String).join(':');
    const scope=wire({schema:'usct.private-compact-outer-scope/v1',purpose:'private-compact-report-only/v1',cohortSha256:H('invented cohort'),scopeKey:H('invented scope'),reviewSha256:H('invented review'),recipeSha256:expectedRecipe.sha256,sourceInventorySha256:expectedSourceMeta,archiveStamp:stamp,sourceSha256:H(xml),memberBytes:Buffer.byteLength(xml),title:'18',edition:'PL 120-1',acceptedRef:ref,acceptedPathsSha256:expectedAcceptedPaths,generatedAt:control.options.generatedAt,outputRoot:outputDirectory,outputRootIdentity,argv:[process.execPath,'--import','tsx',resolve('scripts/audit-compact-title-probe.ts'),controlPath,H(controlRaw)],cwd:process.cwd(),candidateOnly:true,releaseAuthority:false});
    const sc=JSON.parse(scope.raw.toString('utf8'));
    const attempt=wire({schema:'usct.private-compact-audit-attempt/v1',scopeKey:sc.scopeKey,cohortSha256:sc.cohortSha256,title:sc.title,argv:sc.argv,cwd:sc.cwd,recipeSha256:sc.recipeSha256,reviewSha256:sc.reviewSha256,candidateOnly:true,releaseAuthority:false});
    const stdout=makeRaw(Buffer.from(probe.stdout)),stderr=makeRaw(Buffer.from(probe.stderr));
    const wait=wire({schema:'usct.private-compact-audit-direct-wait/v1',attemptSha256:attempt.pin.sha256,returncode:probe.status,elapsedMs:1,peakSampledGroupRssKiB:1,reason:null,observedGroupDrained:true,cleanup:'not-required'});
    const terminal=wire({schema:'usct.private-compact-audit-supervisor-terminal/v1',attemptSha256:attempt.pin.sha256,waitSha256:wait.pin.sha256,manifestSha256:H(indexRaw),manifestBytes:indexRaw.length,stdoutSha256:stdout.pin.sha256,stdoutBytes:stdout.pin.byteLength,stderrBytes:0,candidateOnly:true,independentPostflightRequired:true,releaseAuthority:false});
    const outer=wire({schema:'usct.private-compact-audit-outer-return/v1',cohortSha256:sc.cohortSha256,scopeKey:sc.scopeKey,trueSupervisorExit:0,terminalSha256:terminal.pin.sha256,directWaitSha256:wait.pin.sha256});
    const capture:CompactExternalCapture={scope,attempt,wait,terminal,outer,stdout,stderr};
    expect(await verifyCompactOuterResult(capture)).toMatchObject({schema:'usct.private-compact-outer-postflight/v1',canonical:101,identityHeld:1,releaseAuthority:false});
    // Independent external CLI uses the same synthetic true-wait wire and
    // actual invented physical result; no second render.
    const stage=join(root,'postflight-stage');await mkdir(stage,{mode:0o700});
    const pins:Record<string,{byteLength:number;sha256:string}>={};
    for(const n of ['scope','attempt','wait','terminal','stdout','outer'] as const){
      const v=capture[n];pins[n]=v.pin;
      await writeFile(n==='outer'?join(root,'outer-return.json'):join(stage,n+'.json'),v.raw,{mode:0o400,flag:'wx'});
    }
    const ss=await lstat(stage,{bigint:true}),stageIdentity=[ss.dev,ss.ino,ss.mode,ss.uid,ss.gid].map(String).join(':');
    const external={schema:'usct.private-compact-outer-postflight-control/v1',stagePath:stage,stageIdentity,pins,stderrPin:stderr.pin};
    const externalPath=join(root,'outer-control.json'),ext=Buffer.from(JSON.stringify(external));
    await writeFile(externalPath,ext,{mode:0o400,flag:'wx'});
    const verify=(pin:string)=>spawnSync(process.execPath,['--import','tsx',resolve('scripts/verify-compact-actual-owner.ts'),'--invented',externalPath,pin],{encoding:'utf8',timeout:60000,maxBuffer:65536});
    const verified=verify(H(ext));expect(verified.error).toBeUndefined();expect(verified.status,verified.stderr).toBe(0);
    expect(JSON.parse(verified.stdout)).toMatchObject({canonical:101,identityHeld:1,releaseAuthority:false});
    const badOuter=wire({...JSON.parse(outer.raw.toString('utf8')),trueSupervisorExit:1});
    await rm(join(root,'outer-return.json'));await writeFile(join(root,'outer-return.json'),badOuter.raw,{mode:0o400,flag:'wx'});
    const badExt=Buffer.from(JSON.stringify({...external,pins:{...pins,outer:badOuter.pin}}));
    await rm(externalPath);await writeFile(externalPath,badExt,{mode:0o400,flag:'wx'});
    const denied=verify(H(badExt));expect(denied.status).toBe(31);expect(denied.stdout).toBe('');
    // Coherently repinned independent expected accepted path roster differs,
    // while all child manifests/result and outer waits are left unchanged.
    await expect(verifyCompactOuterResult({...capture,scope:wire({...sc,acceptedPathsSha256:H('wrong accepted paths')})})).rejects.toThrow();
    const extra=join(outputDirectory,'invented-extra');await writeFile(extra,'extra',{flag:'wx'});
    try{await expect(verifyCompactOuterResult(capture)).rejects.toThrow();}finally{await rm(extra);}
    // Match bytes and mode after replacing only the retained input inode.
    // No report, digest, control or other output leaf is repinned.
    const retainedInput=join(outputDirectory,'input.xml'),retainedRaw=await readFile(retainedInput);
    await rename(retainedInput,join(root,'invented-original-retained-input.xml'));
    await writeFile(retainedInput,retainedRaw,{flag:'wx',mode:0o400});
    await expect(verifyCompactOuterResult(capture)).rejects.toThrow();
    console.log(JSON.stringify({inventedLooseTrueExit:old.status,inventedCompactTrueExit:probe.status,workerExit:witness.exitCode,canonical:101,finalReportHeld:false}));
  }finally{await rm(root,{recursive:true,force:true});}
},180000);
