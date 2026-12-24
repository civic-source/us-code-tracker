import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AuditInventory } from './source-audit-input.js';
import type { AuditSourceRecord } from './source-audit-oracle.js';
import { auditJson, auditSha, readAuditInput, type AuditWriter } from './source-audit-io.js';
import { writeAuditBatchFootnotes, writeAuditBatchTables, writeAuditBatchOperativeBlanks, writeAuditBatchDeepItems } from './source-audit-batch.js';
import { auditCommand } from './source-audit-process.js';
import { UNQUALIFIED_NOTES_FALLBACK_PROFILE } from './source-audit-unqualified-notes-table-lane.js';
import { literalBracketOwnerEligible,LITERAL_BRACKET_PROJECTION_PROFILE } from './source-audit-literal-brackets.js';

const PLAN_CAP = 1024 * 1024;
const LOG_CAP = 2 * 1024 ** 2;
const object = (v: unknown): v is Record<string,unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Called only by the cold aggregate --all opt-in path. Actual child must return before any render/oracle. */
export async function auditTitleProducer(writer: AuditWriter, source: AuditInventory, generatedAt: string,
  canonical: AuditSourceRecord[],literalBracketProfile?:typeof LITERAL_BRACKET_PROJECTION_PROFILE,unqualifiedNotesFallbackProfile?:typeof UNQUALIFIED_NOTES_FALLBACK_PROFILE): Promise<Map<string,string>> {
  if (source.schemaVersion !== 'usct.retained-source-inventory/v2' || !canonical.length || canonical.length > 25600
    || canonical.some(row => row.identityState !== 'canonical_single' || typeof row.section !== 'string')
    || new Set(canonical.map(row => row.section)).size !== canonical.length || !writer.remaining || (literalBracketProfile!==undefined&&literalBracketProfile!==LITERAL_BRACKET_PROJECTION_PROFILE)) {
    throw new Error('Invalid private title producer selection');
  }
  if((unqualifiedNotesFallbackProfile!==undefined&&unqualifiedNotesFallbackProfile!==UNQUALIFIED_NOTES_FALLBACK_PROFILE)||(unqualifiedNotesFallbackProfile&&literalBracketProfile))throw new Error('Invalid private Notes fallback profile');
  if(!unqualifiedNotesFallbackProfile&&canonical.some(r=>r.unqualifiedNotesTableRole!==undefined))throw new Error('Unqualified Notes role without profile');
  const windows = [];
  for (let i=0; i<canonical.length; i+=100) {
    const name = `batch-${String(i/100).padStart(4,'0')}`;
    const records = canonical.slice(i,i+100);
    const footnotesSha256 = await writeAuditBatchFootnotes(writer, source, records, name);
    const tablesSha256=await writeAuditBatchTables(writer,source,records,name);
    const deepItemsSha256=await writeAuditBatchDeepItems(writer,source,records,name);
    const operativeBlanksSha256=await writeAuditBatchOperativeBlanks(writer,source,records,name);
    const nativeSubdivisionSections = records.filter(row=>row.nativeSubdivision === true).map(row=>row.section!);
    windows.push({ name, sections: records.map(row=>row.section!), ...(footnotesSha256 ? { footnotesSha256 } : {}), ...(tablesSha256 ? {tablesSha256}: {}),
      ...(nativeSubdivisionSections.length ? {nativeSubdivisionSections} : {}), ...(operativeBlanksSha256 ? {operativeBlanksSha256} : {}), ...(deepItemsSha256 ? {deepItemsSha256} : {}), ...(literalBracketProfile?{literalBracketSections:records.filter(literalBracketOwnerEligible).map(row=>row.section!)}:{}), ...(unqualifiedNotesFallbackProfile?{unqualifiedNotesRoles:records.flatMap(row=>row.unqualifiedNotesTableRole?[row.unqualifiedNotesTableRole]:[])}:{}) });
  }
  const maxCandidateBytes = writer.remaining() - 2*PLAN_CAP - 2*LOG_CAP;
  if (maxCandidateBytes < 1) throw new Error('Title producer quota unavailable');
  const plan = auditJson({ schemaVersion: 'usct.private-audit-title-producer-plan/v1', sourceSha: source.member.sha256,
    sourceBytes: source.member.byteLength, title: source.title, releaseLabel: source.releaseLabel, generatedAt, windows, maxCandidateBytes,...(literalBracketProfile?{literalBracketProfile}:{}), ...(unqualifiedNotesFallbackProfile?{unqualifiedNotesFallbackProfile}:{}) });
  if (Buffer.byteLength(plan) > PLAN_CAP) throw new Error('Title producer plan exceeds bound');
  await writer.write('title-producer-plan.json', plan);
  const pin = auditSha(plan);
  const script = fileURLToPath(new URL('../prepare-source-correction-windows.ts',import.meta.url));
  const run = await auditCommand(process.execPath,['--max-old-space-size=2048','--import','tsx',script,writer.root,pin]);
  await writer.write('title-producer.stdout.txt',run.stdout);
  await writer.write('title-producer.stderr.txt',run.stderr);
  if (run.code !== 0 || run.stderr.length) throw new Error('Private title producer failed; retained its diagnostics');
  if (JSON.stringify(await readdir(join(writer.root,'title-producer-result'))) !== '["receipt.json"]') throw new Error('Unexpected title producer receipt roster');
  const receipt = await readAuditInput(join(writer.root,'title-producer-result','receipt.json'),PLAN_CAP);
  if (await writer.adopt('title-producer-result') !== receipt.length) throw new Error('Title producer receipt directory differs');
  const packet: unknown = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(receipt));
  if (!object(packet) || Object.keys(packet).length !== 5 || auditJson(packet) !== receipt.toString('utf8')
    || packet.schemaVersion !== 'usct.private-audit-title-producer-result/v1' || packet.planSha256 !== pin
    || packet.candidateOnly !== true || packet.releaseAuthority !== false || !Array.isArray(packet.windows)
    || packet.windows.length !== windows.length) throw new Error('Incomplete title producer result');
  const result = new Map<string,string>();
  let bytes = 0;
  for (const [i,window] of windows.entries()) {
    const row: unknown = packet.windows[i];
    if (!object(row) || Object.keys(row).length !== 3 || row.name !== window.name
      || typeof row.manifestSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(row.manifestSha256)
      || typeof row.bytes !== 'number' || !Number.isSafeInteger(row.bytes) || row.bytes <= 0) throw new Error('Invalid title producer window receipt');
    bytes += row.bytes;
    if (bytes > maxCandidateBytes) throw new Error('Title producer quota exceeded');
    const directory = window.name+'-candidate';
    const raw = await readAuditInput(join(writer.root,directory,'candidate-manifest.json'),2*1024**2);
    if (auditSha(raw) !== row.manifestSha256 || await writer.adopt(directory) !== row.bytes) throw new Error('Title producer output differs from completion');
    result.set(window.name,row.manifestSha256);
  }
  return result;
}
