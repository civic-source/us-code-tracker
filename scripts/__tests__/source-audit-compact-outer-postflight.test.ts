import {createHash} from 'node:crypto';
import {describe,it,expect} from 'vitest';
import {compactOuterCapture,type CompactExternalCapture} from '../lib/source-audit-compact-outer-postflight.js';
const H=(b:Buffer|string)=>createHash('sha256').update(b).digest('hex');
const SHA=H('invented');
const raw=(b:Buffer)=>({raw:b,pin:{byteLength:b.length,sha256:H(b)}});
const wire=(v:unknown)=>raw(Buffer.from(JSON.stringify(v)));
/** Invented transport records only. Does not pretend that these are a
 * measured real process or authority review. The actual owned-parent fixture
 * must independently observe the true waits before creating these records.
 */
function fixture(){
 const scope={schema:'usct.private-compact-outer-scope/v1',purpose:'private-compact-report-only/v1',cohortSha256:SHA,scopeKey:SHA,reviewSha256:SHA,recipeSha256:SHA,sourceInventorySha256:SHA,archiveStamp:['1','2','33024','1000','1000','1','123','1234','1234'],sourceSha256:SHA,memberBytes:123,title:'7',edition:'PL 120-1',acceptedRef:'a'.repeat(40),acceptedPathsSha256:SHA,generatedAt:'2026-01-01T00:00:00.000Z',outputRoot:'/invented/output',outputRootIdentity:'1:2:16832:1000:1000',argv:['invented-node','invented-compact'],cwd:'/invented/runtime',candidateOnly:true,releaseAuthority:false};
 const attempt={schema:'usct.private-compact-audit-attempt/v1',scopeKey:scope.scopeKey,cohortSha256:scope.cohortSha256,title:scope.title,argv:scope.argv,cwd:scope.cwd,recipeSha256:SHA,reviewSha256:SHA,candidateOnly:true,releaseAuthority:false};
 const wait={schema:'usct.private-compact-audit-direct-wait/v1',attemptSha256:SHA,returncode:1,elapsedMs:123,peakSampledGroupRssKiB:4096,reason:null as string|null,observedGroupDrained:true,cleanup:'not-required'};
 const summary={schema:'usct.private-compact-final-report-receipt/v1',reportSchema:'usct.private-sharded-source-audit/v3',indexSha256:SHA,logicalTransportSha256:SHA,physicalRosterCommitmentSha256:SHA,logicalBytes:100,logicalFiles:100,physicalBytes:80,allocatedBytes:4096,physicalFiles:40,directories:8,candidateOnly:true,releaseAuthority:false,independentOuterWaitRequired:true,finalReportHeld:false,operationalFailures:false,canonical:3,identityHeld:1,producerHeld:1,witnessPass:1,witnessHeld:1,operationSha256:SHA,receiptSha256:SHA,recipeSha256:SHA};
 const terminal={schema:'usct.private-compact-audit-supervisor-terminal/v1',attemptSha256:SHA,waitSha256:SHA,manifestSha256:SHA,manifestBytes:123,stdoutSha256:SHA,stdoutBytes:123,stderrBytes:0,candidateOnly:true,independentPostflightRequired:true,releaseAuthority:false};
 const outer={schema:'usct.private-compact-audit-outer-return/v1',cohortSha256:SHA,scopeKey:SHA,trueSupervisorExit:0,terminalSha256:SHA,directWaitSha256:SHA};
 const pack=():CompactExternalCapture=>{
  const a=wire(attempt),stdout=raw(Buffer.from(JSON.stringify(summary)+'\n'));wait.attemptSha256=a.pin.sha256;const w=wire(wait);
  terminal.attemptSha256=a.pin.sha256;terminal.waitSha256=w.pin.sha256;terminal.stdoutSha256=stdout.pin.sha256;terminal.stdoutBytes=stdout.pin.byteLength;
  const t=wire(terminal);outer.terminalSha256=t.pin.sha256;outer.directWaitSha256=w.pin.sha256;
  return {scope:wire(scope),attempt:a,wait:w,terminal:t,outer:wire(outer),stdout,stderr:raw(Buffer.alloc(0))};
 };
 return {scope,attempt,wait,summary,terminal,outer,pack};
}
describe('private compact outer capture independent transport joins',()=>{
 it('accepts strictly linked invented true-wait records without granting authority',()=>{const f=fixture();expect(compactOuterCapture(f.pack()).summary.releaseAuthority).toBe(false);});
 it('rejects coherent repins of signal/zero/timeout/unclean and outer false or nonzero exits',()=>{
  for(const change of [(f:ReturnType<typeof fixture>)=>{f.wait.returncode=-9;},(f:ReturnType<typeof fixture>)=>{f.wait.returncode=0;},(f:ReturnType<typeof fixture>)=>{f.wait.reason='wall';},(f:ReturnType<typeof fixture>)=>{f.wait.observedGroupDrained=false;},(f:ReturnType<typeof fixture>)=>{f.wait.cleanup='killed';},(f:ReturnType<typeof fixture>)=>{f.outer.trueSupervisorExit=1;}]){const f=fixture();change(f);expect(()=>compactOuterCapture(f.pack())).toThrow();}});
 it('rejects coherent cross-scope argv/recipe, held, authority and count contradictions',()=>{
  for(const change of [(f:ReturnType<typeof fixture>)=>{f.attempt.argv=['other'];},(f:ReturnType<typeof fixture>)=>{f.attempt.recipeSha256=H('other');},(f:ReturnType<typeof fixture>)=>{f.outer.scopeKey=H('other');},(f:ReturnType<typeof fixture>)=>{f.scope.archiveStamp[0]='01';},(f:ReturnType<typeof fixture>)=>{f.summary.finalReportHeld=true;},(f:ReturnType<typeof fixture>)=>{f.summary.releaseAuthority=true;},(f:ReturnType<typeof fixture>)=>{f.summary.witnessHeld=0;}]){const f=fixture();change(f);expect(()=>compactOuterCapture(f.pack())).toThrow();}});
 it('rejects coherently repinned ambiguous child and external captured wire',()=>{
  const f=fixture(),c=f.pack(),v=c.stdout.raw.toString('utf8');
  const mutate=(b:Buffer)=>{
    const stdout=raw(b),terminal=wire({...JSON.parse(c.terminal.raw.toString()),stdoutSha256:stdout.pin.sha256,stdoutBytes:stdout.pin.byteLength});
    const outer=wire({...JSON.parse(c.outer.raw.toString()),terminalSha256:terminal.pin.sha256});
    return {...c,stdout,terminal,outer};
  };
  for(const b of [Buffer.from(v.replace('"releaseAuthority":false','"releaseAuthority":true,"releaseAuthority":false')),Buffer.from(v.replace('"canonical":3','"canonical":99,"canonical":3')),Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),c.stdout.raw]),Buffer.from(v,'utf16le'),Buffer.from(v.trimEnd())])expect(()=>compactOuterCapture(mutate(b))).toThrow();
  const scope=raw(Buffer.from(c.scope.raw.toString().replace('"candidateOnly":true','"candidateOnly":false,"candidateOnly":true')));
  expect(()=>compactOuterCapture({...c,scope})).toThrow();
 });
 it('rejects actual pin mismatch, nonempty stderr, and incomplete raw records',()=>{
  const f=fixture(),c=f.pack();expect(()=>compactOuterCapture({...c,outer:{...c.outer,pin:{...c.outer.pin,sha256:H('wrong')}}})).toThrow();
  expect(()=>compactOuterCapture({...c,stderr:raw(Buffer.from('invented stderr'))})).toThrow();
  expect(()=>compactOuterCapture({...c,wait:wire({schema:f.wait.schema})})).toThrow();
 });
});
