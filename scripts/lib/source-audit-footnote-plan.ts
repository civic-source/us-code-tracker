import { createHash } from 'node:crypto';
import type { SourceFootnoteProof } from '../../apps/web/src/lib/anchored-entry.js';

export interface AuditFootnote {
  ownerIdentifier: string;
  publisherId: string;
  parentPublisherId: string;
  contentPath: number[];
  profile: 'direct-content' | 'paragraph-date-stat' | 'paragraph-plain';
  noteId: string;
  marker: string;
  occurrenceLocator: string;
}
const object = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const sha = (x: string | Buffer) => createHash('sha256').update(x).digest('hex');
const id = (x: unknown): x is string => typeof x === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,95}$/.test(x);
const exact = (x: Record<string, unknown>, keys: string[]) => Object.keys(x).length === keys.length && keys.every(k => Object.hasOwn(x,k));

export function auditFootnote(value: unknown, owner?: string): AuditFootnote {
  if (!object(value) || !exact(value, ['ownerIdentifier','publisherId','parentPublisherId','contentPath','profile','noteId','marker','occurrenceLocator']) ||
      typeof value.ownerIdentifier !== 'string' || !/^\/us\/usc\/t[1-9][0-9]?\/s[1-9][0-9]*[a-z]?$/.test(value.ownerIdentifier) ||
      owner !== undefined && value.ownerIdentifier !== owner ||
      !id(value.publisherId) || !id(value.parentPublisherId) || !id(value.noteId) ||
      value.noteId === value.publisherId || value.noteId === value.parentPublisherId ||
      value.profile !== 'direct-content' && value.profile !== 'paragraph-date-stat' && value.profile !== 'paragraph-plain' ||
      value.profile !== 'paragraph-plain' && (value.profile === 'paragraph-date-stat') !== (value.publisherId === value.parentPublisherId) ||
      !Array.isArray(value.contentPath) || value.contentPath.length < 2 || value.contentPath.length > 8 ||
      value.profile === 'paragraph-date-stat' && value.contentPath.length !== 2 ||
      value.profile === 'paragraph-plain' && ((value.publisherId === value.parentPublisherId) !== (value.contentPath.length === 2) || value.contentPath.at(-1)!==0) ||
      !value.contentPath.every(i => Number.isSafeInteger(i) && i >= 0 && i <= 511) ||
      typeof value.marker !== 'string' || !/^[0-9]{1,6}$/.test(value.marker) ||
      typeof value.occurrenceLocator !== 'string' || value.occurrenceLocator.length > 512 ||
      !value.occurrenceLocator.startsWith(value.ownerIdentifier + '/') ||
      !/^(?:[A-Za-z][A-Za-z0-9-]*\[[1-9][0-9]*\]\/)*ref\[[1-9][0-9]*\]$/.test(value.occurrenceLocator.slice(value.ownerIdentifier.length + 1))) {
    throw new Error('Invalid independent audit footnote scope');
  }
  // Bind the physical ref slot to the independently emitted element path.
  const slots = [...value.occurrenceLocator.matchAll(/\[([1-9][0-9]*)\]/g)].map(m => Number(m[1]) - 1);
  if (slots.length !== value.contentPath.length + 1 || slots.at(-1) !== 0 ||
      value.contentPath.some((slot,i) => slot !== slots[i])) throw new Error('Independent audit footnote slot mismatch');
  if (value.profile === 'paragraph-plain' && !/^(?:(?:subsection|paragraph|subparagraph|clause|subclause)\[[1-9][0-9]*\]\/)*content\[[1-9][0-9]*\]\/p\[1\]\/ref\[1\]$/.test(value.occurrenceLocator.slice(value.ownerIdentifier.length+1))) {
    throw new Error('Independent plain paragraph footnote lineage mismatch');
  }
  return value as unknown as AuditFootnote;
}

export function footnotePlan(raw: Buffer, pin: string, scope: { sourceSha: string; edition: string; owners: string[] }): Map<string, AuditFootnote> {
  if (!raw.length || raw.length > 128 * 1024 || sha(raw) !== pin) throw new Error('Audit footnote plan pin mismatch');
  const text = new TextDecoder('utf-8',{fatal:true}).decode(raw);
  const value: unknown = JSON.parse(text);
  if (text !== JSON.stringify(value, null, 2) + '\n') throw new Error('Audit footnote plan is not canonical');
  if (!object(value) || !exact(value,['schemaVersion','sourceSha','edition','rows']) ||
      value.schemaVersion !== 'usct.audit-footnote-plan/v1' || value.sourceSha !== scope.sourceSha || value.edition !== scope.edition ||
      !Array.isArray(value.rows) || !value.rows.length || value.rows.length > scope.owners.length) throw new Error('Audit footnote plan scope mismatch');
  const result = new Map<string, AuditFootnote>();
  for (const item of value.rows) {
    const row = auditFootnote(item);
    if (!scope.owners.includes(row.ownerIdentifier) || result.has(row.ownerIdentifier)) throw new Error('Duplicate or unselected audit footnote owner');
    result.set(row.ownerIdentifier,row);
  }
  return result;
}

export function auditFootnoteProof(scope: AuditFootnote, body: string, edition: string, sourceSha: string) {
  // The source edge/position came from the independent inventory, not the
  // candidate body. The body hash binds only this private diagnostic rendering.
  const proof: SourceFootnoteProof = { owner: scope.publisherId, ownerLocator: scope.ownerIdentifier,
    edition, memberSha256: sourceSha, bodySha256: sha(body),
    occurrences: [{ noteId: scope.noteId, locator: scope.occurrenceLocator }],
    edges: [{ id: scope.noteId, marker: scope.marker, count: 1 }] };
  return { proof, pinned: { edition, memberSha256: sourceSha, proofSha256: sha(JSON.stringify(proof)) } };
}
