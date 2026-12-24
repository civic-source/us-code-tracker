import { createHash } from 'node:crypto';
import { mkdir, open, lstat, readdir, readFile, statfs, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { XmlToMarkdownAdapter, parseUslmXml, findElements, extractTextFromNodes, generateMarkdownForSection, generateSectionBody, USLM_ELEMENTS, getElementName, type MarkdownFile } from '@civic-source/transformer';
import { generateReviewedSinglePairFootnoteBody } from './source-audit-footnote-body.js';
import { footnotePlan, type AuditFootnote } from './source-audit-footnote-plan.js';
import { readAuditInput } from './source-audit-io.js';
import { aggregateSignatureBody } from './source-audit-signature.js';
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
  files: Array<{ path: string; sha256: string; section?: string }>;
  heldSections?: AuditProducerHold[];
}

function sha256(bytes: string | Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function validateOptions(options: SourceCorrectionOptions): void {
  if (options.purpose !== undefined && options.purpose !== 'bounded-audit' && options.purpose !== 'bounded-audit-aggregate-v2') throw new Error('Unknown source-correction purpose');
  if (options.footnotePlan && (options.purpose !== 'bounded-audit-aggregate-v2' || !/^[0-9a-f]{64}$/.test(options.footnotePlan.sha256))) throw new Error('Invalid aggregate audit footnote plan');
  if (!/^[0-9a-f]{64}$/.test(options.expectedSha256)) throw new Error('Expected XML SHA-256 is required');
  if (normalizeUscTitle(options.title) !== options.title) throw new Error('A canonical title is required');
  if (!options.sections.length || options.sections.length > 100
    || options.sections.some((s) => !/^\d+[A-Za-z0-9-]*$/.test(s))
    || new Set(options.sections).size !== options.sections.length) {
    throw new Error('Scope must contain 1–100 distinct whole section identifiers');
  }
  if (!/^PL \d+-\d+(?:not\d+)*$/.test(options.releaseLabel)) throw new Error('Publisher release label is required');
  const date = new Date(options.generatedAt);
  if (!Number.isFinite(date.valueOf()) || date.toISOString() !== options.generatedAt) {
    throw new Error('A fixed canonical ISO generation timestamp is required');
  }
}

async function readPinnedXml(options: SourceCorrectionOptions): Promise<Buffer> {
  const file = await open(options.sourceXml, 'r');
  try {
    if (!(await file.stat()).isFile()) throw new Error('Source XML must be a regular file');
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

type AuditOwner = { chapter: string; children: unknown[]; element: ReturnType<typeof findElements>[number]; supported: boolean };
const AUDIT_CONTAINERS = new Set<string>([
  USLM_ELEMENTS.subtitle, USLM_ELEMENTS.part, USLM_ELEMENTS.subpart,
  USLM_ELEMENTS.chapter, USLM_ELEMENTS.subchapter, USLM_ELEMENTS.division,
]);

// Audit-only literal selection: retain the legacy structural/container and
// chapter rules, but never derive a section identity from a suffix or label.
// Only the selected unique native owners reach the existing renderer.
function literalAuditOwners(xml: string, options: SourceCorrectionOptions): Map<string, AuditOwner[]> {
  const parsed = parseUslmXml(xml);
  if (!parsed.ok) throw parsed.error;
  const root = parsed.value.root;
  const doc = findElements(root, USLM_ELEMENTS.lawDoc)[0] ?? findElements(root, USLM_ELEMENTS.uscDoc)[0];
  const docChildren = doc ? doc.children : root;
  const main = findElements(docChildren, USLM_ELEMENTS.main)[0];
  const titles = findElements(main ? main.children : docChildren, USLM_ELEMENTS.title);
  if (titles.length !== 1 || titles[0]!.attrs['@_identifier'] !== `/us/usc/t${options.title}`) {
    throw new Error('Audit publisher title identity is missing or ambiguous');
  }
  const selected = new Map(options.sections.map(section => [`/us/usc/t${options.title}/s${section}`, [] as AuditOwner[]]));
  function walk(nodes: unknown[], chapter: string, supported: boolean): void {
    for (const node of nodes) {
      const tag = getElementName(node);
      if (!tag) continue;
      const element = findElements([node], tag)[0];
      if (!element) continue;
      if (tag === USLM_ELEMENTS.section) {
        selected.get(element.attrs['@_identifier'] ?? '')?.push({ chapter, children: element.children, element, supported });
      } else {
        const number = tag === USLM_ELEMENTS.chapter
          ? /(\d+[\w-]*)$/.exec(element.attrs['@_identifier'] ?? '')?.[1]
            ?? extractTextFromNodes(findElements(element.children, USLM_ELEMENTS.num)[0]?.children ?? []).replace(/[^0-9a-zA-Z-]/g, '') : chapter;
        // Count all top-level literal owners, even under unsupported containers.
        // Do not descend into a section; nested section markup is not an owner.
        walk(element.children, number || chapter, supported && AUDIT_CONTAINERS.has(tag));
      }
    }
  }
  walk(titles[0]!.children, '0', true);
  return selected;
}

function selectedFiles(xml: string, options: SourceCorrectionOptions, footnotes: Map<string, AuditFootnote>): {
  files: Array<{ path: string; content: string; section?: string }>; heldSections: AuditProducerHold[];
} {
  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml)) throw new Error('DTD and entity declarations are prohibited');
  requireSourceRelease(xml, options.releaseLabel);
  const bounded = options.purpose !== undefined;
  const owners = bounded ? literalAuditOwners(xml, options) : undefined;
  const legacy = bounded ? undefined : new XmlToMarkdownAdapter(options.releaseLabel).transformToFiles(xml);
  if (legacy && !legacy.ok) throw legacy.error;
  const files: Array<{ path: string; content: string; section?: string }> = [];
  const heldSections: AuditProducerHold[] = [];
  function hold(section: string, reason: AuditProducerHoldReason, message: string) {
    if (!bounded) throw new Error(message);
    heldSections.push({ section, reason });
  }
  for (const section of [...options.sections].sort()) {
    const identity = `/us/usc/t${options.title}/s${section}`;
    const native = owners?.get(identity);
    const matches: MarkdownFile[] = [];
    if (native) {
      if (native.length > 1) { hold(section, 'owner-ambiguous', 'Selected section is ambiguous'); continue; }
      if (native.length === 1 && native[0]!.supported) {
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
    files.push({ path: file.path, content, ...(bounded ? { section } : {}) });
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

function requireSourceRelease(xml: string, release: string): void {
  const parsed = parseUslmXml(xml);
  if (!parsed.ok) throw parsed.error;
  const documents = [...findElements(parsed.value.root, 'uscDoc'), ...findElements(parsed.value.root, 'lawDoc')];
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
    validateOptions(options);
    const output = resolve(options.outputDirectory);
    await requireFreshOutput(output);
    const bytes = await readPinnedXml(options);
    const xml = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const footnotes = options.footnotePlan ? footnotePlan(await readAuditInput(options.footnotePlan.path, 128 * 1024),
      options.footnotePlan.sha256, { sourceSha: options.expectedSha256, edition: options.releaseLabel,
        owners: options.sections.map(section => `/us/usc/t${options.title}/s${section}`) }) : new Map<string, AuditFootnote>();
    const { files, heldSections } = selectedFiles(xml, options, footnotes);
    const candidate: SourceCorrectionCandidate = {
      schemaVersion: 'usct.source-correction-candidate/v1', state: 'candidate',
      source: { sha256: sha256(bytes), byteLength: bytes.byteLength },
      title: options.title, sections: [...options.sections].sort(), releaseLabel: options.releaseLabel,
      generatedAt: options.generatedAt, compilerDistributions: await compilerDistributions(),
      dependencyLockSha256: sha256(await readFile(new URL('../../pnpm-lock.yaml', import.meta.url))),
      candidateProducerSha256: sha256(await readFile(fileURLToPath(import.meta.url))),
      files: files.map((file) => ({ path: file.path, sha256: sha256(file.content), ...(file.section === undefined ? {} : { section: file.section }) })),
      ...(options.purpose !== undefined ? { heldSections } : {}),
    };
    const manifest = `${JSON.stringify(candidate, null, 2)}\n`;
    if (options.purpose !== undefined && Buffer.byteLength(manifest) > 2 * 1024 ** 2) throw new Error('Audit candidate manifest exceeds 2 MiB');
    const required = files.reduce((sum, file) => sum + Buffer.byteLength(file.content), Buffer.byteLength(manifest));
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
    }
    await writeCandidate(join(output, 'candidate-manifest.json'), manifest, options.purpose !== undefined);
    return ok(candidate);
  } catch (error: unknown) {
    return err(error instanceof Error ? error : new Error(String(error)));
  }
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
