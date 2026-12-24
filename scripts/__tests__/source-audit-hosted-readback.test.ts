/** Deliberate pure preactivation root test; no actual output access. */
import {expect,it} from 'vitest';
import {isInventedHostedReadbackRoot,verifyHostedTitleDirectory,type HostedReadback} from '../lib/source-audit-hosted-readback.js';
it('accepts only the invented hosted readback root and not T7',async()=>{
  expect(isInventedHostedReadbackRoot('/tmp/civic-hosted-title-invented-abcdef')).toBe(true);
  expect(isInventedHostedReadbackRoot('/tmp/civic-hosted-title-invented-a_b-12')).toBe(true);
  // This explicit assertion is red under the old invented|t7 predicate.
  expect(isInventedHostedReadbackRoot('/tmp/civic-hosted-title-t7-abcdef')).toBe(false);
  for(const p of ['/tmp/civic-hosted-title-invented-abc','/tmp/civic-hosted-title-invented-abcdef/output','tmp/civic-hosted-title-invented-abcdef','/tmp/civic-hosted-title-invented-../x',null,7])expect(isInventedHostedReadbackRoot(p)).toBe(false);
  await expect(verifyHostedTitleDirectory({root:'/tmp/civic-hosted-title-t7-abcdef/output'} as HostedReadback)).rejects.toThrow('hosted report readback held');
});
