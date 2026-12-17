/** Candidate-only ordered editorial blocks; the legacy XML projector is unchanged. */
import { createHash } from 'node:crypto';
import type { CandidateNoteRun } from './candidate-typed-notes.js';

// The ordered Amendments issuer never admits the complete-Notes quote atom.
type Run = Extract<CandidateNoteRun, { kind: 'text' | 'date' | 'locator' }> | { kind: 'em'; text: string };
type Identity = { edition: string; memberSha256: string; owner: string; identifier: string; wrapper: string; note: string };
export type OrderedAmendments = Identity & {
  topic: 'amendments'; heading: string; paragraphs: Run[][];
};
export type OrderedAmendmentsProof = Identity & { artifactSha256: string };
const uuid = /^id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const digest = /^[0-9a-f]{64}$/;
function need(ok: unknown, label: string): asserts ok {
  if (!ok) throw Error('ordered amendments: ' + label);
}
function exact(x: unknown, keys: string[]): asserts x is Record<string, unknown> {
  need(x !== null && typeof x === 'object' && !Array.isArray(x)
    && Object.keys(x).length === keys.length && keys.every(k => Object.hasOwn(x, k)), 'unknown fields');
}
function safeLiteralCharacters(value: string): boolean {
  for (const c of value) {
    const cp = c.codePointAt(0)!;
    if (cp < 9 || cp === 11 || cp === 12 || (cp >= 14 && cp <= 31)
      || cp === 127 || (cp >= 0xd800 && cp <= 0xdfff)) return false;
  }
  return true;
}
function literal(v: unknown, limit: number): asserts v is string {
  need(typeof v === 'string' && v.length > 0 && v.length <= limit
    && safeLiteralCharacters(v), 'literal bounds');
}
/** Caller must pin independently authorized proof fields and raw artifact SHA, not re-sign input. */
export function admitOrderedAmendments(raw: Uint8Array, proof: OrderedAmendmentsProof): OrderedAmendments {
  const identity = ['edition','memberSha256','owner','identifier','wrapper','note'] as const;
  need(raw.byteLength > 0 && raw.byteLength <= 192 * 1024 && digest.test(proof.artifactSha256)
    && createHash('sha256').update(raw).digest('hex') === proof.artifactSha256, 'artifact pin');
  const text = new TextDecoder('utf-8', {fatal:true,ignoreBOM:true}).decode(raw);
  const v: unknown = JSON.parse(text);
  exact(v,[...identity,'topic','heading','paragraphs']);
  // Compact JSON, field order supplied by independently approved issuer; no duplicates or alternate encodings.
  need(JSON.stringify(v) === text,'noncanonical JSON encoding');
  for (const key of identity) {
    literal(v[key],128);
    need(v[key] === proof[key],'identity ' + key);
  }
  need(/^PL [0-9]{1,4}-[0-9]{1,5}$/.test(proof.edition) && digest.test(proof.memberSha256)
    && /^\/us\/usc\/t[0-9]+\/s[0-9a-z]+$/.test(proof.identifier)
    && [proof.owner,proof.wrapper,proof.note].every(x => uuid.test(x))
    && new Set([proof.owner,proof.wrapper,proof.note]).size === 3, 'source identity');
  need(v.topic === 'amendments','note topic');
  literal(v.heading,256);
  need(v.heading.trim(),'blank heading');
  need(Array.isArray(v.paragraphs) && v.paragraphs.length >= 1 && v.paragraphs.length <= 256,'paragraph count');
  let count=0;
  for (const p of v.paragraphs) {
    need(Array.isArray(p) && p.length >= 1 && p.length <= 32,'paragraph runs');
    let visible=false;
    for (const r of p) {
      need(++count <= 4096 && r && typeof r === 'object' && !Array.isArray(r),'run envelope');
      const kind: unknown = r.kind;
      if (kind === 'locator') {
        exact(r,['kind','locator','text']);
        literal(r.locator,128);
        need(/^\/us\/(?:usc|pl)(?:\/[a-zA-Z0-9–-]+){2,12}$/.test(r.locator),'inert locator profile');
      } else if (kind === 'date') {
        exact(r,['kind','iso','text']);
        literal(r.iso,10);
        const epoch=Date.parse(r.iso);
        need(/^\d{4}-\d{2}-\d{2}$/.test(r.iso) && Number.isFinite(epoch)
          && new Date(epoch).toISOString().slice(0,10)===r.iso,'date form');
      } else {
        need(kind==='text' || kind==='em','inline role');
        exact(r,['kind','text']);
      }
      literal(r.text,4096);
      visible ||= Boolean(r.text.trim());
    }
    need(visible,'blank paragraph');
  }
  return v as OrderedAmendments;
}
