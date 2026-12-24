import type { findElements } from './xml-utils.js';

type Element = ReturnType<typeof findElements>[number];
type Placement = Readonly<{
  ownerIdentifier: string;
  publisherId: string;
  // Zero-based element ordinals, excluding preserve-order text slots.
  contentPath: readonly number[];
  parentPublisherId: string;
}>;

export type ReviewedContentFootnote = Readonly<{
  candidateOnly: true;
  releaseEligible: false;
  operative: readonly [
    Readonly<{ kind: 'text'; text: string }>,
    Readonly<{ kind: 'footnote-reference'; id: string; marker: string }>,
    Readonly<{ kind: 'text'; text: string }>,
  ];
  definition: Readonly<{ kind: 'footnote-definition'; id: string; marker: string; text: string }>;
  refTail: null;
}>;

type Native = { kind: string; attrs: ReadonlyMap<string, string>; children: Array<Native | string> };
const OWNER_ROLES = new Set(['subsection', 'paragraph', 'subparagraph', 'clause', 'subclause']);
const SAFE_ID = /^[A-Za-z][A-Za-z0-9_-]{0,95}$/;
const MAX_NODES = 2048;
const MAX_BYTES = 128 * 1024;
function requireSource(ok: unknown, rule: string): asserts ok {
  if (!ok) throw new Error('Reviewed content footnote held: ' + rule);
}
function plain(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && [Object.prototype, null].includes(Object.getPrototypeOf(value));
}
function own(value: object, key: PropertyKey): unknown {
  const desc = Object.getOwnPropertyDescriptor(value, key);
  requireSource(desc?.enumerable && Object.hasOwn(desc, 'value'), 'native-data-property');
  return desc.value;
}

function parseOwner(owner: Element) {
  const seen = new WeakSet<object>();
  const ids = new Map<string, number>();
  const idrefs = new Map<string, { all: number; typed: number }>();
  let typedRefs = 0, typedDefs = 0, nodes = 0, bytes = 0;
  const claim = (value: object) => {
    requireSource(!seen.has(value) && ++nodes <= MAX_NODES, 'source-walk-bound');
    seen.add(value);
  };
  const scalar = (value: unknown, max: number): string => {
    requireSource(typeof value === 'string' && value.length <= max, 'native-string');
    const width = Buffer.byteLength(value);
    requireSource(width <= max && (bytes += width) <= MAX_BYTES, 'source-byte-bound');
    requireSource(Buffer.from(value, 'utf8').toString('utf8') === value, 'native-unicode');
    return value;
  };
  const parse = (kind: string, attrs: unknown, children: unknown, depth: number): Native => {
    requireSource(depth <= 16 && Array.isArray(children) && children.length <= 512, 'source-walk-bound');
    claim(children);
    const attrsMap = new Map<string, string>();
    if (attrs !== undefined) {
      requireSource(plain(attrs), 'native-attributes');
      claim(attrs);
      const keys = Reflect.ownKeys(attrs);
      requireSource(keys.length <= 64, 'native-attributes');
      for (const key of keys) {
        requireSource(typeof key === 'string' && key.length <= 128
          && /^@_[A-Za-z][A-Za-z0-9-]*$/.test(key) && key.trim() === key, 'native-attributes');
        attrsMap.set(key, scalar(own(attrs, key), 4096));
      }
    }
    const id = attrsMap.get('@_id');
    if (id !== undefined) ids.set(id, (ids.get(id) ?? 0) + 1);
    const typed = attrsMap.get('@_class') === 'footnoteRef';
    if (typed) {
      requireSource(kind === 'ref', 'typed-reference-role');
      typedRefs++;
    }
    if (attrsMap.get('@_type') === 'footnote') {
      requireSource(kind === 'note', 'typed-definition-role');
      typedDefs++;
    }
    const idref = attrsMap.get('@_idref');
    if (idref !== undefined) {
      const count = idrefs.get(idref) ?? { all: 0, typed: 0 };
      count.all++;
      if (typed) count.typed++;
      idrefs.set(idref, count);
    }
    const slots: Array<Native | string> = [];
    for (let i = 0; i < children.length; i++) {
      const node = own(children, i);
      requireSource(plain(node), 'native-node');
      claim(node);
      const keys = Reflect.ownKeys(node);
      if (keys.length === 1 && keys[0] === '#text') {
        const value = scalar(own(node, '#text'), 8192);
        requireSource(value.length > 0, 'literal-slot');
        slots.push(value);
        continue;
      }
      requireSource(keys.length === 1 || keys.length === 2 && keys.includes(':@'), 'native-node-keys');
      const roles = keys.filter(key => key !== ':@');
      const role = roles[0];
      requireSource(roles.length === 1 && typeof role === 'string' && role.length <= 128
        && /^[A-Za-z][A-Za-z0-9-]*$/.test(role) && role.trim() === role, 'native-element-role');
      const props = keys.includes(':@') ? own(node, ':@') : undefined;
      if (keys.includes(':@')) requireSource(props !== undefined, 'native-attributes');
      slots.push(parse(role, props, own(node, role), depth + 1));
    }
    return { kind, attrs: attrsMap, children: slots };
  };
  requireSource(plain(owner) && Reflect.ownKeys(owner).length === 2
    && Object.hasOwn(owner, 'attrs') && Object.hasOwn(owner, 'children'), 'owner-envelope');
  claim(owner);
  const root = parse('section', own(owner, 'attrs'), own(owner, 'children'), 0);
  return { root, ids, idrefs, typedRefs, typedDefs };
}

function literal(value: Native | string | undefined): string {
  requireSource(typeof value === 'string', 'literal-slot');
  return value;
}
function role(value: Native | string | undefined, kind: string): Native {
  requireSource(value !== undefined && typeof value !== 'string' && value.kind === kind, 'native-element-role');
  return value;
}
function attrs(element: Native, names: readonly string[]) {
  requireSource(element.attrs.size === names.length && names.every(name => element.attrs.has(name)), 'native-attributes');
}
function safeId(s: string) {
  return typeof s === 'string' && SAFE_ID.test(s) && s.trim() === s;
}

function parsePlacement(value: unknown, paragraph: boolean | 'plain' = false): Placement {
  requireSource(plain(value) && Reflect.ownKeys(value).length === 4, 'placement-envelope');
  const ownerIdentifier = own(value, 'ownerIdentifier');
  const publisherId = own(value, 'publisherId');
  const parentPublisherId = own(value, 'parentPublisherId');
  const path = own(value, 'contentPath');
  requireSource(typeof publisherId === 'string' && typeof parentPublisherId === 'string'
    && safeId(publisherId) && safeId(parentPublisherId) && (paragraph === 'plain' || (paragraph ? publisherId === parentPublisherId : publisherId !== parentPublisherId))
    && typeof ownerIdentifier === 'string' && ownerIdentifier.length <= 96
    && /^\/us\/usc\/t[1-9][0-9]?\/s[1-9][0-9]*[a-z]?$/.test(ownerIdentifier)
    && ownerIdentifier.trim() === ownerIdentifier, 'owner-scope');
  requireSource(Array.isArray(path), 'placement-array');
  const length: unknown = Object.getOwnPropertyDescriptor(path, 'length')?.value;
  requireSource(typeof length === 'number' && Number.isSafeInteger(length) && length >= 2 && length <= 8
    && Reflect.ownKeys(path).length === length + 1, 'placement-array');
  const contentPath: number[] = [];
  for (let i = 0; i < length; i++) {
    const slot = own(path, i);
    requireSource(typeof slot === 'number' && Number.isSafeInteger(slot) && slot >= 0 && slot <= 511, 'native-slot');
    contentPath.push(slot);
  }
  return { ownerIdentifier, publisherId, parentPublisherId, contentPath };
}

function pairDefinition(refNode: Native | string | undefined, defNode: Native | string | undefined,
  inventory: Pick<ReturnType<typeof parseOwner>, 'ids' | 'idrefs' | 'typedRefs' | 'typedDefs'>,
  expected: Placement) {
  const { ids, idrefs, typedRefs, typedDefs } = inventory;
  const ref = role(refNode, 'ref'), note = role(defNode, 'note');
  attrs(ref, ['@_class', '@_idref']);
  attrs(note, ['@_id', '@_type']);
  const id = note.attrs.get('@_id') ?? '';
  requireSource(safeId(id) && id !== expected.publisherId && id !== expected.parentPublisherId
    && note.attrs.get('@_type') === 'footnote' && ref.attrs.get('@_class') === 'footnoteRef'
    && ref.attrs.get('@_idref') === id, 'reference-pair');
  const target = idrefs.get(id);
  requireSource(target?.all === 1 && target.typed === 1, 'all-targeting-idrefs');
  requireSource(ids.get(id) === 1 && typedRefs === 1 && typedDefs === 1, 'closed-pair-inventory');
  requireSource(ref.children.length === 1 && note.children.length === 2, 'pair-child-count');
  const marker = literal(ref.children[0]);
  const num = role(note.children[0], 'num');
  attrs(num, []);
  requireSource(/^[0-9]{1,6}$/.test(marker) && marker.trim() === marker && num.children.length === 1
    && literal(num.children[0]) === marker, 'marker');
  const body = literal(note.children[1]);
  requireSource(body.trim(), 'nonblank-authored-tails');
  return { id, marker, body };
}

/**
 * Private single-pair profile for an independently admitted, namespace-checked decoded owner.
 * Descriptor checks reject malformed ordinary data, not hostile JavaScript Proxies.
 * No parser authority, whole-owner substitution, Markdown mutation or physical link grant.
 */
export function projectReviewedContentFootnote(owner: Element, placement: Placement): ReviewedContentFootnote {
  const expected = parsePlacement(placement);
  const { root, ids, idrefs, typedRefs, typedDefs } = parseOwner(owner);
  requireSource(root.attrs.get('@_identifier') === expected.ownerIdentifier
    && root.attrs.get('@_id') === expected.publisherId && !root.attrs.has('@_status'), 'owner-scope');
  requireSource(ids.get(expected.publisherId) === 1 && ids.get(expected.parentPublisherId) === 1, 'unique-owner-and-parent');
  let content = root;
  for (let i = 0; i < expected.contentPath.length; i++) {
    const children = content.children.filter((entry): entry is Native => typeof entry !== 'string');
    const next = children[expected.contentPath[i]!];
    requireSource(next, 'native-slot');
    if (i === expected.contentPath.length - 1) {
      requireSource(content.attrs.get('@_id') === expected.parentPublisherId && next.kind === 'content', 'content-placement');
    } else {
      requireSource(OWNER_ROLES.has(next.kind), 'operative-ancestry');
    }
    content = next;
  }

  attrs(content, []);
  requireSource(content.children.length === 4, 'content-slot-count');
  const [head, refNode, defNode, tail] = content.children;
  const { id, marker, body } = pairDefinition(refNode, defNode, { ids, idrefs, typedRefs, typedDefs }, expected);
  const after = literal(tail);
  requireSource(after.trim(), 'nonblank-authored-tails');
  return {
    candidateOnly: true, releaseEligible: false, refTail: null,
    operative: [{ kind: 'text', text: literal(head) },
      { kind: 'footnote-reference', id, marker }, { kind: 'text', text: after }],
    definition: { kind: 'footnote-definition', id, marker, text: body },
  };
}


type TextAtom = Readonly<{ kind: 'text'; text: string }>;
type RefAtom = Readonly<{ kind: 'footnote-reference'; id: string; marker: string }>;
type DateAtom = Readonly<{ kind: 'date'; date: string; text: string }>;
type StatAtom = Readonly<{ kind: 'citation'; locator: string; text: string }>;
export type ReviewedParagraphFootnote = Readonly<{
  candidateOnly: true;
  releaseEligible: false;
  operative: readonly [TextAtom, RefAtom, TextAtom, DateAtom, TextAtom, StatAtom, TextAtom];
  definition: ReviewedContentFootnote['definition'];
  refTail: null;
}>;

function xmlWhitespace(value: Native | string): boolean {
  return typeof value === 'string' && /^[ \t\r\n]*$/.test(value);
}
function strictDate(value: string): boolean {
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value) || value.startsWith('0000')) return false;
  const dt = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(dt.getTime()) && dt.toISOString().slice(0, 10) === value;
}

/** One direct section-content paragraph with an adjacent footnote pair and native
 * authored date/Stat siblings. Explicit independent placement required; no
 * normalization, Markdown, link authority or alternative guessed geometry. */
export function projectReviewedParagraphFootnote(owner: Element, placement: Placement): ReviewedParagraphFootnote {
  const expected = parsePlacement(placement, true);
  const inventory = parseOwner(owner);
  const { root, ids } = inventory;
  requireSource(root.attrs.get('@_identifier') === expected.ownerIdentifier
    && root.attrs.get('@_id') === expected.publisherId && !root.attrs.has('@_status')
    && ids.get(expected.publisherId) === 1 && expected.contentPath.length === 2, 'owner-scope');
  const content = role(root.children.filter((e): e is Native => typeof e !== 'string')[expected.contentPath[0]!], 'content');
  attrs(content, []);
  const paragraph = role(content.children.filter((e): e is Native => typeof e !== 'string')[expected.contentPath[1]!], 'p');
  requireSource(content.children.every(e => e === paragraph || xmlWhitespace(e)), 'single-native-paragraph');
  attrs(paragraph, ['@_class', '@_style']);
  requireSource(paragraph.attrs.get('@_class') === 'indent0' && paragraph.attrs.get('@_style') === '-uslm-lc:I11'
    && paragraph.children.length === 8, 'paragraph-shape');
  const [head, refNode, defNode, afterNote, dateNode, afterDate, statNode, tail] = paragraph.children;
  const { id, marker, body } = pairDefinition(refNode, defNode, inventory, expected);
  const date = role(dateNode, 'date'), stat = role(statNode, 'ref');
  attrs(date, ['@_date']); attrs(stat, ['@_href']);
  const dateValue = date.attrs.get('@_date') ?? '', locator = stat.attrs.get('@_href') ?? '';
  requireSource(strictDate(dateValue) && locator.startsWith('/us/stat/') && /^[1-9][0-9]{0,5}[/][1-9][0-9]{0,5}$/.test(locator.slice(9))
    && date.children.length === 1 && stat.children.length === 1, 'native-date-stat-shape');
  const dateText = literal(date.children[0]), statText = literal(stat.children[0]);
  requireSource(dateText.trim() && statText.trim() && literal(afterNote).trim() && literal(tail).trim(), 'nonblank-authored-tails');
  return { candidateOnly: true, releaseEligible: false, refTail: null,
    operative: [{ kind: 'text', text: literal(head) }, { kind: 'footnote-reference', id, marker },
      { kind: 'text', text: literal(afterNote) }, { kind: 'date', date: dateValue, text: dateText },
      { kind: 'text', text: literal(afterDate) }, { kind: 'citation', locator, text: statText },
      { kind: 'text', text: literal(tail) }], definition: { kind: 'footnote-definition', id, marker, text: body } };
}

/** One native content/p pair, direct or beneath existing structural owners.
 * Existing source-walk caps and independent ET scope are mandatory. */
export function projectReviewedPlainParagraphFootnote(owner: Element, placement: Placement): ReviewedContentFootnote {
  const expected = parsePlacement(placement, 'plain');
  const inventory = parseOwner(owner);
  const {root, ids} = inventory;
  const noStatus=(node:Native)=>![...node.attrs.keys()].some(key=>key.toLowerCase()==='@_status');
  const noIdentityAlias=(node:Native)=>![...node.attrs.keys()].some(key=>['@_id','@_identifier'].includes(key.toLowerCase()) && key!==key.toLowerCase());
  requireSource(root.attrs.get('@_identifier')===expected.ownerIdentifier && root.attrs.get('@_id')===expected.publisherId
    && noStatus(root) && noIdentityAlias(root) && ids.get(expected.publisherId)===1 && ids.get(expected.parentPublisherId)===1
    && (expected.publisherId===expected.parentPublisherId)===(expected.contentPath.length===2), 'owner-scope');
  // Mixed repair families and nested section owners are held, not composed.
  function plainOwner(node:Native):void {
    for(const child of node.children) if(typeof child!=='string'){
      requireSource(!['table','signature','item','subitem','subdivision','section'].includes(child.kind),'plain-paragraph-mixed-role');
      plainOwner(child);
    }
  }
  plainOwner(root);
  let containing=root;
  for(const slot of expected.contentPath.slice(0,-2)){
    const next=containing.children.filter((entry):entry is Native=>typeof entry!=='string')[slot];
    requireSource(next && OWNER_ROLES.has(next.kind) && noStatus(next) && noIdentityAlias(next),'operative-ancestry');
    containing=next;
  }
  requireSource(containing.attrs.get('@_id')===expected.parentPublisherId
    && containing.children.filter(e=>typeof e!=='string' && ['content','chapeau'].includes(e.kind)).length===1,'content-placement');
  const content=role(containing.children.filter((entry):entry is Native=>typeof entry!=='string')[expected.contentPath.at(-2)!],'content');
  attrs(content,[]);
  const paragraph=role(content.children.filter((entry):entry is Native=>typeof entry!=='string')[expected.contentPath.at(-1)!],'p');
  requireSource(content.children.every(e=>e===paragraph||xmlWhitespace(e)), 'single-native-paragraph');
  if(paragraph.attrs.size) {
    attrs(paragraph,['@_class','@_style']);
    requireSource(paragraph.attrs.get('@_class')==='indent0' && paragraph.attrs.get('@_style')==='-uslm-lc:I11','paragraph-shape');
  }
  requireSource(paragraph.children.length===4,'paragraph-shape');
  const [head,refNode,defNode,tail]=paragraph.children;
  const {id,marker,body}=pairDefinition(refNode,defNode,inventory,expected);
  const before=literal(head),after=literal(tail);
  requireSource(before.trim() && after.trim(),'nonblank-authored-tails');
  return {candidateOnly:true,releaseEligible:false,refTail:null,operative:[
    {kind:'text',text:before},{kind:'footnote-reference',id,marker},{kind:'text',text:after}],
    definition:{kind:'footnote-definition',id,marker,text:body}};
}
