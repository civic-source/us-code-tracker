import { createHash } from 'node:crypto';

const BODY = 96 * 1024;
const WIRE = 128 * 1024;
const MAX_SHARDS = 32;
const RECEIPT = 16 * 1024;
// Match the measured source-member scheduler's edition syntax, with a local input cap.
const EDITION = /^PL [1-9][0-9]{0,2}-[1-9][0-9]{0,4}(?:not[1-9][0-9]{0,4}(?:and[1-9][0-9]{0,4})*)?$/;
const MAX_OWNERS = 1024;
const SHA = /^[a-f0-9]{64}$/;
const ID = /^id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const CH = /^(\/us\/usc\/t[1-9]\d?)(?:\/st[IVXLCDM]{1,16})?\/ch[1-9]\d{0,5}[a-z]?$/;

type Identity = { publisherId:string; identifier:string; chapterIdentifier:string;
  path:string; sourceStatus:'active'|null };
type BodyRow = Identity & { bodyMarkdown:string };
type Scope = { edition:string; memberSha256:string; inventorySha256:string };
type Reduced = { id:string; path:string; bytes:number; sha256:string };
type Shard = { name:string; chapter:string; ordinal:number; owners:number; bodyBytes:number;
  wireBytes:number; sha256:string; rowsSha256:string };

const hash = (v:string|Uint8Array) => createHash('sha256').update(v).digest('hex');
const need = (ok:unknown, reason:string) => { if (!ok) throw Error(reason); };
const size = (s:string) => Buffer.byteLength(s);
const nameFor = (chapter:string, ordinal:number) =>
  chapter.slice('/us/usc/'.length).replaceAll('/','-') + '-' + String(ordinal).padStart(2,'0') + '.ndjson';
const decode = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const keys = (v:unknown, names:string[]) => typeof v==='object' && v!==null && !Array.isArray(v)
  && Object.keys(v).length===names.length && names.every(k=>Object.hasOwn(v,k));

function validPath(path:string):boolean {
  // A path is preserved as detached display identity only, never opened as a filename.
  return typeof path==='string' && path.length<=256 && path.startsWith('statutes/')
    && path.endsWith('.md') && path.split('/').every(p=>/^[a-zA-Z0-9][a-zA-Z0-9.-]*$/.test(p));
}

function reduce(id:string,path:string,body:string):Reduced {
  need(typeof id==='string' && ID.test(id) && validPath(path) && typeof body==='string' && body.length>0,
    'invalid ordinary owner row');
  const bytes=size(body);
  need(bytes<=BODY,'ordinary owner body cap');
  need(decode.decode(Buffer.from(body,'utf8'))===body,'invalid ordinary Unicode body');
  return {id,path,bytes,sha256:hash(body)};
}

function scopeValid(scope:Scope):boolean {
  return keys(scope,['edition','memberSha256','inventorySha256'])
    && typeof scope.edition==='string' && scope.edition.length<=128 && EDITION.test(scope.edition)
    && typeof scope.memberSha256==='string' && SHA.test(scope.memberSha256)
    && typeof scope.inventorySha256==='string' && SHA.test(scope.inventorySha256);
}

/** Writer-neutral candidate snapshot: caller already owns original EOF/identity evidence.
 * The old import API retains its 512 KiB limit. No I/O or compiler streaming here. */
export function planOwnedCandidateShards(rows:readonly BodyRow[], expected:readonly Identity[], scope:Scope) {
  need(scopeValid(scope) && rows.length===expected.length && rows.length>0 && rows.length<=MAX_OWNERS,
    'unbound owner shard input');
  const files=new Map<string,Uint8Array>(), shards:Shard[]=[];
  const owners=new Set<string>(), identifiers=new Set<string>(), paths=new Set<string>(), chapters=new Set<string>();
  let chapter='', ordinal=0, bodyBytes=0, wireBytes=0, lines:string[]=[], reduced:Reduced[]=[];
  const flush=()=>{
    if(!lines.length) return;
    need(shards.length<MAX_SHARDS,'owner shard count cap');
    const name=nameFor(chapter,++ordinal);
    const bytes=Buffer.from(lines.join(''),'utf8');
    need(!files.has(name)&&bytes.length===wireBytes,'owner shard wire mismatch');
    files.set(name,bytes);
    shards.push({name,chapter,ordinal,owners:lines.length,bodyBytes,wireBytes,
      sha256:hash(bytes),rowsSha256:hash(JSON.stringify(reduced))});
    bodyBytes=wireBytes=0; lines=[]; reduced=[];
  };
  for(let i=0;i<rows.length;i++){
    const row=rows[i]!, pin=expected[i]!;
    need(row.publisherId===pin.publisherId && row.identifier===pin.identifier
      && row.chapterIdentifier===pin.chapterIdentifier && row.path===pin.path
      && row.sourceStatus===pin.sourceStatus && (row.sourceStatus===null||row.sourceStatus==='active')
      && CH.test(row.chapterIdentifier) && row.identifier.startsWith(CH.exec(row.chapterIdentifier)![1]+'/s')
      && !owners.has(row.publisherId) && !identifiers.has(row.identifier) && !paths.has(row.path),
      'owned shard owner roster differs');
    owners.add(row.publisherId); identifiers.add(row.identifier); paths.add(row.path);
    if(row.chapterIdentifier!==chapter){
      flush();
      chapter=row.chapterIdentifier;
      need(!chapters.has(chapter),'noncontiguous owner chapter');
      chapters.add(chapter); ordinal=0;
    }
    const item=reduce(row.publisherId,row.path,row.bodyMarkdown);
    const line=JSON.stringify({id:item.id,path:item.path,markdown:row.bodyMarkdown})+'\n';
    const width=size(line);
    need(width<=WIRE,'single serialized owner exceeds shard cap');
    if(bodyBytes+item.bytes>BODY || wireBytes+width>WIRE) flush();
    bodyBytes+=item.bytes; wireBytes+=width; lines.push(line); reduced.push(item);
  }
  flush();
  const receipt={schema:'usct.private-owned-body-shards/v1',candidateOnly:true,releaseEligible:false,
    edition:scope.edition,memberSha256:scope.memberSha256,inventorySha256:scope.inventorySha256,
    owners:rows.length,shards};
  const receiptRaw=JSON.stringify(receipt);
  need(size(receiptRaw)<=RECEIPT,'owned shard receipt cap');
  return { receiptRaw, files };
}

/** Verify independently reread leaves against a receipt SHA retained before materialization.
 * This accepts neither a recomputed external pin as source authority nor a directory path. */
export function verifyOwnedCandidateShards(raw:string,pin:string,files:ReadonlyMap<string,Uint8Array>) {
  need(typeof raw==='string'&&size(raw)<=RECEIPT&&SHA.test(pin)&&hash(raw)===pin,
    'unbound detached shard receipt');
  const receipt=JSON.parse(raw);
  need(JSON.stringify(receipt)===raw && keys(receipt,['schema','candidateOnly','releaseEligible','edition',
    'memberSha256','inventorySha256','owners','shards']) && receipt.schema==='usct.private-owned-body-shards/v1'
    && receipt.candidateOnly===true && receipt.releaseEligible===false
    && scopeValid({edition:receipt.edition,memberSha256:receipt.memberSha256,inventorySha256:receipt.inventorySha256})
    && Number.isSafeInteger(receipt.owners)&&receipt.owners>0&&receipt.owners<=MAX_OWNERS
    && Array.isArray(receipt.shards)&&receipt.shards.length>0&&receipt.shards.length<=MAX_SHARDS
    && files.size===receipt.shards.length,'invalid detached shard receipt or roster');
  const filenames=new Set<string>(), owners=new Set<string>(), paths=new Set<string>(), chapters=new Set<string>();
  let chapter='', ordinal=0, total=0, maxWireBytes=0;
  for(const shard of receipt.shards as Shard[]) {
    need(keys(shard,['name','chapter','ordinal','owners','bodyBytes','wireBytes','sha256','rowsSha256'])
      && typeof shard.chapter==='string'&&CH.test(shard.chapter),'invalid detached chapter shard');
    if(shard.chapter!==chapter){
      chapter=shard.chapter; ordinal=0;
      need(!chapters.has(chapter),'noncontiguous detached chapter');
      chapters.add(chapter);
    }
    need(shard.ordinal===++ordinal && shard.name===nameFor(chapter,ordinal) && !filenames.has(shard.name)
      && Number.isSafeInteger(shard.owners)&&shard.owners>0&&shard.owners<=MAX_OWNERS
      && typeof shard.rowsSha256==='string'&&SHA.test(shard.rowsSha256)
      && typeof shard.sha256==='string'&&SHA.test(shard.sha256),'invalid detached leaf metadata');
    filenames.add(shard.name);
    const input=files.get(shard.name);
    need(input instanceof Uint8Array && input.buffer instanceof ArrayBuffer,
      'unsupported shared or missing physical shard');
    need(input!.length===shard.wireBytes && input!.length>0 && input!.length<=WIRE,
      'physical owner shard bytes differ');
    const bytes=Buffer.from(input!);
    need(hash(bytes)===shard.sha256,'physical owner shard bytes differ');
    const wire=decode.decode(bytes!);
    need(wire.endsWith('\n'),'owner shard lacks final LF');
    const lines=wire.slice(0,-1).split('\n');
    need(lines.length===shard.owners&&total+lines.length<=MAX_OWNERS,'owner shard row count differs');
    const reduced:Reduced[]=[];
    let body=0;
    for(const line of lines){
      const row=JSON.parse(line);
      need(keys(row,['id','path','markdown'])&&JSON.stringify({id:row.id,path:row.path,markdown:row.markdown})===line
        && !owners.has(row.id)&&!paths.has(row.path),'invalid or duplicate physical owner row');
      const item=reduce(row.id,row.path,row.markdown);
      reduced.push(item);body+=item.bytes;owners.add(row.id);paths.add(row.path);
    }
    need(body===shard.bodyBytes&&body<=BODY&&hash(JSON.stringify(reduced))===shard.rowsSha256,
      'physical owner shard row/body evidence differs');
    total+=lines.length;maxWireBytes=Math.max(maxWireBytes,bytes!.length);
  }
  need(total===receipt.owners,'physical owner shard inventory incomplete');
  return {candidateOnly:true as const,releaseEligible:false as const,owners:total,
    shards:filenames.size,maxWireBytes};
}
