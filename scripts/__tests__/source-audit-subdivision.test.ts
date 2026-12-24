import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { prepareSourceCorrection } from '../lib/source-correction-candidate.js';

const H=(bytes:string|Buffer)=>createHash('sha256').update(bytes).digest('hex');
const generatedAt='2026-12-24T00:00:00.000Z';
const sec=(n:number)=>'<section id="owner'+n+'" identifier="/us/usc/t18/s'+n+'"><num value="'+n+'">'+n+'.</num><heading>Invented heading '+n+'</heading><content>Invented body '+n+'.</content></section>';
const chapter=(n:number,sections:string,tag='chapter')=>'<'+tag+' identifier="/us/usc/t18/ch'+n+'"><num value="'+n+'">'+n+'</num><heading>Invented chapter</heading>'+sections+'</'+tag+'>';
const seq=(start:number,count:number)=>Array.from({length:count},(_,i)=>sec(start+i)).join('');
const xml='<?xml version="1.0" encoding="UTF-8"?><uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0" xmlns:foreign="urn:invented:foreign">'
 +'<meta><docPublicationName>Online@119-162not155</docPublicationName></meta><main><title identifier="/us/usc/t18"><num value="18">18</num><heading>Invented title</heading>'
 +'<subtitle><division>'+chapter(1,seq(1,99))+'</division>'
 +'<division><subdivision>'+chapter(2,seq(100,102))+'</subdivision></division>'
 +'<division><mystery>'+chapter(3,sec(202)+sec(203))+'</mystery>'+chapter(3,sec(203))+'</division>'
 +'<division><foreign:subdivision>'+chapter(4,sec(204))+'</foreign:subdivision>'
 +'<subdivision>'+chapter(5,sec(205),'foreign:chapter')+'</subdivision></division>'
 +'<division>'+chapter(6,sec(206))+'</division></subtitle></title></main></uscDoc>';

it('binds only native independent subdivision owners in both actual cold aggregate producer modes',async()=>{
  const root=await mkdtemp(join(tmpdir(),'civic-invented-subdivision-'));
  try{
    const input=join(root,'input.xml'),archive=join(root,'archive.zip'),inventory=join(root,'inventory.json');
    await writeFile(input,xml,{flag:'wx',mode:0o600});
    const crc=execFileSync('python3',['-c','import sys,zipfile,zlib\nb=open(sys.argv[1],"rb").read()\nwith zipfile.ZipFile(sys.argv[2],"x") as z:z.writestr("usc18.xml",b);z.writestr("usc54.xml",b"invented control")\nprint(f"{zlib.crc32(b):08x}")',input,archive],{encoding:'utf8'}).trim();
    const zip=await readFile(archive);
    await writeFile(inventory,JSON.stringify({schemaVersion:'usct.retained-source-inventory/v2',title:'18',releaseLabel:'PL 119-162not155',
      archive:{url:'https://uscode.house.gov/download/releasepoints/us/pl/119/162not155/xml_uscAll@119-162not155.zip',sha256:H(zip),byteLength:zip.length},
      member:{name:'usc18.xml',sha256:H(xml),byteLength:Buffer.byteLength(xml)},
      listing:{url:'https://uscode.house.gov/download.html',sha256:H('invented listing'),byteLength:16},
      selection:{archiveEntries:2,memberCrc32:crc}}));
    const repo=join(root,'data');await mkdir(repo);
    execFileSync('git',['init','--quiet',repo]);
    execFileSync('git',['-C',repo,'-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','commit.gpgsign=false','commit','--allow-empty','--quiet','-m','invented empty fixture']);
    const ref=execFileSync('git',['-C',repo,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
    const cli=(name:string,titleProducer:boolean)=>spawnSync(process.execPath,['--import','tsx',resolve('scripts/audit-source-correction.ts'),
      '--inventory',inventory,'--archive',archive,'--data-repo',repo,'--accepted-ref',ref,'--generated-at',generatedAt,
      '--output',join(root,name),'--all',...(titleProducer?['--title-producer']:[])],{encoding:'utf8',timeout:120000,maxBuffer:2*1024**2});
    const legacy=cli('old',false),optimized=cli('next',true);
    expect(legacy.status,legacy.stderr).toBe(1);expect(optimized.status,optimized.stderr).toBe(1);
    expect(legacy.stderr).toBe('');expect(optimized.stderr).toBe('');
    const before=await readFile(join(root,'old/audit-manifest.json')),after=await readFile(join(root,'next/audit-manifest.json'));
    expect(after.equals(before)).toBe(true);expect(JSON.parse(optimized.stdout)).toEqual(JSON.parse(legacy.stdout));
    const report=JSON.parse(after.toString());
    expect(report).toMatchObject({operationalFailures:false,selectedFragmentQualified:false,completeInventoryFragmentQualified:false,
      publisherAcquisitionVerified:false,dataAccepted:false,buildCompleted:false,deploymentVerified:false});
    expect(report.batches.map((b:{sections:string[]})=>b.sections.length)).toEqual([100,100,3]);
    const rows=report.records as Array<{section:string;identityState:string;classification:string;nativeSubdivision?:true;candidatePath?:string;candidateWitness?:{pass:boolean};producerHoldReason?:string}>;
    expect(rows).toHaveLength(207);
    const subdivisionRows=rows.filter(r=>r.nativeSubdivision===true);
    expect(subdivisionRows.map(r=>r.section)).toEqual(Array.from({length:102},(_,i)=>String(100+i)));
    expect(subdivisionRows.every(r=>r.candidateWitness?.pass && r.candidatePath?.includes('/chapter-2/'))).toBe(true);
    expect(rows.filter(r=>r.section==='202')).toMatchObject([{identityState:'canonical_single',classification:'producer_held',producerHoldReason:'owner-not-emitted'}]);
    expect(rows.filter(r=>r.section==='203').map(r=>r.identityState)).toEqual(['duplicate_identity','duplicate_identity']);
    expect(rows.filter(r=>['204','205'].includes(r.section)).map(r=>[r.identityState,r.classification,r.nativeSubdivision])).toEqual([
      ['unsupported_subdivision_ancestry','identity_unresolved',undefined],['unsupported_subdivision_ancestry','identity_unresolved',undefined]]);
    expect(rows.find(r=>r.section==='206')?.candidateWitness?.pass).toBe(true);
    const plan=JSON.parse(await readFile(join(root,'next/title-producer-plan.json'),'utf8'));
    expect(plan.windows.map((w:{nativeSubdivisionSections?:string[]})=>w.nativeSubdivisionSections?.length??0)).toEqual([1,100,1]);
    const opts={sourceXml:input,expectedSha256:H(xml),title:'18',sections:['100'],releaseLabel:'PL 119-162not155',generatedAt,
      outputDirectory:join(root,'unapproved'),purpose:'bounded-audit-aggregate-v2' as const};
    const unapproved=await prepareSourceCorrection(opts);expect(unapproved.ok).toBe(true);
    if(unapproved.ok)expect(unapproved.value.heldSections).toEqual([{section:'100',reason:'owner-not-emitted'}]);
    const shadow=await prepareSourceCorrection({...opts,sections:['203'],outputDirectory:join(root,'shadow')});
    expect(shadow.ok).toBe(true);
    if(shadow.ok)expect(shadow.value.heldSections).toEqual([{section:'203',reason:'owner-ambiguous'}]);
    const foreign=await prepareSourceCorrection({...opts,sections:['204'],outputDirectory:join(root,'foreign')});
    expect(foreign.ok).toBe(true);
    if(foreign.ok)expect(foreign.value.heldSections).toEqual([{section:'204',reason:'owner-not-emitted'}]);
    const falseDirect=await prepareSourceCorrection({...opts,sections:['1'],nativeSubdivisionSections:['1'],outputDirectory:join(root,'false-direct')});
    expect(falseDirect.ok).toBe(true);
    if(falseDirect.ok)expect(falseDirect.value.heldSections).toEqual([{section:'1',reason:'owner-not-emitted'}]);
    const wrong=await prepareSourceCorrection({...opts,outputDirectory:join(root,'wrong'),nativeSubdivisionSections:['101']});
    expect(wrong.ok).toBe(false);
    const nonaggregate=await prepareSourceCorrection({...opts,outputDirectory:join(root,'legacy'),purpose:'bounded-audit',nativeSubdivisionSections:['100']});
    expect(nonaggregate.ok).toBe(false);
    expect(execFileSync('git',['-C',repo,'status','--porcelain'],{encoding:'utf8'})).toBe('');
  }finally{await rm(root,{recursive:true,force:true});}
},260000);
