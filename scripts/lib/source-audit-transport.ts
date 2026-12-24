import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { auditSha, readAuditInput } from './source-audit-io.js';
import { hashRetainedAuditMember, type RetainedAuditMember } from './source-audit-stream-member.js';

export interface AuditPayload { path: string; sha256: string; byteLength: number }
interface TransportBudget { bytes: number; files: number; observedOperational?:Set<string> }
interface TitleWitnessPins {operationSha256:string;receiptSha256:string}
type ReportShards=Readonly<Record<string,{byteLength:number;sha256:string}>>;
export function safeAuditRelative(path: string): boolean {
  return /^[A-Za-z0-9_./-]+$/.test(path) && !path.startsWith('/') && !path.split('/').includes('..');
}

function operational(path: string): boolean {
  return ['audit-manifest.json', 'audit-operation.json', 'inventory.stderr.txt', 'title-producer-plan.json', 'title-producer.stdout.txt', 'title-producer.stderr.txt', 'title-producer-result/receipt.json'].includes(path)
    || /^batch-\d{4}(?:-producer\.(?:stdout|stderr)|\.stderr)\.txt$/.test(path)
    || /^batch-\d{4}-(?:candidate\/candidate-manifest|footnotes|tables|operative-blanks|deep-items|phase-metrics)\.json$/.test(path);
}

async function requireDirectory(path: string): Promise<void> {
  const info = await lstat(path);
  if (!info.isDirectory() || info.isSymbolicLink() || info.uid !== process.getuid?.() || (info.mode & 0o022)) {
    throw new Error('Audit transport directory is linked, foreign or writable');
  }
}

async function transportEntry(root: string, path: string, budget: TransportBudget,retained?:RetainedAuditMember,titleWitness?:TitleWitnessPins,reportShards?:ReportShards,expectedOperational?:ReadonlySet<string>): Promise<AuditPayload[]> {
  if (!safeAuditRelative(path)) throw new Error('Unsafe audit transport path');
  const info = await lstat(join(root, path));
  if (info.isSymbolicLink()) throw new Error('Linked audit transport');
  if (info.isDirectory()) {
    if(reportShards&&(operational(path)||path==='input-materialization.json'||path==='title-witness-operation.json'||path.startsWith('audit-report-v2-')))throw new Error('Unexpected sharded operational directory');
    return auditTransport(root,path,budget,retained,titleWitness,reportShards,expectedOperational);
  }
  if (!info.isFile() || info.nlink !== 1) throw new Error('Linked or special audit transport');
  budget.bytes += info.size; budget.files++;
  if (budget.bytes > 16 * 1024 ** 3 || budget.files > 200_000) throw new Error('Audit transport exceeds its byte/file quota');
  if(reportShards){
    if(!expectedOperational||!budget.observedOperational)throw new Error('Missing exact sharded operational roster');
    const isOperational=operational(path)||path==='input-materialization.json'||path==='title-witness-operation.json';
    if(isOperational){
      if(!expectedOperational.has(path)||budget.observedOperational.has(path))throw new Error('Unexpected sharded operational artifact');
      budget.observedOperational.add(path);
    }
  }
  if(path.startsWith('audit-report-v2-')){
    if(!/^audit-report-v2-(?:canonical|identity|transport)-[0-9]{4}\.json$/.test(path)||!reportShards||!Object.hasOwn(reportShards,path))throw new Error('Unexpected sharded report artifact');
    const expected=reportShards[path]!;const raw=await readAuditInput(join(root,path),32*1024**2);
    if(raw.length!==expected.byteLength||auditSha(raw)!==expected.sha256)throw new Error('Sharded report descriptor differs');
    return [];
  }
  if(path==='input-materialization.json'){
    if(!retained)throw new Error('Unexpected private materialization receipt without selected transport profile');
    if(auditSha(await readAuditInput(join(root,path),8192))!==retained.receiptSha256)throw new Error('Retained materialization receipt differs');
    return []; // exact private operational receipt, independently postflight checked
  }
  if(path==='title-witness-operation.json'){
    if(!titleWitness||auditSha(await readAuditInput(join(root,path),1024**2))!==titleWitness.operationSha256)throw new Error('Title witness operation receipt differs');
    return [];
  }
  if(path==='title-witness-result/receipt.json'&&(!titleWitness||auditSha(await readAuditInput(join(root,path),1024**2))!==titleWitness.receiptSha256))throw new Error('Title witness result receipt differs');
  if (operational(path)) return [];
  if(retained && path==='input.xml'){
    if(retained.path!==join(root,path))throw new Error('Retained input path differs');
    return [{path,...await hashRetainedAuditMember(retained)}];
  }
  const bytes = await readAuditInput(join(root, path), 128 * 1024 ** 2);
  return [{ path, sha256: auditSha(bytes), byteLength: bytes.length }];
}

/** Hash canonical payloads; timing logs and producer subset receipts remain operational artifacts. */
export async function auditTransport(root: string, prefix = '', budget: TransportBudget = { bytes: 0, files: 0 },retained?:RetainedAuditMember,titleWitness?:TitleWitnessPins,reportShards?:ReportShards,expectedOperational?:ReadonlySet<string>): Promise<AuditPayload[]> {
  if(!prefix&&reportShards){if(!expectedOperational)throw new Error('Missing exact sharded operational roster');budget.observedOperational=new Set();}
  await requireDirectory(join(root, prefix));
  const result: AuditPayload[] = [];
  const entries = await readdir(join(root, prefix), { withFileTypes: true });
  if(reportShards&&prefix&&!entries.length)throw new Error('Unexpected empty sharded directory');
  if(retained&&!prefix&&(!entries.some(e=>e.name==='input.xml')||!entries.some(e=>e.name==='input-materialization.json')))throw new Error('Retained materialization artifacts missing');
  if(reportShards&&!prefix&&Object.keys(reportShards).some(path=>!entries.some(e=>e.name===path)))throw new Error('Sharded report descriptor missing');
  if(titleWitness&&!prefix&&(!entries.some(e=>e.name==='title-witness-operation.json')||!entries.some(e=>e.name==='title-witness-result')||!entries.some(e=>e.name==='title-witness-plan.json')))throw new Error('Title witness artifacts missing');
  if(titleWitness&&prefix==='title-witness-result'&&!entries.some(e=>e.name==='receipt.json'))throw new Error('Title witness terminal missing');
  for (const entry of entries) result.push(...await transportEntry(root, prefix ? `${prefix}/${entry.name}` : entry.name, budget,retained,titleWitness,reportShards,expectedOperational));
  if(!prefix&&reportShards&&(!expectedOperational||!budget.observedOperational||budget.observedOperational.size!==expectedOperational.size||[...expectedOperational].some(path=>!budget.observedOperational!.has(path))))throw new Error('Sharded operational roster missing artifact');
  return result.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}
