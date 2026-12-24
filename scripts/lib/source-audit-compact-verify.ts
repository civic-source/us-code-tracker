/** Private explicit compact-only per-window transport verify/retire seam.
 * Never source qualification. Existing outer owned title supervisor supplies
 * true process ownership; this helper requires actual independent child exit.
 * Not wired to existing loose V2/CLI until logical final transport is ready.
 */
import { join,dirname,isAbsolute } from 'node:path';
import { lstat,realpath } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { auditCommand } from './source-audit-process.js';
import { auditJson,auditSha,readAuditInput,type AuditWriter } from './source-audit-io.js';
import type { PreparedAuditBatch } from './source-audit-batch.js';

const HEX=/^[a-f0-9]{64}$/;
function need(v:unknown):asserts v{if(!v)throw new Error('Private compact HTML verification held');}
/** Exact interpreter pin supplied by reviewed parent runtime/deployment.
 * Node child is covered by the already owned outer supervisor.
 */
export type CompactPythonRuntime={executable:string;byteLength:number;sha256:string};
async function checkedCode(path:string,n:number,h:string){
  need(isAbsolute(path)&&await realpath(path)===path&&Number.isSafeInteger(n)&&n>0&&n<=128*1024**2&&HEX.test(h));
  const a=await lstat(path,{bigint:true});
  need(a.isFile()&&a.nlink===1n&&a.size===BigInt(n)&&!(a.mode&0o022n));
  const raw=await readAuditInput(path,n);
  const b=await lstat(path,{bigint:true});
  need(raw.length===n&&auditSha(raw)===h&&a.dev===b.dev&&a.ino===b.ino&&a.mode===b.mode&&a.uid===b.uid&&a.nlink===b.nlink&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs&&await realpath(path)===path);
}
export async function verifyCompactHtmlCapture(writer:AuditWriter,prepared:PreparedAuditBatch,runtime:CompactPythonRuntime){
  const compact=prepared.compactHtml, batch=prepared.context.name;
  need(/^batch-\d{4}$/.test(batch));
  if(!compact){need(prepared.checks.length===0);return null;}
  const {window,receipt,observedPins}=compact;
  try{
    const packedRelative='compact-evidence/packed-'+batch.slice(6);
    need(window.packedRoot===join(writer.root,packedRelative)&&HEX.test(receipt.indexSha256)&&
      receipt.entries===observedPins.length&&receipt.entries===prepared.checks.length&&receipt.entries>0&&receipt.entries<=200&&
      receipt.rawBytes===observedPins.reduce((n,p)=>n+p.byteLength,0)&&Number.isSafeInteger(receipt.archiveBytes)&&receipt.archiveBytes>0&&
      receipt.releaseAuthority===false&&receipt.retirementAuthorized===false);
    need(observedPins.every((p,i)=>p.path===prepared.checks[i]?.html&&p.sha256===prepared.checks[i]?.htmlSha256&&HEX.test(p.sha256)&&Number.isSafeInteger(p.byteLength)&&p.byteLength>0&&p.byteLength<=16*1024**2));
    const plan={schema:'usct.private-compact-html-verify-plan/v1',batch,packedRelative,indexSha256:receipt.indexSha256,expected:observedPins,
      archiveBytes:receipt.archiveBytes,rawBytes:receipt.rawBytes,candidateOnly:true,releaseAuthority:false};
    const raw=Buffer.from(auditJson(plan)),planName=batch+'-compact-html-verify-plan.json',planSha=auditSha(raw);
    need(raw.length<=1024**2);
    await writer.write(planName,raw);
    need((await readAuditInput(join(writer.root,planName),1024**2)).equals(raw));
    const helper=fileURLToPath(new URL('../python/private_audit_compact_verify_window.py',import.meta.url));
    const pythonRoot=dirname(helper);
    const closure=async()=>{
      await checkedCode(runtime.executable,runtime.byteLength,runtime.sha256);
      await checkedCode(helper,3836,'9b738bd5f8934690562d2b964f98c9bf7560993ac7c4383741a23d842d08d420');
      await checkedCode(join(pythonRoot,'private_audit_compact_evidence.py'),6843,'b1fa1e295c8c95d9035d85d98f2b898404cf6ac96c09d87a14a34a7350b70344');
    };
    await closure();
    const bootstrap='import sys,runpy;sys.path.insert(0,sys.argv[1]);sys.argv=sys.argv[2:];runpy.run_path(sys.argv[0],run_name="__main__")';
    const result=await auditCommand(runtime.executable,['-ISB','-c',bootstrap,pythonRoot,helper,writer.root,planName,planSha],{timeout:45_000,maxBuffer:4096});
    await closure();
    // Exact finite verifier receipt, not a caller-supplied successful packet.
    const expected=Buffer.from(JSON.stringify({entries:receipt.entries,rawBytes:receipt.rawBytes,archiveBytes:receipt.archiveBytes,
      indexSha256:receipt.indexSha256,releaseAuthority:false})+'\n');
    need(result.code===0&&result.error===undefined&&result.stderr.length===0&&result.stdout.equals(expected));
    const receiptName=batch+'-compact-html-verify-receipt.json',receiptSha=auditSha(result.stdout);
    await writer.write(receiptName,result.stdout);
    need((await readAuditInput(join(writer.root,receiptName),4096)).equals(result.stdout)&&
      (await readAuditInput(join(writer.root,planName),1024**2)).equals(raw));
    const retirement=await window.retire(result.stdout,receiptSha);
    need(retirement.retiredScratchLeaves===receipt.entries&&retirement.indexSha256===receipt.indexSha256&&retirement.releaseAuthority===false);
    const retireRaw=Buffer.from(auditJson({schema:'usct.private-compact-html-retirement/v1',batch,planSha256:planSha,verificationSha256:receiptSha,
      indexSha256:receipt.indexSha256,retiredScratchLeaves:retirement.retiredScratchLeaves,candidateOnly:true,releaseAuthority:false}));
    const retireName=batch+'-compact-html-retirement.json';
    await writer.write(retireName,retireRaw);need((await readAuditInput(join(writer.root,retireName),4096)).equals(retireRaw));
    return {batch,packedRelative,indexSha256:receipt.indexSha256,indexBytes:receipt.indexBytes,archiveBytes:receipt.archiveBytes,rawBytes:receipt.rawBytes,
      planSha256:planSha,verificationSha256:receiptSha,retirementSha256:auditSha(retireRaw),observedPins};
  }finally{await window.close();}
}
