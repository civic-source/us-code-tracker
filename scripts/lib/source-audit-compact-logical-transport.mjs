/** Explicit compact logical/physical transport proof. Source-free draft.
 * No V2 fake paths, no qualification/publication/terminal authority.
 * Parent supplies independent complete logical+operational rosters, exact
 * verified per-window descriptors, and actual outer wait/recipe provenance.
 */
import {constants as C} from 'node:fs';
import {lstat,realpath,readdir,open,statfs} from 'node:fs/promises';
import {join,isAbsolute} from 'node:path';
import {createHash} from 'node:crypto';
import {openCompactEvidence} from './source-audit-compact-evidence.mjs';
const G=1024**3,M=1024**2,RESERVE=2n*1024n**3n;
export const COMPACT_PROFILE='sharded-title-compact-html/v3';
const HARD=Object.freeze({logicalBytes:16*G,logicalFiles:200000,physicalBytes:16*G,allocatedBytes:16*G,physicalFiles:200000,directories:200000,metadataBytes:64*M});
const WINDOW={entries:200,raw:256*M,manifest:M};
const need=v=>{if(!v)throw new Error('Private compact logical transport held');};
const int=(v,cap)=>Number.isSafeInteger(v)&&v>=0&&v<=cap;
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const sha=b=>createHash('sha256').update(b).digest('hex');
const wire=v=>Buffer.from(JSON.stringify(v)+'\n');
const pretty=v=>Buffer.from(JSON.stringify(v,null,2)+'\n');
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const keys=(v,k)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(' ')===k.split(' ').sort().join(' ');
const pathOK=p=>typeof p==='string'&&p.length<=512&&p.split('/').every(x=>x!=='.'&&x!=='..'&&/^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(x));
const COMPACT_COMPANION=/^batch-[0-9]+-compact-html-/;
const HTML=/^records\/([0-9]+[A-Za-z]*)-(candidate|stored)\.html$/;
const stamp=s=>[s.dev,s.ino,s.mode,s.uid,s.gid,s.nlink,s.size,s.blocks,s.mtimeNs,s.ctimeNs].map(String).join(':');
function limits(overrides){
  need(overrides&&typeof overrides==='object'&&!Array.isArray(overrides)&&Object.keys(overrides).every(k=>Object.hasOwn(HARD,k)&&int(overrides[k],HARD[k])&&overrides[k]>0));return {...HARD,...overrides};
}
function row(r,L){need(keys(r,'path byteLength sha256')&&pathOK(r.path)&&int(r.byteLength,L.logicalBytes)&&digest(r.sha256));return {path:r.path,byteLength:r.byteLength,sha256:r.sha256};}
const pin=(path,raw)=>({path,byteLength:raw.length,sha256:sha(raw)});

/** Count logical raw transport, not compressed byte surrogates. The output
 * is an expected namespace, not a physical scan or self-issued proof.
 */
export function compactRoster(spec,overrides={}){
  const L=limits(overrides);need(keys(spec,'profile logical operational packs')&&spec.profile===COMPACT_PROFILE&&Array.isArray(spec.logical)&&Array.isArray(spec.operational)&&Array.isArray(spec.packs)&&spec.packs.length<=256);
  need(spec.logical.length+spec.operational.length<=L.logicalFiles);
  const logical=new Map(),operational=new Map(),physical=new Map(),archived=new Map(),directories=new Set();
  let logicalBytes=0,logicalFiles=0,meta=0;
  const chargeMeta=p=>{meta+=Buffer.byteLength(p)+1;need(meta<=L.metadataBytes);};
  for(const [input,map] of [[spec.logical,logical],[spec.operational,operational]]){
    for(const x of input){const r=row(x,L);need(!logical.has(r.path)&&!operational.has(r.path));chargeMeta(JSON.stringify(r));
      logicalBytes+=r.byteLength;logicalFiles++;need(logicalBytes<=L.logicalBytes&&logicalFiles<=L.logicalFiles);map.set(r.path,r);}
  }
  function dir(p){if(!directories.has(p)){chargeMeta(p);need(directories.size<L.directories);directories.add(p);}}
  function parents(p){for(let i=p.lastIndexOf('/');i>=0;i=p.lastIndexOf('/',i-1))dir(p.slice(0,i));}
  function phys(r){need(!physical.has(r.path));chargeMeta(r.path);physical.set(r.path,r);need(physical.size<=L.physicalFiles);parents(r.path);}
  dir('compact-evidence');dir('compact-witness-scratch');
  const packByBatch=new Map(),derivedCompanions=new Set();
  let previous=-1;
  for(const p of spec.packs){
    need(keys(p,'batch packedRelative index archive expected planSha256 verificationSha256 retirementSha256')&&/^batch-\d{4}$/.test(p.batch)&&
      p.packedRelative==='compact-evidence/packed-'+p.batch.slice(6)&&Number(p.batch.slice(6))>previous&&
      digest(p.planSha256)&&digest(p.verificationSha256)&&digest(p.retirementSha256)&&Array.isArray(p.expected)&&p.expected.length>0&&p.expected.length<=200);
    previous=Number(p.batch.slice(6));need(previous<256);
    const index=row(p.index,L),archive=row(p.archive,L);
    need(index.path===p.packedRelative+'/evidence-index.json'&&index.byteLength>0&&index.byteLength<=M&&archive.path===p.packedRelative+'/evidence.gzframes'&&archive.byteLength>0&&archive.byteLength<=16*G);
    // Index is new logical transport metadata; archive frame bytes are the
    // representation of already-counted raw HTML, not second logical content.
    logicalBytes+=index.byteLength;logicalFiles++;need(logicalBytes<=L.logicalBytes&&logicalFiles<=L.logicalFiles);
    phys(index);phys(archive);
    const expected=[];let rawBytes=0,last=null,stored=false;const sections=new Set();
    for(const x of p.expected){
      const r=row(x,L),m=HTML.exec(r.path);need(m&&m[1].length<=64&&r.byteLength>0&&r.byteLength<=16*M&&!archived.has(r.path)&&equal(logical.get(r.path),r));
      if(m[2]==='candidate'){need(!sections.has(m[1]));sections.add(m[1]);last=m[1];stored=false;}
      else{need(last===m[1]&&!stored);stored=true;}
      need(sections.size<=100);rawBytes+=r.byteLength;need(rawBytes<=WINDOW.raw);archived.set(r.path,p.batch);expected.push(r);
    }
    const plan={schema:'usct.private-compact-html-verify-plan/v1',batch:p.batch,packedRelative:p.packedRelative,indexSha256:index.sha256,expected,
      archiveBytes:archive.byteLength,rawBytes,candidateOnly:true,releaseAuthority:false};
    const verification={entries:expected.length,rawBytes,archiveBytes:archive.byteLength,indexSha256:index.sha256,releaseAuthority:false};
    const retirement={schema:'usct.private-compact-html-retirement/v1',batch:p.batch,planSha256:p.planSha256,verificationSha256:p.verificationSha256,indexSha256:index.sha256,retiredScratchLeaves:expected.length,candidateOnly:true,releaseAuthority:false};
    for(const [suffix,raw,h] of [['verify-plan',pretty(plan),p.planSha256],['verify-receipt',wire(verification),p.verificationSha256],['retirement',pretty(retirement),p.retirementSha256]]){
      const r=pin(p.batch+'-compact-html-'+suffix+'.json',raw);need(r.sha256===h&&equal(operational.get(r.path),r)&&!derivedCompanions.has(r.path));derivedCompanions.add(r.path);
    }
    packByBatch.set(p.batch,{packedRelative:p.packedRelative,index,archive,expected});
    dir('compact-evidence/scratch-'+p.batch.slice(6));
    dir('compact-witness-scratch/witness-window-'+p.batch.slice(6));dir('compact-witness-scratch/witness-window-'+p.batch.slice(6)+'/records');
  }
  for(const r of logical.values()){
    need(!COMPACT_COMPANION.test(r.path));
    if(HTML.test(r.path)){need(archived.has(r.path));continue;}
    need(!r.path.startsWith('compact-')&&(!r.path.startsWith('records/')||/^records\/[0-9]+[A-Za-z]*-(?:candidate|stored)-witness\.json$/.test(r.path)));phys(r);
  }
  for(const r of operational.values()){
    if(COMPACT_COMPANION.test(r.path))need(derivedCompanions.has(r.path));
    need(!HTML.test(r.path)&&!r.path.startsWith('compact-')&&!r.path.startsWith('records/'));phys(r);
  }
  // No path-directory alias, physical duplicate, extra or arbitrary allowed
  // empty directory. Every permitted empty dir above is derived from a pack.
  for(const p of directories)parents(p);
  need([...physical.keys()].every(p=>!directories.has(p)));
  return {L,logical,operational,physical,archived,directories,packByBatch,logicalBytes,logicalFiles};
}
async function reserve(root,bytes=0){
  need(int(bytes,16*G));const s=await statfs(root,{bigint:true});need(s.bavail*s.bsize>=RESERVE+BigInt(bytes));
}
/** Separate real physical quota and exact expected tree; includes directory
 * allocated blocks. No traversal of anything outside the named root.
 */
async function snapshot(root,r){
  need(await realpath(root)===root);
  let bytes=0,blocks=0n,files=0,dirs=0;
  const seenFiles=new Set(),seenDirs=new Set(),stamps=new Map();
  async function visit(rel,depth){
    need(depth<=32);const p=rel?join(root,rel):root,s=await lstat(p,{bigint:true});
    need(!s.isSymbolicLink()&&s.uid===BigInt(process.getuid())&&(s.mode&0o022n)===0n);
    blocks+=s.blocks*512n;need(blocks<=BigInt(r.L.allocatedBytes));stamps.set(rel,stamp(s));
    if(s.isDirectory()){
      need(++dirs<=r.L.directories&&(!rel?(s.mode&0o777n)===0o700n:r.directories.has(rel)));if(rel)seenDirs.add(rel);
      const children=await readdir(p);need(children.length<=r.L.physicalFiles+r.L.directories);
      for(const n of children.sort()){need(pathOK(n)&&!n.includes('/'));await visit(rel?rel+'/'+n:n,depth+1);}
    }else{
      const e=r.physical.get(rel);need(e&&s.isFile()&&s.nlink===1n&&s.size===BigInt(e.byteLength));
      bytes+=e.byteLength;files++;need(bytes<=r.L.physicalBytes&&files<=r.L.physicalFiles);seenFiles.add(rel);
    }
    need(stamp(await lstat(p,{bigint:true}))===stamp(s));
  }
  await visit('',0);need(seenFiles.size===r.physical.size&&seenDirs.size===r.directories.size&&await realpath(root)===root);await reserve(root);
  return {bytes,allocatedBytes:Number(blocks),files,directories:dirs,stamps};
}
function sameSnapshot(a,b){return a.bytes===b.bytes&&a.allocatedBytes===b.allocatedBytes&&a.files===b.files&&a.directories===b.directories&&a.stamps.size===b.stamps.size&&[...a.stamps].every(([p,s])=>b.stamps.get(p)===s);}
async function physicalRead(root,e,snapshot,retain=false){
  const p=join(root,e.path);need(await realpath(p)===p);
  const f=await open(p,C.O_RDONLY|C.O_NOFOLLOW|C.O_NONBLOCK);
  try{
    const a=await f.stat({bigint:true});need(stamp(a)===snapshot.stamps.get(e.path)&&a.size===BigInt(e.byteLength));
    const h=createHash('sha256'),parts=[];let off=0;
    while(off<e.byteLength){const size=Math.min(65536,e.byteLength-off),b=Buffer.alloc(size),n=(await f.read(b,0,size,off)).bytesRead;need(n>0);off+=n;h.update(b.subarray(0,n));if(retain)parts.push(b.subarray(0,n));}
    const b=Buffer.alloc(1);need((await f.read(b,0,1,off)).bytesRead===0&&h.digest('hex')===e.sha256&&stamp(await f.stat({bigint:true}))===stamp(a)&&stamp(await lstat(p,{bigint:true}))===stamp(a));return retain?Buffer.concat(parts):undefined;
  }finally{await f.close();}
}
/** Independently verify physical tree and all frames, then provide bounded
 * logical evidence reader to shared semantic composer. No V2 filesystem
 * assertion is reused with synthetic paths. The caller checks true waits.
 */
export async function withCompactLogicalTransport(root,spec,consume,overrides={}){
  need(typeof root==='string'&&isAbsolute(root)&&typeof consume==='function');const r=compactRoster(spec,overrides);
  const initial=await snapshot(root,r);
  for(const e of r.physical.values())await physicalRead(root,e,initial);
  for(const p of r.packByBatch.values()){
    const reader=await openCompactEvidence(join(root,p.packedRelative),p.expected,p.index.sha256,WINDOW);
    try{await reader.verifyAll();}finally{await reader.close();}
  }
  need(sameSnapshot(initial,await snapshot(root,r)));
  let reader=null,batch=null,busy=false,live=true;
  const read=async(path,expected)=>{
    need(live&&!busy);busy=true;
    try{
      const r0=r.logical.get(path)??r.operational.get(path);need(r0&&expected.byteLength===r0.byteLength&&expected.sha256===r0.sha256&&r0.byteLength<=128*M);
      const b=r.archived.get(path);
      if(!b)return await physicalRead(root,r0,initial,true);
      if(batch!==b){await reader?.close();const p=r.packByBatch.get(b);reader=await openCompactEvidence(join(root,p.packedRelative),p.expected,p.index.sha256,WINDOW);batch=b;}
      return await reader.read(path);
    }finally{busy=false;}
  };
  let value;
  try{value=await consume({logicalRows:[...r.logical.values()].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0),logicalBytes:r.logicalBytes,logicalFiles:r.logicalFiles,read,releaseAuthority:false});need(!busy);}
  finally{live=false;await reader?.close();}
  need(sameSnapshot(initial,await snapshot(root,r)));
  for(const e of r.physical.values())await physicalRead(root,e,initial);
  need(sameSnapshot(initial,await snapshot(root,r)));
  return {value,logicalBytes:r.logicalBytes,logicalFiles:r.logicalFiles,physicalBytes:initial.bytes,allocatedBytes:initial.allocatedBytes,physicalFiles:initial.files,directories:initial.directories,releaseAuthority:false};
}
