import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
import {expect,it} from 'vitest';
import {createCompactTitleBudget,exactCompactPackAdditional,exactCompactPackProjection} from '../lib/source-audit-compact-budget.js';
it('exact compact pack allocation is conservative and preserves both physical capacity caps',async()=>{
 const p={rawBytes:256*1024**2,entries:200,archiveBytes:256*1024**2+32000,indexBytes:50000},blockBytes=4096n;
 const n=exactCompactPackAdditional(p,blockBytes),old=2*p.rawBytes+p.entries*65536+1024**2+4096*(p.entries+8);
 expect(n).toBeLessThan(old);
 const v={blockBytes,availableBytes:2n*1024n**3n+BigInt(n),physicalBytes:0,allocatedBytes:0,physicalFiles:0,directories:1,compactFiles:0};
 expect(exactCompactPackProjection(p,v)).toBe(n);
 expect(()=>exactCompactPackProjection(p,{...v,availableBytes:v.availableBytes-1n})).toThrow();
 expect(()=>exactCompactPackProjection(p,{...v,allocatedBytes:16*1024**3-n+1})).toThrow();
 expect(()=>exactCompactPackProjection(p,{...v,physicalFiles:199999})).toThrow();
 expect(()=>exactCompactPackAdditional({...p,indexBytes:1024**2+1},blockBytes)).toThrow();
 expect(()=>exactCompactPackAdditional(p,4096 as unknown as bigint)).toThrow();
 const writer={root:'/invented-never-read',remaining:()=>p.indexBytes-1,write:async()=>{},reserve:async()=>{},adopt:async()=>0};
 await expect(createCompactTitleBudget(writer).beforeExactPack(p.rawBytes,p.entries,p)).rejects.toThrow('Private compact title budget held');
});
it('exact precomputed frames match legacy and independent decoder with fail-closed plans',()=>{
 const r=spawnSync(process.execPath,['--test','--test-isolation=none','--test-reporter=tap',resolve('scripts/__tests__/source-audit-compact-exact-pack.invented.mjs')],
  {encoding:'utf8',timeout:45000,maxBuffer:65536,killSignal:'SIGKILL',env:{...process.env,COMPACT_TEST_PYTHON:'python3'}});
 expect(r.error,r.stdout+r.stderr).toBeUndefined();expect(r.signal).toBeNull();expect(r.status,r.stdout+r.stderr).toBe(0);
 expect(r.stdout).toMatch(/^# tests 5$/m);expect(r.stdout).toMatch(/^# pass 5$/m);expect(r.stdout).toMatch(/^# fail 0$/m);
},50000);
