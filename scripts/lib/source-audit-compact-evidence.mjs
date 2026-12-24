/** Private compact evidence transport only; no source/release authority.
 * Caller separately supplies exact expected ordered logical roster and true wait,
 * reviews this recipe, and preserves held partial output on any failure.
 * No V2 integration, extraction, deletion, or accepted terminal publication.
 */
import {constants as C} from 'node:fs';
import {open,lstat,realpath,readdir,statfs} from 'node:fs/promises';
import {join,isAbsolute} from 'node:path';
import {createHash} from 'node:crypto';
import {gzipSync,inflateRawSync,crc32} from 'node:zlib';

const M=1024**2,G=1024**3,RESERVE=2n*1024n**3n;
export const HARD_LIMITS=Object.freeze({entries:200000,leafRaw:32*M,leafFrame:33*M,raw:16*G,compressed:16*G,manifest:32*M,physical:16*G});
const SCHEMA='usct.private-compact-evidence/v1', ARCHIVE='evidence.gzframes', INDEX='evidence-index.json';
const need=(ok)=>{if(!ok)throw new Error('Private compact evidence held');};
const int=(v,max,min=0)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const sha=b=>createHash('sha256').update(b).digest('hex');
const wire=v=>Buffer.from(JSON.stringify(v)+'\n');
const keys=(v,k)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(' ')===[...k].sort().join(' ');
const id=s=>[s.dev,s.ino,s.mode,s.uid,s.gid].map(String).join(':');
const stamp=s=>[id(s),s.nlink,s.size,s.blocks,s.mtimeNs,s.ctimeNs].map(String).join(':');
const safe=p=>typeof p==='string'&&p.length<=512&&p.split('/').every(x=>x!=='.'&&x!=='..'&&/^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(x));
const owner=s=>s.uid===BigInt(process.getuid());
function limits(overrides={}){
  need(keys(overrides,Object.keys(overrides))&&Object.keys(overrides).every(k=>Object.hasOwn(HARD_LIMITS,k)));
  const out={...HARD_LIMITS,...overrides};
  for(const k of Object.keys(HARD_LIMITS))need(int(out[k],HARD_LIMITS[k],1));
  return Object.freeze(out);
}
function roster(expected,L){
  need(Array.isArray(expected)&&expected.length<=L.entries);
  const seen=new Set();let raw=0,meta=2;
  const out=expected.map(row=>{
    need(keys(row,['path','byteLength','sha256'])&&safe(row.path)&&int(row.byteLength,L.leafRaw)&&digest(row.sha256)&&!seen.has(row.path));
    const e={path:row.path,byteLength:row.byteLength,sha256:row.sha256};
    // Reserve canonical expected metadata before retaining a path or row.
    meta+=Buffer.byteLength(JSON.stringify(e))+(seen.size?1:0);need(meta<=L.manifest);
    seen.add(row.path);raw+=row.byteLength;need(raw<=L.raw);
    return e;
  });
  // Only full paths are stored; ancestor prefixes exist transiently.
  for(const {path} of out){
    for(let i=path.lastIndexOf('/');i>=0;i=path.lastIndexOf('/',i-1))need(!seen.has(path.slice(0,i)));
  }
  return out;
}
async function readExact(fd,n,offset){
  const raw=Buffer.alloc(n);let i=0;
  while(i<n){const r=await fd.read(raw,i,n-i,offset+i);need(r.bytesRead>0);i+=r.bytesRead;}
  return raw;
}
async function writeExact(fd,b,offset){
  let i=0;while(i<b.length){const n=await fd.write(b,i,b.length-i,offset+i);need(n.bytesWritten>0);i+=n.bytesWritten;}
}
async function rootHandle(root){
  need(typeof root==='string'&&isAbsolute(root)&&await realpath(root)===root);
  const dir=await open(root,C.O_RDONLY|C.O_DIRECTORY|C.O_NOFOLLOW);
  try{const s=await dir.stat({bigint:true});need(s.isDirectory()&&owner(s)&&(s.mode&0o777n)===0o700n&&id(s)===id(await lstat(root,{bigint:true})));return {dir,identity:id(s)};}
  catch(e){await dir.close();throw e;}
}
async function checkRoot(root,r){
  const s=await r.dir.stat({bigint:true});
  need(await realpath(root)===root&&id(s)===r.identity&&id(await lstat(root,{bigint:true}))===r.identity);
}
async function checkedFile(root,name,fd,mode){
  const s=await fd.stat({bigint:true});const p=join(root,name);
  need(s.isFile()&&s.nlink===1n&&owner(s)&&(s.mode&0o777n)===BigInt(mode)&&await realpath(p)===p&&stamp(s)===stamp(await lstat(p,{bigint:true})));return s;
}
async function space(root,n){
  const s=await statfs(root,{bigint:true});need(s.bavail*s.bsize>=RESERVE+BigInt(n)+4096n);
}
function unpack(frame,row,L){
  // Exactly one simple gzip header + exactly one DEFLATE stream + trailer.
  // No optional header, second member, trailing bytes or arbitrary zero padding.
  need(frame.length===row.frameBytes&&sha(frame)===row.frameSha256&&frame.length>=20&&frame[0]===31&&frame[1]===139&&frame[2]===8&&frame[3]===0&&frame.readUInt32LE(4)===0);
  const deflate=frame.subarray(10,frame.length-8);
  const r=inflateRawSync(deflate,{maxOutputLength:Math.max(1,row.byteLength),info:true});
  const b=r.buffer;
  need(r.engine.bytesWritten===deflate.length&&b.length===row.byteLength&&b.length<=L.leafRaw&&sha(b)===row.sha256&&frame.readUInt32LE(frame.length-8)===crc32(b)&&frame.readUInt32LE(frame.length-4)===b.length);
  return b;
}
function indexValue(rows,archiveBytes,rawBytes){
  return {schema:SCHEMA,format:'gzip-independent-frames/v1',entries:rows,archiveBytes,rawBytes,candidateOnly:true,releaseAuthority:false};
}
// Exact compact JSON width: fold complete row encodings and separators,
// then use the fixed envelope with empty entries and actual numeric totals.
function indexWidth(rowBytes,rowCount,end,total){
  return wire(indexValue([],end,total)).length+rowBytes+Math.max(0,rowCount-1);
}
function validateIndex(raw,expected,L){
  need(Buffer.isBuffer(raw)&&raw.length>0&&raw.length<=L.manifest);
  const parsed=JSON.parse(raw.toString('utf8'));
  need(keys(parsed,['schema','format','entries','archiveBytes','rawBytes','candidateOnly','releaseAuthority'])&&Array.isArray(parsed.entries)&&parsed.entries.length===expected.length);
  let end=0,total=0,rowBytes=0;
  const rows=parsed.entries.map((r,i)=>{
    const e=expected[i];need(keys(r,['path','byteLength','sha256','offset','frameBytes','frameSha256'])&&r.path===e.path&&r.byteLength===e.byteLength&&r.sha256===e.sha256&&r.offset===end&&int(r.frameBytes,L.leafFrame,20)&&digest(r.frameSha256));
    total+=r.byteLength;end+=r.frameBytes;need(total<=L.raw&&end<=L.compressed);
    const row={...e,offset:r.offset,frameBytes:r.frameBytes,frameSha256:r.frameSha256};
    rowBytes+=Buffer.byteLength(JSON.stringify(row));need(indexWidth(rowBytes,i+1,end,total)<=L.manifest);
    return row;
  });
  need(indexWidth(rowBytes,rows.length,end,total)===raw.length&&raw.equals(wire(indexValue(rows,end,total))));
  return indexValue(rows,end,total);
}

/** Materialize only bounded frame metadata before allocating archive bytes.
 * Re-read each held raw leaf at append; actual writer must reproduce every
 * planned width/hash before writing. No compression ratio assumption.
 */
export async function planCompactEvidence(expected,read,overrides={}){
  const L=limits(overrides), ordered=roster(expected,L), rows=[];
  let end=0,total=0,rowBytes=0;
  need(typeof read==='function');
  for(const e of ordered){
    const raw=await read(e.path);
    need(Buffer.isBuffer(raw)&&raw.length===e.byteLength&&sha(raw)===e.sha256);
    const frame=gzipSync(raw,{level:6});
    need(frame.length<=L.leafFrame&&end+frame.length<=L.compressed);
    const row={...e,offset:end,frameBytes:frame.length,frameSha256:sha(frame)};
    need(unpack(frame,row,L).equals(raw));
    end+=frame.length;total+=raw.length;rowBytes+=Buffer.byteLength(JSON.stringify(row));
    need(indexWidth(rowBytes,rows.length+1,end,total)<=L.manifest);rows.push(row);
  }
  const index=wire(indexValue(rows,end,total));
  validateIndex(index,ordered,L);
  return index;
}

/** Fresh root is exclusively owned by caller, with no concurrent writers.
 * Fixed expected roster contains logical raw pins, not derived from this writer.
 * append is sequential and bounded; finish emits physical transport only.
 */
export async function createCompactEvidenceWriter(root,expected,overrides={},plannedIndex){
  const L=limits(overrides), ordered=roster(expected,L);
  need(plannedIndex===undefined||(Buffer.isBuffer(plannedIndex)&&plannedIndex.length>0&&plannedIndex.length<=L.manifest));
  const planned=plannedIndex===undefined?null:validateIndex(Buffer.from(plannedIndex),ordered,L);
  const r=await rootHandle(root);
  let fd;try{need((await readdir(root)).length===0);await space(root,0);fd=await open(join(root,ARCHIVE),'wx+',0o600);await checkedFile(root,ARCHIVE,fd,0o600);}
  catch(e){await fd?.close();await r.dir.close();throw e;}
  let offset=0,rawBytes=0,indexRowBytes=0,closed=false,failed=false,busy=false;
  const rows=[];
  const requireLive=()=>need(!closed&&!failed&&!busy);
  async function run(fn){requireLive();busy=true;try{return await fn();}catch(e){failed=true;throw e;}finally{busy=false;}}
  return {
    async append(path,raw){return run(async()=>{
      const e=ordered[rows.length];need(e&&path===e.path&&Buffer.isBuffer(raw)&&raw.length===e.byteLength&&sha(raw)===e.sha256);
      await checkRoot(root,r);const before=await checkedFile(root,ARCHIVE,fd,0o600);need(before.size===BigInt(offset));
      const frame=gzipSync(raw,{level:6});need(frame.length<=L.leafFrame&&offset+frame.length<=L.compressed);
      const row={...e,offset,frameBytes:frame.length,frameSha256:sha(frame)};
      if(planned)need(JSON.stringify(row)===JSON.stringify(planned.entries[rows.length]));
      const nextRowBytes=indexRowBytes+Buffer.byteLength(JSON.stringify(row));
      need(indexWidth(nextRowBytes,rows.length+1,offset+frame.length,rawBytes+raw.length)<=L.manifest);
      // Verify bytes before writing, then exact readback from the held FD.
      need(unpack(frame,row,L).equals(raw));
      await space(root,frame.length);await writeExact(fd,frame,offset);
      const after=await checkedFile(root,ARCHIVE,fd,0o600);need(after.size===BigInt(offset+frame.length)&&after.blocks*512n<=BigInt(L.physical));
      need((await readExact(fd,frame.length,offset)).equals(frame));rows.push(row);indexRowBytes=nextRowBytes;offset+=frame.length;rawBytes+=raw.length;
    });},
    async checkpoint(){return run(async()=>{await fd.sync();await r.dir.sync();await checkRoot(root,r);const s=await checkedFile(root,ARCHIVE,fd,0o600);need(s.size===BigInt(offset));});},
    async finish(){return run(async()=>{
      need(rows.length===ordered.length&&String((await readdir(root)).sort())===ARCHIVE);
      const width=indexWidth(indexRowBytes,rows.length,offset,rawBytes);need(width<=L.manifest);
      const raw=wire(indexValue(rows,offset,rawBytes));need(raw.length===width);validateIndex(raw,ordered,L);
      if(planned)need(raw.equals(wire(planned)));
      await checkRoot(root,r);await fd.sync();await fd.chmod(0o400);await fd.sync();
      const a=await checkedFile(root,ARCHIVE,fd,0o400);need(a.size===BigInt(offset));
      await space(root,raw.length);
      const index=await open(join(root,INDEX),'wx+',0o600);
      try{await writeExact(index,raw,0);await index.sync();await index.chmod(0o400);await index.sync();await r.dir.sync();
        const b=await checkedFile(root,INDEX,index,0o400);
        need(b.size===BigInt(raw.length)&&(a.blocks+b.blocks)*512n<=BigInt(L.physical)&&(await readExact(index,raw.length,0)).equals(raw));
        await checkRoot(root,r);need(stamp(a)===stamp(await checkedFile(root,ARCHIVE,fd,0o400))&&String((await readdir(root)).sort())===[INDEX,ARCHIVE].sort().join(','));
      }finally{await index.close();}
      await fd.close();await r.dir.close();closed=true;
      return {indexBytes:raw.length,indexSha256:sha(raw),archiveBytes:offset,rawBytes,releaseAuthority:false};
    });},
    async close(){need(!busy);if(!closed){closed=true;try{await fd.close();}finally{await r.dir.close();}}}
  };
}

/** Caller independently pins index SHA and logical roster. Never extract. */
export async function openCompactEvidence(root,expected,indexSha,overrides={}){
  const L=limits(overrides), ordered=roster(expected,L);need(digest(indexSha));
  const r=await rootHandle(root);let i,a;
  try{
    need(String((await readdir(root)).sort())===[INDEX,ARCHIVE].sort().join(','));
    i=await open(join(root,INDEX),C.O_RDONLY|C.O_NOFOLLOW|C.O_NONBLOCK);
    a=await open(join(root,ARCHIVE),C.O_RDONLY|C.O_NOFOLLOW|C.O_NONBLOCK);
    const is=await checkedFile(root,INDEX,i,0o400),as=await checkedFile(root,ARCHIVE,a,0o400);
    need(is.size<=BigInt(L.manifest)&&as.size<=BigInt(L.compressed)&&(is.blocks+as.blocks)*512n<=BigInt(L.physical));
    const raw=await readExact(i,Number(is.size),0);need(sha(raw)===indexSha);
    const index=validateIndex(raw,ordered,L);need(as.size===BigInt(index.archiveBytes));
    const map=new Map(index.entries.map(x=>[x.path,x]));
    let closed=false,busy=false;
    async function stable(){
      need(!closed);await checkRoot(root,r);
      need(stamp(is)===stamp(await checkedFile(root,INDEX,i,0o400))&&stamp(as)===stamp(await checkedFile(root,ARCHIVE,a,0o400))&&String((await readdir(root)).sort())===[INDEX,ARCHIVE].sort().join(','));
    }
    async function get(row){await stable();const b=unpack(await readExact(a,row.frameBytes,row.offset),row,L);await stable();return b;}
    async function run(fn){need(!closed&&!busy);busy=true;try{return await fn();}finally{busy=false;}}
    await stable();
    return {async read(path){return run(async()=>{const row=map.get(path);need(row);return get(row);});},
      async verifyAll(){return run(async()=>{for(const row of index.entries)await get(row);await stable();return {entries:index.entries.length,rawBytes:index.rawBytes,archiveBytes:index.archiveBytes,indexSha256:indexSha,releaseAuthority:false};});},
      async close(){need(!busy);if(!closed){closed=true;try{await i.close();}finally{try{await a.close();}finally{await r.dir.close();}}}}
    };
  }catch(e){try{await i?.close();}finally{try{await a?.close();}finally{await r.dir.close();}}throw e;}
}
