import { createHash } from 'node:crypto';
import { constants as fsConstants } from 'node:fs';
import { mkdir, open, lstat, readdir, readFile, realpath, statfs, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { XmlToMarkdownAdapter, parseUslmXml, findElements, extractTextFromNodes, generateMarkdownForSection, generateSectionBody, USLM_ELEMENTS, getElementName, type MarkdownFile } from '@civic-source/transformer';
import { generateReviewedSinglePairFootnoteBody } from './source-audit-footnote-body.js';
import { generateReviewedNotesTableBody, type NotesTablePlan, type NotesTableBody } from './source-audit-notes-tables.js';
import { projectReviewedDeepItems, deepItemBatchPlan, type DeepItemPlan } from './source-audit-deep-items.js';
import { generateReviewedOperativeBlankBody, operativeBlankPlan, type OperativeBlankScope } from './source-audit-operative-blanks.js';
import { notesTablePlan } from './source-audit-table-plan.js';
import { footnotePlan, type AuditFootnote } from './source-audit-footnote-plan.js';
import { readAuditInput } from './source-audit-io.js';
import { aggregateSignatureBody } from './source-audit-signature.js';
import { projectUnqualifiedNotesTableLane,auditUnqualifiedNotesRole,UNQUALIFIED_NOTES_FALLBACK_PROFILE,type UnqualifiedNotesTableRole,type UnqualifiedNotesFallbackProjection } from './source-audit-unqualified-notes-table-lane.js';
import { projectLiteralBracketBody,LITERAL_BRACKET_PROJECTION_PROFILE,type LiteralBracketProjection } from './source-audit-literal-brackets.js';
import { normalizeUscTitle } from '@civic-source/shared';
import { err, ok, type Result } from '@civic-source/types';

const MAX_XML_BYTES = 128 * 1024 * 1024;
const OUTPUT_RESERVE_BYTES = 16 * 1024 * 1024;

export interface SourceCorrectionOptions {
  sourceXml: string;
  expectedSha256: string;
  title: string;
  sections: string[];
  releaseLabel: string;
  generatedAt: string;
  outputDirectory: string;
  purpose?: 'bounded-audit' | 'bounded-audit-aggregate-v2';
  footnotePlan?: { path: string; sha256: string };
  tablePlan?: { path: string; sha256: string };
  deepItemPlan?: {path:string;sha256:string};
  operativeBlankPlan?: { path: string; sha256: string };
  /** Selected canonical owners independently proven below native USLM subdivision. */
  nativeSubdivisionSections?: string[];
  /** Independently selected ordinary aggregate owners, cold title path only. */
  literalBracketSections?:string[]; unqualifiedNotesRoles?:UnqualifiedNotesTableRole[];
}

export type AuditProducerHoldReason = 'owner-not-emitted' | 'owner-ambiguous' | 'unsafe-candidate-path' |
  'candidate-timestamp-missing' | 'candidate-markdown-too-wide' | 'candidate-path-collision' | 'independent-path-mismatch';
export interface AuditProducerHold { section: string; reason: AuditProducerHoldReason }
export interface SourceCorrectionCandidate {
  schemaVersion: 'usct.source-correction-candidate/v1';
  state: 'candidate';
  source: { sha256: string; byteLength: number };
  title: string;
  sections: string[];
  releaseLabel: string;
  generatedAt: string;
  compilerDistributions: Record<string, string>;
  dependencyLockSha256: string;
  candidateProducerSha256: string;
  literalBracketProfile?:typeof LITERAL_BRACKET_PROJECTION_PROFILE; unqualifiedNotesFallbackProfile?:typeof UNQUALIFIED_NOTES_FALLBACK_PROFILE;
  files: Array<{ path: string; sha256: string; section?: string; tablesSha256?: string; literalBracketProjection?:LiteralBracketProjection; unqualifiedNotesFallbackProjection?:UnqualifiedNotesFallbackProjection }>;
  heldSections?: AuditProducerHold[];
}

function sha256(bytes: string | Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function validateOptions(options: SourceCorrectionOptions): void {
  if (options.purpose !== undefined && options.purpose !== 'bounded-audit' && options.purpose !== 'bounded-audit-aggregate-v2') throw new Error('Unknown source-correction purpose');
  if (options.deepItemPlan && (options.purpose !== 'bounded-audit-aggregate-v2' || !/^[a-f0-9]{64}$/.test(options.deepItemPlan.sha256))) throw new Error('Invalid aggregate audit deep items plan');
  if (options.operativeBlankPlan && (options.purpose !== 'bounded-audit-aggregate-v2' || !/^[0-9a-f]{64}$/.test(options.operativeBlankPlan.sha256))) throw new Error('Invalid aggregate audit operative blank plan');
  if (options.tablePlan && (options.purpose !== 'bounded-audit-aggregate-v2' || !/^[0-9a-f]{64}$/.test(options.tablePlan.sha256))) throw new Error('Invalid aggregate audit table plan');
  if (options.footnotePlan && (options.purpose !== 'bounded-audit-aggregate-v2' || !/^[0-9a-f]{64}$/.test(options.footnotePlan.sha256))) throw new Error('Invalid aggregate audit footnote plan');
  if (!/^[0-9a-f]{64}$/.test(options.expectedSha256)) throw new Error('Expected XML SHA-256 is required');
  if (normalizeUscTitle(options.title) !== options.title) throw new Error('A canonical title is required');
  if (!options.sections.length || options.sections.length > 100
    || options.sections.some((s) => !/^\d+[A-Za-z0-9-]*$/.test(s))
    || new Set(options.sections).size !== options.sections.length) {
    throw new Error('Scope must contain 1–100 distinct whole section identifiers');
  }
  const subdivision = options.nativeSubdivisionSections;
  if (subdivision !== undefined && (options.purpose !== 'bounded-audit-aggregate-v2'
      || !Array.isArray(subdivision) || subdivision.length < 1 || subdivision.length > options.sections.length
      || new Set(subdivision).size !== subdivision.length || subdivision.some(section => typeof section !== 'string' || !options.sections.includes(section))
      || JSON.stringify(options.sections.filter(section => subdivision.includes(section))) !== JSON.stringify(subdivision))) {
    throw new Error('Invalid independently selected native subdivision scope');
  }
  if(options.unqualifiedNotesRoles!==undefined){
    if(options.purpose!=='bounded-audit-aggregate-v2'||options.literalBracketSections!==undefined||!Array.isArray(options.unqualifiedNotesRoles)||options.unqualifiedNotesRoles.length>options.sections.length)throw new Error('Invalid unqualified Notes role scope');
    const identities=options.unqualifiedNotesRoles.map(role=>{const identity=role?.ownerIdentifier; if(typeof identity!=='string')throw new Error('Missing unqualified Notes owner');auditUnqualifiedNotesRole(role,identity);return identity;});
    const expected=options.sections.filter(section=>identities.includes(`/us/usc/t${options.title}/s${section}`)).map(section=>`/us/usc/t${options.title}/s${section}`);
    if(JSON.stringify(identities)!==JSON.stringify(expected)||identities.some(identity=>subdivision?.includes(identity.split('/s').at(-1)!)))throw new Error('Invalid unqualified Notes role owner order');
  }
  if(options.literalBracketSections!==undefined&&(options.purpose!=='bounded-audit-aggregate-v2'||!Array.isArray(options.literalBracketSections)||new Set(options.literalBracketSections).size!==options.literalBracketSections.length||
      options.literalBracketSections.some(section=>typeof section!=='string'||!options.sections.includes(section)||subdivision?.includes(section))||
      JSON.stringify(options.sections.filter(section=>options.literalBracketSections!.includes(section)))!==JSON.stringify(options.literalBracketSections)))throw new Error('Invalid ordinary literal bracket scope');
  if (!/^PL \d+-\d+(?:not\d+)*$/.test(options.releaseLabel)) throw new Error('Publisher release label is required');
  const date = new Date(options.generatedAt);
  if (!Number.isFinite(date.valueOf()) || date.toISOString() !== options.generatedAt) {
    throw new Error('A fixed canonical ISO generation timestamp is required');
  }
}

async function readPinnedXml(options: SourceCorrectionOptions, privateTitle = false): Promise<Buffer> {
  const file = await open(options.sourceXml, privateTitle ? fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW | fsConstants.O_NONBLOCK : 'r');
  try {
    const initial = await file.stat();
    if (!initial.isFile() || privateTitle && initial.nlink !== 1) throw new Error('Source XML must be a regular file');
    const chunks: Buffer[] = [];
    let length = 0;
    while (true) {
      const chunk = Buffer.alloc(Math.min(65_536, MAX_XML_BYTES + 1 - length));
      const { bytesRead } = await file.read(chunk);
      if (!bytesRead) break;
      length += bytesRead;
      if (length > MAX_XML_BYTES) throw new Error('Source XML exceeds 128 MiB');
      chunks.push(chunk.subarray(0, bytesRead));
    }
    const bytes = Buffer.concat(chunks);
    if (sha256(bytes) !== options.expectedSha256) throw new Error('Pinned XML SHA-256 mismatch');
    if (privateTitle) {
      const same = (s: Awaited<ReturnType<typeof file.stat>>) => s.isFile() && s.nlink === 1 && s.dev === initial.dev && s.ino === initial.ino
        && s.size === initial.size && s.mtimeMs === initial.mtimeMs && s.ctimeMs === initial.ctimeMs;
      if (bytes.byteLength !== initial.size || !same(await file.stat()) || !same(await lstat(options.sourceXml))) throw new Error('Title producer source changed');
    }
    return bytes;
  } finally {
    await file.close();
  }
}

export async function compilerDistributions(): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  for (const name of ['@civic-source/transformer', '@civic-source/shared', '@civic-source/types']) {
    const directory = dirname(fileURLToPath(import.meta.resolve(name)));
    const entries = (await readdir(directory, { withFileTypes: true }))
      .filter((entry) => entry.isFile() && entry.name.endsWith('.js')).map((entry) => entry.name).sort();
    if (!entries.length) throw new Error(`Built compiler distribution is missing: ${name}`);
    const digest = createHash('sha256');
    for (const entry of entries) digest.update(`${entry}\0`).update(await readFile(join(directory, entry))).update('\0');
    result[name] = digest.digest('hex');
  }
  return result;
}

async function requireFreshOutput(output: string): Promise<void> {
  try {
    await lstat(output);
  } catch (error: unknown) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return;
    throw error;
  }
  throw new Error('Output already exists; choose a fresh candidate directory');
}

type AuditOwner = { chapter: string; children: unknown[]; element: ReturnType<typeof findElements>[number]; supported: boolean; subdivision: boolean };
const AUDIT_CONTAINERS = new Set<string>([
  USLM_ELEMENTS.subtitle, USLM_ELEMENTS.part, USLM_ELEMENTS.subpart,
  USLM_ELEMENTS.chapter, USLM_ELEMENTS.subchapter, USLM_ELEMENTS.division,
]);

// Audit-only literal selection: retain the legacy structural/container and
// chapter rules, but never derive a section identity from a suffix or label.
// Only the selected unique native owners reach the existing renderer.
function auditParsedRoot(xml: string) {
  const parsed = parseUslmXml(xml);
  if (!parsed.ok) throw parsed.error;
  return parsed.value.root;
}

function literalAuditOwners(xml: string, options: SourceCorrectionOptions, preparedRoot?: ReturnType<typeof auditParsedRoot>): Map<string, AuditOwner[]> {
  const root = preparedRoot ?? auditParsedRoot(xml);

  const doc = findElements(root, USLM_ELEMENTS.lawDoc)[0] ?? findElements(root, USLM_ELEMENTS.uscDoc)[0];
  const docChildren = doc ? doc.children : root;
  const main = findElements(docChildren, USLM_ELEMENTS.main)[0];
  const titles = findElements(main ? main.children : docChildren, USLM_ELEMENTS.title);
  if (titles.length !== 1 || titles[0]!.attrs['@_identifier'] !== `/us/usc/t${options.title}`) {
    throw new Error('Audit publisher title identity is missing or ambiguous');
  }
  const selected = new Map(options.sections.map(section => [`/us/usc/t${options.title}/s${section}`, [] as AuditOwner[]]));
  function walk(nodes: unknown[], chapter: string, supported: boolean, subdivision: boolean): void {
    for (const node of nodes) {
      const tag = getElementName(node);
      if (!tag) continue;
      const element = findElements([node], tag)[0];
      if (!element) continue;
      if (tag === USLM_ELEMENTS.section) {
        selected.get(element.attrs['@_identifier'] ?? '')?.push({ chapter, children: element.children, element, supported, subdivision });
      } else {
        const number = tag === USLM_ELEMENTS.chapter
          ? /(\d+[\w-]*)$/.exec(element.attrs['@_identifier'] ?? '')?.[1]
            ?? extractTextFromNodes(findElements(element.children, USLM_ELEMENTS.num)[0]?.children ?? []).replace(/[^0-9a-zA-Z-]/g, '') : chapter;
        // Count all top-level literal owners, even under unsupported containers.
        // Do not descend into a section; nested section markup is not an owner.
        const nativeSubdivision = tag === 'subdivision' && options.purpose === 'bounded-audit-aggregate-v2';
        walk(element.children, number || chapter, supported && (AUDIT_CONTAINERS.has(tag) || nativeSubdivision),
          subdivision || nativeSubdivision);
      }
    }
  }
  walk(titles[0]!.children, '0', true, false);
  return selected;
}

function selectedFiles(xml: string, options: SourceCorrectionOptions, footnotes: Map<string, AuditFootnote>, tables: Map<string, NotesTablePlan>, blanks: Map<string, OperativeBlankScope>, deepItems: Map<string, DeepItemPlan>, preparedOwners?: Map<string, AuditOwner[]>): {
  files: Array<{ path: string; content: string; section?: string; tables?: string; literalBracketProjection?:LiteralBracketProjection; unqualifiedNotesFallbackProjection?:UnqualifiedNotesFallbackProjection }>; heldSections: AuditProducerHold[];
} {
  if (!preparedOwners) {
    if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml)) throw new Error('DTD and entity declarations are prohibited');
    requireSourceRelease(xml, options.releaseLabel);
  }
  const bounded = options.purpose !== undefined;
  const owners = bounded ? preparedOwners ?? literalAuditOwners(xml, options) : undefined;
  const legacy = bounded ? undefined : new XmlToMarkdownAdapter(options.releaseLabel).transformToFiles(xml);
  if (legacy && !legacy.ok) throw legacy.error;
  const files: Array<{ path: string; content: string; section?: string; tables?: string; literalBracketProjection?:LiteralBracketProjection; unqualifiedNotesFallbackProjection?:UnqualifiedNotesFallbackProjection }> = [];
  const heldSections: AuditProducerHold[] = [];
  const subdivisionScope = new Set(options.nativeSubdivisionSections ?? []);
  function hold(section: string, reason: AuditProducerHoldReason, message: string) {
    if (!bounded) throw new Error(message);
    heldSections.push({ section, reason });
  }
  for (const section of [...options.sections].sort()) {
    const identity = `/us/usc/t${options.title}/s${section}`;
    const native = owners?.get(identity);
    const matches: MarkdownFile[] = [];
    let tablePayload: NotesTableBody['tables'] | undefined;
    let literalBracketProjection:LiteralBracketProjection|undefined;
    let unqualifiedNotesFallbackProjection:UnqualifiedNotesFallbackProjection|undefined;
    if (native) {
      if (native.length > 1) { hold(section, 'owner-ambiguous', 'Selected section is ambiguous'); continue; }
      if (native.length === 1 && native[0]!.supported && native[0]!.subdivision === subdivisionScope.has(section)) {
        const owner = native[0]!;
        try {
          const file = generateMarkdownForSection(owner.children, options.title, owner.chapter, section, options.releaseLabel);
          if (options.purpose === 'bounded-audit-aggregate-v2') {
            let body = aggregateSignatureBody(owner.children);
            const note = footnotes.get(identity);
            if (note) {
              if (body !== undefined) throw new Error('Mixed editorial and footnote repair requires separate qualification');
              const projected = generateReviewedSinglePairFootnoteBody(owner.element, {
                ownerIdentifier: note.ownerIdentifier, publisherId: note.publisherId,
                parentPublisherId: note.parentPublisherId, contentPath: note.contentPath
              }, note.profile);
              if (projected.edge.id !== note.noteId || projected.edge.marker !== note.marker || projected.edge.count !== 1) {
                throw new Error('Candidate footnote edge differs from independent source observation');
              }
              body = projected.body;
            }
            const table = tables.get(identity);
            if (table) {
              if (note) throw new Error('Mixed table and footnote repair requires separate qualification');
              // Both independent projections use the same native owner. Apply
              // the table marker edit first; then repair the signature fallback
              // on that exact edited tree, preserving the complete Notes lane.
              const projected = generateReviewedNotesTableBody(owner.element, table, body === undefined ? undefined : children => {
                const repaired=aggregateSignatureBody(children);
                if(repaired===undefined)throw new Error('Mixed table and signature projection changed shape');
                return repaired;
              });
              body = projected.body;
              tablePayload = projected.tables;
            }
            const blank=blanks.get(identity);
            if(blank){
              if(body!==undefined||note||table||owner.subdivision)throw new Error('Mixed operative blank repair requires separate qualification');
              body=generateReviewedOperativeBlankBody(owner.element,blank);
            }
            const deep=deepItems.get(identity);
            if(deep){
              if(body!==undefined||note||table||blank||owner.subdivision)throw new Error('Mixed deep item repair requires separate qualification');
              body=projectReviewedDeepItems(owner.element,deep).body;
            }
            const unqualifiedRole=options.unqualifiedNotesRoles?.find(role=>role.ownerIdentifier===identity);
            if(unqualifiedRole){
              if(body!==undefined||note||table||blank||deep||owner.subdivision||options.literalBracketSections!==undefined)throw new Error('Mixed unqualified Notes fallback held');
              const original='\n'+generateSectionBody(owner.children)+'\n';
              body=projectUnqualifiedNotesTableLane(owner.element,unqualifiedRole);
              unqualifiedNotesFallbackProjection={profile:UNQUALIFIED_NOTES_FALLBACK_PROFILE,originalBodySha256:sha256(original),projectedBodySha256:sha256('\n'+body+'\n')};
              if(unqualifiedNotesFallbackProjection.originalBodySha256===unqualifiedNotesFallbackProjection.projectedBodySha256)throw new Error('Unqualified Notes fallback did not change body');
            }
            if(options.literalBracketSections?.includes(section)){
              if(note||table||blank||deep||owner.subdivision)throw new Error('Mixed literal bracket scope held');
              const projected=projectLiteralBracketBody(owner.children);
              if(projected.glyphs>0){
                if(body!==undefined)throw new Error('Mixed editorial literal bracket projection held');
                const original='\n'+generateSectionBody(owner.children)+'\n';
                literalBracketProjection={profile:LITERAL_BRACKET_PROJECTION_PROFILE,glyphs:projected.glyphs,originalBodySha256:sha256(original),projectedBodySha256:sha256('\n'+projected.body+'\n')};
                body=projected.body;
              }
            }
            if (body !== undefined) {
              const original = '\n' + generateSectionBody(owner.children) + '\n';
              if (!file.content.endsWith(original)) throw new Error('Audit candidate body envelope mismatch');
              file.content = file.content.slice(0, -original.length) + '\n' + body + '\n';
            }
          }
          matches.push(file);
        } catch {
          hold(section, 'owner-not-emitted', 'Selected section was not emitted'); continue;
        }
      }
    } else if (legacy?.ok) matches.push(...legacy.value.filter(file => file.uslmIdentifier === identity));
    if (matches.length !== 1) {
      hold(section, matches.length ? 'owner-ambiguous' : 'owner-not-emitted', `Selected section is absent or ambiguous: ${identity}`);
      continue;
    }
    const file = matches[0]!;
    if (!/^statutes\/title-[\da-z]+\/chapter-[A-Za-z0-9-]+\/section-[A-Za-z0-9-]+\.md$/.test(file.path)) {
      hold(section, 'unsafe-candidate-path', 'Compiler returned an unsafe candidate path');
      continue;
    }
    if (!/^generated_at: .+$/m.test(file.content)) {
      hold(section, 'candidate-timestamp-missing', 'Compiler generation timestamp field is missing');
      continue;
    }
    const content = file.content.replace(/^generated_at: .+$/m, `generated_at: "${options.generatedAt}"`);
    if (bounded && Buffer.byteLength(content) > 2 * 1024 ** 2) {
      hold(section, 'candidate-markdown-too-wide', 'Audit candidate Markdown exceeds 2 MiB');
      continue;
    }
    const tableWire = tablePayload === undefined ? undefined : JSON.stringify(tablePayload);
    if (tableWire !== undefined && Buffer.byteLength(tableWire) > 256 * 1024) {
      hold(section, 'candidate-markdown-too-wide', 'Audit table payload exceeds bound'); continue;
    }
    files.push({ path: file.path, content, ...(bounded ? { section } : {}), ...(tableWire === undefined ? {} : { tables:tableWire }), ...(literalBracketProjection?{literalBracketProjection}:{}), ...(unqualifiedNotesFallbackProjection?{unqualifiedNotesFallbackProjection}:{}) });
  }
  const counts = new Map<string, number>();
  for (const file of files) counts.set(file.path, (counts.get(file.path) ?? 0) + 1);
  const unique = bounded ? files.filter(file => {
    if (counts.get(file.path) === 1) return true;
    hold(file.section!, 'candidate-path-collision', 'Audit candidate paths collide');
    return false;
  }) : files;
  return { files: unique.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
    heldSections: heldSections.sort((a, b) => a.section < b.section ? -1 : a.section > b.section ? 1 : 0) };
}

function requireSourceRelease(xml: string, release: string, preparedRoot?: ReturnType<typeof auditParsedRoot>): void {
  const root = preparedRoot ?? auditParsedRoot(xml);
  const documents = [...findElements(root, 'uscDoc'), ...findElements(root, 'lawDoc')];
  if (documents.length !== 1) throw new Error('Source document identity is missing or ambiguous');
  const metadata = findElements(documents[0]!.children, 'meta');
  if (metadata.length !== 1) throw new Error('Source publication metadata is missing or ambiguous');
  const publications = findElements(metadata[0]!.children, 'docPublicationName');
  if (publications.length !== 1 || extractTextFromNodes(publications[0]!.children) !== `Online@${release.slice(3)}`) {
    throw new Error('Requested release differs from the source publication identity');
  }
}

/** Stage a replayable candidate; validation and publication are separate operations. */
export async function prepareSourceCorrection(options: SourceCorrectionOptions): Promise<Result<SourceCorrectionCandidate>> {
  try {
    if(options.unqualifiedNotesRoles!==undefined)throw new Error('Unqualified Notes fallback requires cold title producer');
    if(options.literalBracketSections!==undefined)throw new Error('Literal bracket projection requires cold title producer');
    validateOptions(options);
    const output = resolve(options.outputDirectory);
    await requireFreshOutput(output);
    const bytes = await readPinnedXml(options);
    const xml = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const footnotes = await readFootnotePlan(options);
    const { files, heldSections } = selectedFiles(xml, options, footnotes, await readTablePlan(options), await readOperativeBlankPlan(options), await readDeepItemPlan(options));
    return ok((await writeSelected(options, output, { sha256: sha256(bytes), byteLength: bytes.byteLength },
      await candidatePins(), { files, heldSections })).candidate);
  } catch (error: unknown) {
    return err(error instanceof Error ? error : new Error(String(error)));
  }
}

async function readFootnotePlan(options: SourceCorrectionOptions) {
  return options.footnotePlan ? footnotePlan(await readAuditInput(options.footnotePlan.path, 128 * 1024),
    options.footnotePlan.sha256, { sourceSha: options.expectedSha256, edition: options.releaseLabel,
      owners: options.sections.map(section => `/us/usc/t${options.title}/s${section}`) }) : new Map<string, AuditFootnote>();
}

async function readDeepItemPlan(options:SourceCorrectionOptions){
  return options.deepItemPlan ? deepItemBatchPlan(await readAuditInput(options.deepItemPlan.path,256*1024),options.deepItemPlan.sha256,{sourceSha:options.expectedSha256,edition:options.releaseLabel,owners:options.sections.map(section=>`/us/usc/t${options.title}/s${section}`)}) : new Map<string,DeepItemPlan>();
}

async function readOperativeBlankPlan(options: SourceCorrectionOptions) {
  return options.operativeBlankPlan ? operativeBlankPlan(await readAuditInput(options.operativeBlankPlan.path,128*1024),
    options.operativeBlankPlan.sha256,{sourceSha:options.expectedSha256,edition:options.releaseLabel,
      owners:options.sections.map(section=>`/us/usc/t${options.title}/s${section}`)}) : new Map<string,OperativeBlankScope>();
}

async function readTablePlan(options: SourceCorrectionOptions) {
  return options.tablePlan ? notesTablePlan(await readAuditInput(options.tablePlan.path, 128 * 1024),
    options.tablePlan.sha256, { sourceSha: options.expectedSha256, edition: options.releaseLabel,
      owners: options.sections.map(section => `/us/usc/t${options.title}/s${section}`) }) : new Map<string, NotesTablePlan>();
}

async function candidatePins() {
  return { compilerDistributions: await compilerDistributions(),
    dependencyLockSha256: sha256(await readFile(new URL('../../pnpm-lock.yaml', import.meta.url))),
    candidateProducerSha256: sha256(await readFile(fileURLToPath(import.meta.url))) };
}

async function writeSelected(options: SourceCorrectionOptions, output: string,
  source: SourceCorrectionCandidate['source'], pins: Awaited<ReturnType<typeof candidatePins>>,
  { files, heldSections }: ReturnType<typeof selectedFiles>, remaining = Number.MAX_SAFE_INTEGER) {
    const candidate: SourceCorrectionCandidate = {
      schemaVersion: 'usct.source-correction-candidate/v1', state: 'candidate',
      source,
      title: options.title, sections: [...options.sections].sort(), releaseLabel: options.releaseLabel,
      generatedAt: options.generatedAt, compilerDistributions: pins.compilerDistributions,
      dependencyLockSha256: pins.dependencyLockSha256,
      candidateProducerSha256: pins.candidateProducerSha256,
      ...(options.literalBracketSections!==undefined?{literalBracketProfile:LITERAL_BRACKET_PROJECTION_PROFILE}:{}),
      ...(options.unqualifiedNotesRoles!==undefined?{unqualifiedNotesFallbackProfile:UNQUALIFIED_NOTES_FALLBACK_PROFILE}:{}),
      files: files.map((file) => ({ path: file.path, sha256: sha256(file.content), ...(file.section === undefined ? {} : { section: file.section }), ...(file.tables === undefined ? {} : { tablesSha256: sha256(file.tables) }), ...(file.literalBracketProjection?{literalBracketProjection:file.literalBracketProjection}:{}), ...(file.unqualifiedNotesFallbackProjection?{unqualifiedNotesFallbackProjection:file.unqualifiedNotesFallbackProjection}:{}) })),
      ...(options.purpose !== undefined ? { heldSections } : {}),
    };
    const manifest = `${JSON.stringify(candidate, null, 2)}\n`;
    if (options.purpose !== undefined && Buffer.byteLength(manifest) > 2 * 1024 ** 2) throw new Error('Audit candidate manifest exceeds 2 MiB');
    const required = files.reduce((sum, file) => sum + Buffer.byteLength(file.content) + Buffer.byteLength(file.tables ?? ''), Buffer.byteLength(manifest));
    if (required > remaining) throw new Error('Title producer exceeds remaining audit output quota');
    const capacity = await statfs(dirname(output), { bigint: true });
    const reserve = options.purpose !== undefined ? 2 * 1024 ** 3 : OUTPUT_RESERVE_BYTES;
    if (capacity.bavail * capacity.bsize < BigInt(required + reserve)) {
      throw new Error(`Insufficient output capacity including ${reserve / 1024 ** 2} MiB reserve`);
    }
    await mkdir(output, { mode: 0o700 });
    for (const file of files) {
      const target = join(output, file.path);
      await mkdir(dirname(target), { recursive: true, mode: 0o700 });
      await writeCandidate(target, file.content, options.purpose !== undefined);
      if (file.tables !== undefined) await writeCandidate(target + '.tables.json', file.tables, true);
    }
    await writeCandidate(join(output, 'candidate-manifest.json'), manifest, options.purpose !== undefined);
    return { candidate, bytes: required, manifestSha256: sha256(manifest) };
}

export interface AuditProducerWindow { name: string; sections: string[]; footnotesSha256?: string; tablesSha256?: string; nativeSubdivisionSections?: string[]; operativeBlanksSha256?: string; deepItemsSha256?: string; literalBracketSections?:string[]; unqualifiedNotesRoles?:UnqualifiedNotesTableRole[] }
export interface AuditTitleProducerOptions extends Omit<SourceCorrectionOptions, 'sections' | 'outputDirectory' | 'purpose' | 'footnotePlan' | 'tablePlan' | 'nativeSubdivisionSections' | 'operativeBlankPlan' | 'deepItemPlan' | 'literalBracketSections' | 'unqualifiedNotesRoles'> {
  root: string; windows: AuditProducerWindow[]; maxCandidateBytes: number; sourceBytes: number; literalBracketProfile?:typeof LITERAL_BRACKET_PROJECTION_PROFILE; unqualifiedNotesFallbackProfile?:typeof UNQUALIFIED_NOTES_FALLBACK_PROFILE;
}
const TITLE_WINDOW_CAP = 256;
const TITLE_OUTPUT_CAP = 16 * 1024 ** 3;

/** Cold private audit only. The existing one-window CLI and normal correction are unchanged.
 * One exact read and parse; one window materialized/written at a time. No result on partial failure. */
export async function prepareAuditTitleWindows(options: AuditTitleProducerOptions) {
  const root = resolve(options.root);
  const directory = await lstat(root);
  if (root !== options.root || await realpath(root) !== root || !directory.isDirectory() || directory.isSymbolicLink()
    || directory.uid !== process.getuid?.() || directory.mode & 0o022 || options.sourceXml !== join(root, 'input.xml')
    || !Number.isSafeInteger(options.sourceBytes) || options.sourceBytes < 1 || options.sourceBytes > MAX_XML_BYTES
    || !Array.isArray(options.windows) || !options.windows.length || options.windows.length > TITLE_WINDOW_CAP
    || !Number.isSafeInteger(options.maxCandidateBytes) || options.maxCandidateBytes < 1 || options.maxCandidateBytes > TITLE_OUTPUT_CAP) {
    throw new Error('Invalid private title producer scope');
  }
  if(options.literalBracketProfile!==undefined&&options.literalBracketProfile!==LITERAL_BRACKET_PROJECTION_PROFILE)throw new Error('Invalid literal bracket title profile');
  if((options.unqualifiedNotesFallbackProfile!==undefined&&options.unqualifiedNotesFallbackProfile!==UNQUALIFIED_NOTES_FALLBACK_PROFILE)||(options.unqualifiedNotesFallbackProfile&&options.literalBracketProfile))throw new Error('Invalid unqualified Notes fallback title profile');
  const all = new Set<string>();
  const windows = options.windows.map((window, index) => {
    if (!window || Object.keys(window).length !== (2 + Number(window.footnotesSha256 !== undefined) + Number(window.tablesSha256 !== undefined) + Number(window.nativeSubdivisionSections !== undefined) + Number(window.operativeBlanksSha256 !== undefined) + Number(window.deepItemsSha256 !== undefined) + Number(window.literalBracketSections !== undefined) + Number(window.unqualifiedNotesRoles !== undefined)) || window.name !== `batch-${String(index).padStart(4, '0')}`
      || !Array.isArray(window.sections) || Object.keys(window).some(key => !['name','sections','footnotesSha256','tablesSha256','nativeSubdivisionSections','operativeBlanksSha256','deepItemsSha256','literalBracketSections','unqualifiedNotesRoles'].includes(key))
      || (window.footnotesSha256 !== undefined && (typeof window.footnotesSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(window.footnotesSha256)))) throw new Error('Invalid title producer window');
    if (window.tablesSha256 !== undefined && (typeof window.tablesSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(window.tablesSha256))) throw new Error('Invalid title table plan');
    if(window.deepItemsSha256!==undefined&&(typeof window.deepItemsSha256!=='string'||!/^[a-f0-9]{64}$/.test(window.deepItemsSha256)))throw new Error('Invalid title deep item plan');
    if(window.operativeBlanksSha256!==undefined&&(typeof window.operativeBlanksSha256!=='string'||!/^[0-9a-f]{64}$/.test(window.operativeBlanksSha256)))throw new Error('Invalid title operative blank plan');
    if((window.unqualifiedNotesRoles!==undefined)!==(options.unqualifiedNotesFallbackProfile!==undefined))throw new Error('Unqualified Notes profile/window mismatch');
    if((window.literalBracketSections!==undefined)!==(options.literalBracketProfile!==undefined))throw new Error('Literal bracket profile/window mismatch');
    const scope: SourceCorrectionOptions = { sourceXml: options.sourceXml, expectedSha256: options.expectedSha256,
      title: options.title, sections: window.sections, releaseLabel: options.releaseLabel, generatedAt: options.generatedAt,
      outputDirectory: join(root, window.name + '-candidate'), purpose: 'bounded-audit-aggregate-v2',
      ...(window.footnotesSha256 ? { footnotePlan: { path: join(root, window.name + '-footnotes.json'), sha256: window.footnotesSha256 } } : {}),
      ...(window.tablesSha256 ? { tablePlan: { path: join(root, window.name + '-tables.json'), sha256: window.tablesSha256 } } : {}),
      ...(window.deepItemsSha256 ? {deepItemPlan:{path:join(root,window.name+'-deep-items.json'),sha256:window.deepItemsSha256}} : {}),
      ...(window.operativeBlanksSha256 ? {operativeBlankPlan:{path:join(root,window.name+'-operative-blanks.json'),sha256:window.operativeBlanksSha256}} : {}),
      ...(window.nativeSubdivisionSections === undefined ? {} : { nativeSubdivisionSections: window.nativeSubdivisionSections }),
      ...(window.literalBracketSections===undefined?{}:{literalBracketSections:window.literalBracketSections}), ...(window.unqualifiedNotesRoles===undefined?{}:{unqualifiedNotesRoles:window.unqualifiedNotesRoles}) };
    validateOptions(scope);
    for (const section of window.sections) { if (all.has(section)) throw new Error('Duplicate title producer section'); all.add(section); }
    return scope;
  });
  const footnotesByWindow = [];
  const tablesByWindow = [];
  const blanksByWindow = [];
  const deepItemsByWindow = [];
  for (const scope of windows) {
    await requireFreshOutput(scope.outputDirectory);
    footnotesByWindow.push(await readFootnotePlan(scope));
    tablesByWindow.push(await readTablePlan(scope));
    blanksByWindow.push(await readOperativeBlankPlan(scope));
    deepItemsByWindow.push(await readDeepItemPlan(scope));
    const i=deepItemsByWindow.length-1;
    for(const role of scope.unqualifiedNotesRoles??[]){const identity=role.ownerIdentifier;
      if(footnotesByWindow[i]!.has(identity)||tablesByWindow[i]!.has(identity)||blanksByWindow[i]!.has(identity)||deepItemsByWindow[i]!.has(identity))throw new Error('Unqualified Notes scope intersects independent special plan');}
    for(const section of scope.literalBracketSections??[]){const identity=`/us/usc/t${scope.title}/s${section}`;
      if(footnotesByWindow[i]!.has(identity)||tablesByWindow[i]!.has(identity)||blanksByWindow[i]!.has(identity)||deepItemsByWindow[i]!.has(identity))throw new Error('Literal bracket scope intersects independent special plan');}
  }
  // Limit the lifetime of the raw buffer and decoded XML to this initialization.
  const prepared = await (async () => {
    const first = windows[0]!;
    const bytes = await readPinnedXml(first, true);
    if (bytes.byteLength !== options.sourceBytes) throw new Error('Title producer source width mismatch');
    const xml = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml)) throw new Error('DTD and entity declarations are prohibited');
    const parsed = auditParsedRoot(xml);
    requireSourceRelease(xml, first.releaseLabel, parsed);
    return { source: { sha256: sha256(bytes), byteLength: bytes.byteLength },
      owners: literalAuditOwners(xml, { ...first, sections: [...all] }, parsed) };
  })();
  const pins = await candidatePins();
  let remaining = options.maxCandidateBytes;
  const results = [];
  for (const scope of windows) {
    // Preserve the existing per-window worst-case capacity guard before rendering.
    const reservation = (scope.sections.length + 1) * 2 * 1024 ** 2 + tablesByWindow[results.length]!.size * 256 * 1024;
    const fs = await statfs(root, { bigint: true });
    if (remaining < reservation || fs.bavail * fs.bsize < 2n * 1024n ** 3n + BigInt(reservation)) {
      throw new Error('Title producer window capacity unavailable');
    }
    const result = await writeSelected(scope, scope.outputDirectory, prepared.source, pins,
      selectedFiles('', scope, footnotesByWindow[results.length]!, tablesByWindow[results.length]!, blanksByWindow[results.length]!, deepItemsByWindow[results.length]!, prepared.owners), remaining);
    remaining -= result.bytes;
    results.push({ name: options.windows[results.length]!.name, manifestSha256: result.manifestSha256, bytes: result.bytes });
  }
  return results;
}

async function writeCandidate(path: string, content: string, audit: boolean): Promise<void> {
  if (audit) {
    const fs = await statfs(dirname(path), { bigint: true });
    if (fs.bavail * fs.bsize < BigInt(Buffer.byteLength(content)) + 2n * 1024n ** 3n) {
      throw new Error('Insufficient output capacity including 2048 MiB reserve');
    }
  }
  await writeFile(path, content, { flag: 'wx' });
}
