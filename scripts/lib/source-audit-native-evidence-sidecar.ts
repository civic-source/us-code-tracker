/** Detached follow-on for a previously verified identity shard. It must be
 * stored outside the immutable audit directory; the existing report/index,
 * transport closure, canonical counts and roles remain unchanged. External
 * caller verifies the complete old report and binds the parsed AST to raw
 * source custody. This module does not authorize a new actual actor.
 */
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { identityReportShard } from './source-audit-sharded-report.js';
import type { AuditSourceRecord } from './source-audit-oracle.js';
import { verifyPrivateNativeEnDashCandidate } from './source-audit-native-en-dash-candidate.js';
import { projectPrivateXhtmlCandidate } from './source-audit-native-xhtml-candidate.js';

const hash=(raw:Uint8Array)=>createHash('sha256').update(raw).digest('hex');
function need(v:unknown):asserts v {if(!v)throw new Error('private-native-audit-sidecar-held');}
function obj(v:unknown):Record<string,unknown>{
  need(v!==null&&typeof v==='object'&&!Array.isArray(v));return v as Record<string,unknown>;
}
function exact(v:Record<string,unknown>,keys:string[]){need(isDeepStrictEqual(Object.keys(v).sort(),[...keys].sort()));}
type Pinned={raw:Buffer;sha256:string};
function read(v:Pinned,cap:number):unknown {
  need(Buffer.isBuffer(v.raw)&&v.raw.length>0&&v.raw.length<=cap&&hash(v.raw)===v.sha256);
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(v.raw));}
  catch{throw new Error('private-native-audit-sidecar-held');}
}
function children(raw:unknown,kind:string):unknown[]{
  const r=obj(raw);need(Object.keys(r).filter(k=>k!==':@').length===1&&Array.isArray(r[kind]));
  return r[kind] as unknown[];
}
function direct(raw:unknown,kind:string){
  const rows=children(raw,kind).filter(v=>!Object.hasOwn(obj(v),'#text'));
  return rows;
}
function byLocator(parsed:unknown,locator:string):unknown{
  need(Array.isArray(parsed)&&parsed.length===1&&locator.length<=2048);
  let current:unknown=parsed[0],kind='uscDoc';
  const root=obj(current);const attrs=Object.hasOwn(root,':@')?obj(root[':@']):{};
  const prefix=typeof attrs['@_identifier']==='string'?attrs['@_identifier']:'uscDoc';
  need(locator.startsWith(prefix+'/'));
  for(const segment of locator.slice(prefix.length+1).split('/')){
    const m=/^([A-Za-z]+)\[([1-9][0-9]*)\]$/.exec(segment);
    need(m&&m[0]===segment&&Number.isSafeInteger(Number(m[2])));
    current=direct(current,kind)[Number(m[2])-1];kind=m[1]!;
    children(current,kind);
  }
  return current;
}
export interface PrivateNativeSidecarInput {
  parsed:unknown; scope:Pinned; inventory:Pinned; identityShard:Pinned;
  acceptedPaths:Pinned; identityEvidence:Pinned; tableGeometry:Pinned;
}
/** Scope binds every previously reviewed raw preimage and exactly one selected
 * table in one existing noncanonical held owner. No new canonical mapping.
 */
export function privateNativeAuditSidecar(input:PrivateNativeSidecarInput){
  const s=obj(read(input.scope,4096));
  exact(s,['schema','sourceSha256','inventorySha256','identityShardSha256','identityShardOrdinal',
    'ownerIndex','identityControlSha256','identityEvidenceSha256','acceptedPathsSha256','tableGeometrySha256','tableLocator']);
  need(s.schema==='usct.private-native-audit-sidecar-scope/v1'&&typeof s.sourceSha256==='string'&&
    typeof s.identityControlSha256==='string'&&typeof s.tableLocator==='string'&&
    s.inventorySha256===input.inventory.sha256&&s.identityShardSha256===input.identityShard.sha256&&
    s.identityEvidenceSha256===input.identityEvidence.sha256&&s.acceptedPathsSha256===input.acceptedPaths.sha256&&
    s.tableGeometrySha256===input.tableGeometry.sha256);
  need(JSON.stringify(s)+'\n'===input.scope.raw.toString('utf8'));
  const ordinal=s.identityShardOrdinal,ownerIndex=s.ownerIndex;
  need(typeof ordinal==='number'&&Number.isSafeInteger(ordinal)&&ordinal>=0&&ordinal<256&&
    typeof ownerIndex==='number'&&Number.isSafeInteger(ownerIndex)&&ownerIndex>=0&&ownerIndex<25600);
  const inv=obj(read(input.inventory,32*1024**2));
  need(inv.schemaVersion==='usct.source-fidelity-inventory/v1'&&inv.source_xml_sha256===s.sourceSha256&&
    typeof inv.title==='string'&&typeof inv.releaseLabel==='string'&&Array.isArray(inv.records)&&
    inv.records.length===inv.topLevelSourceRecords&&inv.records.length<=25600&&
    inv.records.every((v,i)=>obj(v).index===i));
  const held=inv.records.filter(v=>obj(v).identityState!=='canonical_single').slice(ordinal*100,ordinal*100+100) as AuditSourceRecord[];
  const identityShard=obj(read(input.identityShard,32*1024**2));
  need(Array.isArray(identityShard.records));
  // Reuse the existing closed held-row report schema and exact serializer.
  const reconstructed=identityReportShard(ordinal,held,identityShard.records);
  need(reconstructed.raw.equals(input.identityShard.raw)&&reconstructed.descriptor.sha256===input.identityShard.sha256);
  const matches=held.filter(r=>r.index===ownerIndex);
  need(matches.length===1);
  const row=matches[0]!;
  need(row.identityState==='noncanonical_group_or_range'&&row.section===null&&row.path===null);
  const identity=verifyPrivateNativeEnDashCandidate(input.parsed,s.sourceSha256,s.identityControlSha256,
    input.acceptedPaths.raw,input.acceptedPaths.sha256,input.identityEvidence.raw,input.identityEvidence.sha256);
  need(row.identifier===identity.ownerIdentifier&&row.locator===identity.physicalLocator&&
    row.chapter===identity.chapterIdentifier.split('/').at(-1)?.slice(2)&&
    identity.ownerIdentifier.startsWith('/us/usc/t'+inv.title+'/s')&&inv.releaseLabel==='PL '+identity.edition.slice('Online@'.length));
  // This slice is deliberately one direct native content container, one direct
  // XHTML table. No nested Notes/Table role guess from the geometry.
  const owner=byLocator(input.parsed,identity.physicalLocator);
  const owned=direct(owner,'section'),contents=owned.filter(n=>Object.hasOwn(obj(n),'content'));
  need(contents.length===1);
  const content=contents[0]!,c=obj(content);exact(c,['content']);
  const table=direct(content,'content');need(table.length===1&&Object.hasOwn(obj(table[0]),'table'));
  const locator=identity.physicalLocator+'/content['+(owned.indexOf(content)+1)+']/table[1]';
  need(s.tableLocator===locator);
  const geometry=projectPrivateXhtmlCandidate(table,input.tableGeometry.raw,input.tableGeometry.sha256);
  need(geometry.witness.matched===true&&geometry.contentQualified===false&&geometry.roleQualified===false);
  // Never emit HTML, candidate path, or alter the immutable base classification.
  return {schema:'usct.private-native-audit-evidence-sidecar/v1',scopeSha256:input.scope.sha256,
    inventorySha256:input.inventory.sha256,identityShardSha256:input.identityShard.sha256,
    ownerIndex,priorClassification:'identity_unresolved',identityEvidenceSha256:input.identityEvidence.sha256,
    tableGeometrySha256:input.tableGeometry.sha256,tableLocator:locator,identity,geometry:geometry.witness,
    candidateOnly:true,contentQualified:false,roleQualified:false,readerRouteAuthority:false,releaseAuthority:false};
}
