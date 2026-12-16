import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import {execFileSync} from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadContext, readContext, readBoundedRegular } from './app/src/lib/context.mjs';

const target = 'statute/title-26/section-9500';
const fake = '<p>Generated test marker</p>';
function fixture() {
  return {edition:'PL 119-154',pages:[
    {kind:'statute',route:'statute/title-2/chapter-45/section-4575',state:'chapter',chapter:'/us/usc/t2/ch45',
     title:'Fixture A',owner:'/us/usc/t2/s4575',id:'iddd19b935-3a6e-11f1-a0f3-db3efcbbb4ee',html:fake,
     sourceSha:'9597fbec3ad28092b7ed17ff237857589db1dd1e2bc2f38ace99403d44ce09eb'},
    {kind:'statute',route:target,state:'chapterless',chapter:null,
     title:'Fixture B',owner:'/us/usc/t26/s9500',id:'id024c4a87-df8e-11f1-b1d7-c57e5e20f994',html:fake,
     sourceSha:'6f352050ca855d7ff28ffafdb5da3a3c5b6242b563946324660c16d06b348acf'},
    {kind:'appendix',route:'appendix/pl-119-154/title-28a/supplemental-admiralty/rule-e',
     title:'Fixture C',owner:'/us/usc/t28a/courtRules/Civil/ruleE',id:'id9f9b45bf-f24e-11f1-9014-adf3bfa43731',
     contextOwner:'id9f98fb7a-f24e-11f1-9014-adf3bfa43731',appendixOwner:'id9efdf487-f24e-11f1-9014-adf3bfa43731',
     sourceSha:'b53a496849bb81beb50d02a7052907a2b9858284c2fe26f68547f1424553dd16',
     contextHeading:'Fixture heading',html:fake,creditHtml:fake,editorialHtml:fake},
    {kind:'navigation',route:'browse/title-26',title:'Fixture B Browse',links:[{route:target,label:'Read fixture'}]},
    {kind:'navigation',route:'citation/26/9500',title:'Fixture B Citation',links:[{route:target,label:'Read fixture'}]},
  ]};
}
const pin = bytes => createHash('sha256').update(bytes).digest('hex');
const check = (value, hash) => { const bytes=Buffer.from(JSON.stringify(value)); return readContext(bytes,hash??pin(bytes)); };
test('validates deterministic route roster and preserved chapterless identity',()=>{
 const input=fixture(); assert.deepEqual(check(input),check(input)); assert.equal(check(input).pages[1].chapter,null);
});
test('rejects wrong pin and accepted-edition-shaped metadata',()=>{
 assert.throws(()=>check(fixture(),'0'.repeat(64)),/digest/);
 const input=fixture();input.acceptedDataTag='pl-119-154';
 assert.throws(()=>check(input),/edition/);
});
test('rejects invented chapter, wrong owner and route collision even if re-pinned',()=>{
 for(const mutate of [
  x=>x.pages[1].chapter='/us/usc/t26/ch0',
  x=>x.pages[2].id=x.pages[1].id,
  x=>x.pages[3].route=x.pages[4].route,
  x=>x.pages[4].links[0].route='route-index/pl-119-154/title-26.json',
 ]){const input=fixture();mutate(input);assert.throws(()=>check(input),/owner|route/);}
});
test('rejects a same-count replacement for an otherwise legitimate route',()=>{
 const input=fixture();input.pages[4].route='history/pl-119-154';
 assert.throws(()=>check(input),/owner/);
});

test('runtime refuses a jointly replaced manifest and sidecar pin',()=>{
 const dir=mkdtempSync(join(tmpdir(),'private-reader-test-'));const cwd=process.cwd();
 try{
  const bytes=Buffer.from(JSON.stringify(fixture()));
  writeFileSync(join(dir,'frozen.json'),bytes);
  writeFileSync(join(dir,'frozen.sha256'),pin(bytes));
  process.chdir(dir);
  assert.throws(()=>loadContext(),/not the reviewed fixture/);
 }finally{ process.chdir(cwd);rmSync(dir,{recursive:true,force:true}); }
});

test('descriptor reads reject symlinks, oversized regular files and FIFO without blocking',()=>{
 const dir=mkdtempSync(join(tmpdir(),'private-reader-io-'));
 try {
   const file=join(dir,'regular'); writeFileSync(file,'123456');
   assert.equal(readBoundedRegular(file,6).toString(),'123456');
   assert.throws(()=>readBoundedRegular(file,5),/bounded/);
   const link=join(dir,'link'); symlinkSync(file,link);
   assert.throws(()=>readBoundedRegular(link,64));
   const fifo=join(dir,'fifo'); execFileSync('mkfifo',[fifo]);
   assert.throws(()=>readBoundedRegular(fifo,64),/bounded/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
