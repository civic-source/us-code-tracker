/** Independent external readback only; the owner actor never issues outer wait. */
import {Buffer} from 'node:buffer';
import {createHash} from 'node:crypto';
import {lstat,realpath} from 'node:fs/promises';
import {basename,dirname,join} from 'node:path';
import {readHeldCompactOwnerFile} from './lib/source-audit-compact-owner-physical-gate.js';
import {verifyCompactOuterResult} from './lib/source-audit-compact-outer-postflight.js';
const sha=(raw:Buffer)=>createHash('sha256').update(raw).digest('hex');
const H=/^[a-f0-9]{64}$/;
function need(v:unknown):asserts v{if(!v)throw new Error('Private compact postflight held');}
function exact(v:unknown,keys:string[]):asserts v is Record<string,unknown>{
  need(v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(','));
}
async function directory(path:string){
  need(await realpath(path)===path);const s=await lstat(path,{bigint:true});
  need(s.isDirectory()&&(s.mode&0o777n)===0o700n&&s.uid===BigInt(process.getuid!()));
  return [s.dev,s.ino,s.mode,s.uid,s.gid].map(String).join(':');
}
const names=['scope','attempt','wait','terminal','stdout','outer'] as const;
async function main(){
  const [mode,path,pin,...extra]=process.argv.slice(2);
  need(!extra.length&&(mode==='--actual'||mode==='--invented')&&typeof path==='string'&&basename(path)==='outer-control.json'&&H.test(pin??''));
  const parent=dirname(path);
  need(mode==='--actual'?/^\/tmp\/civic-compact-t7-owner-[A-Za-z0-9_-]+$/.test(parent):/^\/tmp\/invented-compact-title-probe-[A-Za-z0-9_-]+$/.test(parent));
  const parentId=await directory(parent);
  const control=await readHeldCompactOwnerFile(path,32768,true);need(sha(control.raw)===pin);
  const c:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(control.raw));
  exact(c,['schema','stagePath','stageIdentity','pins','stderrPin']);
  need(c.schema==='usct.private-compact-outer-postflight-control/v1'&&c.stagePath===join(parent,mode==='--actual'?'stage':'postflight-stage'));
  const stage=c.stagePath as string;need(await directory(stage)===c.stageIdentity);
  exact(c.pins,[...names]);exact(c.stderrPin,['byteLength','sha256']);
  const empty=Buffer.alloc(0);need(c.stderrPin.byteLength===0&&c.stderrPin.sha256===sha(empty));
  const capture=async(name:typeof names[number])=>{
    const p=name==='outer'?join(parent,'outer-return.json'):join(stage,name+'.json');
    const want=c.pins as Record<string,unknown>;const v=want[name];exact(v,['byteLength','sha256']);
    need(typeof v.byteLength==='number'&&Number.isSafeInteger(v.byteLength)&&v.byteLength>0&&v.byteLength<=65536&&typeof v.sha256==='string'&&H.test(v.sha256));
    const leaf=await readHeldCompactOwnerFile(p,65536,true);need(leaf.raw.length===v.byteLength&&sha(leaf.raw)===v.sha256);
    return {...leaf,pin:{byteLength:v.byteLength,sha256:v.sha256}};
  };
  const records=await Promise.all(names.map(capture));
  need(records.length===6);
  const [scope,attempt,wait,terminal,stdout,outer]=records;
  need(scope&&attempt&&wait&&terminal&&stdout&&outer);
  const sc=JSON.parse(scope.raw.toString('utf8'));
  need(sc.outputRoot===join(mode==='--actual'?stage:parent,mode==='--actual'?'output':'compact'));
  if(mode==='--actual')need(sc.title==='7'&&sc.edition==='PL 119-162not155');
  else need(sc.title==='18'&&sc.edition==='PL 120-1');
  const receipt=await verifyCompactOuterResult({scope,attempt,wait,terminal,stdout,outer,stderr:{raw:empty,pin:{byteLength:0,sha256:sha(empty)}}});
  const again=await Promise.all(names.map(capture));
  need(again.length===records.length&&again.every((v,i)=>v.fileStamp===records[i]?.fileStamp));
  const last=await readHeldCompactOwnerFile(path,32768,true);
  need(last.fileStamp===control.fileStamp&&sha(last.raw)===pin&&await directory(stage)===c.stageIdentity&&await directory(parent)===parentId);
  process.stdout.write(JSON.stringify(receipt)+'\n');
}
main().catch(()=>{process.stderr.write('Private compact postflight held\n');process.exitCode=31;});
