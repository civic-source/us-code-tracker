import {describe,it,expect} from 'vitest';
import {Buffer} from 'node:buffer';
import {mkdtemp,mkdir,writeFile,rename,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {readHeldCompactOwnerFile} from '../lib/source-audit-compact-owner-physical-gate.js';
import {parseAuditInventoryBytes,acceptedAuditInventory} from '../lib/source-audit-input.js';
import {materializeAuditMember} from '../lib/source-audit-stream-member.js';
import {auditSourceInventory} from '../lib/source-audit-oracle.js';
import {auditJson,auditSha} from '../lib/source-audit-io.js';
import {auditActualCompactTitle,type SourceAuditOptions} from '../lib/source-audit.js';
import {finishActualCompactTitleReport} from '../lib/source-audit-compact-final-parent.js';
import {verifyActualCompactPreOwner,confirmActualInventorySnapshot,actualPythonForIssuedAdmission,type IssuedActualCompactAdmission} from '../lib/source-audit-compact-actual-admission.js';
import type {AuditInventory} from '../lib/source-audit-input.js';
import type {AuditRecipe} from '../lib/source-audit-recipe.js';
/** Invented control computations with exact known T7 metadata only.
 * No archive, source parser, actual issuer or actual process is touched. */
function fixture(){
 const source:AuditInventory={schemaVersion:'usct.retained-source-inventory/v2',title:'7',releaseLabel:'PL 119-162not155',
  archive:{url:'https://uscode.house.gov/download/releasepoints/us/pl/119/162not155/xml_uscAll@119-162not155.zip',byteLength:108778152,sha256:'8f51ac316a793c2a532ade2bbd9895cbe85e3fee2c53154c0000cac516ffa91a'},
  member:{name:'usc07.xml',byteLength:28769323,sha256:'ee82739d32fa613b0702c9a4e60e4b577448fe7d2972726d3bfb276d5416c57e'},
  listing:{url:'https://uscode.house.gov/download.html',byteLength:42898,sha256:'6cc6d80c59e37e2dc063f063a4021d7c497ace71fe99659cee57876767480145'},
  selection:{archiveEntries:58,memberCrc32:'e2bf3ac4'}};
 const body:Omit<AuditRecipe,'sha256'>={schemaVersion:'usct.source-audit-recipe/v1',nodeVersion:'invented',pythonVersion:'invented',unicodeVersion:'invented',
  acceptedGitReadProfile:'git-object-batch/v1',sourceTransportProfile:'selected-stream-file/v1',titleWitnessProfile:'prepared-source-compact-title/v1',
  reportProfile:'sharded-title-compact-html/v3',files:{'invented.ts':auditSha('invented')},compilerDistributions:{}};
 const recipe:AuditRecipe={...body,sha256:auditSha(JSON.stringify(body))},accepted=['invented path'];
 const expected={recipeSha256:recipe.sha256,sourceInventorySha256:auditSha(auditJson(source)),acceptedPathsSha256:auditSha(JSON.stringify(accepted))};
 const options:SourceAuditOptions={inventory:'/invented/never',archive:'/invented/never',dataRepository:'/invented/never',acceptedRef:'a'.repeat(40),generatedAt:'2026-01-01T00:00:00.000Z',outputDirectory:'/invented/never-output'};
 return {source,recipe,accepted,expected,options};
}
describe('private actual compact unissued boundary and pre-owner exact recipe',()=>{
 it('rejects actual direct and final boundaries before accessing any unissued caller object',async()=>{
  const trap=new Proxy({}, {get(){throw new Error('caller object was accessed');}});
  await expect(auditActualCompactTitle(trap)).rejects.toThrow('Private actual compact admission unissued');
  const issued=trap as unknown as IssuedActualCompactAdmission;
  await expect(actualPythonForIssuedAdmission(issued)).rejects.toThrow('Private actual compact admission unissued');
  await expect(materializeAuditMember(trap as never,'/invented/never',trap as never,'invented',issued)).rejects.toThrow('Private actual compact admission unissued');
  await expect(auditSourceInventory(trap as never,trap as never,false,issued)).rejects.toThrow('Private actual compact admission unissued');
  await expect(finishActualCompactTitleReport(trap as never,trap as never,trap as unknown as IssuedActualCompactAdmission)).rejects.toThrow('Private actual compact admission unissued');
 });
 it('permits a matching pure pre-owner comparison, with no authority',()=>{
  const f=fixture();expect(()=>verifyActualCompactPreOwner(f.expected,f.source,f.recipe,f.accepted,f.options)).not.toThrow();
 });
 it('rejects changed recipe hash, coherent wrong profile, source and accepted-roster pre-owner values',()=>{
  const f=fixture();expect(()=>verifyActualCompactPreOwner({...f.expected,recipeSha256:auditSha('other')},f.source,f.recipe,f.accepted,f.options)).toThrow();
  const {sha256:previousSha256,...body}=f.recipe,wrong={...body,reportProfile:'sharded-title-report/v2' as const},coherent={...wrong,sha256:auditSha(JSON.stringify(wrong))};
  expect(coherent.sha256).not.toBe(previousSha256);
  expect(()=>verifyActualCompactPreOwner({...f.expected,recipeSha256:coherent.sha256},f.source,coherent,f.accepted,f.options)).toThrow();
  expect(()=>verifyActualCompactPreOwner(f.expected,{...f.source,member:{...f.source.member,name:'usc08.xml'}},f.recipe,f.accepted,f.options)).toThrow();
  expect(()=>verifyActualCompactPreOwner(f.expected,f.source,f.recipe,['other path'],f.options)).toThrow();
  expect(()=>verifyActualCompactPreOwner(f.expected,f.source,f.recipe,f.accepted,{...f.options,literalCandidateTables:true})).toThrow();
 });
 it('confirms exact held parsed metadata before any materialization and refuses same-byte changed inode',async()=>{
   const root=await mkdtemp(join(tmpdir(),'invented-compact-inventory-'));
   try{
     const path=join(root,'inventory.json'), raw=Buffer.from(JSON.stringify({schemaVersion:'usct.retained-source-inventory/v2',
       title:'18',releaseLabel:'PL 120-1',
       archive:{url:'https://uscode.house.gov/download/releasepoints/us/pl/120/1/xml_uscAll@120-1.zip',sha256:'a'.repeat(64),byteLength:1000},
       member:{name:'usc18.xml',sha256:'b'.repeat(64),byteLength:100},
       listing:{url:'https://uscode.house.gov/download.html',sha256:'c'.repeat(64),byteLength:50},
       selection:{archiveEntries:2,memberCrc32:'1234abcd'}}));
     await writeFile(path,raw,{flag:'wx',mode:0o400});
     const leaf=await readHeldCompactOwnerFile(path,8192,true),source=parseAuditInventoryBytes(leaf.raw);
     const expected={source,inventoryStamp:leaf.fileStamp,rawInventorySha256:auditSha(raw),sourceInventorySha256:auditSha(auditJson(source))};
     expect(await confirmActualInventorySnapshot(path,expected)).toBe(source);
     await rename(path,join(root,'old.json'));await writeFile(path,raw,{flag:'wx',mode:0o400});
     // Same bytes cannot adopt a replacement inode. The actual initializer
     // requires this check before entering the existing materializer.
     let materialized=false;
     const guarded=async()=>{await confirmActualInventorySnapshot(path,expected);materialized=true;};
     await expect(guarded()).rejects.toThrow();expect(materialized).toBe(false);
     await expect(confirmActualInventorySnapshot(path,{...expected,inventoryStamp:(await readHeldCompactOwnerFile(path,8192,true)).fileStamp,rawInventorySha256:'0'.repeat(64)})).rejects.toThrow();
   }finally{await rm(root,{recursive:true,force:true});}
 });

 it('enumerates only the admitted title at immutable invented Git ref',async()=>{
   const root=await mkdtemp(join(tmpdir(),'invented-compact-accepted-'));
   try{
     const git=(args:string[])=>execFileSync('git',['-C',root,...args],{encoding:'utf8'}).trim();
     git(['init','--quiet']);
     for(const title of ['18','19']){
       const chapter=join(root,'statutes','title-'+title,'chapter-1');await mkdir(chapter,{recursive:true});
       await writeFile(join(chapter,'section-1.md'),'invented');
     }
     git(['add','.']);git(['-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','commit.gpgsign=false','commit','--quiet','-m','invented']);
     const ref=git(['rev-parse','HEAD']),roster=await acceptedAuditInventory(root,ref,'18',[]);
     expect(roster.paths).toEqual(['statutes/title-18/chapter-1/section-1.md']);
   }finally{await rm(root,{recursive:true,force:true});}
 });

});
