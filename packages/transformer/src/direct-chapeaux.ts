import { USLM_ELEMENTS } from './constants.js';
import { extractTextFromNodes, findElements, getElementName } from './xml-utils.js';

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
  const paragraphs = groups.map((group) => extractTextFromNodes(group.children));
  if (!paragraphs.every(Boolean)) throw new Error('Repeated source chapeaux contain an empty paragraph');
  return paragraphs;
}
