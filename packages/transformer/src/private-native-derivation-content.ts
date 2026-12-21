/** Only the detached Act/Stat Derivation subtype. No route or custody admission. */
import { projectDetachedNativeDerivationNotes } from './candidate-native-paragraph-notes.js';

type ContentNode = { text: string } |
  { tag: 'h3' | 'p' | 'span'; attrs: Record<string, string>; children: ContentNode[] };

/** Recheck the detached proof here, instead of accepting a caller-built Notes
 * document or caller-controlled ContentNodes tags/attributes. Locators stay inert. */
export function projectPrivateNativeDerivationContent(
  ...input: Parameters<typeof projectDetachedNativeDerivationNotes>
): ContentNode[] {
  const { document } = projectDetachedNativeDerivationNotes(...input);
  const [group] = document.notes;
  if (group.heading.level !== 3 || group.heading.strong || group.publisherRole !== null) {
    throw new Error('Unsupported private Derivation heading');
  }
  const children: ContentNode[] = group.paragraphs[0].map((run): ContentNode => {
    if (run.kind === 'text') return { text: run.text };
    if (run.kind === 'locator') {
      return { tag: 'span', attrs: { 'data-source-locator': run.locator }, children: [{ text: run.text }] };
    }
    throw new Error('Unsupported private Derivation run');
  });
  return [
    { tag: 'h3', attrs: {}, children: [{ text: group.heading.text }] },
    { tag: 'p', attrs: {}, children },
  ];
}
