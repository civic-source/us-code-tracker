/** Invented-only real Node driver entrypoint, not a namespace or publication test. */
import {Buffer} from 'node:buffer';
import {spawnSync} from 'node:child_process';
import {cpSync,lstatSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,realpathSync,rmSync,writeFileSync,chmodSync,unlinkSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import process from 'node:process';
import {fileURLToPath,URL} from 'node:url';
import {expect,it} from 'vitest';
import {fixture,H,canon,pinned} from './private-retained-notes-batch-join.fixture.mjs';

const source=fileURLToPath(new URL('.',import.meta.url));
const names={selection:'selection.json',roster:'roster.ndjson',census:'census.json',witness:'coordinate-witness.json',scopes:'scopes.json',
 inventory:'inventory.json',expected:'expected.json',etReceipt:'et-receipt.json',candidateReceipt:'candidate-receipt.json'};
const flags=['censusAuthority','roleAuthority','routeAuthority','searchAuthority','releaseAuthority'];
const expectedPackages=['@nodable/entities','anynum','fast-xml-builder','fast-xml-parser','is-unsafe','path-expression-matcher','strnum','xml-naming'];
function packageRoot(name,from){
 // Ordinary local node_modules ancestry, including pnpm's real package
 // roots. Do not consult global NODE_PATH or ESM-only export conditions.
 for(let base=from;;base=dirname(base)){
  let path;try{path=realpathSync(join(base,'node_modules',name));}
  catch(error){if(error.code!=='ENOENT')throw error;}
  if(path){expect(JSON.parse(readFileSync(join(path,'package.json'),'utf8')).name).toBe(name);return path;}
  if(base===dirname(base))break;
 }
 throw Error('Invented dependency root held');
}
function flatDependencies(root){
 const queue=[['fast-xml-parser',source]],seen=new Set();let bytes=0,files=0;
 while(queue.length){
  const [name,from]=queue.shift();if(seen.has(name))continue;
  expect(expectedPackages).toContain(name);seen.add(name);
  const path=packageRoot(name,from),meta=JSON.parse(readFileSync(join(path,'package.json'),'utf8'));
  for(const dep of Object.keys(meta.dependencies??{}))queue.push([dep,path]);
  // Only the installed lock-resolved package roots, no symlinks, no broad
  // checkout copy. Fail if the dependency closure changes unexpectedly.
  const pending=[path];
  while(pending.length){
   const p=pending.pop(),s=lstatSync(p);
   if(s.isDirectory())pending.push(...readdirSync(p).map(n=>join(p,n)));
   else{expect(s.isFile()&&!s.isSymbolicLink()).toBe(true);bytes+=s.size;files++;expect(bytes<=3*1024*1024&&files<=256).toBe(true);}
  }
  const dest=join(root,'node_modules',name);mkdirSync(dirname(dest),{recursive:true});cpSync(path,dest,{recursive:true,errorOnExist:true,force:false});
 }
 expect([...seen].sort()).toEqual(expectedPackages);
}
function prepareCode(root){
 for(const n of ['private-retained-notes-batch-join.mjs','private-title-profile-matrix.mjs','private-retained-notes-derived-driver.mjs'])
  cpSync(join(source,n),join(root,n));
 for(const n of ['owned-owner-frame','private-neutral-notes-ast','private-neutral-notes-content','candidate-typed-notes']){
  const raw=readFileSync(join(source,n+'.ts'),'utf8');
  writeFileSync(join(root,n+'.js'),stripTypeScriptTypes(raw,{mode:'strip'}),{flag:'wx'});
 }
 writeFileSync(join(root,'package.json'),'{"type":"module"}',{flag:'wx'});flatDependencies(root);
}
function trial(base,fault,phase,supported=2){
 const root=mkdtempSync(join(realpathSync(tmpdir()),'derived-driver-invented-'));
 try{
  cpSync(base,root,{recursive:true});
  const {inputs}=fixture({duplicate:fault==='ast',supported});
  if(fault==='envelope'){const obj=JSON.parse(inputs.candidateReceipt.raw);obj.routeAuthority=true;inputs.candidateReceipt=pinned(canon(obj)+'\n');}
  if(fault==='frame'){inputs.frames[0]={...inputs.frames[0],raw:inputs.frames[1].raw,sha256:H(inputs.frames[1].raw)};}
  if(fault==='survey'){const w=JSON.parse(inputs.witness.raw);w.rows[supported+2].identifier='/us/usc/t99/s999';inputs.witness=pinned(canon(w));}
  const expectedOwners=JSON.parse(inputs.expected.raw).owners;
  if(fault==='result')expectedOwners[0].modelSha256='f'.repeat(64);
  const control={schema:'usct.private-derived-batch-control/v1',inputs:{},frames:[],expectedOwners,nativeOwners:supported+3,
     purposeReviewSha256:'1'.repeat(64),candidatePostflightSha256:'2'.repeat(64),candidateTerminalSha256:'3'.repeat(64)};
  const put=(name,raw)=>writeFileSync(join(root,name),raw,{flag:'wx',mode:0o400});
  for(const [k,n] of Object.entries(names)){put(n,inputs[k].raw);control.inputs[k]={bytes:Buffer.byteLength(inputs[k].raw),sha256:inputs[k].sha256};}
  for(const f of inputs.frames){put(f.name,f.raw);control.frames.push({name:f.name,bytes:Buffer.byteLength(f.raw),sha256:f.sha256});}
  if(fault==='stage')chmodSync(join(root,'roster.ndjson'),0o600);
  if(fault==='runtime')unlinkSync(join(root,'private-retained-notes-batch-join.mjs'));
  if(fault==='packet'){
   const n=join(root,'private-retained-notes-batch-join.mjs');let raw=readFileSync(n,'utf8');
   // Deliberate unit-only oversized DTO, not a candidate source observation.
   const injected=raw.replace('return {ok:true,result:join(input,value=>{phase=value;})};','const result=join(input,value=>{phase=value;});result.matched[0].content.push({text:"x".repeat(65536)});return {ok:true,result};');
   expect(injected).not.toBe(raw);writeFileSync(n,injected);
  }
  const raw=canon(control);put('control.json',raw);const pin=fault==='control'?'f'.repeat(64):H(raw);
  const run=spawnSync(process.execPath,['--permission','--allow-fs-read='+root,join(root,'private-retained-notes-derived-driver.mjs'),pin],
     {encoding:'utf8',timeout:5000,killSignal:'SIGKILL',maxBuffer:65536,env:{PATH:process.env.PATH??''}});
  expect(run.error).toBeUndefined();expect(run.signal).toBeNull();expect(run.stderr).toBe('');expect(run.status).toBe(phase?31:0);
  const obj=JSON.parse(run.stdout);
  if(phase)expect(obj).toEqual({schema:'usct.private-derived-batch-held/v1',controlSha256:pin,phase,candidateOnly:true,...Object.fromEntries(flags.map(k=>[k,false]))});
  else{expect(obj.schema).toBe('usct.private-derived-batch-result/v1');expect(obj.result.matched.length).toBe(supported);expect(obj.result.survey.rows.length).toBe(supported+3);expect(obj.result.matched.map(m=>m.binding.modelSha256)).toEqual(expectedOwners.map(x=>x.modelSha256));expect(obj.controlSha256).toBe(pin);}
 }finally{rmSync(root,{recursive:true,force:true});}
}
it('runs the bounded derived-only driver on invented two/six-owner and exact finite hold controls',()=>{
 const base=mkdtempSync(join(realpathSync(tmpdir()),'derived-driver-code-'));
 try{
  prepareCode(base);trial(base,null,null);trial(base,null,null,6);
  for(const [fault,phase] of [['control','derived-control-held'],['stage','derived-stage-leaf-held'],['runtime','derived-runtime-start-held'],['envelope','derived-envelope-held'],['frame','derived-frame-held'],['ast','derived-ast-preimage-held'],['survey','derived-survey-held'],['result','derived-result-envelope-held'],['packet','derived-packet-held']])trial(base,fault,phase);
 }finally{rmSync(base,{recursive:true,force:true});}
},30000);
