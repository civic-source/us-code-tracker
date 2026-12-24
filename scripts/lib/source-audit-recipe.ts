import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { LITERAL_CURRENT_PROFILE } from '../../apps/web/src/lib/anchored-entry.js';
import { LITERAL_CANDIDATE_TABLE_PROFILE, type LiteralCandidateTableProfile } from '../../apps/web/src/lib/audit-notes-table-renderer.js';
import { compilerDistributions } from './source-correction-candidate.js';
import { auditSha } from './source-audit-io.js';
import type { AuditSourceInventory } from './source-audit-oracle.js';
import { STREAM_MEMBER_PROFILE } from './source-audit-stream-member.js';
import { TITLE_WITNESS_PROFILE,COMPACT_TITLE_WITNESS_PROFILE } from './source-audit-title-witness.js';
import { SHARDED_REPORT_PROFILE } from './source-audit-sharded-parent.js';
export const COMPACT_REPORT_PROFILE='sharded-title-compact-html/v3' as const;
import { UNQUALIFIED_NOTES_FALLBACK_PROFILE } from './source-audit-unqualified-notes-table-lane.js';
import { LITERAL_BRACKET_PROJECTION_PROFILE } from './source-audit-literal-brackets.js';

export interface AuditRecipe {
  schemaVersion: 'usct.source-audit-recipe/v1'; nodeVersion: string; pythonVersion: string; unicodeVersion: string;
  candidateTableTypography?: LiteralCandidateTableProfile;
  candidateOrdinaryTypography?: typeof LITERAL_CURRENT_PROFILE;
  acceptedGitReadProfile?: 'git-object-batch/v1';
  sourceTransportProfile?: typeof STREAM_MEMBER_PROFILE;
  titleWitnessProfile?: typeof TITLE_WITNESS_PROFILE|typeof COMPACT_TITLE_WITNESS_PROFILE;
  reportProfile?:typeof SHARDED_REPORT_PROFILE|typeof COMPACT_REPORT_PROFILE;
  literalBracketProjectionProfile?:typeof LITERAL_BRACKET_PROJECTION_PROFILE;
  unqualifiedNotesFallbackProfile?:typeof UNQUALIFIED_NOTES_FALLBACK_PROFILE;
  files: Record<string, string>; compilerDistributions: Record<string, string>; sha256: string;
}

/** Pin every acceptance and staging dependency rather than trusting a cached acceptance flag. */
export async function sourceAuditRecipe(inventory: AuditSourceInventory,literalCandidateTables?: true,literalCandidateOrdinary?: true,acceptedGitBatch?:true,sourceTransportProfile?: typeof STREAM_MEMBER_PROFILE,titleWitnessProfile?:typeof TITLE_WITNESS_PROFILE|typeof COMPACT_TITLE_WITNESS_PROFILE,reportProfile?:typeof SHARDED_REPORT_PROFILE|typeof COMPACT_REPORT_PROFILE,literalSourceBrackets?:true,unqualifiedNotesFallback?:true): Promise<AuditRecipe> {
  if(acceptedGitBatch!==undefined&&acceptedGitBatch!==true)throw new Error('Invalid accepted Git batch recipe profile');
  if(literalCandidateOrdinary!==undefined&&literalCandidateOrdinary!==true)throw new Error('Invalid literal ordinary candidate recipe profile');
  if(literalCandidateTables!==undefined&&literalCandidateTables!==true)throw new Error('Invalid literal candidate table recipe profile');
  if(sourceTransportProfile!==undefined && sourceTransportProfile!==STREAM_MEMBER_PROFILE)throw new Error('Invalid private selected member transport profile');
  if(titleWitnessProfile!==undefined&&(![TITLE_WITNESS_PROFILE,COMPACT_TITLE_WITNESS_PROFILE].includes(titleWitnessProfile)||sourceTransportProfile!==STREAM_MEMBER_PROFILE))throw new Error('Invalid private title witness profile');
  if(reportProfile!==undefined&&!((reportProfile===SHARDED_REPORT_PROFILE&&titleWitnessProfile===TITLE_WITNESS_PROFILE)||(reportProfile===COMPACT_REPORT_PROFILE&&titleWitnessProfile===COMPACT_TITLE_WITNESS_PROFILE&&acceptedGitBatch===true)))throw new Error('Invalid private sharded title report profile');
  if(titleWitnessProfile===COMPACT_TITLE_WITNESS_PROFILE&&reportProfile!==COMPACT_REPORT_PROFILE)throw new Error('Compact title witness requires explicit compact report recipe');
  if(literalSourceBrackets!==undefined&&(literalSourceBrackets!==true||literalCandidateOrdinary!==true||reportProfile!==undefined))throw new Error('Invalid literal source bracket recipe profile');
  if(unqualifiedNotesFallback!==undefined&&(unqualifiedNotesFallback!==true||reportProfile!==undefined||titleWitnessProfile!==undefined||literalSourceBrackets!==undefined))throw new Error('Invalid private unqualified Notes fallback profile');
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const paths = ['pnpm-lock.yaml', 'scripts/audit-source-correction.ts', 'scripts/prepare-source-correction.ts', 'scripts/prepare-source-correction-windows.ts',
    'scripts/lib/source-correction-candidate.ts', 'scripts/lib/olrc-archive-member.ts', 'scripts/python/olrc_archive_member.py',
    'scripts/python/uslm_fidelity.py', 'scripts/python/uslm_fidelity_batch.py', 'scripts/python/uslm_fidelity_inventory.py',
    'apps/web/src/lib/anchored-entry.ts', 'apps/web/src/lib/private-audit-literal-punctuation.ts', 'apps/web/src/lib/subsection-anchors.ts', 'apps/web/src/lib/source-footnote-links.ts', 'apps/web/src/lib/source-credit-links.ts',
    'scripts/python/uslm_fidelity_operative_blanks.py', 'scripts/python/uslm_fidelity_deep_items.py', 'scripts/python/uslm_fidelity_footnotes.py', 'scripts/python/uslm_fidelity_notes_tables.py', 'apps/web/src/lib/audit-notes-table-renderer.ts',
    ...['candidate-inline-content-footnote', 'direct-prose-run', 'xml-utils', 'constants'].map(name => `packages/transformer/src/${name}.ts`),
    ...['source-audit', 'source-audit-batch', 'source-audit-input', 'source-audit-io', 'source-audit-oracle',
      'source-audit-process', 'source-audit-record', 'source-audit-recipe', 'source-audit-resume',
      'source-audit-transport', 'source-audit-signature', 'source-audit-footnote-plan', 'source-audit-footnote-body', 'source-audit-title-producer','source-audit-table-plan','source-audit-notes-tables','source-audit-operative-blanks','source-audit-deep-items','source-audit-literal-brackets','source-audit-unqualified-notes-table-lane'].map(name => `scripts/lib/${name}.ts`)];
  if(unqualifiedNotesFallback)paths.push('scripts/python/uslm_fidelity_unqualified_notes_table_role.py');
  if(acceptedGitBatch)paths.push('scripts/lib/source-audit-accepted-batch.ts');
  paths.push('scripts/lib/source-audit-stream-member.ts','scripts/lib/source-audit-title-witness.ts','scripts/lib/source-audit-sharded-parent.ts','scripts/lib/source-audit-sharded-report.ts');
  if(titleWitnessProfile!==undefined)paths.push('scripts/python/private_audit_title_witness.py');
  if(reportProfile===COMPACT_REPORT_PROFILE)paths.push('scripts/audit-compact-title-probe.ts','scripts/audit-compact-title-actual.ts','scripts/verify-compact-actual-owner.ts','scripts/lib/source-audit-compact-outer-postflight.ts','scripts/lib/source-audit-compact-actual-admission.ts','scripts/lib/source-audit-compact-owner-physical-gate.ts','scripts/python/private_compact_owner_child_gate.py','scripts/python/private_compact_actual_owner_supervisor.py','scripts/python/private_compact_owner_handoff.py','scripts/python/private_hosted_title_audit_runner.py','scripts/python/private_hosted_title_audit_seed.py','scripts/python/private_hosted_title_custody.py','scripts/python/private_compact_t7_activation_preflight.py','scripts/python/private_compact_t7_admission.py','scripts/python/private_compact_owned_supervisor_adapter.py','scripts/python/private_audit_validation_policy.py','scripts/python/private_audit_validation_registry.py','scripts/python/private_restored_batch_runner.py','scripts/python/private_restored_member_registry.py','scripts/lib/source-audit-compact-evidence.mjs','scripts/lib/source-audit-compact-window.mjs','scripts/lib/source-audit-compact-verify.ts','scripts/lib/source-audit-compact-logical-transport.mjs','scripts/lib/source-audit-compact-budget.ts','scripts/lib/source-audit-compact-final-parent.ts','scripts/python/private_audit_compact_evidence.py','scripts/python/private_audit_compact_window_reader.py','scripts/python/private_audit_compact_witness_window.py','scripts/python/private_audit_compact_title_windows.py','scripts/python/private_audit_compact_verify_window.py');
  if(sourceTransportProfile===STREAM_MEMBER_PROFILE)paths.push('scripts/python/private_audit_member_materialize.py');
  const files: Record<string, string> = {};
  for (const path of paths.sort()) files[path] = auditSha(await readFile(join(root, path)));
  const recipe = { schemaVersion: 'usct.source-audit-recipe/v1' as const, nodeVersion: process.version,
    pythonVersion: inventory.pythonRuntimeVersion, unicodeVersion: inventory.normalizationUnicodeVersion,
    ...(literalCandidateOrdinary ? {candidateOrdinaryTypography:LITERAL_CURRENT_PROFILE} : {}),
    ...(literalCandidateTables ? {candidateTableTypography:LITERAL_CANDIDATE_TABLE_PROFILE} : {}),
    ...(acceptedGitBatch ? {acceptedGitReadProfile:'git-object-batch/v1' as const} : {}),
    ...(sourceTransportProfile ? {sourceTransportProfile} : {}),
    ...(titleWitnessProfile ? {titleWitnessProfile} : {}),
    ...(reportProfile ? {reportProfile} : {}),
    ...(literalSourceBrackets?{literalBracketProjectionProfile:LITERAL_BRACKET_PROJECTION_PROFILE}:{}),
    ...(unqualifiedNotesFallback?{unqualifiedNotesFallbackProfile:UNQUALIFIED_NOTES_FALLBACK_PROFILE}:{}),
    files, compilerDistributions: await compilerDistributions() };
  return { ...recipe, sha256: auditSha(JSON.stringify(recipe)) };
}
