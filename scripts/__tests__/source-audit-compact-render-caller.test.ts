import { describe,expect,it,vi } from 'vitest';
import { auditRendered,type ObservedAuditHtmlPin } from '../lib/source-audit-record.js';
import { auditPhaseMetrics,auditSha,type AuditWriter } from '../lib/source-audit-io.js';

const markdown=Buffer.from('---\ntitle: Invented\n---\n# Invented heading\n\nInvented body.\n');
function sink(){
  const observed: {path:string,raw:Buffer}[]=[];
  const writer:AuditWriter={root:'/invented-unused',write:vi.fn(async(path,b)=>{observed.push({path,raw:typeof b==='string'?Buffer.from(b):b});}),reserve:vi.fn(async()=>{}),adopt:vi.fn(async()=>{})};
  return {writer,observed};
}
describe('compact render observation hook (invented actual renderer)',()=>{
  it('observes exactly the emitted HTML hash/width after one actual render and write',async()=>{
    const loose=sink(),capture=sink(),path='records/1-stored.html';
    const old=await auditRendered(loose.writer,path,markdown);
    const pins:ObservedAuditHtmlPin[]=[];
    const hash=await auditRendered(capture.writer,path,markdown,undefined,undefined,
      {metrics:auditPhaseMetrics('batch-0000'),section:'1',lane:'stored'},undefined,p=>pins.push(p));
    expect(loose.writer.write).toHaveBeenCalledTimes(1);
    expect(capture.writer.write).toHaveBeenCalledTimes(1);
    expect(capture.observed[0]?.raw).toEqual(loose.observed[0]?.raw);
    expect(hash).toBe(old);
    expect(pins).toEqual([{path,byteLength:capture.observed[0]!.raw.length,sha256:auditSha(capture.observed[0]!.raw)}]);
  });
  it('does not observe a render pin when the actual write failed',async()=>{
    const {writer}=sink();
    writer.write=vi.fn(async()=>{throw new Error('invented writer hold');});
    const observe=vi.fn();
    await expect(auditRendered(writer,'records/1-stored.html',markdown,
      undefined,undefined,undefined,undefined,observe)).rejects.toThrow('invented writer hold');
    expect(observe).not.toHaveBeenCalled();
  });
});
