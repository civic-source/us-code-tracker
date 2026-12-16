export { XmlToMarkdownAdapter } from './transformer.js';
export { parseUslmXml } from './parser.js';
export type { ParsedDocument } from './parser.js';
export {
  generateFrontmatter,
  generateSectionBody,
  generateMarkdownForSection,
  buildSectionPath,
  formatListItem,
  nestingDepthFor,
  reformatInlineLists,
  FrontmatterSchema,
  SectionStatusSchema,
  detectSectionStatus,
  formatSourceCredit,
  classifyNoteRole,
  extractStructuredNotes,
  extractStructuredTables,
  formatTableMarkdown,
  detectUnsupportedStructures,
} from './markdown-generator.js';
export type { Frontmatter, MarkdownFile, SectionStatus } from './markdown-generator.js';
export { USLM_ELEMENTS, INDENT_PER_LEVEL, MAX_NESTING_DEPTH } from './constants.js';
export { createLogger } from '@civic-source/shared';
export { extractTextFromNodes, findElements, getAttributes, getElementName } from './xml-utils.js';

export { compileOwnedTitle } from './owned-title.js';
export type { OwnedSection, OwnedTitle, OwnedTitleOptions } from './owned-title.js';
