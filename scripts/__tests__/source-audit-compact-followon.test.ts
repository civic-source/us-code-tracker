import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
import {expect,it} from 'vitest';

it('checks invented compact window, observed render and physical/logical transport controls',()=>{
  const args=['--test','--test-isolation=none','--test-reporter=tap',...['source-audit-compact-window','source-audit-compact-window-observed','source-audit-compact-logical-transport'].map(name=>resolve('scripts/__tests__/'+name+'.invented.mjs'))];
  const p=spawnSync(process.execPath,args,{encoding:'utf8',timeout:90_000,maxBuffer:64*1024,killSignal:'SIGKILL',env:{...process.env,COMPACT_TEST_PYTHON:'python3'}});
  expect(p.error,p.stdout+p.stderr).toBeUndefined();expect(p.signal).toBeNull();expect(p.status,p.stdout+p.stderr).toBe(0);
  expect(p.stdout).toMatch(/^# tests 11$/m);expect(p.stdout).toMatch(/^# pass 11$/m);expect(p.stdout).toMatch(/^# fail 0$/m);expect(p.stdout).toMatch(/^# cancelled 0$/m);expect(p.stdout).toMatch(/^# skipped 0$/m);
},95_000);
it('checks compact independent witness and original loose title witness in both interpreter modes',()=>{
  for(const mode of ['-B','-BO']){
    const p=spawnSync('python3',[mode,'-m','unittest','test_private_audit_title_witness','test_private_audit_compact_witness_window','test_private_audit_compact_title_witness'],{cwd:resolve('scripts/python'),encoding:'utf8',timeout:60_000,maxBuffer:64*1024,killSignal:'SIGKILL'});
    expect(p.error,p.stdout+p.stderr).toBeUndefined();expect(p.signal).toBeNull();expect(p.status,p.stdout+p.stderr).toBe(0);expect(p.stderr).toMatch(/\bRan [1-9]\d* tests?\b/);
  }
},125_000);
