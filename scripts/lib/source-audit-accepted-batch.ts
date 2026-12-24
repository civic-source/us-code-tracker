/** Private experimental accepted-Git reader. No default audit caller. */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';

const BLOB_CAP=2*1024**2, CHUNK=8, PATH_CAP=512, WINDOW=100;
const PATH=/^statutes\/title-\d+[a-z]?\/chapter-[A-Za-z0-9-]+\/section-[A-Za-z0-9-]+\.md$/;
const OID=/^[a-f0-9]{40}$/;
const validOid=(x:unknown):x is string=>typeof x==='string'&&x.length===40&&OID.test(x);
function need(ok:unknown): asserts ok {
  if(!ok)throw new Error('Bounded immutable accepted Git batch held');
}
function literalPath(value:unknown): value is string {
  return typeof value==='string'&&value.length<=PATH_CAP&&PATH.test(value)&&!/[\r\n\0]/.test(value);
}
function git(repository:string,args:string[],cap:number,input?:Buffer):Promise<Buffer>{
  return new Promise((resolve,reject)=>{
    let inputFailed=false;
    const child=execFile('git',['--no-replace-objects','--no-lazy-fetch','--no-optional-locks','--literal-pathspecs','-C',repository,...args],
      {encoding:'buffer',maxBuffer:cap,timeout:120000},(error,stdout,stderr)=>{
        if(error||inputFailed||stderr.length!==0||stdout.length>cap){reject(new Error('Bounded immutable accepted Git batch held'));return;}
        resolve(stdout);
      });
    if(child.stdin===null){inputFailed=true;return;}
    child.stdin.on('error',()=>{inputFailed=true;});
    child.stdin.end(input);
  });
}
function listBlobs(raw:Buffer,paths:readonly string[]):Map<string,string>{
  const names=new Set(paths), out=new Map<string,string>();
  if(!raw.length)return out;
  need(raw[raw.length-1]===0);
  const decoder=new TextDecoder('utf-8',{fatal:true});
  for(const entry of decoder.decode(raw.subarray(0,-1)).split('\0')){
    const match=/^100(?:644|755) blob ([a-f0-9]{40})\t(.+)$/.exec(entry);
    need(match&&literalPath(match[2])&&names.has(match[2])&&!out.has(match[2]));
    out.set(match[2],match[1]!);
  }
  return out;
}
/** Strict binary framing; exposed for source-free malformed transport tests. */
export function parseAcceptedBlobs(raw:Buffer,oids:readonly string[]):Buffer[]{
  need(oids.length>=1&&oids.length<=CHUNK&&oids.every(validOid)&&raw.length<=oids.length*(BLOB_CAP+128));
  const result:Buffer[]=[];
  let at=0;
  for(const oid of oids){
    const end=raw.indexOf(10,at);
    need(end>=at&&end-at<=127);
    const header=raw.subarray(at,end);
    // ASCII only, including rejection of high-bit bytes before decoding.
    need(header.every(x=>x>=32&&x<=126));
    const m=/^([a-f0-9]{40}) blob (0|[1-9][0-9]{0,6})$/.exec(header.toString('ascii'));
    need(m&&m[1]===oid);
    const width=Number(m[2]);need(Number.isSafeInteger(width)&&width<=BLOB_CAP);
    at=end+1;need(at+width<raw.length&&raw[at+width]===10);
    const bytes=raw.subarray(at,at+width);
    need(createHash('sha1').update(`blob ${width}\0`).update(bytes).digest('hex')===oid);
    result.push(Buffer.from(bytes));at+=width+1;
  }
  need(at===raw.length);
  return result;
}
export interface AcceptedBatchObservation {
  /** Child invocations, not inferred per-owner elapsed time. */
  readonly gitInvocations:number;
  readonly records:number;
  readonly blobBytes:number;
  readonly elapsedNs:bigint;
}
/** At most one existing 100-owner window. Missing paths remain null in order.
 * Caller owns candidate-only scope and operational telemetry; no role grants.
 */
export async function acceptedAuditBatch(repository:string,ref:string,paths:readonly string[]):
  Promise<{bytes:(Buffer|null)[];observation:AcceptedBatchObservation}>{
  need(typeof repository==='string'&&repository.length>0&&!repository.includes('\0')&&validOid(ref)&&
    Array.isArray(paths)&&paths.length>=1&&paths.length<=WINDOW&&paths.every(literalPath)&&new Set(paths).size===paths.length);
  const start=process.hrtime.bigint();let gitInvocations=0,blobBytes=0;
  const read=async(args:string[],cap:number,input?:Buffer)=>{
    gitInvocations++;return git(repository,args,cap,input);
  };
  need((await read(['cat-file','-t',ref],1024)).equals(Buffer.from('commit\n')));
  const roster=listBlobs(await read(['ls-tree','-z',ref,'--',...paths],2*1024**2),paths);
  const bytes:(Buffer|null)[]=paths.map(()=>null);
  const present=paths.flatMap((path,index)=>roster.has(path)?[{index,oid:roster.get(path)!}]:[]);
  for(let i=0;i<present.length;i+=CHUNK){
    const chunk=present.slice(i,i+CHUNK),oids=chunk.map(r=>r.oid);
    const raw=await read(['cat-file','--batch'],oids.length*(BLOB_CAP+128),Buffer.from(oids.join('\n')+'\n','ascii'));
    const result=parseAcceptedBlobs(raw,oids);
    for(const [j,value] of result.entries()){
      bytes[chunk[j]!.index]=value;blobBytes+=value.length;
    }
  }
  return {bytes,observation:{gitInvocations,records:paths.length,blobBytes,elapsedNs:process.hrtime.bigint()-start}};
}
