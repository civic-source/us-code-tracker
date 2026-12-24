/** Private, opt-in building block. No current audit caller, no source reads.
 * Only files exclusively written by this invocation in a newly created flat
 * scratch directory may be retired, after independent compact verification.
 * Caller supplies reviewed ordered raw roster and independent verifier receipt;
 * neither this helper nor packet equality proves external process ownership.
 * Trust model: sole owned writer, private parent, no concurrent mutation.
 */
import {constants as C} from 'node:fs';
import {mkdir,open,lstat,realpath,readdir,unlink,statfs} from 'node:fs/promises';
import {join,isAbsolute} from 'node:path';
import {createHash} from 'node:crypto';
import {createCompactEvidenceWriter,planCompactEvidence,openCompactEvidence,HARD_LIMITS} from './source-audit-compact-evidence.mjs';

const need=v=>{if(!v)throw new Error('Private compact window held');};
const sha=b=>createHash('sha256').update(b).digest('hex');
const wire=v=>Buffer.from(JSON.stringify(v)+'\n');
const id=s=>[s.dev,s.ino,s.mode,s.uid,s.gid].map(String).join(':');
const stamp=s=>[id(s),s.nlink,s.size,s.blocks,s.mtimeNs,s.ctimeNs].map(String).join(':');
const int=(n,cap)=>Number.isSafeInteger(n)&&n>=0&&n<=cap;
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const keys=(v,ks)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(' ')===ks.split(' ').sort().join(' ');
const safe=p=>typeof p==='string'&&p.length<=512&&p.split('/').every(x=>x!=='.'&&x!=='..'&&/^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(x));
const RESERVE=2n*1024n**3n;
const MAX_WINDOW_ENTRIES=1600,MAX_WINDOW_RAW=256*1024**2,MAX_WINDOW_META=1024**2;
const WINDOW_LIMITS=Object.freeze({entries:MAX_WINDOW_ENTRIES,raw:MAX_WINDOW_RAW,manifest:MAX_WINDOW_META});
async function capacity(root,n){
  const s=await statfs(root,{bigint:true});need(s.bavail*s.bsize>=RESERVE+BigInt(n)+4096n);
}
const HTML_CAP=16*1024**2;
const HTML_PATH=/^records\/([0-9]+[A-Za-z]*)-(candidate|stored)\.html$/;
// Caller derives these genuine booleans from exact candidate manifest and
// immutable accepted Git path lookup (not witness success).
export function plannedCompactHtmlPaths(rows){
  need(Array.isArray(rows)&&rows.length>0&&rows.length<=100);
  const paths=[],sections=new Set();
  for(const row of rows){
    need(keys(row,'section candidateEmitted acceptedPresent')&&typeof row.section==='string'&&/^[0-9]+[A-Za-z]*$/.test(row.section)&&row.section.length<=64
         &&typeof row.candidateEmitted==='boolean'&&typeof row.acceptedPresent==='boolean'&&!sections.has(row.section));
    sections.add(row.section);
    if(row.candidateEmitted){paths.push('records/'+row.section+'-candidate.html');if(row.acceptedPresent)paths.push('records/'+row.section+'-stored.html');}
  }
  return paths;
}
function pathIntent(input){
  need(Array.isArray(input)&&input.length>0&&input.length<=200);
  const seen=new Set(),sections=new Set(),out=[];
  let last=null,stored=false;
  for(const path of input){
    const m=typeof path==='string'&&safe(path)?HTML_PATH.exec(path):null;
    need(m&&!seen.has(path)&&m[1].length<=64);
    if(m[2]==='candidate'){need(!sections.has(m[1]));sections.add(m[1]);last=m[1];stored=false;}
    else{need(last===m[1]&&!stored);stored=true;}
    need(sections.size<=100);seen.add(path);out.push(path);
  }
  return out;
}
function roster(input){
  need(Array.isArray(input)&&input.length>0&&input.length<=MAX_WINDOW_ENTRIES);
  const out=[],seen=new Set();let total=0,meta=2;
  for(const r of input){
    need(keys(r,'path byteLength sha256')&&safe(r.path)&&int(r.byteLength,HARD_LIMITS.leafRaw)&&digest(r.sha256)&&!seen.has(r.path));
    const row={path:r.path,byteLength:r.byteLength,sha256:r.sha256};total+=row.byteLength;meta+=Buffer.byteLength(JSON.stringify(row))+(out.length?1:0);
    need(total<=MAX_WINDOW_RAW&&meta<=MAX_WINDOW_META);seen.add(row.path);out.push(row);
  }
  for(const {path} of out)for(let i=path.lastIndexOf('/');i>=0;i=path.lastIndexOf('/',i-1))need(!seen.has(path.slice(0,i)));
  return out;
}
async function directory(path){
  need(isAbsolute(path)&&await realpath(path)===path);
  const fd=await open(path,C.O_RDONLY|C.O_DIRECTORY|C.O_NOFOLLOW);
  try{const s=await fd.stat({bigint:true});need(s.isDirectory()&&(s.mode&0o777n)===0o700n&&s.uid===BigInt(process.getuid())&&id(s)===id(await lstat(path,{bigint:true})));return {fd,id:id(s)};}
  catch(e){await fd.close();throw e;}
}
async function stableDir(path,d){
  need(await realpath(path)===path&&id(await d.fd.stat({bigint:true}))===d.id&&id(await lstat(path,{bigint:true}))===d.id);
}
async function fileStat(path,fd,mode){
  const s=await fd.stat({bigint:true});
  need(s.isFile()&&s.nlink===1n&&s.uid===BigInt(process.getuid())&&(s.mode&0o777n)===BigInt(mode)&&stamp(s)===stamp(await lstat(path,{bigint:true}))&&await realpath(path)===path);
  return s;
}
const sorted=xs=>[...xs].sort().join(',');
function receiptValue(observed){
  return {entries:observed.entries,rawBytes:observed.rawBytes,archiveBytes:observed.archiveBytes,indexSha256:observed.indexSha256,releaseAuthority:false};
}

/** parent must be an existing reviewed private directory; both child names
 * are fixed, fresh mkdir-exclusive per window. Scratch leaves are flat private
 * numbered files; logical paths exist only in the independently pinned roster.
 */
export async function createCompactWindow(parent,ordinal,input){
  return createWindow(parent,ordinal,input,false);
}
// Path intent is independently planned; raw pins are observations of actual
// renderer output only. No expected native semantics from this adapter.
export async function createObservedCompactHtmlWindow(parent,ordinal,intent){
  return createWindow(parent,ordinal,intent,true);
}
async function createWindow(parent,ordinal,input,observedMode){
  need(typeof parent==='string'&&isAbsolute(parent)&&await realpath(parent)===parent&&int(ordinal,9999));
  let expected=observedMode?null:roster(input);
  const planned=observedMode?pathIntent(input):expected.map(row=>row.path),d=await directory(parent);
  const suffix=String(ordinal).padStart(4,'0'),scratch=join(parent,'scratch-'+suffix),packed=join(parent,'packed-'+suffix);
  let sd,pd;
  try{
    await capacity(parent,0);
    // No adoption of an existing scratch or packed directory.
    await mkdir(scratch,{mode:0o700});sd=await directory(scratch);
    await mkdir(packed,{mode:0o700});pd=await directory(packed);await d.fd.sync();
  }catch(e){await pd?.fd.close();await sd?.fd.close();await d.fd.close();throw e;}
  const own=[];let observedRaw=0,observedMeta=2;let busy=false,closed=false,failed=false,sealed=null,packedStamp=null,retired=false;
  async function run(fn){
    need(!busy&&!closed&&!failed);busy=true;
    try{return await fn();}catch(e){failed=true;throw e;}finally{busy=false;}
  }
  async function roots(){
    await stableDir(parent,d);await stableDir(scratch,sd);await stableDir(packed,pd);
  }
  async function leafRead(o){
    const p=join(scratch,o.name);const fd=await open(p,C.O_RDONLY|C.O_NOFOLLOW|C.O_NONBLOCK);
    try{
      const before=await fileStat(p,fd,0o400);need(stamp(before)===o.stamp&&before.size===BigInt(o.row.byteLength));
      const b=Buffer.alloc(o.row.byteLength+1);let end=0;
      while(end<b.length){const n=await fd.read(b,end,b.length-end,end);if(!n.bytesRead)break;end+=n.bytesRead;}
      need(end===o.row.byteLength&&sha(b.subarray(0,end))===o.row.sha256&&stamp(await fileStat(p,fd,0o400))===o.stamp);
      return b.subarray(0,end);
    }finally{await fd.close();}
  }
  async function packedRoster(){
    await roots();const names=['evidence-index.json','evidence.gzframes'];
    need(sorted(await readdir(packed))===sorted(names));
    const found={};
    for(const name of names){const p=join(packed,name),s=await lstat(p,{bigint:true});
      need(s.isFile()&&s.nlink===1n&&s.uid===BigInt(process.getuid())&&(s.mode&0o777n)===0o400n&&await realpath(p)===p);
      found[name]=stamp(s);
    }
    if(packedStamp)need(JSON.stringify(found)===JSON.stringify(packedStamp));
    return found;
  }
  async function packedRosterBeforeWrite(){
    await roots();need((await readdir(packed)).length===0);
  }
  async function scratchRoster(){
    await roots();need(sorted(await readdir(scratch))===sorted(own.map(x=>x.name)));
    for(const o of own){const p=join(scratch,o.name);need(stamp(await lstat(p,{bigint:true}))===o.stamp);}
  }
  return {
    scratchRoot:scratch,packedRoot:packed,
    async write(path,raw){return run(async()=>{
      need(!sealed&&!retired&&planned[own.length]===path&&Buffer.isBuffer(raw));
      if(observedMode)need(int(raw.length,HTML_CAP)&&raw.length>0);
      const row=observedMode?{path,byteLength:raw.length,sha256:sha(raw)}:expected[own.length];
      need(row&&row.path===path&&raw.length===row.byteLength&&sha(raw)===row.sha256);
      if(observedMode){
        observedRaw+=raw.length;observedMeta+=Buffer.byteLength(JSON.stringify(row))+(own.length?1:0);
        need(observedRaw<=MAX_WINDOW_RAW&&observedMeta<=MAX_WINDOW_META);
      }
      await roots();await capacity(scratch,raw.length);
      const name=String(own.length).padStart(4,'0')+'.leaf',p=join(scratch,name);
      const fd=await open(p,'wx+',0o600);
      try{
        let end=0;while(end<raw.length){const n=await fd.write(raw,end,raw.length-end,end);need(n.bytesWritten>0);end+=n.bytesWritten;}
        await fd.sync();await fd.chmod(0o400);await fd.sync();await sd.fd.sync();
        const st=await fileStat(p,fd,0o400);need(st.size===BigInt(row.byteLength));
        const o={name,row,stamp:stamp(st)};need((await leafRead(o)).equals(raw));own.push(o);
      }finally{await fd.close();}
      if(observedMode)return {...row};
    });},
    async pack(observedPins,reserveExact){return run(async()=>{
      need(!sealed&&!retired&&own.length===planned.length);
      // Detached renderer/check observations are mandatory in observed mode;
      // never derive the supplied closure from this writer alone.
      if(observedMode){
        const supplied=roster(observedPins);
        need(supplied.length===planned.length&&supplied.every((row,i)=>row.path===planned[i]&&row.path===own[i].row.path&&row.byteLength===own[i].row.byteLength&&row.sha256===own[i].row.sha256));
        expected=supplied;
      }else need(observedPins===undefined);
      await scratchRoster();
      // Optional exact projection for the current title parent only. The
      // legacy caller continues its previous pack path and retirement ABI.
      let plannedIndex;
      if(reserveExact!==undefined){
        need(observedMode&&typeof reserveExact==='function');
        let i=0;
        plannedIndex=await planCompactEvidence(expected,async path=>{
          const o=own[i++];need(o&&o.row.path===path);return leafRead(o);
        },WINDOW_LIMITS);
        const p=JSON.parse(plannedIndex.toString('utf8'));
        need(i===own.length);
        await reserveExact({entries:expected.length,rawBytes:p.rawBytes,archiveBytes:p.archiveBytes,indexBytes:plannedIndex.length});
        await scratchRoster();await packedRosterBeforeWrite();
      }
      const w=await createCompactEvidenceWriter(packed,expected,WINDOW_LIMITS,plannedIndex);
      try{for(const o of own)await w.append(o.row.path,await leafRead(o));await w.checkpoint();sealed=await w.finish();}
      finally{await w.close();}
      await scratchRoster();packedStamp=await packedRoster();const r=await openCompactEvidence(packed,expected,sealed.indexSha256,WINDOW_LIMITS);
      try{const checked=await r.verifyAll();need(checked.entries===expected.length&&checked.rawBytes===sealed.rawBytes&&checked.archiveBytes===sealed.archiveBytes);}
      finally{await r.close();}
      await packedRoster();
      // No scratch retirement or source/publication grant at pack time.
      return {...sealed,entries:expected.length,retirementAuthorized:false};
    });},
    async retire(independentReceiptRaw,independentReceiptSha){return run(async()=>{
      // Parent supplies the actual independently observed Python verifier
      // success receipt and its detached exact pin. No self-attestation.
      need(sealed&&!retired&&Buffer.isBuffer(independentReceiptRaw)&&independentReceiptRaw.length<=4096&&digest(independentReceiptSha)&&sha(independentReceiptRaw)===independentReceiptSha);
      await scratchRoster();await packedRoster();
      const r=await openCompactEvidence(packed,expected,sealed.indexSha256,WINDOW_LIMITS);
      try{
        const checked=receiptValue(await r.verifyAll());
        need(independentReceiptRaw.equals(wire(checked)));
        // All scratch leaves and archive are held/rechecked in full before
        // unlink. Sole owner must prohibit any concurrent mutation.
        for(const o of own)await leafRead(o);
        await scratchRoster();await packedRoster();
        for(const o of own){
          await roots();const p=join(scratch,o.name);need(stamp(await lstat(p,{bigint:true}))===o.stamp);
          await unlink(p);await sd.fd.sync();
        }
        await roots();need((await readdir(scratch)).length===0);
        // Late packed corruption is a held run, never accepted retirement.
        need(wire(receiptValue(await r.verifyAll())).equals(independentReceiptRaw));
        await packedRoster();retired=true;return {retiredScratchLeaves:own.length,indexSha256:sealed.indexSha256,releaseAuthority:false};
      }finally{await r.close();}
    });},
    async close(){need(!busy);if(!closed){closed=true;try{await pd.fd.close();}finally{try{await sd.fd.close();}finally{await d.fd.close();}}}}
  };
}

/** Checked logical path adapter for a future title witness caller. No extraction. */
export async function openCompactWindow(packed,expected,indexSha256){
  return openCompactEvidence(packed,roster(expected),indexSha256,WINDOW_LIMITS);
}
