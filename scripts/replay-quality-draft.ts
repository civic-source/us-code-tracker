/** Evaluate retained synthetic responses through the draft adapter without invoking a transport. */
import { EvidenceSpanSchema } from '@civic-source/types';
import { buildEvidenceBoundDraftMessages, parseModelDraftPayload } from './lib/local-gemma-adapter.js';
import { sha256Hex, validateLocalModelDraft } from './lib/workbench-catalog.js';

const question = 'Group related source observations and suggest a regression test. Cite each claim. Identify unsupported diagnoses as unknown.';
const modelId = 'synthetic-quality-triage-v1';

function replay(row: unknown) {
  if (!row || typeof row !== 'object' || !('evidence' in row) || !('output' in row)) {
    throw new Error('Malformed offline replay case');
  }
  const span = EvidenceSpanSchema.parse(row.evidence);
  if (span.excerptSha256 !== sha256Hex(span.excerpt)) throw new Error('Evidence excerpt digest mismatch');
  const input = { provisionId: span.evidenceId, question, evidenceSpans: [span] };
  const prompt = buildEvidenceBoundDraftMessages(input);
  const payload = parseModelDraftPayload(JSON.stringify(row.output));
  if (!payload.ok) throw new Error(payload.error.message);
  if (payload.value.claims?.length !== 1) throw new Error('Expected one independently reviewable claim per case');
  const adapter = validateLocalModelDraft({
    modelId, modelWeightsDigest: 'unavailable-synthetic-fixture', promptTemplateVersion: prompt.promptTemplateVersion,
    promptHash: prompt.promptHash, inputProvisionVersionIds: [span.sourceSnapshotId], availableEvidenceSpans: [span],
    inputEvidenceDigest: prompt.inputEvidenceDigest, ...payload.value,
  });
  return { adapter, prompt: prompt.messages, evidence: span };
}

async function main() {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    const bytes = Buffer.from(chunk);
    size += bytes.length;
    if (size > 256 * 1024) throw new Error('Offline replay exceeds byte limit');
    chunks.push(bytes);
  }
  const rows: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!Array.isArray(rows) || !rows.length || rows.length > 32) throw new Error('Invalid offline replay case count');
  process.stdout.write(JSON.stringify(rows.map(replay)) + '\n');
}

main().catch(() => { process.stderr.write('Invalid synthetic draft replay input\n'); process.exitCode = 1; });
