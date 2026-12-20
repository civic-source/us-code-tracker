import { constants, closeSync, fstatSync, fsyncSync, linkSync, lstatSync,
  mkdtempSync, openSync, readSync, readdirSync, realpathSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, isAbsolute, join, parse, sep } from 'node:path';
import { verifyOwnedCandidateShards } from './owned-candidate-shards.js';

const MARKER = 'complete.json';
const MAX_LEAF = 128 * 1024;
const MAX_COUNT = 32;
const markerCap = 32 * 1024;
const leafName = /^t[1-9][0-9]?(?:-st[IVXLCDM]{1,16})?-ch[1-9][0-9]{0,5}[a-z]?-[0-9]{2}\.ndjson$/;
function need(ok:unknown, why:string): asserts ok { if (!ok) throw Error(why); }
function closeHeld(fd:number) { try { closeSync(fd); } catch { /* Nothing is written by close. */ } }
const flags=constants.O_NOFOLLOW|constants.O_NONBLOCK;
const dirFlags=constants.O_RDONLY|constants.O_DIRECTORY|flags;
const descriptorPath=(fd:number)=>'/proc/self/fd/'+fd;
type Inode=Pick<ReturnType<typeof fstatSync>,'dev'|'ino'>;
const same=(a:Inode,b:Inode)=>a.dev===b.dev&&a.ino===b.ino;
const permits=(mode:number, exact:number)=>(mode&0o7777)===exact;
function inspect(path:string) {
  try { return lstatSync(path); }
  catch (e) {
    if ((e as NodeJS.ErrnoException).code==='ENOENT') return undefined;
    throw e;
  }
}
function ancestorEntries(root:string) {
  const base=parse(root).root;
  let path=base;
  return [base,...root.slice(base.length).split(sep).filter(Boolean).map(part=>path=join(path,part))]
    .map(path=>{const st=lstatSync(path);need(st.isDirectory(),'redirected candidate shard ancestor');return {path,st};});
}
function sameAncestors(ancestors:ReturnType<typeof ancestorEntries>) {
  return ancestors.every(({path,st})=>{const now=inspect(path); return now?.isDirectory()&&same(st,now);});
}
function removeOwned(path:string, identity:Inode) {
  const now=inspect(path);
  if (now?.isFile()&&same(now,identity)) unlinkSync(path);
}

function writeReread(path:string, bytes:Uint8Array, maximum:number, created:(before:Inode, fd:number)=>void) {
  const fd=openSync(path,constants.O_CREAT|constants.O_EXCL|constants.O_RDWR|flags,0o600);
  let handedOff=false;
  try {
    const before=fstatSync(fd);
    created(before,fd);
    handedOff=true;
    need(before.isFile()&&before.nlink===1&&permits(before.mode,0o600),'unexpected provisional shard leaf');
    writeFileSync(fd,bytes);
    fsyncSync(fd);
    const saved=fstatSync(fd);
    need(saved.size===bytes.length&&saved.size>0&&saved.size<=maximum,'wrong written shard length');
    const reread=Buffer.alloc(saved.size);
    let used=0;
    while(used<reread.length){
      const n=readSync(fd,reread,used,reread.length-used,used);
      need(n>0,'incomplete provisional shard reread');
      used+=n;
    }
    const after=fstatSync(fd);
    need(readSync(fd,Buffer.alloc(1),0,1,used)===0&&same(saved,after)
      && after.size===saved.size&&after.mtimeMs===saved.mtimeMs&&after.ctimeMs===saved.ctimeMs
      && same(after,lstatSync(path)),'provisional shard custody changed');
    return {reread, identity:after, fd};
  } finally { if(!handedOff) closeHeld(fd); }
}

/** One exclusive nonpublishing materialization. Linux procfs descriptor anchoring;
 * caller supplies a canonical same-user private 0700 root and stable exclusive namespace:
 * no other writer (including same UID) may replace, rename or mutate any traversed ancestor
 * directory entry, the root, or provisional descendants during this call. Inode rechecks
 * detect contract violations, not hostile races or transient visibility after final link.
 * The marker need not survive power loss: its data and referenced stage are synced before link.
 * Consumers assert the external receipt pin again. No default/import wiring. */
export function materializeOwnedCandidateShards(
  root:string, receiptRaw:string, expectedReceiptSha256:string,
  files:ReadonlyMap<string,Uint8Array>, signal?:AbortSignal,
) {
  signal?.throwIfAborted();
  need(process.platform==='linux' && isAbsolute(root) && realpathSync(root)===root,
    'candidate shard root must be canonical Linux private scratch');
  const copied=new Map<string,Uint8Array>();
  need(files.size>0&&files.size<=MAX_COUNT,'candidate shard file count');
  for(const [name,bytes] of files){
    need(copied.size < MAX_COUNT && typeof name === 'string' && leafName.test(name)
      && !copied.has(name), 'invalid provisional shard name or count');
    need((bytes instanceof Uint8Array) && (bytes.buffer instanceof ArrayBuffer),
      'invalid provisional shard backing');
    need(bytes.length > 0 && bytes.length <= MAX_LEAF, 'invalid provisional shard width');
    copied.set(name,Buffer.from(bytes));
  }
  // Pin retained by caller before any materialization. No directory opened or created for a bad plan.
  verifyOwnedCandidateShards(receiptRaw,expectedReceiptSha256,copied);
  const ancestors=ancestorEntries(root);
  const rootfd=openSync(root,dirFlags);
  let stagefd:number|undefined, markerfd:number|undefined, stageName:string|undefined;
  let stageIdentity:Inode|undefined, markerIdentity:Inode|undefined, linked=false, committed=false;
  const written=new Map<string,{st:Inode;fd:number}>();
  const rootHeld=descriptorPath(rootfd);
  try {
    const parent=fstatSync(rootfd);
    need(parent.isDirectory()&&parent.uid===process.geteuid?.()&&permits(parent.mode,0o700)
      && same(parent,ancestors.at(-1)!.st)&&sameAncestors(ancestors),'candidate shard root must be owned mode 0700');
    const stagePath=mkdtempSync(join(rootHeld,'owner-shards-'));
    stageName=basename(stagePath);
    stagefd=openSync(stagePath,dirFlags);
    const stageHeld=descriptorPath(stagefd);
    const d=fstatSync(stagefd);
    need(d.isDirectory()&&d.dev===parent.dev&&d.uid===parent.uid&&permits(d.mode,0o700)
      && same(d,lstatSync(stagePath)),'provisional shard directory custody differs');
    // Only a verified held directory may be removed on rollback. A failed
    // open or identity check leaves the unverified name for the scratch owner.
    stageIdentity=d;
    const snapshots=new Map<string,Uint8Array>();
    for(const [name,bytes] of copied) {
      signal?.throwIfAborted();
      snapshots.set(name,writeReread(join(stageHeld,name),bytes,MAX_LEAF,(st,fd)=>written.set(name,{st,fd})).reread);
    }
    const measured=verifyOwnedCandidateShards(receiptRaw,expectedReceiptSha256,snapshots);
    const packet=Buffer.from(JSON.stringify({schema:'usct.private-owned-body-shards-completion/v1',
      candidateOnly:true,releaseEligible:false,directory:stageName,receiptSha256:expectedReceiptSha256,
      receiptRaw})+'\n','utf8');
    need(packet.length<=markerCap,'completion receipt cap');
    const temp=join(stageHeld,MARKER);
    const checked=writeReread(temp,packet,markerCap,(st,fd)=>written.set(MARKER,{st,fd}));
    markerfd=checked.fd; markerIdentity=checked.identity;
    need(checked.reread.equals(packet),'completion receipt reread differs');
    const present=readdirSync(stageHeld).sort(), expected=[...written.keys()].sort();
    need(present.length===expected.length && present.every((name,i)=>name===expected[i]),
      'unexpected provisional shard inventory');
    fsyncSync(stagefd);
    fsyncSync(rootfd);
    const answer={...measured,directory:stageName,completion:MARKER,receiptSha256:expectedReceiptSha256};
    signal?.throwIfAborted();
    const check=()=>sameAncestors(ancestors)&&same(d,lstatSync(stagePath))
      && same(fstatSync(markerfd!),lstatSync(temp))&&same(markerIdentity!,lstatSync(temp))
      && [...written].every(([name,{st,fd}])=>{const now=inspect(join(stageHeld,name)); return now?.isFile()
        && permits(now.mode,0o600)&&same(st,now)&&same(st,fstatSync(fd));});
    need(check(),'candidate shard namespace custody changed before link');
    const destination=join(rootHeld,MARKER);
    linkSync(temp,destination);
    linked=true;
    need(check()&&same(markerIdentity,lstatSync(destination)),
      'candidate shard namespace custody changed after link');
    committed=true;
    return answer;
  } finally {
    try {
      if(!committed&&stageName!==undefined){
        if(linked&&markerIdentity) removeOwned(join(rootHeld,MARKER),markerIdentity);
        if(stagefd!==undefined)
          for(const [name,{st}] of [...written].reverse()) removeOwned(join(descriptorPath(stagefd),name),st);
        const stagePath=join(rootHeld,stageName), now=inspect(stagePath);
        if(stageIdentity&&now?.isDirectory()&&same(stageIdentity,now)
          && readdirSync(stagefd===undefined?stagePath:descriptorPath(stagefd)).length===0) rmdirSync(stagePath);
      }
    } finally {
      for(const {fd} of written.values()) closeHeld(fd);
      if(stagefd!==undefined) closeHeld(stagefd);
      closeHeld(rootfd);
    }
  }
}
