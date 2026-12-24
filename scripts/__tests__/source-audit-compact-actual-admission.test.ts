import {describe,it,expect} from 'vitest';
import {auditJson,auditSha} from '../lib/source-audit-io.js';
import {auditActualCompactTitle,type SourceAuditOptions} from '../lib/source-audit.js';
import {finishActualCompactTitleReport} from '../lib/source-audit-compact-final-parent.js';
import {verifyActualCompactPreOwner,type IssuedActualCompactAdmission} from '../lib/source-audit-compact-actual-admission.js';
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
  await expect(finishActualCompactTitleReport(trap as never,trap as never,trap as unknown as IssuedActualCompactAdmission)).rejects.toThrow('Private actual compact admission unissued');
 });
 it('permits a matching pure pre-owner comparison, with no authority',()=>{
  const f=fixture();expect(()=>verifyActualCompactPreOwner(f.expected,f.source,f.recipe,f.accepted,f.options)).not.toThrow();
 });
 it('rejects changed recipe hash, coherent wrong profile, source and accepted-roster pre-owner values',()=>{
  const f=fixture();expect(()=>verifyActualCompactPreOwner({...f.expected,recipeSha256:auditSha('other')},f.source,f.recipe,f.accepted,f.options)).toThrow();
  const {sha256:_,...body}=f.recipe,wrong={...body,reportProfile:'sharded-title-report/v2' as const},coherent={...wrong,sha256:auditSha(JSON.stringify(wrong))};
  expect(()=>verifyActualCompactPreOwner({...f.expected,recipeSha256:coherent.sha256},f.source,coherent,f.accepted,f.options)).toThrow();
  expect(()=>verifyActualCompactPreOwner(f.expected,{...f.source,member:{...f.source.member,name:'usc08.xml'}},f.recipe,f.accepted,f.options)).toThrow();
  expect(()=>verifyActualCompactPreOwner(f.expected,f.source,f.recipe,['other path'],f.options)).toThrow();
  expect(()=>verifyActualCompactPreOwner(f.expected,f.source,f.recipe,f.accepted,{...f.options,literalCandidateTables:true})).toThrow();
 });
});
