import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile,chmod,stat,rename,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {spawnSync} from 'node:child_process';
import {createCompactEvidenceWriter,openCompactEvidence} from '../lib/source-audit-compact-evidence.mjs';

const archive='evidence.gzframes',index='evidence-index.json';
const sha=b=>createHash('sha256').update(b).digest('hex');
const wire=v=>Buffer.from(JSON.stringify(v)+'\n');
const data=[['batch-0000/candidate.md',Buffer.from('invented candidate line\n'.repeat(1000))],
 ['batch-0000/candidate.html',Buffer.from('<p>invented &amp; content</p>'.repeat(1000))],
 ['batch-0001/candidate.html',Buffer.from('<p>invented second window</p>'.repeat(200))],
 ['batch-0001/stderr.txt',Buffer.alloc(0)]];
const expected=data.map(([path,b])=>({path,byteLength:b.length,sha256:sha(b)}));
const pythonDir=dirname(fileURLToPath(new URL('../python/private_audit_compact_evidence.py',import.meta.url)));
async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'invented-compact-'));
 t.after(async()=>rm(root,{recursive:true,force:true}));
 return root;
}
async function packed(root){
 const w=await createCompactEvidenceWriter(root,expected);
 try{for(const [p,b] of data)await w.append(p,b);await w.checkpoint();return await w.finish();}finally{await w.close();}
}
function independent(root,pin,roster=expected,limits={}){
 const script='import sys,json;sys.path.insert(0,sys.argv[1]);from private_audit_compact_evidence import verify_compact_evidence;\ntry: print(json.dumps(verify_compact_evidence(sys.argv[2],json.loads(sys.argv[3]),sys.argv[4],json.loads(sys.argv[5])),sort_keys=True))\nexcept Exception: sys.exit(31)';
 return spawnSync(process.env.COMPACT_TEST_PYTHON??'python3',['-ISBO','-c',script,pythonDir,root,JSON.stringify(roster),pin,JSON.stringify(limits)],{encoding:'utf8',timeout:15000,maxBuffer:16384});
}
async function alter(root,name,b){
 const p=join(root,name);await chmod(p,0o600);await writeFile(p,b);await chmod(p,0o400);
}
test('invented two-window byte parity, selective reads, independent full walker',async t=>{
 const root=await fixture(t),receipt=await packed(root);
 const r=await openCompactEvidence(root,expected,receipt.indexSha256);
 try{assert.deepEqual(await r.read(data[2][0]),data[2][1]);assert.deepEqual(await r.read(data[3][0]),Buffer.alloc(0));
  for(const [p,b] of data)assert.deepEqual(await r.read(p),b);
  await assert.rejects(r.read('absent'));const result=await r.verifyAll();assert.equal(result.entries,4);
  assert.equal(result.rawBytes,data.reduce((n,x)=>n+x[1].length,0));assert.ok(result.archiveBytes<result.rawBytes);assert.equal(result.releaseAuthority,false);
  const py=independent(root,receipt.indexSha256);assert.equal(py.status,0,py.stderr);assert.deepEqual(JSON.parse(py.stdout),result);
 }finally{await r.close();}
 const a=await stat(join(root,archive)),i=await stat(join(root,index));
 console.log(JSON.stringify({inventedRawBytes:receipt.rawBytes,archiveBytes:receipt.archiveBytes,indexBytes:receipt.indexBytes,allocatedBytes:(a.blocks+i.blocks)*512}));
});
test('roster/order/raw pins/bounds/refuse reuse, no accepting partial',async t=>{
 const root=await fixture(t);
 for(const rows of [[...expected,expected[0]],[{...expected[0],path:'../escape'}],[{...expected[0],path:'x'}, {...expected[1],path:'x/y'}]])await assert.rejects(createCompactEvidenceWriter(root,rows));
 await assert.rejects(createCompactEvidenceWriter(root,expected,{raw:1}));await assert.rejects(createCompactEvidenceWriter(root,expected,{leafRaw:1}));
 const w=await createCompactEvidenceWriter(root,expected);
 try{await assert.rejects(w.append(data[1][0],data[1][1]));await assert.rejects(w.finish());}finally{await w.close();}
 await assert.rejects(createCompactEvidenceWriter(root,expected));
 await assert.rejects(openCompactEvidence(root,expected,'0'.repeat(64)));
});
test('independent exact roster and manifest caps',async t=>{
 const root=await fixture(t),receipt=await packed(root);
 await assert.rejects(openCompactEvidence(root,[...expected].reverse(),receipt.indexSha256));
 await assert.rejects(openCompactEvidence(root,expected,receipt.indexSha256,{manifest:1}));
 await assert.rejects(openCompactEvidence(root,expected,receipt.indexSha256,{physical:1}));
 assert.equal(independent(root,receipt.indexSha256,[...expected].reverse()).status,31);
 assert.equal(independent(root,receipt.indexSha256,expected,{manifest:1}).status,31);
 assert.equal(independent(root,receipt.indexSha256,expected,{physical:1}).status,31);
});
test('coherent repin compressed corruption, extra member, extra bytes and logical aliases',async t=>{
 for(const mutation of ['crc','member','tail','offset','alias','width','bomb']){
  const root=await fixture(t),receipt=await packed(root);
  const v=JSON.parse(await readFile(join(root,index))), orig=await readFile(join(root,archive)), first=v.entries[0];
  let replacement=Buffer.from(orig.subarray(0,first.frameBytes));
  if(mutation==='crc')replacement[replacement.length-8]^=1;
  if(mutation==='member')replacement=Buffer.concat([replacement,gzipSync(Buffer.alloc(0))]);
  if(mutation==='tail')replacement=Buffer.concat([replacement,Buffer.from([0])]);
  if(mutation==='bomb')replacement=gzipSync(Buffer.alloc(first.byteLength+100,65));
  const delta=replacement.length-first.frameBytes;
  const raw=Buffer.concat([replacement,orig.subarray(first.frameBytes)]);
  first.frameBytes=replacement.length;first.frameSha256=sha(replacement);
  v.archiveBytes+=delta;for(const row of v.entries.slice(1))row.offset+=delta;
  if(mutation==='offset')v.entries[1].offset++;
  if(mutation==='alias')v.entries[1].path=first.path;
  if(mutation==='width')first.byteLength++;
  await alter(root,archive,raw);const manifest=wire(v);await alter(root,index,manifest);const pin=sha(manifest);
  let reader;
  try{await assert.rejects(async()=>{reader=await openCompactEvidence(root,expected,pin);await reader.verifyAll();},undefined,mutation);}
  finally{await reader?.close();}
  assert.equal(independent(root,pin).status,31,mutation);
  assert.notEqual(pin,receipt.indexSha256);
 }
});
test('late same-byte named inode replacement, extra artifact and symlink refused',async t=>{
 const root=await fixture(t),receipt=await packed(root);
 const reader=await openCompactEvidence(root,expected,receipt.indexSha256);
 const external=await fixture(t);
 try{const p=join(root,archive),bytes=await readFile(p);await rename(p,join(external,'old'));await writeFile(p,bytes,{mode:0o400});
  await assert.rejects(reader.read(data[0][0]));
 }finally{await reader.close();}
 // Fresh reader may validate same-byte new transport against detached pins;
 // a held reader must refuse the rebind. No actual provenance inferred.
 await writeFile(join(root,'extra'),'',{mode:0o400});await assert.rejects(openCompactEvidence(root,expected,receipt.indexSha256));
 assert.equal(independent(root,receipt.indexSha256).status,31);
 const second=await fixture(t),r2=await packed(second);await rename(join(second,archive),join(external,'target'));await symlink(join(external,'target'),join(second,archive));
 await assert.rejects(openCompactEvidence(second,expected,r2.indexSha256));assert.equal(independent(second,r2.indexSha256).status,31);
});

test('bounded expected metadata before retaining paths, transient deep parent checks',async t=>{
 const root=await fixture(t),receipt=await packed(root);
 const prefix=Array.from({length:180},(_,i)=>i%2?'b':'a').join('/');
 const empty={byteLength:0,sha256:sha(Buffer.alloc(0))};
 const deepAlias=[{path:prefix,...empty},{path:prefix+'/leaf',...empty}];
 const deepAliasReverse=[...deepAlias].reverse();
 const many=Array.from({length:8},(_,i)=>({path:prefix+'/leaf'+i,...empty}));
 for(const candidate of [deepAlias,deepAliasReverse]){
  const fresh=await fixture(t);await assert.rejects(createCompactEvidenceWriter(fresh,candidate,{manifest:4096}));
  assert.equal(independent(root,receipt.indexSha256,candidate,{manifest:4096}).status,31);
 }
 const fresh=await fixture(t);await assert.rejects(createCompactEvidenceWriter(fresh,many,{manifest:1000}));
 assert.equal(independent(root,receipt.indexSha256,many,{manifest:1000}).status,31);
 assert.deepEqual(await (await import('node:fs/promises')).readdir(fresh),[]);
});
test('exact incremental compact index width cap before final frame append',async t=>{
 const root=await fixture(t),receipt=await packed(root);
 const exactRoot=await fixture(t),exactWriter=await createCompactEvidenceWriter(exactRoot,expected,{manifest:receipt.indexBytes});
 try{for(const [p,b] of data)await exactWriter.append(p,b);const r=await exactWriter.finish();assert.equal(r.indexBytes,receipt.indexBytes);assert.equal(r.indexSha256,receipt.indexSha256);}finally{await exactWriter.close();}
 const fresh=await fixture(t),w=await createCompactEvidenceWriter(fresh,expected,{manifest:receipt.indexBytes-1});
 try{
  for(const [p,b] of data.slice(0,-1))await w.append(p,b);
  const before=(await stat(join(fresh,archive))).size;
  await assert.rejects(w.append(data.at(-1)[0],data.at(-1)[1]));
  assert.equal((await stat(join(fresh,archive))).size,before);await assert.rejects(w.finish());
 }finally{await w.close();}
 assert.equal(independent(exactRoot,receipt.indexSha256,expected,{manifest:receipt.indexBytes}).status,0);
 assert.equal(independent(exactRoot,receipt.indexSha256,expected,{manifest:receipt.indexBytes-1}).status,31);
});
