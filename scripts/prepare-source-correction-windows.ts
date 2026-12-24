import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { auditJson, auditSha, freshAuditWriter, readAuditInput } from './lib/source-audit-io.js';
import { prepareAuditTitleWindows, type AuditProducerWindow } from './lib/source-correction-candidate.js';
import { UNQUALIFIED_NOTES_FALLBACK_PROFILE } from './lib/source-audit-unqualified-notes-table-lane.js';
import { LITERAL_BRACKET_PROJECTION_PROFILE } from './lib/source-audit-literal-brackets.js';

const CAP = 1024 * 1024;
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

/** Fixed one-shot private producer. Only a closed plan under its output root, never arbitrary commands. */
export async function main(args = process.argv.slice(2)): Promise<number> {
  try {
    if (args.length !== 2 || !/^[0-9a-f]{64}$/.test(args[1]!)) throw new Error('Invalid title producer arguments');
    const root = resolve(args[0]!);
    const raw = await readAuditInput(join(root, 'title-producer-plan.json'), CAP);
    if (auditSha(raw) !== args[1]) throw new Error('Title producer plan hash mismatch');
    const plan: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
    const keys = ['schemaVersion','sourceSha','sourceBytes','title','releaseLabel','generatedAt','windows','maxCandidateBytes'];
    if(object(plan)&&Object.hasOwn(plan,'literalBracketProfile'))keys.push('literalBracketProfile');
    if(object(plan)&&Object.hasOwn(plan,'unqualifiedNotesFallbackProfile'))keys.push('unqualifiedNotesFallbackProfile');
    if (!object(plan) || Object.keys(plan).length !== keys.length || !keys.every(k => Object.hasOwn(plan,k))
      || auditJson(plan) !== raw.toString('utf8') || plan.schemaVersion !== 'usct.private-audit-title-producer-plan/v1'
      || typeof plan.sourceSha !== 'string' || typeof plan.sourceBytes !== 'number' || typeof plan.title !== 'string'
      || typeof plan.releaseLabel !== 'string' || typeof plan.generatedAt !== 'string' || typeof plan.maxCandidateBytes !== 'number'
      || (Object.hasOwn(plan,'literalBracketProfile')&&plan.literalBracketProfile!==LITERAL_BRACKET_PROJECTION_PROFILE)
      || (Object.hasOwn(plan,'unqualifiedNotesFallbackProfile')&&plan.unqualifiedNotesFallbackProfile!==UNQUALIFIED_NOTES_FALLBACK_PROFILE)
      || !Array.isArray(plan.windows)) throw new Error('Invalid title producer plan');
    const windows = await prepareAuditTitleWindows({ root, sourceXml: join(root,'input.xml'), expectedSha256: plan.sourceSha,
      sourceBytes: plan.sourceBytes, title: plan.title, releaseLabel: plan.releaseLabel, generatedAt: plan.generatedAt,
      maxCandidateBytes: plan.maxCandidateBytes, windows: plan.windows as AuditProducerWindow[],
      ...(plan.literalBracketProfile===LITERAL_BRACKET_PROJECTION_PROFILE?{literalBracketProfile:LITERAL_BRACKET_PROJECTION_PROFILE}:{}), ...(plan.unqualifiedNotesFallbackProfile===UNQUALIFIED_NOTES_FALLBACK_PROFILE?{unqualifiedNotesFallbackProfile:UNQUALIFIED_NOTES_FALLBACK_PROFILE}:{}) });
    // Parser diagnostics use normal stdout. Keep completion on a separate fixed, exclusive file.
    const receipt = auditJson({ schemaVersion: 'usct.private-audit-title-producer-result/v1',
      planSha256: args[1], windows, candidateOnly: true, releaseAuthority: false });
    if (Buffer.byteLength(receipt) > CAP) throw new Error('Title producer receipt exceeds bound');
    const writer = await freshAuditWriter(join(root, 'title-producer-result'));
    await writer.write('receipt.json', receipt);
    return 0;
  } catch {
    console.error('Private title producer held');
    return 1;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(code => { process.exitCode = code; });
}
