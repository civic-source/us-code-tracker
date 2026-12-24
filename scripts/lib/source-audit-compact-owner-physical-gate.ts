/** Fixed compact owner child-gate bridge. Actual mode needs external issuance.
 * Invented mode verifies a physical metadata-only marker; it never opens a
 * publisher member, executes the renderer, or grants an actual capability.
 */
import {Buffer} from 'node:buffer';
import {constants,type BigIntStats} from 'node:fs';
import {open,lstat,realpath} from 'node:fs/promises';
import {basename,dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {auditCommand} from './source-audit-process.js';

const sha=(raw:Buffer)=>createHash('sha256').update(raw).digest('hex');
const H=/^[a-f0-9]{64}$/;
function need(v:unknown):asserts v {if(!v)throw new Error('Private compact owner gate held');}
const files={
 'private_compact_owner_child_gate.py':'5b976cc8bce1977eda5c82505ba86d3801c6075b065e16fe691bd28cc1a13f6d',
 'private_compact_owner_handoff.py':'0761d52b714009b3bef22c2ca00ea689ade6b8869013a9f483ea5822e477b304',
 'private_compact_t7_activation_preflight.py':'4d9b11c77d79a19aacc0d834c7462ba577e214a2e3f02ff6c2aef96cc646f45d',
 'private_compact_t7_admission.py':'7013f38c58cb950b3cb99ba5e8003e772606292f232c51b1f127e5a0d2beccd0',
 'private_compact_owned_supervisor_adapter.py':'8a48e696599e79b864697d24c421fbb23e1c0e7713a371cc526fec50b33b4b06',
 'private_audit_validation_registry.py':'a40040c2190a9ec6601d0e04ad63c8f31755830df4079fb0b17b7421ef2b275e',
 'private_audit_validation_policy.py':'ef58bddc1ee6b5c26652011478503c58394aa5d256bc45387f68327fb20ac92e',
 'private_restored_member_registry.py':'8f7d6f96d502bab4ce94ad34074b3709cc81f759d2ffcbe1053bec060d809ea5',
 'private_restored_batch_runner.py':'1e7fa3a6640743f4c95fe3fa4b42b764b8664bddc2779b1f1324b52d61de699e',
} as const;
type Info=BigIntStats;
const stamp=(s:Info)=>[s.dev,s.ino,s.mode,s.uid,s.gid,s.nlink,s.size,s.mtimeNs,s.ctimeNs].map(String).join(':');
const identity=(s:Info)=>[s.dev,s.ino,s.mode,s.uid,s.gid].map(Number);
function exact(v:unknown,fields:string[]):asserts v is Record<string,unknown>{
  need(v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...fields].sort().join(','));
}
function compact(raw:Buffer){
  const text=new TextDecoder('utf-8',{fatal:true}).decode(raw),v:unknown=JSON.parse(text);
  need(JSON.stringify(v)+'\n'===text);return v;
}
export async function readHeldCompactOwnerFile(p:string,cap:number,privateLeaf=false){
  need(await realpath(p)===p);
  const fd=await open(p,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
    const a=await fd.stat({bigint:true});
    need(a.isFile()&&a.nlink===1n&&a.size>0n&&a.size<=BigInt(cap)&&!(a.mode&0o022n)
      &&(!privateLeaf||((a.mode&0o777n)===0o400n&&a.uid===BigInt(process.getuid!())))
      &&stamp(a)===stamp(await lstat(p,{bigint:true})));
    const raw=Buffer.alloc(Number(a.size)+1);let i=0;
    while(i<raw.length){const r=await fd.read(raw,i,raw.length-i,i);if(!r.bytesRead)break;i+=r.bytesRead;}
    need(i===Number(a.size)&&stamp(a)===stamp(await fd.stat({bigint:true}))&&stamp(a)===stamp(await lstat(p,{bigint:true}))&&await realpath(p)===p);
    return {raw:raw.subarray(0,i),fileStamp:stamp(a)};
  }finally{await fd.close();}
}
/** This fixed local invented harness uses the existing managed sibling
 * interpreter. Caller independently supplies its byte pin; no interpreter
 * path/command input, arbitrary arguments, real source or generic executor.
 * The future actual path must independently pin the entire signed runtime.
 */
export async function inventedOwnerGate(args:string[]){
  need(args.length===4);
  const [stage,approvalSha,pythonBytesRaw,pythonSha]=args;
  need(stage!==undefined&&approvalSha!==undefined&&pythonBytesRaw!==undefined&&pythonSha!==undefined&&
    H.test(approvalSha)&&H.test(pythonSha)&&/^[1-9][0-9]{0,8}$/.test(pythonBytesRaw));
  const result=await physicalGate(stage,approvalSha,Number(pythonBytesRaw),pythonSha,false);
  return result.raw;
}
/** Pure exact stamp/owner check; never confers authority. */
export function verifyActualPythonStamp(observed:string,expected:string):void{
  const fields=observed.split(':');
  need(fields.length===9&&fields.every(f=>/^(?:0|[1-9][0-9]{0,23})$/.test(f))&&
    (fields[3]==='0'||fields[3]===String(process.getuid!()))&&(BigInt(fields[2]!)&0o111n)!==0n&&observed===expected);
}
/** Exact fixed interpreter under independently reviewed actual runtime.
 * Only metadata/bytes of the executable are checked; no process or grant. */
export async function confirmActualOwnerPython(runtimePath:string,path:string,pin:{byteLength:number;sha256:string},expectedStamp:string){
  need(resolve(runtimePath)===runtimePath&&await realpath(runtimePath)===runtimePath&&path===join(runtimePath,'python/bin/python3')&&
    Number.isSafeInteger(pin.byteLength)&&pin.byteLength>0&&pin.byteLength<=128*1024**2&&H.test(pin.sha256));
  const leaf=await readHeldCompactOwnerFile(path,pin.byteLength);
  verifyActualPythonStamp(leaf.fileStamp,expectedStamp);
  need(leaf.raw.length===pin.byteLength&&sha(leaf.raw)===pin.sha256);
  return leaf;
}
export async function runActualOwnerGate(args:string[]){
  need(args.length===3);
  const [approvalPath,runtimeSha,approvalSha]=args;
  need(typeof approvalPath==='string'&&resolve(approvalPath)===approvalPath&&basename(approvalPath)==='owner-approval.json'&&
    typeof runtimeSha==='string'&&H.test(runtimeSha)&&typeof approvalSha==='string'&&H.test(approvalSha));
  const stage=dirname(approvalPath);
  need(basename(stage)==='stage'&&dirname(dirname(stage))==='/tmp'&&basename(dirname(stage)).startsWith('civic-compact-t7-owner-'));
  const manifest=await readHeldCompactOwnerFile(join(stage,'runtime-manifest.json'),128*1024,true);
  need(sha(manifest.raw)===runtimeSha);
  const runtime=compact(manifest.raw);
  exact(runtime,['schema','signedCommit','signedTree','runtimePath','nodePath','nodePin','compactRuntime','pythonExecutableStamp','pythonRuntimeVersion','normalizationUnicodeVersion','recipeSha256','recipeRawPin','recipeOutputPin']);
  need(runtime.schema==='usct.private-compact-owner-runtime/v1'&&runtime.runtimePath===resolve(fileURLToPath(new URL('../../',import.meta.url)))&&runtime.nodePath===process.execPath);
  exact(runtime.nodePin,['byteLength','sha256']);const np=runtime.nodePin;
  need(typeof np.byteLength==='number'&&Number.isSafeInteger(np.byteLength)&&np.byteLength>0&&np.byteLength<=128*1024**2&&typeof np.sha256==='string'&&H.test(np.sha256));
  const node=await readHeldCompactOwnerFile(process.execPath,np.byteLength);need(node.raw.length===np.byteLength&&sha(node.raw)===np.sha256);
  exact(runtime.compactRuntime,['executable','executablePin','pythonFiles']);const p=runtime.compactRuntime;
  exact(p.executablePin,['byteLength','sha256']);const pp=p.executablePin;
  need(p.executable===join(runtime.runtimePath as string,'python/bin/python3')&&typeof runtime.pythonExecutableStamp==='string'&&typeof pp.byteLength==='number'&&Number.isSafeInteger(pp.byteLength)&&pp.byteLength>0&&pp.byteLength<=128*1024**2&&typeof pp.sha256==='string'&&H.test(pp.sha256));
  need(process.env.PATH===dirname(p.executable as string)+':'+dirname(process.execPath)+':/usr/bin:/bin');
  const result=await physicalGate(stage,approvalSha,pp.byteLength,pp.sha256,true,runtimeSha,runtime.pythonExecutableStamp);
  const after=await readHeldCompactOwnerFile(join(stage,'runtime-manifest.json'),128*1024,true),nodeAfter=await readHeldCompactOwnerFile(process.execPath,np.byteLength);
  need(after.fileStamp===manifest.fileStamp&&after.raw.equals(manifest.raw)&&nodeAfter.fileStamp===node.fileStamp&&sha(nodeAfter.raw)===np.sha256);
  return {receipt:result.receipt,runtime};
}
async function physicalGate(stage:string,approvalSha:string,pythonBytes:number,pythonSha:string,actual:boolean,runtimeSha?:string,pythonStamp?:string){
  need(resolve(stage)===stage&&basename(stage)==='stage'&&dirname(dirname(stage))==='/tmp'&&
    basename(dirname(stage)).startsWith(actual?'civic-compact-t7-owner-':'invented-compact-owner-')&&
    H.test(approvalSha)&&H.test(pythonSha)&&Number.isSafeInteger(pythonBytes)&&pythonBytes>0&&pythonBytes<=128*1024**2&&(!actual||typeof runtimeSha==='string'&&H.test(runtimeSha)&&typeof pythonStamp==='string'));
  const runtimePath=resolve(fileURLToPath(new URL('../../',import.meta.url)));
  const python=actual?join(runtimePath,'python/bin/python3'):resolve(dirname(process.execPath),'../../python/bin/python3.12');
  const root=fileURLToPath(new URL('../python/',import.meta.url)),helper=join(root,'private_compact_owner_child_gate.py');
  const closure=async()=>{
    const executable=actual?await confirmActualOwnerPython(runtimePath,python,{byteLength:pythonBytes,sha256:pythonSha},pythonStamp!):await readHeldCompactOwnerFile(python,pythonBytes);
    need(executable.raw.length===pythonBytes&&sha(executable.raw)===pythonSha);
    const stamps=[executable.fileStamp];
    for(const [name,pin] of Object.entries(files)){const leaf=await readHeldCompactOwnerFile(join(root,name),256*1024);need(sha(leaf.raw)===pin);stamps.push(leaf.fileStamp);}
    return stamps;
  };
  const dir=await open(stage,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
  try{
    const s=await dir.stat({bigint:true}),id=identity(s);
    const stable=async()=>need(s.isDirectory()&&(s.mode&0o777n)===0o700n&&s.uid===BigInt(process.getuid!())&&id.every(Number.isSafeInteger)&&
      await realpath(stage)===stage&&JSON.stringify(identity(await dir.stat({bigint:true})))===JSON.stringify(id)&&JSON.stringify(identity(await lstat(stage,{bigint:true})))===JSON.stringify(id));
    await stable();const originalClosure=await closure();
    // No raw owner control JSON is parsed here: its signed Python lock
    // nanoseconds would not be lossless JS Numbers. Only exact raw SHA and
    // safe marker fields cross this boundary.
    const owner=await readHeldCompactOwnerFile(join(stage,'owner-approval.json'),32768,true),attempt=await readHeldCompactOwnerFile(join(stage,'attempt.json'),65536,true);
    need(sha(owner.raw)===approvalSha);
    const boot='import sys,runpy;sys.path.insert(0,sys.argv[1]);sys.argv=sys.argv[2:];runpy.run_path(sys.argv[0],run_name="__main__")';
    const childArgs=actual?['--actual',stage,approvalSha,runtimeSha!]:['--invented',stage,approvalSha];
    const result=await auditCommand(python,['-ISB','-c',boot,root,helper,...childArgs],{timeout:actual?45000:15000,maxBuffer:4096});
    need(result.code===0&&result.error===undefined&&result.stderr.length===0);
    await stable();need(JSON.stringify(await closure())===JSON.stringify(originalClosure));
    const ownerAfter=await readHeldCompactOwnerFile(join(stage,'owner-approval.json'),32768,true),attemptAfter=await readHeldCompactOwnerFile(join(stage,'attempt.json'),65536,true);
    need(ownerAfter.fileStamp===owner.fileStamp&&ownerAfter.raw.equals(owner.raw)&&attemptAfter.fileStamp===attempt.fileStamp&&attemptAfter.raw.equals(attempt.raw));
    const receipt=compact(result.stdout);
    exact(receipt,['schema','claimSha256','markerSha256','ownerApprovalSha256','actualReadAuthorized','candidateOnly','releaseAuthority',...(actual?['stagePath','stageIdentity','outputDirectory','recipeSha256','sourceInventorySha256','rawInventorySha256','acceptedPathsSha256','acceptedRef','acceptedTree','acceptedRepository','archivePath','archiveStamp','generatedAt','runtimeManifestSha256']:[])]);
    need(receipt.schema===(actual?'usct.private-compact-actual-child-gate/v1':'usct.private-compact-invented-child-gate/v1')&&receipt.ownerApprovalSha256===approvalSha&&
      typeof receipt.claimSha256==='string'&&H.test(receipt.claimSha256)&&typeof receipt.markerSha256==='string'&&H.test(receipt.markerSha256)&&
      receipt.actualReadAuthorized===false&&receipt.candidateOnly===true&&receipt.releaseAuthority===false);
    if(actual)need(receipt.stagePath===stage&&receipt.outputDirectory===join(stage,'output')&&JSON.stringify(receipt.stageIdentity)===JSON.stringify(id)&&receipt.runtimeManifestSha256===runtimeSha);
    const markerLeaf=await readHeldCompactOwnerFile(join(stage,'actor-started.json'),4096,true);need(sha(markerLeaf.raw)===receipt.markerSha256);
    const marker=compact(markerLeaf.raw);
    exact(marker,['schema','claimSha256','ownerApprovalSha256','attemptSha256','stageIdentity','candidateOnly','releaseAuthority']);
    need(marker.schema==='usct.private-compact-actor-started/v1'&&marker.claimSha256===receipt.claimSha256&&marker.ownerApprovalSha256===approvalSha&&
      typeof marker.attemptSha256==='string'&&H.test(marker.attemptSha256)&&JSON.stringify(marker.stageIdentity)===JSON.stringify(id)&&
      marker.candidateOnly===true&&marker.releaseAuthority===false&&sha(attempt.raw)===marker.attemptSha256);
    await stable();const markerAfter=await readHeldCompactOwnerFile(join(stage,'actor-started.json'),4096,true);
    need(markerAfter.fileStamp===markerLeaf.fileStamp&&markerAfter.raw.equals(markerLeaf.raw));
    // This receipt is metadata only, never legal source/body content.
    return {receipt,raw:result.stdout};
  }finally{await dir.close();}
}
