/** Explicit cold compact title budget. No existing writer/default behavior.
 * Parent must route all compact writes through this guard and independently
 * verify final exact logical/physical roster. No source/release authority.
 */
import { statfs,lstat,readdir,realpath } from 'node:fs/promises';
import { join } from 'node:path';
import type { AuditWriter } from './source-audit-io.js';
const G=1024**3,M=1024**2,MAX=16*G,FILES=200000,RESERVE=2n*1024n**3n;
function need(v:unknown):asserts v{if(!v)throw new Error('Private compact title budget held');}
const integer=(n:unknown,max:number):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=max;
async function free(root:string,additional=0){
  need(integer(additional,MAX));
  const s=await statfs(root,{bigint:true});need(s.bavail*s.bsize>=RESERVE+BigInt(additional));return s.bsize;
}
/** Metadata-only exact owned dynamic physical scan. Do not use as final
 * roster approval; partial active output is deliberately permitted here.
 */
async function measure(root:string){
  need(await realpath(root)===root);let bytes=0,allocated=0n,files=0,dirs=0;
  async function walk(path:string,depth:number){
    need(depth<=32);const s=await lstat(path,{bigint:true});
    need(!s.isSymbolicLink()&&s.uid===BigInt(process.getuid!())&&(s.mode&0o022n)===0n);
    allocated+=s.blocks*512n;need(allocated<=BigInt(MAX));
    if(s.isDirectory()){
      need(++dirs<=FILES&&(depth!==0||(s.mode&0o777n)===0o700n));
      const names=await readdir(path);need(names.length<=FILES);
      for(const n of names){need(/^[A-Za-z0-9_.-]+$/.test(n)&&n!=='.'&&n!=='..');await walk(join(path,n),depth+1);}
    }else{
      need(s.isFile()&&s.nlink===1n&&s.size>=0n&&s.size<=BigInt(MAX));bytes+=Number(s.size);need(bytes<=MAX&&++files<=FILES);
    }
    const after=await lstat(path,{bigint:true});
    need([s.dev,s.ino,s.mode,s.uid,s.gid,s.nlink,s.size,s.mtimeNs,s.ctimeNs,s.blocks].every((n,i)=>n===[after.dev,after.ino,after.mode,after.uid,after.gid,after.nlink,after.size,after.mtimeNs,after.ctimeNs,after.blocks][i]));
  }
  await walk(root,0);need(await realpath(root)===root);await free(root);
  return {bytes,allocatedBytes:Number(allocated),files,dirs};
}
/** Original writer charges loose/adopted raw bytes; this guard charges compact
 * logical HTML independently and permanently, irrespective of compression or
 * temporary scratch retirement. One title only, serial trusted parent.
 */
export type ExactPackProjection={entries:number;rawBytes:number;archiveBytes:number;indexBytes:number};
export function exactCompactPackAdditional(p:ExactPackProjection,blockBytes:bigint){
  need(integer(p.rawBytes,256*M)&&p.rawBytes>0&&integer(p.entries,200)&&p.entries>0
    &&integer(p.archiveBytes,2*p.rawBytes+p.entries*65536)&&p.archiveBytes>0
    &&integer(p.indexBytes,M)&&p.indexBytes>0&&typeof blockBytes==='bigint'&&blockBytes>0n&&blockBytes<=1048576n);
  const block=Number(blockBytes),round=(n:number)=>Math.ceil(n/block)*block;
  // Current raw scratch already exists and is counted by measure(). Keep the
  // old manifest/metadata slack in addition to exact rounded file allocations.
  const additional=round(p.archiveBytes)+round(p.indexBytes)+M+block*(p.entries+8);
  need(integer(additional,MAX));
  return additional;
}
export function exactCompactPackProjection(plan:ExactPackProjection,v:{availableBytes:bigint;blockBytes:bigint;
  physicalBytes:number;allocatedBytes:number;physicalFiles:number;directories:number;compactFiles:number}){
  const additional=exactCompactPackAdditional(plan,v.blockBytes);
  need(typeof v.availableBytes==='bigint'&&v.availableBytes>=RESERVE+BigInt(additional)
    &&integer(v.physicalBytes,MAX)&&integer(v.allocatedBytes,MAX)&&integer(v.physicalFiles,FILES)
    &&integer(v.directories,FILES)&&integer(v.compactFiles,FILES)
    &&v.physicalBytes+additional<=MAX&&v.allocatedBytes+additional<=MAX
    &&v.physicalFiles+plan.entries+v.compactFiles+3<=FILES&&v.directories+plan.entries+3<=FILES);
  return additional;
}
export function createCompactTitleBudget(original:AuditWriter){
  need(typeof original.remaining==='function');
  let compactRaw=0,compactFiles=0,peakAllocated=0;
  const left=()=>{const n=original.remaining!();need(integer(n,MAX)&&compactRaw<=n);return n-compactRaw;};
  async function check(additional:number){
    need(integer(additional,MAX)&&additional<=left());await original.reserve(additional);await free(original.root,additional);
  }
  const writer:AuditWriter={
    ...original,
    remaining:left,
    reserve:check,
    async write(path,raw){const width=Buffer.byteLength(raw);await check(width);await original.write(path,raw);left();},
    async adopt(path){const n=await original.adopt(path);left();await free(original.root);return n;}
  };
  return {writer,
    async chargeHtml(width:number){
      need(integer(width,16*M)&&width>0&&compactFiles<FILES);
      await check(width);compactRaw+=width;compactFiles++;left();
    },
    async chargeCompactIndex(width:number){
      need(integer(width,M)&&width>0&&compactFiles<FILES);
      await check(width);compactRaw+=width;compactFiles++;left();
    },
    /** Conservative full-window temporary peak bound, not a compression ratio.
     * Packing: up to twice raw plus per-frame slack, manifest and block
     * increments. Witness: one raw window plus manifest and file blocks.
     * Existing physical bytes/blocks already include retained previous packs.
     */
    async beforeWindowPhase(kind:'pack'|'witness',rawBytes:number,entries:number){
      need((kind==='pack'||kind==='witness')&&integer(rawBytes,256*M)&&integer(entries,200)&&entries>0);
      const block=await free(original.root);
      need(block>0n&&block<=1048576n);const slack=Number(block)*(entries+8);
      const additional=(kind==='pack'?2*rawBytes+entries*65536:rawBytes)+M+slack;
      need(integer(additional,MAX));const p=await measure(original.root);
      need(p.bytes+additional<=MAX&&p.allocatedBytes+additional<=MAX&&p.files+entries+compactFiles+3<=FILES&&p.dirs+entries+3<=FILES);
      await free(original.root,additional);peakAllocated=Math.max(peakAllocated,p.allocatedBytes);left();
      return {allocatedBytes:p.allocatedBytes,additionalBound:additional};
    },
    async beforeExactPack(rawBytes:number,entries:number,plan:ExactPackProjection){
      need(plan.rawBytes===rawBytes&&plan.entries===entries&&integer(plan.indexBytes,M)&&plan.indexBytes>0&&plan.indexBytes<=left());
      const p=await measure(original.root),fs=await statfs(original.root,{bigint:true});
      const additional=exactCompactPackProjection(plan,{availableBytes:fs.bavail*fs.bsize,blockBytes:fs.bsize,
        physicalBytes:p.bytes,allocatedBytes:p.allocatedBytes,physicalFiles:p.files,directories:p.dirs,compactFiles});
      await free(original.root,additional);peakAllocated=Math.max(peakAllocated,p.allocatedBytes);left();
      return {allocatedBytes:p.allocatedBytes,additionalBound:additional};
    },
    async checkpoint(){const p=await measure(original.root);need(p.files+compactFiles<=FILES);left();
      peakAllocated=Math.max(peakAllocated,p.allocatedBytes);return {...p,compactRawBytes:compactRaw,compactLogicalFiles:compactFiles,peakObservedAllocatedBytes:peakAllocated};}
  };
}

export type CompactWitnessWindowBudget={rawBytes:number;entries:number};
type WitnessProjectionInput={windows:CompactWitnessWindowBudget[];logicalRemaining:number;physicalBytes:number;allocatedBytes:number;physicalFiles:number;directories:number;availableBytes:bigint;blockBytes:bigint};
/** Pure fixed-cap arithmetic shared with actual preflight. Independent maxima
 * are deliberate: largest raw window need not contain the most HTML files.
 * Reserve worker result plus old-compatible canonical copy (2x existing
 * witness output budget), one concurrent scratch window, control and block/
 * directory slack. This is an upper bound, never a compression estimate.
 */
export function compactWitnessProjection(v:WitnessProjectionInput){
  need(Array.isArray(v.windows)&&v.windows.length>0&&v.windows.length<=256&&integer(v.logicalRemaining,MAX)&&integer(v.physicalBytes,MAX)&&integer(v.allocatedBytes,MAX)
    &&integer(v.physicalFiles,FILES)&&integer(v.directories,FILES)&&typeof v.availableBytes==='bigint'&&v.availableBytes>=RESERVE&&typeof v.blockBytes==='bigint'&&v.blockBytes>0n&&v.blockBytes<=1048576n);
  let maxRaw=0,maxEntries=0,totalEntries=0;
  for(const w of v.windows){
    need(integer(w.rawBytes,256*M)&&integer(w.entries,200)&&(w.entries===0)===(w.rawBytes===0));
    maxRaw=Math.max(maxRaw,w.rawBytes);maxEntries=Math.max(maxEntries,w.entries);totalEntries+=w.entries;
  }
  const emitted=v.windows.filter(w=>w.entries>0).length;
  // At most 2 result copies/window, title receipt/plan/operation, per-owner
  // logical witness packets and compact archive indexes. Count them before
  // child even though most are written after temporary scratch is retired.
  const resultLeaves=2*emitted+totalEntries+8;
  const newDirs=2*emitted+8;
  need(v.physicalFiles+maxEntries+resultLeaves+totalEntries+emitted<=FILES&&v.directories+newDirs<=FILES);
  const block=Number(v.blockBytes);
  const scratchBytes=maxEntries?maxRaw+M+block*(maxEntries+4):0;
  const overhead=scratchBytes+2*M+block*(resultLeaves+newDirs);
  need(integer(overhead,MAX)&&v.physicalBytes+overhead<=MAX&&v.allocatedBytes+overhead<=MAX&&v.availableBytes>=RESERVE+BigInt(overhead));
  const freeAfter=v.availableBytes-RESERVE-BigInt(overhead);
  const maxOutputBytes=Math.min(M+32*M*emitted,Math.floor(v.logicalRemaining/2),Math.floor((MAX-v.physicalBytes-overhead)/2),Math.floor((MAX-v.allocatedBytes-overhead)/2),Number(freeAfter/2n));
  need(integer(maxOutputBytes,MAX)&&maxOutputBytes>0);
  const projectedAdditional=overhead+2*maxOutputBytes;
  need(v.physicalBytes+projectedAdditional<=MAX&&v.allocatedBytes+projectedAdditional<=MAX&&v.availableBytes>=RESERVE+BigInt(projectedAdditional));
  return {maxOutputBytes,projectedAdditional,scratchBytes,maxRaw,maxEntries,overhead};
}
/** Real measurements, no caller-provided overrides. Must occur after all
 * checks/pins are written and before the compact witness plan/child.
 */
export async function projectCompactTitleWitness(root:string,logicalRemaining:number,windows:CompactWitnessWindowBudget[]){
  const p=await measure(root),fs=await statfs(root,{bigint:true});
  return compactWitnessProjection({windows,logicalRemaining,physicalBytes:p.bytes,allocatedBytes:p.allocatedBytes,physicalFiles:p.files,directories:p.dirs,availableBytes:fs.bavail*fs.bsize,blockBytes:fs.bsize});
}
/** Recheck immediately before child (after plan write). Conservative repeated
 * plan slack is intentional. No root/physical quota substitution.
 */
export async function reserveCompactWitnessPeak(root:string,additional:number){
  need(integer(additional,MAX));const p=await measure(root);need(p.bytes+additional<=MAX&&p.allocatedBytes+additional<=MAX);await free(root,additional);
}
