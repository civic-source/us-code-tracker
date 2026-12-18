import { createHash } from 'node:crypto';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { projectObservedPlainCourtRule } from './candidate-observed-court-rule.js';

const USLM = 'http://xml.house.gov/schemas/uslm/1.0';
type Attrs = Record<string, string>;
type Ordered = Record<string, unknown>;
type Entry = { name: string; attrs: Attrs; data: Ordered[] };
type Native = { qname: string; attrs: Attrs; children: Native[]; text: string|null; tail: string|null };
type Pin = Parameters<typeof projectObservedPlainCourtRule>[1] & { memberBytes: number };

function need(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}

function entry(row: Ordered): Entry {
  const keys = Object.keys(row).filter(key => key !== ':@');
  const name = keys[0];
  need(keys.length === 1 && name && Array.isArray(row[name]), 'Unexpected ordered XML element');
  const attributes = row[':@'] ?? {};
  need(attributes !== null && typeof attributes === 'object' && !Array.isArray(attributes),
    'Unexpected ordered XML attributes');
  const attrs = Object.fromEntries(Object.entries(attributes).map(([key, value]) => {
    need(key.startsWith('@_') && typeof value === 'string', 'Unexpected ordered XML attribute');
    return [key.slice(2), value];
  }));
  return { name, attrs, data: row[name] as Ordered[] };
}

function parts(rows: Ordered[]): Entry[] {
  return rows.flatMap(row => {
    if ('#text' in row) {
      need(Object.keys(row).length === 1 && typeof row['#text'] === 'string' &&
        /^[\t\r\n ]*$/.test(row['#text']), 'Unexpected structural XML text');
      return [];
    }
    return [entry(row)];
  });
}

function named(rows: Entry[], name: string): Entry {
  const matches = rows.filter(row => row.name === name);
  const match = matches[0];
  need(matches.length === 1 && match, 'Expected exactly one publisher ' + name);
  return match;
}

function scoped(el: Entry) {
  need(/^[A-Za-z][A-Za-z0-9]*$/.test(el.name) &&
    Object.keys(el.attrs).every(key => key !== 'xmlns' && !key.includes(':')), 'Unexpected scoped XML namespace');
  return { qname: '{' + USLM + '}' + el.name, attrs: el.attrs };
}

function native(el: Entry, budget: { count: number }, depth = 0): Native {
  need(depth <= 8 && ++budget.count <= 128, 'Court-rule native observation bound');
  const out: Native = { ...scoped(el), children: [], text: null, tail: null };
  let previous: Native | undefined;
  for (const row of el.data) {
    if ('#text' in row) {
      need(Object.keys(row).length === 1 && typeof row['#text'] === 'string', 'Unexpected court-rule XML text');
      const value = row['#text'];
      if (previous) previous.tail = (previous.tail ?? '') + value;
      else out.text = (out.text ?? '') + value;
    } else {
      previous = native(entry(row), budget, depth + 1);
      out.children.push(previous);
    }
  }
  return out;
}

function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object' ||
      Array.isArray(a) !== Array.isArray(b)) return false;
  const x = Object.entries(a), y = Object.entries(b);
  return x.length === y.length && x.every(([k, v]) => Object.hasOwn(b, k) && equal(v, (b as Ordered)[k]));
}

function parseOrdered(bytes: Uint8Array): Entry[] {
  const xml = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  need(!/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml) && XMLValidator.validate(xml) === true,
    'Unapproved appendix XML grammar');
  // Same preserve-order options as the existing 50A projector. Whitespace must
  // survive parsing; parent-interior text and child following text differ.
  const parser = new XMLParser({ preserveOrder: true, ignoreAttributes: false, parseTagValue: false,
    trimValues: false, ignoreDeclaration: true, ignorePiTags: true });
  return parts(parser.parse(xml) as Ordered[]);
}

type FragmentPin = Pin & {
  inheritedDefaultNamespace: typeof USLM;
  start: number;
  end: number;
  fragmentSha256: string;
};

/** A lexical fixture only. Does not establish raw member provenance or use the whole-member entry. */
export function compareAppendixCourtRuleFragment(fragment: Uint8Array, observedRaw: string, pin: FragmentPin) {
  need(pin.inheritedDefaultNamespace === USLM && Number.isSafeInteger(pin.start) && pin.start >= 0 &&
    Number.isSafeInteger(pin.end) && Number.isSafeInteger(pin.memberBytes) && pin.end <= pin.memberBytes &&
    pin.end - pin.start === fragment.byteLength && fragment.byteLength > 0 &&
    fragment.byteLength <= 16_384 && /^[a-f0-9]{64}$/.test(pin.fragmentSha256),
    'Wrong court-rule fragment scope');
  const raw = Buffer.from(fragment);
  need(createHash('sha256').update(raw).digest('hex') === pin.fragmentSha256,
    'Wrong exact court-rule fragment bytes');
  const projection = projectObservedPlainCourtRule(observedRaw, {
    edition: pin.edition, memberName: pin.memberName, memberSha256: pin.memberSha256,
    observationSha256: pin.observationSha256,
  });
  const tree = parseOrdered(raw);
  need(tree.length === 1, 'Wrong court-rule fragment envelope');
  // Fragment has no namespace declarations of its own. The native mapper
  // rejects declarations and qualified element/attribute names at every node.
  const actual = native(named(tree, 'courtRule'), { count: 0 });
  const expected = (JSON.parse(observedRaw) as { owner: Native }).owner;
  need(expected.tail === null && equal(actual, expected),
    'Court-rule fragment differs from the independent native tree');
  return { scope: 'appendix-court-rule-fragment-only' as const, wholeMemberVerified: false as const, projection };
}
