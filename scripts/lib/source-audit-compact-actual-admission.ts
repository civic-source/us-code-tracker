/** Fixed actual compact custody boundary. The independently issued owner
 * approval, held registry/child gate, runtime, recipe and accepted metadata
 * must match before the existing source materializer is reachable. A
 * worksheet or arbitrary caller object is never a capability.
 */
import {auditJson,auditSha} from './source-audit-io.js';
import {Buffer} from 'node:buffer';
import {join,dirname,isAbsolute} from 'node:path';
import {lstat,realpath} from 'node:fs/promises';
import {parseAuditInventoryBytes,acceptedAuditInventory,requireAuditCommit} from './source-audit-input.js';
import {sourceAuditRecipe} from './source-audit-recipe.js';
import {auditCommand} from './source-audit-process.js';
import {runActualOwnerGate,readHeldCompactOwnerFile,confirmActualOwnerPython} from './source-audit-compact-owner-physical-gate.js';
import type {AuditSourceInventory} from './source-audit-oracle.js';

import type {SourceAuditOptions} from './source-audit.js';
import type {CompactTitleRuntime} from './source-audit-title-witness.js';
import type {AuditInventory} from './source-audit-input.js';
import type {AuditRecipe} from './source-audit-recipe.js';

declare const issued:unique symbol;
export interface IssuedActualCompactAdmission {
  readonly [issued]:true;
  readonly options:SourceAuditOptions;
  readonly runtime:CompactTitleRuntime;
  readonly stageRoot:string;
  readonly outputDirectory:string;
  readonly recipeSha256:string;
  readonly sourceInventorySha256:string;
  readonly rawInventorySha256:string;
  readonly source:AuditInventory;
  readonly inventoryStamp:string;
  readonly runtimePath:string;
  readonly pythonExecutableStamp:string;
  readonly acceptedPathsSha256:string;
}
const issuedObjects=new WeakSet<object>();
const consumedObjects=new WeakSet<object>();
function need(v:unknown):asserts v{if(!v)throw new Error('Private actual compact admission held');}
const H=/^[a-f0-9]{64}$/;
const G=/^[a-f0-9]{40}$/;
function text(v:unknown):asserts v is string{need(typeof v==='string'&&v.length>0);}
function digest(v:unknown):asserts v is string{text(v);need(H.test(v));}
function commit(v:unknown):asserts v is string{text(v);need(G.test(v));}
function object(v:unknown):asserts v is Record<string,unknown>{need(v!==null&&typeof v==='object'&&!Array.isArray(v));}
function pin(v:unknown):asserts v is {byteLength:number;sha256:string}{
  object(v);need(Object.keys(v).sort().join(',')==='byteLength,sha256'&&typeof v.byteLength==='number'&&Number.isSafeInteger(v.byteLength)&&v.byteLength>0&&v.byteLength<=128*1024**2);
  digest(v.sha256);
}
/** The sole actual admission constructor. Only fixed actual CLI invokes
 * this after external independent owner approval, real active registry scan
 * under parent-held lock and the physical one-use child marker. The helper
 * verifies immutable source custody metadata but does not open source bytes.
 * Exact independently reviewed runtime/recipe and accepted path checks occur
 * before the existing source materializer. No plain caller object is issued.
 */
export async function openIssuedActualCompactAdmission(args:string[]):Promise<IssuedActualCompactAdmission>{
  const {receipt:r,runtime:r0}=await runActualOwnerGate(args);
  text(r.stagePath);text(r.outputDirectory);text(r.archivePath);text(r.acceptedRepository);text(r.generatedAt);
  commit(r.acceptedRef);commit(r.acceptedTree);digest(r.recipeSha256);digest(r.sourceInventorySha256);digest(r.rawInventorySha256);digest(r.acceptedPathsSha256);
  need(isAbsolute(r.stagePath)&&await realpath(r.stagePath)===r.stagePath&&r.outputDirectory===join(r.stagePath,'output')&&dirname(r.outputDirectory)===r.stagePath&&
    Array.isArray(r.archiveStamp)&&r.archiveStamp.length===9&&r.archiveStamp.every((v:unknown)=>typeof v==='string'&&/^(?:0|[1-9][0-9]{0,23})$/.test(v)));
  try{await lstat(r.outputDirectory);throw new Error('Private actual compact output exists');}
  catch(e:unknown){if(!(e&&typeof e==='object'&&'code' in e&&e.code==='ENOENT'))throw e;}
  const inventory=join(r.stagePath,'inventory.json'),raw=await readHeldCompactOwnerFile(inventory,8192,true);
  need(auditSha(raw.raw)===r.rawInventorySha256);
  const source=parseAuditInventoryBytes(raw.raw);
  Object.freeze(source.archive);Object.freeze(source.member);
  if(source.schemaVersion==='usct.retained-source-inventory/v2'){Object.freeze(source.listing);Object.freeze(source.selection);}
  Object.freeze(source);
  const after=await readHeldCompactOwnerFile(inventory,8192,true);
  need(after.fileStamp===raw.fileStamp&&after.raw.equals(raw.raw)&&auditSha(auditJson(source))===r.sourceInventorySha256);

  // Fixed metadata-only recipe computation from actual pinned interpreter
  // properties supplied by the independently reviewed physical child.
  text(r0.pythonRuntimeVersion);text(r0.normalizationUnicodeVersion);
  need(r0.recipeSha256===r.recipeSha256);
  const recipe=await sourceAuditRecipe({pythonRuntimeVersion:r0.pythonRuntimeVersion,normalizationUnicodeVersion:r0.normalizationUnicodeVersion} as AuditSourceInventory,
    true,true,true,'selected-stream-file/v1','prepared-source-compact-title/v1','sharded-title-compact-html/v3');
  need(recipe.sha256===r.recipeSha256);
  pin(r0.recipeRawPin);pin(r0.recipeOutputPin);
  const recipeRaw=Buffer.from(JSON.stringify(recipe)+'\n'),recipeOutput=Buffer.from(auditJson(recipe));
  need(recipeRaw.length===r0.recipeRawPin.byteLength&&auditSha(recipeRaw)===r0.recipeRawPin.sha256&&
    recipeOutput.length===r0.recipeOutputPin.byteLength&&auditSha(recipeOutput)===r0.recipeOutputPin.sha256);
  await requireAuditCommit(r.acceptedRepository,r.acceptedRef);
  const tree=await auditCommand('git',['--no-replace-objects','--no-lazy-fetch','--no-optional-locks','-C',r.acceptedRepository,'rev-parse',r.acceptedRef+'^{tree}'],{timeout:10000,maxBuffer:4096});
  need(tree.code===0&&tree.error===undefined&&tree.stderr.length===0&&tree.stdout.toString('utf8')===r.acceptedTree+'\n');
  const accepted=await acceptedAuditInventory(r.acceptedRepository,r.acceptedRef,source.title,[]);
  need(auditSha(JSON.stringify(accepted.paths))===r.acceptedPathsSha256);

  text(r0.runtimePath);text(r0.pythonExecutableStamp);
  object(r0.compactRuntime);const x=r0.compactRuntime;
  text(x.executable);pin(x.executablePin);object(x.pythonFiles);
  const pythonFiles:Record<string,{byteLength:number;sha256:string}>={};
  for(const [name,value] of Object.entries(x.pythonFiles)){pin(value);pythonFiles[name]=Object.freeze({...value});}
  const runtime:CompactTitleRuntime=Object.freeze({executable:x.executable,executablePin:Object.freeze({...x.executablePin}),pythonFiles:Object.freeze(pythonFiles)});
  const options:SourceAuditOptions=Object.freeze({inventory,archive:r.archivePath,dataRepository:r.acceptedRepository,acceptedRef:r.acceptedRef,generatedAt:r.generatedAt,outputDirectory:r.outputDirectory,
    all:true,titleProducer:true,literalCandidateTables:true,literalCandidateOrdinary:true,acceptedGitBatch:true,streamArchiveStamp:JSON.stringify(r.archiveStamp),parseOnceTitleWitness:true,shardedReport:true});
  verifyActualCompactPreOwner({recipeSha256:r.recipeSha256,sourceInventorySha256:r.sourceInventorySha256,acceptedPathsSha256:r.acceptedPathsSha256},source,recipe,accepted.paths,options);
  const value=Object.freeze({options,runtime,stageRoot:r.stagePath,outputDirectory:r.outputDirectory,recipeSha256:r.recipeSha256,
    sourceInventorySha256:r.sourceInventorySha256,rawInventorySha256:r.rawInventorySha256,acceptedPathsSha256:r.acceptedPathsSha256,source,inventoryStamp:raw.fileStamp,runtimePath:r0.runtimePath,pythonExecutableStamp:r0.pythonExecutableStamp});
  issuedObjects.add(value);
  return value as unknown as IssuedActualCompactAdmission;
}
export function requireIssuedActualCompactAdmission(control:unknown):IssuedActualCompactAdmission {
  assertIssuedActualCompactAdmission(control);
  need(!consumedObjects.has(control));consumedObjects.add(control);return control;
}
export function assertIssuedActualCompactAdmission(admission:unknown):asserts admission is IssuedActualCompactAdmission {
  if(!admission||typeof admission!=='object'||!issuedObjects.has(admission))throw new Error('Private actual compact admission unissued');
}
/** Metadata-only exact held snapshot check. No source capability is issued. */
export async function confirmActualInventorySnapshot(path:string, expected:{rawInventorySha256:string;sourceInventorySha256:string;inventoryStamp:string;source:AuditInventory}):Promise<AuditInventory>{
  const leaf=await readHeldCompactOwnerFile(path,8192,true);
  need(leaf.fileStamp===expected.inventoryStamp&&auditSha(leaf.raw)===expected.rawInventorySha256&&auditSha(auditJson(expected.source))===expected.sourceInventorySha256);
  return expected.source;
}
/** Actual caller must hold the same issued, consumed admission and options.
 * The checked parsed source originates only in the original held bytes. */
export async function readIssuedActualInventory(admission:IssuedActualCompactAdmission,options:SourceAuditOptions):Promise<AuditInventory>{
  assertIssuedActualCompactAdmission(admission);
  need(consumedObjects.has(admission)&&admission.options===options);
  return confirmActualInventorySnapshot(options.inventory,admission);
}
/** Exact issued interpreter for the two existing pre-owner Python calls.
 * No caller-selected executable, inherited fallback, or new source grant. */
export async function actualPythonForIssuedAdmission(admission:IssuedActualCompactAdmission):Promise<string>{
  assertIssuedActualCompactAdmission(admission);
  need(consumedObjects.has(admission)&&process.env.PATH===dirname(admission.runtime.executable)+':'+dirname(process.execPath)+':/usr/bin:/bin');
  await confirmActualOwnerPython(admission.runtimePath,admission.runtime.executable,admission.runtime.executablePin,admission.pythonExecutableStamp);
  return admission.runtime.executable;
}
/** Actual core check immediately after initialize (which computes the
 * recipe) and before producer/renderer or any owner window. Independent
 * runtime/source/accepted preflight must already be verified by owner.
 * This pure comparison itself does not authorize any action.
 */
export function verifyActualCompactPreOwner(expected:{recipeSha256:string;sourceInventorySha256:string;acceptedPathsSha256:string},
  source:AuditInventory,recipe:AuditRecipe,acceptedPaths:readonly string[],options:SourceAuditOptions){
  const need=(v:unknown)=>{if(!v)throw new Error('Private actual compact pre-owner held');};
  need(source.schemaVersion==='usct.retained-source-inventory/v2'&&source.title==='7'&&source.releaseLabel==='PL 119-162not155'
    &&source.member.name==='usc07.xml'&&source.member.byteLength===28769323&&source.member.sha256==='ee82739d32fa613b0702c9a4e60e4b577448fe7d2972726d3bfb276d5416c57e'
    &&source.archive.byteLength===108778152&&source.archive.sha256==='8f51ac316a793c2a532ade2bbd9895cbe85e3fee2c53154c0000cac516ffa91a');
  if(source.schemaVersion!=='usct.retained-source-inventory/v2')throw new Error('Private actual compact source held');
  need(source.selection.archiveEntries===58&&source.selection.memberCrc32==='e2bf3ac4'&&auditSha(auditJson(source))===expected.sourceInventorySha256
    &&auditSha(JSON.stringify(acceptedPaths))===expected.acceptedPathsSha256);
  const {sha256,...body}=recipe;
  need(sha256===expected.recipeSha256&&auditSha(JSON.stringify(body))===sha256
    &&recipe.reportProfile==='sharded-title-compact-html/v3'&&recipe.titleWitnessProfile==='prepared-source-compact-title/v1'
    &&recipe.sourceTransportProfile==='selected-stream-file/v1'&&recipe.acceptedGitReadProfile==='git-object-batch/v1'
    &&recipe.literalBracketProjectionProfile===undefined&&recipe.unqualifiedNotesFallbackProfile===undefined
    &&recipe.candidateOrdinaryTypography===(options.literalCandidateOrdinary?'publisher-literal-punctuation/v1':undefined)
    &&recipe.candidateTableTypography===(options.literalCandidateTables?'publisher-literal-punctuation/v1':undefined));
}
