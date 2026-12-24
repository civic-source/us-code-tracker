/** Private opt-in sharded title diagnostic protocol. This module has no
 * source reader, producer, renderer, or release decision. Existing v1 manifest
 * and resume are untouched. Parent must independently validate source inventory,
 * exact check/receipt rosters, runtime and transport before using this seam. */
import { constants, type BigIntStats } from 'node:fs';
import { createHash } from 'node:crypto';
import { lstat, open, realpath, readdir } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import type { AuditSourceRecord } from './source-audit-oracle.js';
import type { AuditPayload } from './source-audit-transport.js';
import { auditJson, auditSha } from './source-audit-io.js';

const PRODUCER_HOLDS=new Set(['owner-not-emitted','owner-ambiguous','unsafe-candidate-path','candidate-timestamp-missing','candidate-markdown-too-wide','candidate-path-collision','independent-path-mismatch']);
const IDENTITY_STATES=new Set(['canonical_single','noncanonical_group_or_range','missing_identity','duplicate_identity','unresolved_chapter','unsupported_subdivision_ancestry']);
const MAX_SHARD=32*1024**2, MAX_INDEX=1024*1024, MAX_ROWS=25600, MAX_FILES=200000, MAX_TOTAL=16*1024**3;
const WINDOW=100, TRANSPORT_WINDOW=1000;
const DIGEST=/^[a-f0-9]{64}$/;
const file=(p:string)=>/^(?:audit-report-v2-index|audit-report-v2-(?:canonical|identity|transport)-[0-9]{4})\.json$/.exec(p)?.[0]===p;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
function need(v:unknown):asserts v {if(!v)throw new Error('Private sharded title report held');}
function keys(v:unknown,ks:string[]):v is Record<string,unknown>{return object(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));}
function decimals(v:unknown,n:number):v is string[]{return Array.isArray(v)&&v.length===n&&v.every(x=>typeof x==='string'&&/^(?:0|[1-9][0-9]{0,24})$/.exec(x)?.[0]===x);}
function digest(v:unknown):v is string{return typeof v==='string'&&DIGEST.exec(v)?.[0]===v;}
function integer(v:unknown,max:number,min=0):v is number{return typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;}
function same(a:unknown,b:unknown){return JSON.stringify(a)===JSON.stringify(b);}
function rawObject(raw:Buffer,cap:number):Record<string,unknown>{
  need(Buffer.isBuffer(raw)&&raw.length>0&&raw.length<=cap);
  const text=new TextDecoder('utf-8',{fatal:true}).decode(raw),value:unknown=JSON.parse(text);
  need(object(value)&&auditJson(value)===text);return value;
}
type Pin={byteLength:number;sha256:string};
function pin(raw:Buffer):Pin{return {byteLength:raw.length,sha256:auditSha(raw)};}
function checkPin(value:unknown,cap=MAX_SHARD):value is Pin{return keys(value,['byteLength','sha256'])&&integer(value.byteLength,cap,1)&&digest(value.sha256);}
type Row=Record<string,unknown>;
export interface ShardedHeader {
  sourceSha256:string; memberBytes:number; title:string; edition:string;
  inventory:Pin; recipeSha256:string; acceptedRef:string; generatedAt:string;
  acceptedInventorySha256:string; sourceInventorySha256:string; recipeFileSha256:string; extraAcceptedPaths:number;
  reportProfile:'sharded-title-report/v2';
  acceptedGitReadProfile?:'git-object-batch/v1';
  dependencyLockSha256:string; candidateProducerSha256:string; compilerDistributions:Record<string,string>;
  candidateTableTypography?:'publisher-literal-punctuation/v1';candidateOrdinaryTypography?:'publisher-literal-punctuation/v1';
  sourceTransportProfile?:'selected-stream-file/v1';inputMaterializationReceipt?:Pin;
  titleWitnessProfile?:'prepared-source-title/v1';titleWitnessOperation?:Pin;titleWitnessReceipt?:Pin;
}
export interface CompactShardedHeader extends Omit<ShardedHeader,'reportProfile'|'titleWitnessProfile'> {
  reportProfile:'sharded-title-compact-html/v3';
  titleWitnessProfile:'prepared-source-compact-title/v1';
  compactProfile:'compact-html-window/v1';
  compactTransportManifest:Pin;
}
type AnyShardedHeader=ShardedHeader|CompactShardedHeader;
type Counts={canonical:number;identityHeld:number;producerHeld:number;witnessPass:number;witnessHeld:number;qualified:number;qualificationHeld:number};
type Descriptor=Pin&{path:string;kind:'canonical'|'identity'|'transport';ordinal:number;count:number};
export type Shard={descriptor:Descriptor;raw:Buffer};
function header(value:unknown,compact=false):value is AnyShardedHeader{
  if(!object(value))return false;
  const optional=['candidateTableTypography','candidateOrdinaryTypography'].filter(k=>Object.hasOwn(value,k));
  const acceptedGit=Object.hasOwn(value,'acceptedGitReadProfile')?['acceptedGitReadProfile']:[];
  const stream=['sourceTransportProfile','inputMaterializationReceipt'].filter(k=>Object.hasOwn(value,k));
  const titleWitness=['titleWitnessProfile','titleWitnessOperation','titleWitnessReceipt'].filter(k=>Object.hasOwn(value,k));
  const compactKeys=compact?['compactProfile','compactTransportManifest']:[];
  if(compact&&(!acceptedGit.length||stream.length!==2||titleWitness.length!==3||value.compactProfile!=='compact-html-window/v1'||!checkPin(value.compactTransportManifest,MAX_SHARD)))return false;
  return optional.every(k=>value[k]==='publisher-literal-punctuation/v1')&&(!acceptedGit.length||value.acceptedGitReadProfile==='git-object-batch/v1')
    &&(stream.length===0||stream.length===2&&value.sourceTransportProfile==='selected-stream-file/v1'&&checkPin(value.inputMaterializationReceipt,8192))
    &&(titleWitness.length===0||titleWitness.length===3&&stream.length===2&&value.titleWitnessProfile===(compact?'prepared-source-compact-title/v1':'prepared-source-title/v1')&&checkPin(value.titleWitnessOperation,MAX_INDEX)&&checkPin(value.titleWitnessReceipt,MAX_INDEX))&&keys(value,['sourceSha256','memberBytes','title','edition','inventory','recipeSha256','acceptedRef','generatedAt','acceptedInventorySha256','sourceInventorySha256','recipeFileSha256','extraAcceptedPaths','reportProfile','dependencyLockSha256','candidateProducerSha256','compilerDistributions',...optional,...acceptedGit,...stream,...titleWitness,...compactKeys])
    && digest(value.sourceSha256)&&integer(value.memberBytes,128*1024**2,1)
    && typeof value.title==='string'&&/^(?:[1-9]|[1-4][0-9]|5[0-4])$/.exec(value.title)?.[0]===value.title
    && typeof value.edition==='string'&&/^PL [0-9]+-[0-9]+(?:not[0-9]+)*$/.exec(value.edition)?.[0]===value.edition
    && checkPin(value.inventory)&&digest(value.recipeSha256)
    && typeof value.acceptedRef==='string'&&/^[a-f0-9]{40}$/.exec(value.acceptedRef)?.[0]===value.acceptedRef
    && typeof value.generatedAt==='string'&&Number.isFinite(Date.parse(value.generatedAt))&&new Date(value.generatedAt).toISOString()===value.generatedAt
    && digest(value.acceptedInventorySha256)&&digest(value.sourceInventorySha256)&&digest(value.recipeFileSha256)&&value.reportProfile===(compact?'sharded-title-compact-html/v3':'sharded-title-report/v2')&&integer(value.extraAcceptedPaths,MAX_ROWS)
    &&digest(value.dependencyLockSha256)&&digest(value.candidateProducerSha256)&&keys(value.compilerDistributions,['@civic-source/transformer','@civic-source/shared','@civic-source/types'])&&Object.values(value.compilerDistributions).every(digest);
}
function ordinalName(kind:Descriptor['kind'],ordinal:number){
  need(integer(ordinal,MAX_ROWS-1));return 'audit-report-v2-'+kind+'-'+String(ordinal).padStart(4,'0')+'.json';
}
function expectedRows(rows:readonly AuditSourceRecord[],title:string){
  need(Array.isArray(rows)&&rows.length>0&&rows.length<=MAX_ROWS);
  const canon:AuditSourceRecord[]=[],held:AuditSourceRecord[]=[],seen=new Set<string>(),sections=new Set<string>(),paths=new Set<string>();
  for(let i=0;i<rows.length;i++){
    const row:AuditSourceRecord=rows[i]!;
    need(object(row)&&row.index===i&&typeof row.identityState==='string'&&IDENTITY_STATES.has(row.identityState)&&['identifier','section','chapter','path','locator'].every(k=>Object.hasOwn(row,k)));
    if(row.identityState==='canonical_single'){
      need(typeof row.identifier==='string'&&typeof row.section==='string'&&/^[0-9]+[A-Za-z]*$/.exec(row.section)?.[0]===row.section
        &&typeof row.chapter==='string'&&/^[A-Za-z0-9-]+$/.exec(row.chapter)?.[0]===row.chapter&&row.identifier==='/us/usc/t'+title+'/s'+row.section
        &&row.path==='statutes/title-'+title+'/chapter-'+row.chapter+'/section-'+row.section+'.md'&&!seen.has(row.identifier)&&!sections.has(row.section)&&!paths.has(row.path));
      seen.add(row.identifier);sections.add(row.section);paths.add(row.path);canon.push(row);
    }else {need(row.path===null);held.push(row);}
  }
  return {canon,held};
}
/** Exact operational roster of the cold streaming+parse-once sharded parent.
 * Source canonical windows, including all-held windows, determine every plan
 * and phase file. Emitted windows alone receive old-compatible stderr. */
export function shardedOperationalRoster(inventoryRows:readonly AuditSourceRecord[],emittedWindows:readonly number[]):string[]{
  need(Array.isArray(inventoryRows)&&inventoryRows.length>0&&inventoryRows.length<=MAX_ROWS);
  const canonical:AuditSourceRecord[]=[];
  for(let i=0;i<inventoryRows.length;i++){const row:AuditSourceRecord=inventoryRows[i]!;need(object(row)&&row.index===i&&typeof row.identityState==='string'&&IDENTITY_STATES.has(row.identityState));if(row.identityState==='canonical_single')canonical.push(row);}
  const windows=Math.ceil(canonical.length/WINDOW);need(windows>0&&Array.isArray(emittedWindows)&&emittedWindows.every((n,i)=>integer(n,windows-1)&&(!i||n>emittedWindows[i-1]!)));
  const paths=['audit-operation.json','input-materialization.json','inventory.stderr.txt','title-producer-plan.json','title-producer-result/receipt.json','title-producer.stderr.txt','title-producer.stdout.txt','title-witness-operation.json'];
  const emitted=new Set(emittedWindows);
  const plans=[['footnote','footnotes'],['notesTables','tables'],['operativeBlank','operative-blanks'],['deepItems','deep-items']] as const;
  for(let i=0;i<windows;i++){
    const name='batch-'+String(i).padStart(4,'0'),rows=canonical.slice(i*WINDOW,(i+1)*WINDOW);
    paths.push(name+'-candidate/candidate-manifest.json',name+'-phase-metrics.json');
    if(emitted.has(i))paths.push(name+'.stderr.txt');
    for(const [key,suffix] of plans){
      const scoped=rows.filter(r=>Object.hasOwn(r,key));
      need(scoped.every(r=>object(r[key])));
      if(scoped.length)paths.push(name+'-'+suffix+'.json');
    }
  }
  return paths.sort();
}
function sourceRow(expected:AuditSourceRecord,actual:Row){
  need(object(actual)&&Object.entries(expected).every(([k,v])=>Object.hasOwn(actual,k)&&same(actual[k],v)));
}
function witness(v:unknown):v is Row&{pass:boolean;exitCode:0|1;sha256:string}{
  return keys(v,['pass','exitCode','sha256','canonicalTextSha256','wordCounts','issues','unknownElements'])&&Array.isArray(v.issues)&&Array.isArray(v.unknownElements)&&typeof v.pass==='boolean'&&(v.exitCode===0||v.exitCode===1)&&v.pass===(v.exitCode===0)&&(!v.pass||v.issues.length===0&&v.unknownElements.length===0)&&digest(v.sha256);
}
const canonicalHold='producer_held';
function recordCounts(expected:AuditSourceRecord[],rows:Row[],batch:Row|null):Counts{
  need(Array.isArray(rows)&&rows.length===expected.length&&rows.length>0&&rows.length<=WINDOW);
  const totals=zero();
  const emitted=new Map<string,Row>(),held=new Map<string,Row>();
  if(batch){
    need(keys(batch,['name','sections','candidate'])&&keys(batch.candidate,['schemaVersion','state','source','title','sections','releaseLabel','generatedAt','compilerDistributions','dependencyLockSha256','candidateProducerSha256','files','heldSections'])
      &&same(batch.candidate.sections,expected.map(r=>r.section).sort())&&object(batch.candidate)&&Array.isArray(batch.candidate.files)&&Array.isArray(batch.candidate.heldSections));
    for(const [list,map] of [[batch.candidate.files,emitted],[batch.candidate.heldSections,held]] as const){
      for(const v of list){
        need(object(v)&&typeof v.section==='string'&&!emitted.has(v.section)&&!held.has(v.section));
        if(map===emitted)need(keys(v,Object.hasOwn(v,'tablesSha256')?['path','section','sha256','tablesSha256']:['path','section','sha256'])&&digest(v.sha256)&&(!Object.hasOwn(v,'tablesSha256')||digest(v.tablesSha256)));
        else need(keys(v,['section','reason'])&&typeof v.reason==='string'&&PRODUCER_HOLDS.has(v.reason));
        map.set(v.section,v);
      }
    }
    need(emitted.size+held.size===expected.length);
  }
  for(let i=0;i<expected.length;i++){
    const e=expected[i]!,r=rows[i]!;sourceRow(e,r);
    need(typeof r.candidatePass==='boolean'&&typeof r.storedPass==='boolean');
    if(!batch){
      need(e.identityState!=='canonical_single'&&keys(r,[...Object.keys(e),'candidatePass','storedPass','classification'])&&r.candidatePass===false&&r.storedPass===false&&r.classification==='identity_unresolved');
      totals.identityHeld++;continue;
    }
    need(e.identityState==='canonical_single'&&typeof e.section==='string'&&r.operationallyComplete===true&&digest(r.stagingKey));
    totals.canonical++;
    const f=emitted.get(e.section),h=held.get(e.section);
    need(Boolean(f)!==Boolean(h));
    if(h){
      need(keys(r,[...Object.keys(e),'stagingKey','classification','producerHoldReason','operationallyComplete','candidatePass','storedPass','candidatePath','candidateSha256','candidateWitness','storedWitness','storedSha256','storedComparison']));
      need(r.classification===canonicalHold&&typeof h.reason==='string'&&h.reason===r.producerHoldReason
        &&r.candidatePass===false&&r.storedPass===false&&r.candidatePath===null&&r.candidateSha256===null&&r.candidateWitness===null&&r.storedWitness===null
        &&r.storedComparison==='not-examined-producer-held'&&(r.storedSha256===null||digest(r.storedSha256)));
      totals.producerHeld++;continue;
    }
    const optional=['candidateTableTypography','candidateOrdinaryTypography'].filter(k=>Object.hasOwn(r,k));
    need(optional.length<=1&&optional.every(k=>r[k]==='publisher-literal-punctuation/v1')
      &&keys(r,[...Object.keys(e),...optional,'stagingKey','difference','acceptedReleaseMatches','acceptedPathMatches','storedSha256','candidateSha256','candidatePath','bodySha256','operationallyComplete','storedPass','candidatePass','classification','candidateWitness','storedWitness'])&&digest(r.bodySha256));
    need(f&&Boolean(e.notesTables)===Object.hasOwn(f,'tablesSha256')&&f.path===e.path&&digest(f.sha256)&&r.candidateSha256===f.sha256&&r.candidatePath===String(batch.name)+'-candidate/'+e.path
      &&typeof r.acceptedReleaseMatches==='boolean'&&typeof r.acceptedPathMatches==='boolean'&&witness(r.candidateWitness)
      &&(r.storedSha256===null?r.storedWitness===null:digest(r.storedSha256)&&witness(r.storedWitness)));
    const pass=r.candidateWitness.pass&&r.acceptedReleaseMatches&&r.acceptedPathMatches;
    need(r.storedPass===(r.storedWitness!==null&&witness(r.storedWitness)&&r.storedWitness.pass)&&r.candidatePass===pass);
    const classification=!r.acceptedPathMatches?'accepted_path_conflict':!r.acceptedReleaseMatches?'accepted_release_mismatch':!pass?'current_candidate_blocked':r.storedPass?'both_fragment_pass':r.storedSha256===null?'new_source_record_fragment_pass':'stored_failure_current_fragment_pass';
    need(r.classification===classification);
    if(r.candidateWitness.pass)totals.witnessPass++;else totals.witnessHeld++;
    if(pass)totals.qualified++;else if(r.candidateWitness.pass)totals.qualificationHeld++;
  }
  return totals;
}
function add(a:Counts,b:Counts):Counts{return {canonical:a.canonical+b.canonical,identityHeld:a.identityHeld+b.identityHeld,producerHeld:a.producerHeld+b.producerHeld,witnessPass:a.witnessPass+b.witnessPass,witnessHeld:a.witnessHeld+b.witnessHeld,qualified:a.qualified+b.qualified,qualificationHeld:a.qualificationHeld+b.qualificationHeld};}
function zero():Counts{return {canonical:0,identityHeld:0,producerHeld:0,witnessPass:0,witnessHeld:0,qualified:0,qualificationHeld:0};}
function shard(kind:Descriptor['kind'],ordinal:number,count:number,data:unknown):Shard{
  const raw=Buffer.from(auditJson(data));need(raw.length>0&&raw.length<=MAX_SHARD);
  return {descriptor:{path:ordinalName(kind,ordinal),kind,ordinal,count,...pin(raw)},raw};
}
/** Parent passes one fully verified canonical <=100 owner window at a time. */
export function canonicalReportShard(ordinal:number,expected:AuditSourceRecord[],batch:Row,records:Row[]):Shard{
  const name='batch-'+String(ordinal).padStart(4,'0');need(batch.name===name&&same(batch.sections,expected.map(r=>r.section)));
  const rows=[...records].sort((a,b)=>Number(a.index)-Number(b.index));
  const counts=recordCounts(expected,rows,batch);
  return shard('canonical',ordinal,rows.length,{schema:'usct.private-audit-report-window/v2',name,counts,batch,records:rows});
}
export function identityReportShard(ordinal:number,expected:AuditSourceRecord[],records:Row[]):Shard{
  const counts=recordCounts(expected,records,null);
  return shard('identity',ordinal,records.length,{schema:'usct.private-audit-report-identity/v2',counts,records});
}
function transportPath(path:unknown):path is string{
  return typeof path==='string'&&path.length<=1024&&!path.startsWith('/')&&/^[A-Za-z0-9_./-]+$/.exec(path)?.[0]===path
    &&path.split('/').every(p=>p!=='.'&&p!=='..'&&p.length>0)&&!path.startsWith('audit-report-v2-');
}
function transportRows(rows:AuditPayload[]){
  need(Array.isArray(rows)&&rows.length<=MAX_FILES);
  let prior='',bytes=0;
  for(const row of rows){
    need(keys(row,['path','sha256','byteLength'])&&transportPath(row.path)&&row.path>prior&&digest(row.sha256)&&integer(row.byteLength,128*1024**2));
    prior=row.path;bytes+=row.byteLength;need(bytes<=MAX_TOTAL);
  }
  return bytes;
}
export function transportReportShards(rows:AuditPayload[]):Shard[]{
  transportRows(rows);const result:Shard[]=[];
  for(let i=0;i<rows.length;i+=TRANSPORT_WINDOW){const page=rows.slice(i,i+TRANSPORT_WINDOW);result.push(shard('transport',i/TRANSPORT_WINDOW,page.length,{schema:'usct.private-audit-report-transport/v2',rows:page}));}
  return result;
}
type Read=(descriptor:Descriptor)=>Promise<Buffer>;
export type RootBudget={bytes:number;files:number};
type ReadStdout=(pin:AuditPayload)=>Promise<Buffer>;
type Index={schema:'usct.private-sharded-source-audit/v2'|'usct.private-sharded-source-audit/v3';header:AnyShardedHeader;shards:Descriptor[];operationalPaths:string[];counts:Counts;transportLeaves:number;transportBytes:number;shardBytes:number;selectedFragmentQualified:boolean;operationalFailures:false;candidateOnly:true;publisherAcquisitionVerified:false;dataAccepted:false;buildCompleted:false;deploymentVerified:false;releaseAuthority:false};
function descriptor(v:unknown):v is Descriptor{
  return keys(v,['path','kind','ordinal','count','byteLength','sha256'])&&['canonical','identity','transport'].includes(String(v.kind))
    &&integer(v.ordinal,MAX_ROWS-1)&&integer(v.count,v.kind==='transport'?TRANSPORT_WINDOW:WINDOW,1)
    &&v.path===ordinalName(v.kind as Descriptor['kind'],v.ordinal)&&integer(v.byteLength,MAX_SHARD,1)&&digest(v.sha256);
}
/** Pure closed verification and composition, no source or renderer calls.
 * Caller supplies already independently checked inventory and freshly observed
 * exact canonical transport; it must derive that list from actual held files
 * and exclude only the exact known report output namespace. */
export async function composeShardedIndex(h:ShardedHeader,inventoryRows:readonly AuditSourceRecord[],descriptors:Descriptor[],
  actualTransport:AuditPayload[],read:Read,readStdout:ReadStdout,budget:RootBudget):Promise<Buffer>{
  return composeShardedIndexProfile(h,inventoryRows,descriptors,actualTransport,read,readStdout,budget,false);
}
/** Explicit logical-only compact semantic composition. Caller independently
 * verifies exact physical compact roster/frames and true outer ownership;
 * never route a compact header through the old V2 directory proof.
 */
export async function composeCompactShardedIndex(h:CompactShardedHeader,inventoryRows:readonly AuditSourceRecord[],descriptors:Descriptor[],
  actualTransport:AuditPayload[],read:Read,readLogical:ReadStdout,logicalBudget:RootBudget):Promise<Buffer>{
  return composeShardedIndexProfile(h,inventoryRows,descriptors,actualTransport,read,readLogical,logicalBudget,true);
}
async function composeShardedIndexProfile(h:AnyShardedHeader,inventoryRows:readonly AuditSourceRecord[],descriptors:Descriptor[],
  actualTransport:AuditPayload[],read:Read,readStdout:ReadStdout,budget:RootBudget,compact:boolean):Promise<Buffer>{
  need(header(h,compact));const {canon,held}=expectedRows(inventoryRows,h.title);
  const expected=[...Array.from({length:Math.ceil(canon.length/WINDOW)},(_,ordinal)=>({kind:'canonical',ordinal,count:Math.min(WINDOW,canon.length-ordinal*WINDOW)})),
    ...Array.from({length:Math.ceil(held.length/WINDOW)},(_,ordinal)=>({kind:'identity',ordinal,count:Math.min(WINDOW,held.length-ordinal*WINDOW)})),
    ...Array.from({length:Math.ceil(actualTransport.length/TRANSPORT_WINDOW)},(_,ordinal)=>({kind:'transport',ordinal,count:Math.min(TRANSPORT_WINDOW,actualTransport.length-ordinal*TRANSPORT_WINDOW)}))];
  need(Array.isArray(descriptors)&&descriptors.length===expected.length&&descriptors.length>0);
  const transportBytes=transportRows(actualTransport);
  const member=actualTransport.find(r=>r.path==='input.xml'),inv=actualTransport.find(r=>r.path==='inventory.stdout.json');
  need(member?.sha256===h.sourceSha256&&member.byteLength===h.memberBytes&&inv?.sha256===h.inventory.sha256&&inv.byteLength===h.inventory.byteLength);
  const transportMap=new Map(actualTransport.map(row=>[row.path,row]));const usedPaths=new Set(['input.xml','inventory.stdout.json']);
  function needPayload(path:string,expectedSha?:string,expectedBytes?:number):AuditPayload{
    const value=transportMap.get(path);need(value&&!usedPaths.has(path)&&value.byteLength>0&&(expectedSha===undefined||value.sha256===expectedSha)&&(expectedBytes===undefined||value.byteLength===expectedBytes));
    usedPaths.add(path);return value;
  }
  function knownPayload(path:string,value:unknown){
    const raw=Buffer.from(auditJson(value));return needPayload(path,auditSha(raw),raw.length);
  }
  const rawSource=needPayload('audit-source-inventory.json',h.sourceInventorySha256),sourceMeta=rawObject(await evidence(rawSource,8192),8192);
  need(keys(sourceMeta,['schemaVersion','title','releaseLabel','archive','member','listing','selection'])&&sourceMeta.schemaVersion==='usct.retained-source-inventory/v2'&&sourceMeta.title===h.title&&sourceMeta.releaseLabel===h.edition);
  const edition=/^PL ([1-9][0-9]{0,2})-([1-9][0-9]{0,4})((?:not[1-9][0-9]{0,4})*)$/.exec(h.edition);need(edition&&edition[0]===h.edition);
  const exclusions=edition[3]!.split('not').slice(1).map(Number);need(exclusions.every((law,i)=>law<Number(edition[2])&&(i===0||law>exclusions[i-1]!)));
  const {archive,member:memberMeta,listing,selection}=sourceMeta;
  need(keys(archive,['url','sha256','byteLength'])&&digest(archive.sha256)&&integer(archive.byteLength,128*1024**2,1)
    &&archive.url==='https://uscode.house.gov/download/releasepoints/us/pl/'+edition[1]+'/'+edition[2]+edition[3]+'/xml_uscAll@'+edition[1]+'-'+edition[2]+edition[3]+'.zip'
    &&keys(memberMeta,['name','sha256','byteLength'])&&memberMeta.name==='usc'+h.title.padStart(2,'0')+'.xml'&&memberMeta.sha256===h.sourceSha256&&memberMeta.byteLength===h.memberBytes
    &&keys(listing,['url','sha256','byteLength'])&&listing.url==='https://uscode.house.gov/download.html'&&digest(listing.sha256)&&integer(listing.byteLength,1024**2,1)
    &&keys(selection,['archiveEntries','memberCrc32'])&&integer(selection.archiveEntries,64,2)&&typeof selection.memberCrc32==='string'&&/^[a-f0-9]{8}$/.exec(selection.memberCrc32)?.[0]===selection.memberCrc32);
  const recipePayload=needPayload('audit-recipe.json',h.recipeFileSha256),recipe=rawObject(await evidence(recipePayload,MAX_INDEX),MAX_INDEX);
  const recipeOptions=['candidateOrdinaryTypography','candidateTableTypography','acceptedGitReadProfile','sourceTransportProfile','titleWitnessProfile'].filter(k=>Object.hasOwn(h,k));
  need(keys(recipe,['schemaVersion','nodeVersion','pythonVersion','unicodeVersion','files','compilerDistributions','sha256','reportProfile',...recipeOptions])
    &&same(Object.keys(recipe),['schemaVersion','nodeVersion','pythonVersion','unicodeVersion',...recipeOptions,'reportProfile','files','compilerDistributions','sha256'])
    &&recipe.schemaVersion==='usct.source-audit-recipe/v1'&&recipe.reportProfile===h.reportProfile&&recipe.sha256===h.recipeSha256
    &&typeof recipe.nodeVersion==='string'&&typeof recipe.pythonVersion==='string'&&typeof recipe.unicodeVersion==='string'
    &&recipeOptions.every(k=>recipe[k]===(h as unknown as Row)[k])&&object(recipe.files)&&Object.keys(recipe.files).length>0&&Object.keys(recipe.files).length<=512
    &&same(Object.keys(recipe.files),Object.keys(recipe.files).sort())&&Object.entries(recipe.files).every(([p,d])=>transportPath(p)&&digest(d))
    &&['scripts/lib/source-audit-stream-member.ts','scripts/lib/source-audit-title-witness.ts','scripts/lib/source-audit-sharded-parent.ts','scripts/lib/source-audit-sharded-report.ts'].every(p=>digest((recipe.files as Row)[p]))
    &&Object.hasOwn(recipe.files,'scripts/lib/source-audit-accepted-batch.ts')===Boolean(h.acceptedGitReadProfile)&&(!h.acceptedGitReadProfile||digest(recipe.files['scripts/lib/source-audit-accepted-batch.ts']))
    &&(!h.sourceTransportProfile||digest(recipe.files['scripts/python/private_audit_member_materialize.py']))
    &&(!h.titleWitnessProfile||digest(recipe.files['scripts/python/private_audit_title_witness.py']))
    &&(!compact||['scripts/lib/source-audit-compact-evidence.mjs','scripts/lib/source-audit-compact-window.mjs','scripts/lib/source-audit-compact-verify.ts','scripts/lib/source-audit-compact-logical-transport.mjs','scripts/python/private_audit_compact_evidence.py','scripts/python/private_audit_compact_window_reader.py','scripts/python/private_audit_compact_witness_window.py','scripts/python/private_audit_compact_title_windows.py','scripts/python/private_audit_compact_verify_window.py'].every(p=>digest((recipe.files as Row)[p])))
    &&recipe.files['pnpm-lock.yaml']===h.dependencyLockSha256&&recipe.files['scripts/lib/source-correction-candidate.ts']===h.candidateProducerSha256&&same(recipe.compilerDistributions,h.compilerDistributions));
  const {sha256:recipeDigest,...recipeBody}=recipe;need(auditSha(JSON.stringify(recipeBody))===recipeDigest);
  const inventoryRaw=await evidence(inv,MAX_SHARD),inventory:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(inventoryRaw));
  need(keys(inventory,['schemaVersion','source_xml_sha256','title','releaseLabel','topLevelSourceRecords','rawSectionNodes','excludedNestedSections','normalizationUnicodeVersion','pythonRuntimeVersion','records'])
    &&inventory.schemaVersion==='usct.source-fidelity-inventory/v1'&&inventory.source_xml_sha256===h.sourceSha256&&inventory.title===h.title&&inventory.releaseLabel===h.edition
    &&inventory.topLevelSourceRecords===inventoryRows.length&&integer(inventory.rawSectionNodes,1000000)&&integer(inventory.excludedNestedSections,1000000)
    &&inventory.rawSectionNodes===inventoryRows.length+inventory.excludedNestedSections&&inventory.pythonRuntimeVersion===recipe.pythonVersion&&inventory.normalizationUnicodeVersion===recipe.unicodeVersion&&same(inventory.records,inventoryRows));
  const acceptedPayload=needPayload('accepted-audit-inventory.json',h.acceptedInventorySha256),accepted=rawObject(await evidence(acceptedPayload,MAX_SHARD),MAX_SHARD);
  need(keys(accepted,['paths','extraPaths','missingPaths'])&&Array.isArray(accepted.paths)&&accepted.paths.length<=MAX_ROWS
    &&accepted.paths.every(p=>typeof p==='string'&&/^[A-Za-z0-9_./-]+$/.exec(p)?.[0]===p&&p.startsWith('statutes/title-'+h.title+'/')&&/^statutes\/title-[0-9]+\/chapter-[A-Za-z0-9-]+\/section-[A-Za-z0-9-]+\.md$/.exec(p)?.[0]===p)
    &&same(accepted.paths,[...new Set(accepted.paths)].sort()));
  const acceptedPaths=accepted.paths as string[],sourcePaths=canon.map(r=>r.path!);
  const acceptedSet=new Set(acceptedPaths),sourceSet=new Set(sourcePaths),acceptedBySection=new Map<string,string[]>();
  for(const p of acceptedPaths){const name=p.slice(p.lastIndexOf('/')+1);const group=acceptedBySection.get(name)??[];group.push(p);acceptedBySection.set(name,group);}
  const actualExtra=acceptedPaths.filter(p=>!sourceSet.has(p)),actualMissing=sourcePaths.filter(p=>!acceptedSet.has(p)).sort();
  need(same(accepted.extraPaths,actualExtra)&&same(accepted.missingPaths,actualMissing)&&actualExtra.length===h.extraAcceptedPaths);
  const witnessWindows:Row[]=[],witnessResultRows:Row[]=[],emittedWindows:number[]=[],compactExpected:AuditPayload[][]=[];let counts=zero(),shardBytes=0;
  function oldPin(p:Pin){return {bytes:p.byteLength,sha256:p.sha256};}
  async function evidence(p:AuditPayload,cap=MAX_SHARD):Promise<Buffer>{need(p.byteLength<=cap);const raw=await readStdout(p);need(raw.length===p.byteLength&&auditSha(raw)===p.sha256);return raw;}
  for(let i=0;i<expected.length;i++){
    const d=descriptors[i]!,e=expected[i]!;need(descriptor(d)&&d.kind===e.kind&&d.ordinal===e.ordinal&&d.count===e.count);
    const raw=await read(d);need(raw.length===d.byteLength&&auditSha(raw)===d.sha256);
    const value=rawObject(raw,MAX_SHARD);shardBytes+=raw.length;need(shardBytes+transportBytes<=MAX_TOTAL);
    if(d.kind==='transport'){
      need(keys(value,['schema','rows'])&&value.schema==='usct.private-audit-report-transport/v2'&&same(value.rows,actualTransport.slice(d.ordinal*TRANSPORT_WINDOW,(d.ordinal+1)*TRANSPORT_WINDOW)));continue;
    }
    const want=(d.kind==='canonical'?canon:held).slice(d.ordinal*WINDOW,(d.ordinal+1)*WINDOW);
    need(Array.isArray(value.records)&&value.records.length===want.length);
    if(d.kind==='canonical'){
      need(keys(value,['schema','name','counts','batch','records'])&&value.schema==='usct.private-audit-report-window/v2'&&object(value.batch)&&object(value.batch.candidate));
      const c=value.batch.candidate;need(c.schemaVersion==='usct.source-correction-candidate/v1'&&c.state==='candidate'&&same(c.source,{sha256:h.sourceSha256,byteLength:h.memberBytes})&&c.title===h.title&&c.releaseLabel===h.edition&&c.generatedAt===h.generatedAt&&c.dependencyLockSha256===h.dependencyLockSha256&&c.candidateProducerSha256===h.candidateProducerSha256&&same(c.compilerDistributions,h.compilerDistributions));
      for(let i=0;i<want.length;i++){
        const sourceRow=want[i]!,record=value.records[i];need(object(record));
        const rendered=record.classification!=='producer_held';
        const stored=acceptedSet.has(sourceRow.path!);need(stored?digest(record.storedSha256):record.storedSha256===null);
        if(rendered){const identityPaths=acceptedBySection.get('section-'+sourceRow.section+'.md')??[];need(record.acceptedPathMatches===(identityPaths.length<=1&&identityPaths.every(p=>p===sourceRow.path))&&(stored||record.acceptedReleaseMatches===true));}
        const table=rendered&&sourceRow.notesTables&&h.candidateTableTypography;
        const ordinary=rendered&&!sourceRow.notesTables&&!sourceRow.footnote&&h.candidateOrdinaryTypography;
        need(Object.hasOwn(record,'candidateTableTypography')===Boolean(table)&&(!table||record.candidateTableTypography===table)
          &&Object.hasOwn(record,'candidateOrdinaryTypography')===Boolean(ordinary)&&(!ordinary||record.candidateOrdinaryTypography===ordinary));
      }
      const recomposed=canonicalReportShard(d.ordinal,want,value.batch,value.records);need(recomposed.raw.equals(raw));counts=add(counts,value.counts as Counts);
      const batchName=String(value.batch.name);
      const candidatePin=knownPayload(batchName+'-candidate-manifest.json',c);
      need(Array.isArray(c.files));const files=new Map(c.files.map((f:Row)=>[f.section,f]));
      const checks:Row[]=[],lanes:{id:string;identity:string;html:AuditPayload;compact:Row}[]=[];
      for(const row of value.records){
        need(object(row));
        if(row.classification==='producer_held')continue;
        const f=files.get(row.section);need(f&&typeof row.candidatePath==='string'&&digest(row.candidateSha256)&&typeof row.section==='string'&&typeof row.identifier==='string');
        needPayload(row.candidatePath,row.candidateSha256);
        if(Object.hasOwn(f,'tablesSha256')){need(digest(f.tablesSha256));needPayload(row.candidatePath+'.tables.json',f.tablesSha256);}
        for(const lane of ['candidate','stored'] as const){
          const compactWitness=row[lane+'Witness'];if(lane==='stored'&&compactWitness===null)continue;
          need(witness(compactWitness));const id=row.section+'-'+lane,html=needPayload('records/'+id+'.html');
          if(compact)need(html.byteLength<=16*1024**2);
          checks.push({id,section:row.identifier,html:html.path,fragment:true});
          lanes.push({id,identity:row.identifier,html,compact:compactWitness});
        }
      }
      if(checks.length){
        emittedWindows.push(d.ordinal);
        const checkPin=knownPayload(batchName+'-checks.json',{schemaVersion:'usct.fidelity-batch/v1',checks});
        const stdout=needPayload(batchName+'.stdout.json');need(stdout.byteLength<=MAX_SHARD);
        const rawResult=await evidence(stdout);
        const result:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(rawResult));
        need(keys(result,['schemaVersion','source_xml_sha256','checks'])&&result.schemaVersion==='usct.fidelity-batch-result/v1'&&result.source_xml_sha256===h.sourceSha256&&Array.isArray(result.checks)&&result.checks.length===lanes.length);
        for(let i=0;i<lanes.length;i++){
          const lane=lanes[i]!,item=result.checks[i];need(keys(item,['id','exitCode','result'])&&item.id===lane.id&&item.exitCode===lane.compact.exitCode&&object(item.result));
          const report=item.result;
          const names=['operative','editorial_notes','source_credit'];
          need(keys(report,['accepted','section','source_xml_sha256','html_sha256','normalization','normalization_unicode_version','canonical_text_sha256','html_kind','scope','word_counts','unknown_elements','issues'])
            &&report.normalization==='NFC-whitespace-v1'&&typeof report.normalization_unicode_version==='string'
            &&keys(report.canonical_text_sha256,names)&&Object.values(report.canonical_text_sha256).every(v=>keys(v,['source','rendered'])&&digest(v.source)&&digest(v.rendered)&&(!lane.compact.pass||v.source===v.rendered))
            &&keys(report.word_counts,names)&&Object.values(report.word_counts).every(v=>integer(v,128*1024**2)));
          need(report.section===lane.identity&&report.source_xml_sha256===h.sourceSha256&&report.html_sha256===lane.html.sha256&&report.html_kind==='renderer_fragment'&&report.scope==='text-lanes-and-list-placement-v1'
            &&typeof report.accepted==='boolean'&&report.accepted===lane.compact.pass&&Array.isArray(report.issues)&&Array.isArray(report.unknown_elements)
            &&report.accepted===(report.issues.length===0&&report.unknown_elements.length===0));
          for(const name of names){const hashes=(report.canonical_text_sha256 as Row)[name] as Row;const mismatches=report.issues.filter(v=>object(v)&&v.reason==='text_mismatch'&&v.lane===name);need(mismatches.length===(hashes.source===hashes.rendered?0:1));}
          const packet={pass:lane.compact.pass,exitCode:item.exitCode,report};
          const witnessRaw=Buffer.from(auditJson(packet));
          const compact={pass:packet.pass,exitCode:packet.exitCode,sha256:auditSha(witnessRaw),canonicalTextSha256:report.canonical_text_sha256??null,wordCounts:report.word_counts??null,issues:report.issues,unknownElements:report.unknown_elements};
          need(same(compact,lane.compact));needPayload('records/'+lane.id+'-witness.json',compact.sha256,witnessRaw.length);
        }
        if(h.titleWitnessProfile){
          if(compact)compactExpected.push(lanes.map(l=>({path:l.html.path,byteLength:l.html.byteLength,sha256:l.html.sha256})));
          const htmlPins=knownPayload(batchName+'-witness-pins.json',{schema:'usct.private-title-witness-html-pins/v1',rows:lanes.map(l=>({id:l.id,html:l.html.path,bytes:l.html.byteLength,sha256:l.html.sha256}))});
          const duplicate=needPayload('title-witness-result/'+batchName+'.stdout.json',stdout.sha256,stdout.byteLength);
          witnessWindows.push({name:batchName,candidateManifest:oldPin(candidatePin),checks:oldPin(checkPin),htmlPins:oldPin(htmlPins)});
          witnessResultRows.push({name:batchName,checks:lanes.length,exitCode:Math.max(...lanes.map(l=>Number(l.compact.exitCode))),bytes:duplicate.byteLength,sha256:duplicate.sha256});
        }
      }else if(h.titleWitnessProfile){
        if(compact)compactExpected.push([]);
        witnessWindows.push({name:batchName,candidateManifest:oldPin(candidatePin),checks:null,htmlPins:null});
        witnessResultRows.push({name:batchName,checks:0,exitCode:null,bytes:0,sha256:null});
      }
    }else{
      need(keys(value,['schema','counts','records'])&&value.schema==='usct.private-audit-report-identity/v2');
      const recomposed=identityReportShard(d.ordinal,want,value.records);need(recomposed.raw.equals(raw));counts=add(counts,value.counts as Counts);
    }
  }
  let materializationStamp:unknown=null,outputIdentity:unknown=null;
  if(h.sourceTransportProfile){
    need(h.inputMaterializationReceipt);
    const raw=await evidence({path:'input-materialization.json',...h.inputMaterializationReceipt},8192);
    const v:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));
    need(keys(v,['archive','archiveStamp','candidateOnly','member','originalMemberEofVerified','outerCustodyVerified','outputIdentity','publisherAcquisitionVerified','releaseAuthority','retained','retainedReadbackVerified','schema'])
      &&v.schema==='usct.private-audit-selected-materialization-transport/v1'&&v.candidateOnly===true&&v.publisherAcquisitionVerified===false&&v.releaseAuthority===false
      &&v.originalMemberEofVerified===true&&v.outerCustodyVerified===true&&v.retainedReadbackVerified===true
      &&keys(v.member,['bytes','crc32','name','sha256'])&&v.member.bytes===h.memberBytes&&v.member.sha256===h.sourceSha256&&v.member.name===memberMeta.name&&v.member.crc32===selection.memberCrc32
      &&typeof v.member.crc32==='string'&&/^[a-f0-9]{8}$/.exec(v.member.crc32)?.[0]===v.member.crc32
      &&keys(v.archive,['bytes','entries','sha256'])&&v.archive.bytes===archive.byteLength&&v.archive.entries===selection.archiveEntries&&v.archive.sha256===archive.sha256
      &&decimals(v.archiveStamp,9)&&v.archiveStamp[6]===String(archive.byteLength)&&decimals(v.outputIdentity,5)&&keys(v.retained,['name','stamp'])&&v.retained.name==='input.xml'&&decimals(v.retained.stamp,9)&&v.retained.stamp[6]===String(h.memberBytes));
    need(Buffer.from(JSON.stringify(v)+'\n').equals(raw));
    materializationStamp=v.retained.stamp;outputIdentity=v.outputIdentity;
  }
  const compactOperational:AuditPayload[]=[],compactIndexPins:Pin[]=[];
  if(h.titleWitnessProfile){
    need(h.titleWitnessOperation&&h.titleWitnessReceipt&&materializationStamp&&outputIdentity);
    const planPayload=needPayload('title-witness-plan.json'),planRaw=await evidence(planPayload,MAX_INDEX),plan=rawObject(planRaw,MAX_INDEX);
    const basePlanKeys=['schema','source','rootIdentity','inventory','windows','maxOutputBytes'];
    need(keys(plan,compact?[...basePlanKeys,'compactProfile','compactWindows','compactScratchRelative']:basePlanKeys)&&plan.schema===(compact?'usct.private-audit-title-witness-plan/v3':'usct.private-audit-title-witness-plan/v2')
      &&same(plan.source,{bytes:h.memberBytes,sha256:h.sourceSha256,stamp:materializationStamp,title:h.title,edition:h.edition})
      &&same(plan.rootIdentity,outputIdentity)&&same(plan.inventory,oldPin(h.inventory))&&same(plan.windows,witnessWindows)&&integer(plan.maxOutputBytes,MAX_TOTAL,1));
    if(compact){
      need(h.reportProfile==='sharded-title-compact-html/v3'&&plan.compactProfile===h.compactProfile&&plan.compactScratchRelative==='compact-witness-scratch'
        &&Array.isArray(plan.compactWindows)&&plan.compactWindows.length===witnessWindows.length&&compactExpected.length===witnessWindows.length);
      const manifestPath='audit-compact-transport.json',manifestPin={path:manifestPath,...h.compactTransportManifest};
      const manifest=rawObject(await evidence(manifestPin),MAX_SHARD);
      need(keys(manifest,['schema','profile','logicalTransportSha256','packs','candidateOnly','releaseAuthority'])&&manifest.schema==='usct.private-compact-transport-manifest/v1'
        &&manifest.profile===h.reportProfile&&manifest.logicalTransportSha256===auditSha(JSON.stringify(actualTransport))&&Array.isArray(manifest.packs)&&manifest.packs.length===emittedWindows.length&&manifest.candidateOnly===true&&manifest.releaseAuthority===false);
      compactOperational.push(manifestPin);
      let position=0;
      for(let i=0;i<compactExpected.length;i++){
        const expected=compactExpected[i]!,descriptor=plan.compactWindows[i];
        if(!expected.length){need(descriptor===null);continue;}
        const name=String(witnessWindows[i]!.name),packedRelative='compact-evidence/packed-'+name.slice(6),p=manifest.packs[position++];
        need(keys(descriptor,['batch','packedRelative','indexSha256','indexBytes','archiveBytes','rawBytes','planSha256','verificationSha256','retirementSha256'])
          &&descriptor.batch===name&&descriptor.packedRelative===packedRelative&&digest(descriptor.indexSha256)&&integer(descriptor.indexBytes,MAX_INDEX,1)
          &&integer(descriptor.archiveBytes,MAX_TOTAL,1)&&descriptor.rawBytes===expected.reduce((n,r)=>n+r.byteLength,0)&&integer(descriptor.rawBytes,256*1024**2,1)
          &&digest(descriptor.planSha256)&&digest(descriptor.verificationSha256)&&digest(descriptor.retirementSha256)
          &&keys(p,['batch','packedRelative','index','archive','expected','planSha256','verificationSha256','retirementSha256'])
          &&p.batch===name&&p.packedRelative===packedRelative&&same(p.expected,expected)
          &&same(p.index,{path:packedRelative+'/evidence-index.json',byteLength:descriptor.indexBytes,sha256:descriptor.indexSha256})
          &&keys(p.archive,['path','byteLength','sha256'])&&p.archive.path===packedRelative+'/evidence.gzframes'&&p.archive.byteLength===descriptor.archiveBytes&&digest(p.archive.sha256)
          &&p.planSha256===descriptor.planSha256&&p.verificationSha256===descriptor.verificationSha256&&p.retirementSha256===descriptor.retirementSha256);
        const vp={schema:'usct.private-compact-html-verify-plan/v1',batch:name,packedRelative,indexSha256:descriptor.indexSha256,expected,
          archiveBytes:descriptor.archiveBytes,rawBytes:descriptor.rawBytes,candidateOnly:true,releaseAuthority:false};
        const vr={entries:expected.length,rawBytes:descriptor.rawBytes,archiveBytes:descriptor.archiveBytes,indexSha256:descriptor.indexSha256,releaseAuthority:false};
        const rt={schema:'usct.private-compact-html-retirement/v1',batch:name,planSha256:descriptor.planSha256,verificationSha256:descriptor.verificationSha256,indexSha256:descriptor.indexSha256,retiredScratchLeaves:expected.length,candidateOnly:true,releaseAuthority:false};
        for(const [suffix,raw,h] of [['verify-plan',Buffer.from(auditJson(vp)),descriptor.planSha256],['verify-receipt',Buffer.from(JSON.stringify(vr)+'\n'),descriptor.verificationSha256],['retirement',Buffer.from(auditJson(rt)),descriptor.retirementSha256]] as const){
          const pin={path:name+'-compact-html-'+suffix+'.json',byteLength:raw.length,sha256:h};
          need(auditSha(raw)===h&&(await evidence(pin,MAX_INDEX)).equals(raw));compactOperational.push(pin);
        }
        // The independently verified frame index is metadata counted in
        // logical budget even though physical archive bytes are separate.
        compactIndexPins.push({byteLength:descriptor.indexBytes,sha256:descriptor.indexSha256});
      }
      need(position===manifest.packs.length);
    }
    const receiptPayload=needPayload('title-witness-result/receipt.json',h.titleWitnessReceipt.sha256,h.titleWitnessReceipt.byteLength),receiptRaw=await evidence(receiptPayload,MAX_INDEX);
    const receipt:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(receiptRaw));
    const code=Math.max(0,...witnessResultRows.map(r=>r.exitCode===null?0:Number(r.exitCode)));
    const receiptKeys=['schema','planSha256','sourceSha256','windows','exitCode','candidateOnly','releaseAuthority'];
    need(keys(receipt,compact?[...receiptKeys,'compactProfile','compactWindowsSha256','compactTransportOnly']:receiptKeys)&&receipt.schema===(compact?'usct.private-audit-title-witness-result/v2':'usct.private-audit-title-witness-result/v1')
      &&(!compact||receipt.compactProfile==='compact-html-window/v1'&&receipt.compactWindowsSha256===auditSha(auditJson(plan.compactWindows))&&receipt.compactTransportOnly===true)
      &&receipt.planSha256===planPayload.sha256&&receipt.sourceSha256===h.sourceSha256&&receipt.exitCode===code&&receipt.candidateOnly===true&&receipt.releaseAuthority===false
      &&Array.isArray(receipt.windows)&&receipt.windows.length===witnessResultRows.length&&receipt.windows.every((r,i)=>keys(r,['name','checks','exitCode','bytes','sha256'])&&Object.entries(witnessResultRows[i]!).every(([k,v])=>r[k]===v))
      &&receiptRaw.length+witnessResultRows.reduce((n,r)=>n+Number(r.bytes),0)<=plan.maxOutputBytes);
    const operationRaw=await evidence({path:'title-witness-operation.json',...h.titleWitnessOperation},MAX_INDEX),op=rawObject(operationRaw,MAX_INDEX);
    const opKeys=['schema','planSha256','elapsedMs','exitCode','stdout','stderr','releaseAuthority'];
    need(keys(op,compact?[...opKeys,'compactProfile']:opKeys)&&op.schema===(compact?'usct.private-title-witness-operation/v2':'usct.private-title-witness-operation/v1')
      &&(!compact||op.compactProfile==='compact-html-window/v1')&&op.planSha256===planPayload.sha256&&integer(op.elapsedMs,600000)&&op.exitCode===code&&op.releaseAuthority===false
      &&same(op.stdout,{bytes:0,sha256:auditSha('')})&&same(op.stderr,{bytes:0,sha256:auditSha('')}));
  }
  const operationalPins=[h.inputMaterializationReceipt,h.titleWitnessOperation].filter((p):p is Pin=>p!==undefined);
  const baseOperational=h.titleWitnessProfile?shardedOperationalRoster(inventoryRows,emittedWindows):h.sourceTransportProfile?['input-materialization.json']:[];
  const operationalPaths=compact?[...baseOperational,...compactOperational.map(p=>p.path)].sort():baseOperational;
  need(usedPaths.size===actualTransport.length&&counts.canonical===canon.length&&counts.identityHeld===held.length&&counts.canonical===counts.producerHeld+counts.witnessHeld+counts.witnessPass&&counts.witnessPass===counts.qualified+counts.qualificationHeld);
  const index:Index={schema:compact?'usct.private-sharded-source-audit/v3':'usct.private-sharded-source-audit/v2',header:h,shards:descriptors,operationalPaths,counts,transportLeaves:actualTransport.length,transportBytes,shardBytes,
    selectedFragmentQualified:counts.qualified===inventoryRows.length&&h.extraAcceptedPaths===0,operationalFailures:false,candidateOnly:true,publisherAcquisitionVerified:false,dataAccepted:false,buildCompleted:false,deploymentVerified:false,releaseAuthority:false};
  const raw=Buffer.from(auditJson(index));need(raw.length<=MAX_INDEX&&keys(budget,['bytes','files'])&&integer(budget.bytes,MAX_TOTAL,shardBytes+transportBytes+operationalPins.reduce((n,p)=>n+p.byteLength,0)+compactOperational.reduce((n,p)=>n+p.byteLength,0)+compactIndexPins.reduce((n,p)=>n+p.byteLength,0))&&integer(budget.files,MAX_FILES,actualTransport.length+descriptors.length+operationalPaths.length+compactIndexPins.length)&&budget.bytes+raw.length<=MAX_TOTAL&&budget.files+1<=MAX_FILES);return raw;
}
export async function verifyCompactShardedIndex(raw:Buffer,expectedSha:string,h:CompactShardedHeader,inventoryRows:readonly AuditSourceRecord[],
  actualTransport:AuditPayload[],read:Read,readLogical:ReadStdout,logicalBudget:RootBudget):Promise<void>{
  need(digest(expectedSha)&&auditSha(raw)===expectedSha);
  const index=rawObject(raw,MAX_INDEX);need(index.schema==='usct.private-sharded-source-audit/v3'&&Array.isArray(index.shards));
  const actual=await composeCompactShardedIndex(h,inventoryRows,index.shards as Descriptor[],actualTransport,read,readLogical,logicalBudget);
  need(raw.equals(actual));
}
export async function verifyShardedIndex(raw:Buffer,expectedSha:string,h:ShardedHeader,inventoryRows:readonly AuditSourceRecord[],
  actualTransport:AuditPayload[],read:Read,readStdout:ReadStdout,budget:RootBudget):Promise<void>{
  need(digest(expectedSha)&&auditSha(raw)===expectedSha);
  const index=rawObject(raw,MAX_INDEX);need(Array.isArray(index.shards));
  const actual=await composeShardedIndex(h,inventoryRows,index.shards as Descriptor[],actualTransport,read,readStdout,budget);
  need(raw.equals(actual));
}
/** Fixed local held root and exact leaf bytes. Not a hostile same-UID boundary.
 * Parent independently compares complete directory roster and total output quota
 * (including operational leaves), and requires true process teardown before use. */
type HeldLeafRead = {raw:Buffer;stamp:string[]} | {byteLength:number;sha256:string;stamp:string[]};
const fileStamp=(s:BigIntStats)=>[s.dev,s.ino,s.mode,s.uid,s.gid,s.nlink,s.size,s.mtimeNs,s.ctimeNs].map(String);
const directoryIdentity=(s:BigIntStats)=>[s.dev,s.ino,s.mode,s.uid,s.gid].map(String);
type HeldLeafSelector='report'|'metric'|'hosted-roster';
function heldLeafPath(path:string,selector:HeldLeafSelector):boolean{
  if(selector==='report')return file(path)||['inventory.stdout.json','audit-source-inventory.json','audit-recipe.json','accepted-audit-inventory.json','input-materialization.json','title-witness-operation.json','title-witness-plan.json','title-witness-result/receipt.json'].includes(path)||/^batch-[0-9]{4}\.stdout\.json$/.exec(path)?.[0]===path;
  if(selector==='metric')return /^batch-[0-9]{4}-phase-metrics\.json$/.exec(path)?.[0]===path;
  return selector==='hosted-roster'&&path.length<=1024&&(file(path)||transportPath(path));
}
/** Shared descriptor-first read of a selected existing leaf. The caller owns
 * the private root and has reaped the producer. Never create/open writable
 * files, follow a symlink, or rely on leaf metadata obtained before open. */
async function readHeldLeaf(root:string,path:string,selector:HeldLeafSelector,cap:number,asHash:boolean,expected?:Pin):Promise<HeldLeafRead>{
  need(heldLeafPath(path,selector)&&integer(cap,MAX_TOTAL)&&isAbsolute(root)&&resolve(root)===root&&await realpath(root)===root);
  const uid=BigInt(process.getuid?.()??-1),parents=[root],parts=path.split('/');
  for(let i=1;i<parts.length;i++)parents.push(join(root,...parts.slice(0,i)));
  const identities:string[][]=[];
  for(const [i,parent] of parents.entries()){
    const d=await lstat(parent,{bigint:true});
    need(d.isDirectory()&&!d.isSymbolicLink()&&d.uid===uid&&(d.mode&0o022n)===0n&&(!i&&(d.mode&0o777n)===0o700n||i>0)&&await realpath(parent)===parent);
    identities.push(directoryIdentity(d));
  }
  const target=join(root,path);
  // The descriptor is the authoritative object. An explicit restrictive mode
  // documents the noncreating read intent; O_NOFOLLOW remains mandatory.
  const fd=await open(target,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK,0o400);
  try{
    const initial=await fd.stat({bigint:true}),stamp=fileStamp(initial);
    need(initial.isFile()&&initial.uid===uid&&initial.nlink===1n&&(initial.mode&0o022n)===0n&&initial.size>=0n&&initial.size<=BigInt(cap)
      &&(!expected||initial.size===BigInt(expected.byteLength))&&same(stamp,fileStamp(await lstat(target,{bigint:true})))&&await realpath(target)===target);
    for(const [i,parent] of parents.entries())need(same(identities[i],directoryIdentity(await lstat(parent,{bigint:true})))&&await realpath(parent)===parent);
    const width=Number(initial.size),buffer=Buffer.alloc(asHash?65536:width+1),hash=createHash('sha256');let got=0;
    while(true){
      const n=(await fd.read(buffer,asHash?0:got,asHash?buffer.length:buffer.length-got,got)).bytesRead;
      if(!n)break;got+=n;need(got<=width);
      if(asHash)hash.update(buffer.subarray(0,n));
    }
    need(got===width&&same(stamp,fileStamp(await fd.stat({bigint:true})))&&same(stamp,fileStamp(await lstat(target,{bigint:true})))&&await realpath(target)===target);
    for(const [i,parent] of parents.entries())need(same(identities[i],directoryIdentity(await lstat(parent,{bigint:true})))&&await realpath(parent)===parent);
    if(asHash)return {byteLength:got,sha256:hash.digest('hex'),stamp};
    const raw=buffer.subarray(0,got);need(!expected||auditSha(raw)===expected.sha256);
    return {raw,stamp};
  }finally{await fd.close();}
}
export async function readShardedReportLeaf(root:string,path:string,expected:Pin):Promise<Buffer>{
  need(checkPin(expected,path==='audit-report-v2-index.json'?MAX_INDEX:MAX_SHARD));
  const read=await readHeldLeaf(root,path,'report',expected.byteLength,false,expected);
  need('raw' in read);return read.raw;
}
/** Hosted readback hashes the independently enumerated complete roster without
 * retaining large input/HTML. The caller checks its exact pinned roster. */
export async function hashHostedShardedLeaf(root:string,path:string):Promise<{byteLength:number;sha256:string}>{
  const read=await readHeldLeaf(root,path,'hosted-roster',MAX_TOTAL,true);
  need('sha256' in read);return {byteLength:read.byteLength,sha256:read.sha256};
}


/** Held report-only readback. Exact external index pin; all report leaves
 * remain unchanged through verification. Parent must separately authenticate
 * true worker/parent exit, independently validated source roster and complete
 * canonical transport (plus all operational file quota) before interpreting.
 */
export async function verifyShardedReportDirectory(root:string,indexPin:Pin,h:ShardedHeader,inventoryRows:readonly AuditSourceRecord[],
  transport:AuditPayload[]):Promise<void>{
  need(checkPin(indexPin,MAX_INDEX));const initialBudget=await observeShardedRootQuota(root);
  if(h.sourceTransportProfile){
    need(h.inputMaterializationReceipt);
    const materializationRaw=await readShardedReportLeaf(root,'input-materialization.json',h.inputMaterializationReceipt);
    const materialization=JSON.parse(materializationRaw.toString('utf8'));
    const input=await lstat(join(root,'input.xml'),{bigint:true}),dir=await lstat(root,{bigint:true});
    need(input.isFile()&&!input.isSymbolicLink()&&input.nlink===1n&&(input.mode&0o777n)===0o400n&&same(materialization.retained.stamp,[input.dev,input.ino,input.mode,input.uid,input.gid,input.nlink,input.size,input.mtimeNs,input.ctimeNs].map(String))&&same(materialization.outputIdentity,[dir.dev,dir.ino,dir.mode,dir.uid,dir.gid].map(String)));
  }
  const inventoryRaw=await readShardedReportLeaf(root,'inventory.stdout.json',h.inventory);
  const inventory:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(inventoryRaw));
  need(object(inventory)&&inventory.schemaVersion==='usct.source-fidelity-inventory/v1'&&inventory.source_xml_sha256===h.sourceSha256&&inventory.title===h.title&&inventory.releaseLabel===h.edition&&inventory.topLevelSourceRecords===inventoryRows.length&&same(inventory.records,inventoryRows));
  const indexRaw=await readShardedReportLeaf(root,'audit-report-v2-index.json',indexPin),index=rawObject(indexRaw,MAX_INDEX);
  need(Array.isArray(index.shards)&&index.shards.every(descriptor));
  const names=['audit-report-v2-index.json',...index.shards.map(d=>d.path)].sort();
  need(new Set(names).size===names.length&&Array.isArray(index.operationalPaths)&&index.operationalPaths.every(transportPath));
  const allPaths=[...names,...transport.map(p=>p.path),...index.operationalPaths].sort();
  need(new Set(allPaths).size===allPaths.length&&same(initialBudget.paths,allPaths));
  const dirs=new Set<string>();for(const path of allPaths){const parts=path.split('/');while(parts.length>1){parts.pop();dirs.add(parts.join('/'));}}
  need(same(initialBudget.directories,[...dirs].sort()));
  const roster=async()=> (await readdir(root)).filter(p=>p.startsWith('audit-report-v2-')).sort();
  const identify=async(path:string)=>{const s=await lstat(join(root,path),{bigint:true});need(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1n);return [s.dev,s.ino,s.mode,s.uid,s.gid,s.nlink,s.size,s.mtimeNs,s.ctimeNs].map(String);};
  const initial=await Promise.all([...names,'inventory.stdout.json'].map(identify));need(same(await roster(),names));
  await verifyShardedIndex(indexRaw,indexPin.sha256,h,inventoryRows,transport,d=>readShardedReportLeaf(root,d.path,{byteLength:d.byteLength,sha256:d.sha256}),p=>readShardedReportLeaf(root,p.path,{byteLength:p.byteLength,sha256:p.sha256}),{bytes:initialBudget.bytes-indexRaw.length,files:initialBudget.files-1});
  need(same(await roster(),names)&&same(initial,await Promise.all([...names,'inventory.stdout.json'].map(identify))));
  need((await readShardedReportLeaf(root,'audit-report-v2-index.json',indexPin)).equals(indexRaw)&&(await readShardedReportLeaf(root,'inventory.stdout.json',h.inventory)).equals(inventoryRaw));
  if(h.titleWitnessProfile){
    const acceptedPin=transport.find(p=>p.path==='accepted-audit-inventory.json');need(acceptedPin&&acceptedPin.sha256===h.acceptedInventorySha256);
    const accepted=rawObject(await readShardedReportLeaf(root,acceptedPin.path,{byteLength:acceptedPin.byteLength,sha256:acceptedPin.sha256}),MAX_SHARD);
    need(Array.isArray(accepted.paths));await verifyShardedGitMetrics(root,inventoryRows,accepted.paths,h.acceptedGitReadProfile);
  }
  need(same(initialBudget,await observeShardedRootQuota(root)));
}


/** Metadata-only whole-root quota and stable roster snapshot. All operational,
 * canonical, report and otherwise present leaves count; no content is read.
 * The parent must separately enforce writer quota/reserve before every write.
 */
export async function observeShardedRootQuota(root:string):Promise<RootBudget&{snapshotSha256:string;paths:string[];directories:string[]}>{
  need(await realpath(root)===root);
  let bytes=0,files=0,dirs=0;const hash=createHash('sha256'),paths:string[]=[],directories:string[]=[];
  async function visit(relative:string,depth:number):Promise<void>{
    need(depth<=32);const path=relative?join(root,relative):root;
    const s=await lstat(path,{bigint:true});
    need(!s.isSymbolicLink()&&s.uid===BigInt(process.getuid?.()??-1)&&(s.mode&0o022n)===0n);
    const stamp=[s.dev,s.ino,s.mode,s.uid,s.gid,s.nlink,s.size,s.mtimeNs,s.ctimeNs].map(String);
    hash.update(JSON.stringify([relative,stamp])+'\n');
    if(s.isDirectory()){
      if(relative)directories.push(relative);
      need(++dirs<=MAX_FILES&&(!relative?(s.mode&0o777n)===0o700n:true));
      const entries=(await readdir(path)).sort();need(entries.length<=MAX_FILES);
      for(const entry of entries){need(/^[A-Za-z0-9_.-]+$/.exec(entry)?.[0]===entry&&entry!=='.'&&entry!=='..');await visit(relative?relative+'/'+entry:entry,depth+1);}
    }else{
      need(s.isFile()&&s.nlink===1n&&s.size>=0n&&s.size<=BigInt(MAX_TOTAL));paths.push(relative);bytes+=Number(s.size);files++;need(bytes<=MAX_TOTAL&&files<=MAX_FILES);
    }
    const after=await lstat(path,{bigint:true});
    need(same(stamp,[after.dev,after.ino,after.mode,after.uid,after.gid,after.nlink,after.size,after.mtimeNs,after.ctimeNs].map(String)));
  }
  await visit('',0);need(await realpath(root)===root);
  return {bytes,files,snapshotSha256:hash.digest('hex'),paths:paths.sort(),directories:directories.sort()};
}


/** Signed #698 telemetry grammar. Observational only: no timing value is in
 * canonical transport or the report index. Exact path/count closure is
 * independently derived from accepted roster and canonical source window. */
export function validateShardedGitWindowMetric(raw:Buffer,name:string,windowRows:readonly AuditSourceRecord[],
  acceptedPaths:ReadonlySet<string>,profile?:'git-object-batch/v1'):void{
  need(/^batch-[0-9]{4}$/.exec(name)?.[0]===name&&windowRows.length>=1&&windowRows.length<=WINDOW
    &&(profile===undefined||profile==='git-object-batch/v1'));
  const value=rawObject(raw,512*1024),opts=profile?['acceptedGitReadProfile']:[];
  need(keys(value,['schema','batch','completed','rows','releaseAuthority',...opts])&&value.schema===(profile?'usct.private-source-audit-phase-metrics/v2':'usct.private-source-audit-phase-metrics/v1')
    &&value.batch===name&&value.completed===true&&value.releaseAuthority===false&&(!profile||value.acceptedGitReadProfile===profile)
    &&Array.isArray(value.rows)&&value.rows.length>=1&&value.rows.length<=1300);
  const fields=['phase','section','lane','elapsedMs','inputBytes','outputBytes'];
  const finite=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
  const ownerSections=new Set(windowRows.map(r=>r.section));
  need(ownerSections.size===windowRows.length&&windowRows.every(r=>r.identityState==='canonical_single'&&typeof r.section==='string'&&typeof r.path==='string'));
  const present=windowRows.filter(r=>acceptedPaths.has(r.path!)).length,rows=value.rows;let from=0;
  if(profile){
    const first=rows[0];need(keys(first,[...fields,'records','presentRecords','gitInvocations'])&&first.phase==='accepted-git-window'&&first.section===null&&first.lane===null&&first.inputBytes===null
      &&finite(first.elapsedMs)&&Number(first.elapsedMs)<=1800000&&integer(first.outputBytes,present*2*1024**2)&&first.records===windowRows.length&&first.presentRecords===present
      &&first.gitInvocations===2+Math.ceil(present/8));
    from=1;
  }else{
    need(rows.length>=windowRows.length);
    for(let i=0;i<windowRows.length;i++){
      const row=rows[i],owner=windowRows[i]!;
      need(keys(row,fields)&&row.phase==='accepted-git'&&row.section===owner.section&&row.lane==='stored'&&row.inputBytes===null&&finite(row.elapsedMs)
        &&(acceptedPaths.has(owner.path!)?integer(row.outputBytes,2*1024**2):row.outputBytes===null));
    }
    from=windowRows.length;
  }
  const bounded=(v:unknown,cap:number)=>integer(v,cap);
  for(const row of rows.slice(from)){
    need(keys(row,fields)&&finite(row.elapsedMs));
    const phase=row.phase;
    if(phase==='stage'||phase==='witness'){need(row.section===null&&row.lane===null&&row.inputBytes===null&&row.outputBytes===null);continue;}
    need(typeof row.section==='string'&&row.section.length<=64&&ownerSections.has(row.section)&&['candidate','stored'].includes(String(row.lane)));
    if(phase==='candidate-read')need(row.lane==='candidate'&&row.inputBytes===null&&bounded(row.outputBytes,2*1024**2));
    else if(phase==='candidate-hash')need(row.lane==='candidate'&&bounded(row.inputBytes,2*1024**2)&&row.outputBytes===null);
    else if(phase==='sidecar-read-hash')need(row.lane==='candidate'&&row.inputBytes===null&&bounded(row.outputBytes,256*1024));
    else if(phase==='body-decode')need(bounded(row.inputBytes,2*1024**2)&&bounded(row.outputBytes,2*1024**2));
    else if(phase==='render')need(bounded(row.inputBytes,2*1024**2)&&bounded(row.outputBytes,16*1024**2));
    else if(phase==='html-write'||phase==='html-hash')need(bounded(row.inputBytes,16*1024**2)&&row.outputBytes===null);
    else need(false); // No repeated aggregate window or legacy per-owner Git metric.
  }
}
/** Read only the exact bounded operational metrics under the held root.
 * Parent may invoke before writing terminal; directory verifier repeats
 * independently after publication readback. Timing bytes stay operational. */
export async function verifyShardedGitMetrics(root:string,inventoryRows:readonly AuditSourceRecord[],acceptedPaths:readonly string[],
  profile?:'git-object-batch/v1'):Promise<void>{
  need(Array.isArray(acceptedPaths)&&acceptedPaths.every(transportPath)&&new Set(acceptedPaths).size===acceptedPaths.length&&await realpath(root)===root);
  const accepted=new Set(acceptedPaths),canon=inventoryRows.filter(r=>r.identityState==='canonical_single');
  const dir=await lstat(root,{bigint:true});need(dir.isDirectory()&&!dir.isSymbolicLink()&&dir.uid===BigInt(process.getuid?.()??-1)&&(dir.mode&0o777n)===0o700n);
  const identity=(s:typeof dir)=>[s.dev,s.ino,s.mode,s.uid,s.gid].map(String);
  const stamp=(s:typeof dir)=>[s.dev,s.ino,s.mode,s.uid,s.gid,s.nlink,s.size,s.mtimeNs,s.ctimeNs].map(String);
  const observations:{path:string;stamp:string[]}[]=[];
  for(let i=0;i<canon.length;i+=WINDOW){
    const name='batch-'+String(i/WINDOW).padStart(4,'0'),relative=name+'-phase-metrics.json';
    const read=await readHeldLeaf(root,relative,'metric',512*1024,false);
    need(('raw' in read) && (read.raw.length > 0));
    validateShardedGitWindowMetric(read.raw,name,canon.slice(i,i+WINDOW),accepted,profile);
    observations.push({path:join(root,relative),stamp:read.stamp});
  }
  for(const o of observations)need(same(o.stamp,stamp(await lstat(o.path,{bigint:true}))));
  need(same(identity(dir),identity(await lstat(root,{bigint:true})))&&await realpath(root)===root);
}
