/** Make an admitted private capsule on stdout for the unchanged reader CLI. No site runs here. */
import { Buffer } from 'node:buffer';
import console from 'node:console';
import process from 'node:process';
import { TextDecoder } from 'node:util';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import { adaptIssuedForests } from '../packages/transformer/src/candidate-private-list-forest.ts';
const base='/us-code-tracker/', cap=256*1024;
const hash=x=>createHash('sha256').update(x).digest('hex');
const need=(v,why)=>{if(!v)throw Error(why);};
const keys=(v,ordered)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===ordered;
function bounded(path,max) {
  const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try {
    const a=fstatSync(fd,{bigint:true});
    need(a.isFile()&&a.size>0n&&a.size<=BigInt(max),'Unapproved input file size or type');
    const bytes=Buffer.alloc(Number(a.size)+1);
    let offset=0;
    while(offset<bytes.length) {
      const n=readSync(fd,bytes,offset,bytes.length-offset,null);
      if(!n)break;
      offset+=n;
    }
    const b=fstatSync(fd,{bigint:true});
    need(offset===Number(a.size)&&['dev','ino','size','mtimeNs','ctimeNs'].every(k=>a[k]===b[k]),'Stale input descriptor');
    return bytes.subarray(0,offset);
  } finally {closeSync(fd);}
}
function main(){
  const [forest, context, trustedContext, expectedEdition, ...extra]=process.argv.slice(2);
  need(forest&&context&&/^[a-f0-9]{64}$/.test(trustedContext??'')&&/^pl-[1-9][0-9]*-[1-9][0-9]*$/.test(expectedEdition??'')
    &&!extra.length,'Expected FOREST CONTEXT TRUSTED_CONTEXT_SHA256 EXPECTED_EDITION');
  const contextBytes=bounded(context,64*1024);
  need(hash(contextBytes)===trustedContext,'Independent context pin mismatch');
  const json=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(contextBytes);
  const c=JSON.parse(json);
  need(keys(c,'edition,memberSha256,modelSha256,partition,positions,schema')&&JSON.stringify(c)===json
    &&typeof c.edition==='string'&&c.edition===expectedEdition&&c.schema==='usct.private-numbered-list-context/v1'
    &&typeof c.partition==='string'&&/^[a-z][a-z0-9-]{0,23}$/.test(c.partition),'Independent context edition or profile mismatch');
  const rows=adaptIssuedForests(bounded(forest,cap),
    {positions:c.positions,modelSha256:c.modelSha256,memberSha256:c.memberSha256});
  const approvedRoutes=Object.fromEntries(rows.map(r=>[r.route,{...r.selected,externalHrefs:[],
    ...(r.presentation?{presentation:r.presentation}:{})}]));
  const nav={};
  // Synthesize only reciprocal relationships within the independently admitted scoped route set, not browse HTML.
  for(const r of rows){
    const [,title,chapter]=r.route.split('/');
    const home='browse/'+title+'/', child=home+chapter+'/';
    nav[home]??={role:'browse-title',links:[]};
    nav[child]??={role:'browse-chapter',links:[]};
    if(!nav[home].links.includes(child))nav[home].links.push(child);
    nav[child].links.push(r.route);
  }
  const bodies=Object.fromEntries(rows.map(r=>{
    const [,title,chapter]=r.route.split('/');
    const home='browse/'+title+'/',child=home+chapter+'/';
    // Exclude unrelated navigation from each owner. Large scopes must be partitioned upstream.
    return [r.route,{base,route:r.route,edition:c.edition,selected:r.selected,content:r.content,approvedRoutes,
      navigation:{edition:c.edition,memberSha256:c.memberSha256,titleLabel:'Title '+title.slice(6),chapterLabel:'Chapter '+chapter.slice(8),
        routes:{[home]:nav[home],[child]:nav[child]}}}];
  }));
  const object={schema:'usct.private-reader-shard-capsule/v1',contextSha256:trustedContext,partition:c.partition,releaseEligible:false,bodies};
  const mergedReader=fileURLToPath(new URL('./render-private-reader-capsule.py',import.meta.url));
  const validator='import hashlib,json,runpy,sys; '
    +'raw=sys.stdin.buffer.read(262145)\nif len(raw)>262144: raise ValueError("capsule envelope")\n'
    +'f=runpy.run_path(sys.argv[1]); b=f["wire"](json.loads(raw)); '
    +'f["parse_capsule"](b,hashlib.sha256(b).hexdigest(),sys.argv[2]); sys.stdout.buffer.write(b)';
  const input=JSON.stringify(object);
  need(Buffer.byteLength(input)<=cap,'Draft capsule size exceeds existing cap');
  const check=spawnSync('python3',['-I','-B','-c',validator,mergedReader,trustedContext],
    {input,timeout:10000,maxBuffer:cap+1024});
  need(check.status===0&&check.stdout?.length>0&&!check.stderr?.length,
    'Merged capsule parser rejected typed stage: '+String(check.stderr||check.error||'no result').slice(0,256));
  process.stdout.write(check.stdout);
}
try{main();}catch(error){console.error(error instanceof Error ? error.message:'Capsule preparation refused');process.exitCode=1;}
