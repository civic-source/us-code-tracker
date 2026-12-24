import { renderReviewedNotesTables, type LiteralCandidateTableProfile } from '../../apps/web/src/lib/audit-notes-table-renderer.js';
import type { NotesTableBody, NotesTablePlan } from './source-audit-notes-tables.js';
import { auditFootnoteProof, type AuditFootnote } from './source-audit-footnote-plan.js';
import { LITERAL_AUDIT_PROFILE, renderLiteralAuditCandidate } from '../../apps/web/src/lib/private-audit-literal-punctuation.js';
import { LITERAL_CURRENT_PROFILE, withSubsectionAnchors, withSourceFootnoteLinks } from '../../apps/web/src/lib/anchored-entry.js';
import { auditClock, auditSha, type AuditWriter, type AuditPhaseMetrics } from './source-audit-io.js';

export function auditBody(bytes: Buffer): string {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const envelope = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/.exec(text);
  if (!envelope) throw new Error('Statute frontmatter envelope is missing');
  const body = text.slice(envelope[0].length);
  if (Buffer.byteLength(body) > 2 * 1024 ** 2) throw new Error('Audit Markdown body exceeds 2 MiB');
  return body;
}

export function auditDifference(old: Buffer | null, current: Buffer): string {
  if (old === null) return 'missing_accepted_path';
  if (old.equals(current)) return 'exact_unchanged';
  const timestamp = (value: Buffer) => value.toString('utf8').replace(/^generated_at: .+$/m, 'generated_at: <fixed>');
  if (timestamp(old) === timestamp(current)) return 'generated_timestamp_only';
  return auditBody(old) === auditBody(current) ? 'metadata_only' : 'body_changed';
}

/** Observed raw renderer output pin only, never independent semantic proof. */
export type ObservedAuditHtmlPin = {path:string;byteLength:number;sha256:string};
export async function auditRendered(writer: AuditWriter, name: string, bytes: Buffer,
  footnote?: { scope: AuditFootnote; edition: string; sourceSha: string }, tables?: {scope:NotesTablePlan;raw:Buffer;typography?:LiteralCandidateTableProfile},
  timing?: { metrics: AuditPhaseMetrics; section: string; lane: 'candidate' | 'stored' },
  ordinaryTypography?: typeof LITERAL_CURRENT_PROFILE, observeHtml?: (pin:ObservedAuditHtmlPin)=>void): Promise<string> {
  if(ordinaryTypography!==undefined&&(ordinaryTypography!==LITERAL_CURRENT_PROFILE||timing?.lane!=='candidate'||footnote||tables))throw new Error('Literal ordinary typography outside exclusive candidate renderer branch');
  const decodedAt = auditClock();
  const body = auditBody(bytes);
  timing?.metrics.mark('body-decode', decodedAt, timing, bytes.length, Buffer.byteLength(body));
  async function writeHtml(html: string): Promise<string> {
    const output = Buffer.byteLength(html);
    const writeAt = auditClock();
    await writer.write(name, html);
    timing?.metrics.mark('html-write', writeAt, timing, output);
    const hashAt = auditClock();
    const sha = auditSha(html);
    timing?.metrics.mark('html-hash', hashAt, timing, output);
    observeHtml?.({path:name,byteLength:output,sha256:sha});
    return sha;
  }
  if(tables){
    if(tables.typography!==undefined&&timing?.lane!=='candidate')throw new Error('Literal table typography outside candidate lane');
    if(footnote)throw new Error('Mixed table and footnote render not qualified');
    const text=new TextDecoder('utf-8',{fatal:true}).decode(tables.raw), value:unknown=JSON.parse(text);
    if(!Array.isArray(value)||JSON.stringify(value)!==text)throw new Error('Invalid candidate table sidecar');
    const renderAt = auditClock();
    const html=await renderReviewedNotesTables({body,tables:value as NotesTableBody['tables']},tables.scope,tables.typography);
    timing?.metrics.mark('render', renderAt, timing, Buffer.byteLength(body), Buffer.byteLength(html));
    return writeHtml(html);
  }
  if(ordinaryTypography===LITERAL_CURRENT_PROFILE){
    const renderAt=auditClock();
    const literal=await renderLiteralAuditCandidate({profile:LITERAL_AUDIT_PROFILE,lane:'candidate',body});
    if(literal.profile!==LITERAL_AUDIT_PROFILE||literal.candidateOnly!==true||literal.actualPublicRendererMatched!==false||literal.releaseAuthority!==false)throw new Error('Literal ordinary candidate scope held');
    timing?.metrics.mark('render',renderAt,timing,Buffer.byteLength(body),Buffer.byteLength(literal.html));
    return writeHtml(literal.html);
  }
  const entry = { body, rendered: { html: '' } };
  const pin = footnote ? auditFootnoteProof(footnote.scope, body, footnote.edition, footnote.sourceSha) : undefined;
  const renderAt = auditClock();
  const result = footnote && pin ? await withSourceFootnoteLinks({ ...entry, sourceOwner: footnote.scope.publisherId }, pin.proof, pin.pinned)
    : await withSubsectionAnchors(entry);
  if (!result.ok) throw result.error;
  const html = result.value.rendered.html;
  if (Buffer.byteLength(html) > 16 * 1024 ** 2) throw new Error('Audit HTML exceeds 16 MiB');
  timing?.metrics.mark('render', renderAt, timing, Buffer.byteLength(body), Buffer.byteLength(html));
  return writeHtml(html);
}
