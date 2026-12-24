/** Deliberate pure preactivation root test; no actual output access. */
import {expect,it} from 'vitest';
import {mkdtemp,mkdir,writeFile,chmod,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {auditSha} from '../lib/source-audit-io.js';
import {readShardedReportLeaf,hashHostedShardedLeaf} from '../lib/source-audit-sharded-report.js';
import {isInventedHostedReadbackRoot,verifyHostedTitleDirectory,parseHostedReadbackControl,type HostedReadback} from '../lib/source-audit-hosted-readback.js';
it('accepts only the invented hosted readback root and not T7',async()=>{
  expect(isInventedHostedReadbackRoot('/tmp/civic-hosted-title-invented-abcdef')).toBe(true);
  expect(isInventedHostedReadbackRoot('/tmp/civic-hosted-title-invented-a_b-12')).toBe(true);
  // This explicit assertion is red under the old invented|t7 predicate.
  expect(isInventedHostedReadbackRoot('/tmp/civic-hosted-title-t7-abcdef')).toBe(false);
  for(const p of ['/tmp/civic-hosted-title-invented-abc','/tmp/civic-hosted-title-invented-abcdef/output','tmp/civic-hosted-title-invented-abcdef','/tmp/civic-hosted-title-invented-../x',null,7])expect(isInventedHostedReadbackRoot(p)).toBe(false);
  await expect(verifyHostedTitleDirectory({root:'/tmp/civic-hosted-title-t7-abcdef/output'} as HostedReadback)).rejects.toThrow('hosted report readback held');
});

it('joins the exact Python postflight control acceptedRef and refuses missing, aliased or invalid fields',()=>{
  const root='/tmp/civic-hosted-title-invented-abcdef',h='0'.repeat(64),ref='1'.repeat(40);
  const source={schemaVersion:'usct.retained-source-inventory/v2',title:'18',releaseLabel:'PL 120-1',
    archive:{url:'https://uscode.house.gov/download/releasepoints/us/pl/120/1/xml_uscAll@120-1.zip',sha256:h,byteLength:20},
    member:{name:'usc18.xml',sha256:h,byteLength:12},listing:{url:'https://uscode.house.gov/download.html',sha256:h,byteLength:16},
    selection:{archiveEntries:2,memberCrc32:'00000000'}};
  const control={root:root+'/output',indexPin:{byteLength:12,sha256:h},source,recipe:{sha256:h},member:{...source.member,crc32:'00000000'},
    title:'18',edition:'PL 120-1',acceptedRef:ref,generatedAt:'2026-12-24T00:00:00.000Z',acceptedPathCount:2,acceptedPathsSha256:h,
    archiveStamp:['1','2','33024','1000','1000','1','20','100','100'],directExit:1,ownedGroupDrained:true,wallMs:1,sampledGroupRssKiB:1};
  const wire=(v:unknown)=>Buffer.from(JSON.stringify(v,null,2)+'\n');
  expect(parseHostedReadbackControl(wire(control),root)).toEqual(control);
  const {acceptedRef,...missing}=control;
  for (const bad of [missing,{...missing,acceptedREF:acceptedRef},{...control,acceptedRef:'f'.repeat(39)},
    {...control,acceptedRef:'A'.repeat(40)},{...control,acceptedRef:null},{...control,root:root+'/other'}]){
    expect(()=>parseHostedReadbackControl(wire(bad),root)).toThrow('hosted report readback held');
  }
  expect(()=>parseHostedReadbackControl(Buffer.from(JSON.stringify(control)),root)).toThrow('hosted report readback held');
});

it('reads only a selected existing owned leaf and preserves exact byte pins',async()=>{
  const root=await mkdtemp(join(tmpdir(),'invented-held-read-'));
  try{
    const raw=Buffer.from('invented metadata'),expected={byteLength:raw.length,sha256:auditSha(raw)};
    await mkdir(join(root,'title-witness-result'),{mode:0o700});
    const path='title-witness-result/receipt.json';
    await writeFile(join(root,path),raw,{mode:0o400,flag:'wx'});
    expect(await readShardedReportLeaf(root,path,expected)).toEqual(raw);
    expect(await hashHostedShardedLeaf(root,path)).toEqual(expected);
    await expect(readShardedReportLeaf(root,path,{...expected,byteLength:raw.length+1})).rejects.toThrow();
    await expect(readShardedReportLeaf(root,path,{...expected,sha256:auditSha('different')})).rejects.toThrow();
    await expect(readShardedReportLeaf(root,'inventory.stdout.json',expected)).rejects.toThrow();
    await expect(readShardedReportLeaf(root,'unselected.json',expected)).rejects.toThrow();
    await expect(hashHostedShardedLeaf(root,'title-witness-result')).rejects.toThrow();
    await expect(hashHostedShardedLeaf(root,'absent.json')).rejects.toThrow();
    await chmod(join(root,path),0o622);
    await expect(hashHostedShardedLeaf(root,path)).rejects.toThrow();
  }finally{await rm(root,{recursive:true,force:true});}
});
