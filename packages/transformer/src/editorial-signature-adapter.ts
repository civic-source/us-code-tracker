import { generateSectionBody } from './markdown-generator.js';
import { editorialSignatureFallbackInput, type EditorialSignatureWitness } from './editorial-signature-scope.js';

const NOTES = '\n## Notes\n';

function splitNotes(markdown: string): [string, string] {
  const at = markdown.indexOf(NOTES);
  if (at < 0 || markdown.lastIndexOf(NOTES) !== at) throw new Error('Ambiguous rendered editorial notes boundary');
  return [markdown.slice(0, at), markdown.slice(at)];
}

/** Private source-bound candidate adapter. The protected historical renderer is unchanged. */
export function generateEditorialSignatureScopedBody(children: unknown[], witness: EditorialSignatureWitness): string {
  const filtered = editorialSignatureFallbackInput(children, witness);
  const original = generateSectionBody(children);
  if (filtered === children) return original;
  const [prefix] = splitNotes(generateSectionBody(filtered));
  const [, notes] = splitNotes(original);
  return prefix + notes;
}

