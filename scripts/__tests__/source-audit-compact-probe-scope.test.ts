import {expect,it,vi} from 'vitest';
import type {SourceAuditOptions} from '../lib/source-audit.js';
import type {CompactTitleRuntime} from '../lib/source-audit-title-witness.js';
const {inventoryRead}=vi.hoisted(()=>({inventoryRead:vi.fn(async()=>{throw new Error('must not read source inventory');})}));
vi.mock('../lib/source-audit-input.js',async original=>({...await original<typeof import('../lib/source-audit-input.js')>(),auditInventory:inventoryRead}));
import {auditCompactTitleProbe,compactProbeStartCapacity} from '../lib/source-audit.js';

const options:SourceAuditOptions={inventory:'/not-an-invented-root/inventory.json',archive:'/not-an-invented-root/archive.zip',dataRepository:'/not-an-invented-root/data',
  acceptedRef:'a'.repeat(40),generatedAt:'2026-12-24T00:00:00.000Z',outputDirectory:'/not-an-invented-root/output',
  all:true,titleProducer:true,acceptedGitBatch:true,parseOnceTitleWitness:true,shardedReport:true,streamArchiveStamp:'[]'};
const runtime:CompactTitleRuntime={executable:'/invented-unused',executablePin:{byteLength:1,sha256:'b'.repeat(64)},pythonFiles:{}};
it('direct compact API refuses noninvented root and escaped input before source access',async()=>{
  await expect(auditCompactTitleProbe(options,runtime)).rejects.toThrow('requires invented root');
  await expect(auditCompactTitleProbe({...options,outputDirectory:'/tmp/invented-compact-title-probe-no-files/output'},runtime)).rejects.toThrow('path outside invented root');
  await expect(auditCompactTitleProbe({...options,outputDirectory:'/tmp/invented-compact-title-probe-no-files/output/../other'},runtime)).rejects.toThrow('requires invented root');
  expect(inventoryRead).not.toHaveBeenCalled();
});
it('uses exact fixed compact probe start floor and memory floor',()=>{
  expect(compactProbeStartCapacity(2684354559n,3500000)).toBe(false);
  expect(compactProbeStartCapacity(2684354560n,3499999)).toBe(false);
  expect(compactProbeStartCapacity(2684354560n,3500000)).toBe(true);
  expect(compactProbeStartCapacity(2684354560n,3500000.5)).toBe(false);
});
