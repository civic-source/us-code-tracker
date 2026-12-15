import { USLM_ELEMENTS } from './constants.js';
import { extractTextFromNodes, findElements, getElementName } from './xml-utils.js';

export const SOURCE_LIST_ELEMENTS: ReadonlySet<string> = new Set([
  USLM_ELEMENTS.subsection, USLM_ELEMENTS.paragraph, USLM_ELEMENTS.subparagraph,
  USLM_ELEMENTS.clause, USLM_ELEMENTS.subclause,
]);

function role(node: unknown): string {
  return getElementName(node) ?? (extractTextFromNodes([node]) ? '#text' : '');
}

/** Preserve a contiguous run of direct, text-only chapeaux as distinct paragraphs. */
export function directChapeauParagraphs(children: unknown[]): string[] | undefined {
  const groups = findElements(children, USLM_ELEMENTS.chapeau);
  if (groups.length < 2) return;
  if (groups.some((group) => group.children.some((node) => getElementName(node) !== null))) {
    throw new Error('Repeated source chapeaux contain unqualified inline structure');
  }
  const roles = children.map(role).filter(Boolean);
  const first = roles.indexOf(USLM_ELEMENTS.chapeau);
  if (roles.slice(0, first).some((name) => name !== USLM_ELEMENTS.num && name !== USLM_ELEMENTS.heading)) {
    throw new Error('Repeated source chapeaux lack a qualified leading position');
  }
  if (!roles.slice(first, first + groups.length).every((name) => name === USLM_ELEMENTS.chapeau)) {
    throw new Error('Repeated source chapeaux are not contiguous');
  }
  const unknown = roles.slice(first + groups.length)
    .find((name) => name !== 'continuation' && !SOURCE_LIST_ELEMENTS.has(name));
  if (unknown !== undefined) throw new Error(`Repeated source chapeaux have unsupported successor: ${unknown}`);
  const paragraphs = groups.map((group) => extractTextFromNodes(group.children));
  if (!paragraphs.every(Boolean)) throw new Error('Repeated source chapeaux contain an empty paragraph');
  return paragraphs;
}
