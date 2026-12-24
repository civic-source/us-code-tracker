/** Fixed independent readback child; metadata only, no source parser or actor. */
import {join,resolve} from 'node:path';
import {realpath,lstat} from 'node:fs/promises';
import {auditSha,readAuditInput,auditJson} from './lib/source-audit-io.js';
import {verifyHostedTitleDirectory,isInventedHostedReadbackRoot,type HostedReadback} from './lib/source-audit-hosted-readback.js';
function need(ok:unknown):asserts ok {if(!ok)throw new Error('hosted readback control held');}
async function main(){
  const args=process.argv.slice(2);need(args.length===2&&/^[a-f0-9]{64}$/.test(args[1]!));
  const root=resolve(args[0]!);need(root===args[0]&&isInventedHostedReadbackRoot(root)&&await realpath(root)===root);
  const s=await lstat(root);need(s.isDirectory()&&!s.isSymbolicLink()&&s.uid===process.getuid?.()&&(s.mode&0o777)===0o700);
  const path=join(root,'postflight-control.json'),st=await lstat(path);need(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1&&(st.mode&0o777)===0o400&&await realpath(path)===path);
  const raw=await readAuditInput(path,128*1024);need(auditSha(raw)===args[1]);
  const c=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw)) as Record<string,unknown>;
  need(auditJson(c)===raw.toString('utf8')&&Object.keys(c).sort().join(',')==='acceptedPathCount,acceptedPathsSha256,archiveStamp,directExit,edition,generatedAt,indexPin,member,ownedGroupDrained,recipe,root,sampledGroupRssKiB,source,title,wallMs'&&c.root===join(root,'output'));
  const result=await verifyHostedTitleDirectory(c as unknown as HostedReadback);
  const after=await lstat(path);need(after.dev===st.dev&&after.ino===st.ino&&after.size===st.size&&after.mtimeMs===st.mtimeMs&&after.ctimeMs===st.ctimeMs&&auditSha(await readAuditInput(path,128*1024))===args[1]);
  console.log(JSON.stringify(result));
}
main().catch(()=>{process.exitCode=31;});
