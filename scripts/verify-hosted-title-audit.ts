/** Fixed independent readback child; metadata only, no source parser or actor. */
import {join,resolve} from 'node:path';
import {realpath,lstat} from 'node:fs/promises';
import {auditSha,readAuditInput} from './lib/source-audit-io.js';
import {verifyHostedTitleDirectory,isInventedHostedReadbackRoot,parseHostedReadbackControl,HostedReadbackHeld} from './lib/source-audit-hosted-readback.js';
function need(ok:unknown):asserts ok {if(!ok)throw new Error('hosted readback control held');}
type Phase='entry'|'root'|'control-file'|'control-digest'|'control-schema'|'directory-verify'|'control-readback';
let phase:Phase='entry';
async function main(){
  const args=process.argv.slice(2);need(args.length===2&&/^[a-f0-9]{64}$/.test(args[1]!));
  phase='root';const root=resolve(args[0]!);need(root===args[0]&&isInventedHostedReadbackRoot(root)&&await realpath(root)===root);
  const s=await lstat(root);need(s.isDirectory()&&!s.isSymbolicLink()&&s.uid===process.getuid?.()&&(s.mode&0o777)===0o700);
  phase='control-file';const path=join(root,'postflight-control.json'),st=await lstat(path);need(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1&&(st.mode&0o777)===0o400&&await realpath(path)===path);
  phase='control-digest';const raw=await readAuditInput(path,128*1024);need(auditSha(raw)===args[1]);
  phase='control-schema';const c=parseHostedReadbackControl(raw,root);
  phase='directory-verify';const result=await verifyHostedTitleDirectory(c);
  phase='control-readback';const after=await lstat(path);need(after.dev===st.dev&&after.ino===st.ino&&after.size===st.size&&after.mtimeMs===st.mtimeMs&&after.ctimeMs===st.ctimeMs&&auditSha(await readAuditInput(path,128*1024))===args[1]);
  console.log(JSON.stringify(result));
}
main().catch((error:unknown)=>{
  // Only an admitted invented root gets finite diagnostics. No arbitrary
  // error messages, exception details, paths or raw report output.
  if(phase!=='entry'&&phase!=='root')console.error(`hosted-readback-held:${error instanceof HostedReadbackHeld?error.phase:phase}`);
  process.exitCode=31;
});
