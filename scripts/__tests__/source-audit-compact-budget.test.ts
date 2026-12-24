import {expect,it} from 'vitest';
import {compactWitnessProjection} from '../lib/source-audit-compact-budget.js';
const M=1024**2,G=1024**3,MAX=16*G,RESERVE=2n*1024n**3n;
const f={windows:[{rawBytes:10*M,entries:2},{rawBytes:M,entries:200}],logicalRemaining:MAX,
  physicalBytes:0,allocatedBytes:0,physicalFiles:10,directories:4,availableBytes:32n*1024n**3n,blockBytes:4096n};
it('uses independent largest raw and largest leaf-count windows with simultaneous result slack',()=>{
  const x=compactWitnessProjection(f);
  expect(x.maxRaw).toBe(10*M);expect(x.maxEntries).toBe(200);
  expect(x.scratchBytes).toBe(10*M+M+4096*(200+4));
  expect(x.overhead).toBeGreaterThan(x.scratchBytes);
  expect(x.projectedAdditional).toBe(x.overhead+2*x.maxOutputBytes);
});
it('limits witness results by physical, allocated and continuous free separately at exact boundaries',()=>{
  const x=compactWitnessProjection(f),overhead=x.overhead;
  for(const measured of [
    {...f,physicalBytes:MAX-overhead-200},
    {...f,allocatedBytes:MAX-overhead-200},
    {...f,availableBytes:RESERVE+BigInt(overhead+200)},
    {...f,logicalRemaining:200}
  ]){
    const result=compactWitnessProjection(measured);
    expect(result.maxOutputBytes).toBe(100);
    expect(result.projectedAdditional).toBe(overhead+200);
  }
  for(const measured of [
    {...f,physicalBytes:MAX-overhead},{...f,allocatedBytes:MAX-overhead},
    {...f,availableBytes:RESERVE+BigInt(overhead)},{...f,logicalRemaining:0},
    {...f,physicalFiles:199999},{...f,directories:199999},
    {...f,windows:[{rawBytes:1,entries:0}]},{...f,windows:[{rawBytes:1,entries:201}]}
  ])expect(()=>compactWitnessProjection(measured)).toThrow();
});
it('all-held explicit windows reserve receipt/control overhead without invented scratch',()=>{
  const x=compactWitnessProjection({...f,windows:[{rawBytes:0,entries:0}]});
  expect(x.scratchBytes).toBe(0);expect(x.maxOutputBytes).toBe(M);expect(x.overhead).toBeGreaterThan(0);
});
