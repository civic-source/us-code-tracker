/** Actual compact custody boundary, deliberately unissued. No source path,
 * filesystem, process, environment or registry read here. A reviewed owned
 * supervisor must be wired to an exact issued control in a later signed
 * change. The unissued worksheet and arbitrary caller objects are not
 * capabilities. Both actual entry and final parent require this boundary.
 */
import {auditJson,auditSha} from './source-audit-io.js';
import type {SourceAuditOptions} from './source-audit.js';
import type {CompactTitleRuntime} from './source-audit-title-witness.js';
import type {AuditInventory} from './source-audit-input.js';
import type {AuditRecipe} from './source-audit-recipe.js';

declare const issued:unique symbol;
export interface IssuedActualCompactAdmission {
  readonly [issued]:true;
  readonly options:SourceAuditOptions;
  readonly runtime:CompactTitleRuntime;
  readonly stageRoot:string;
  readonly outputDirectory:string;
  readonly recipeSha256:string;
  readonly sourceInventorySha256:string;
  readonly acceptedPathsSha256:string;
}
export function requireIssuedActualCompactAdmission(_control:unknown):IssuedActualCompactAdmission {
  // Deliberately no implementation/exception path that grants this token.
  // Future signed integration must verify detached exact reviewed control,
  // original runtime/archive/accepted/restriction custody and existing
  // nonrepeat owned supervisor attempt. No path or boolean can grant it.
  throw new Error('Private actual compact admission unissued');
}
export function assertIssuedActualCompactAdmission(_admission:unknown):asserts _admission is IssuedActualCompactAdmission {
  // Preserve an independent final-parent boundary even if a caller bypasses
  // TypeScript's nominal type. This is also deliberately not implemented.
  throw new Error('Private actual compact admission unissued');
}
/** Actual core check immediately after initialize (which computes the
 * recipe) and before producer/renderer or any owner window. Independent
 * runtime/source/accepted preflight must already be verified by owner.
 * This pure comparison itself does not authorize any action.
 */
export function verifyActualCompactPreOwner(expected:{recipeSha256:string;sourceInventorySha256:string;acceptedPathsSha256:string},
  source:AuditInventory,recipe:AuditRecipe,acceptedPaths:readonly string[],options:SourceAuditOptions){
  const need=(v:unknown)=>{if(!v)throw new Error('Private actual compact pre-owner held');};
  need(source.schemaVersion==='usct.retained-source-inventory/v2'&&source.title==='7'&&source.releaseLabel==='PL 119-162not155'
    &&source.member.name==='usc07.xml'&&source.member.byteLength===28769323&&source.member.sha256==='ee82739d32fa613b0702c9a4e60e4b577448fe7d2972726d3bfb276d5416c57e'
    &&source.archive.byteLength===108778152&&source.archive.sha256==='8f51ac316a793c2a532ade2bbd9895cbe85e3fee2c53154c0000cac516ffa91a');
  if(source.schemaVersion!=='usct.retained-source-inventory/v2')throw new Error('Private actual compact source held');
  need(source.selection.archiveEntries===58&&source.selection.memberCrc32==='e2bf3ac4'&&auditSha(auditJson(source))===expected.sourceInventorySha256
    &&auditSha(JSON.stringify(acceptedPaths))===expected.acceptedPathsSha256);
  const {sha256,...body}=recipe;
  need(sha256===expected.recipeSha256&&auditSha(JSON.stringify(body))===sha256
    &&recipe.reportProfile==='sharded-title-compact-html/v3'&&recipe.titleWitnessProfile==='prepared-source-compact-title/v1'
    &&recipe.sourceTransportProfile==='selected-stream-file/v1'&&recipe.acceptedGitReadProfile==='git-object-batch/v1'
    &&recipe.literalBracketProjectionProfile===undefined&&recipe.unqualifiedNotesFallbackProfile===undefined
    &&recipe.candidateOrdinaryTypography===(options.literalCandidateOrdinary?'publisher-literal-punctuation/v1':undefined)
    &&recipe.candidateTableTypography===(options.literalCandidateTables?'publisher-literal-punctuation/v1':undefined));
}
