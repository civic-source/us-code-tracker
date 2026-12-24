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

/** Opt-in whole-member byte/owner comparison for an invented 11A two-family
 * fixture. This is deliberately a closed candidate-only profile, not an
 * assertion that the publisher member has this shape. The separately pinned
 * native observation establishes one selected role only; no route authority.
 */
export function compareAppendixCourtRuleMember(source: Uint8Array, observedRaw: string, pin: Pin) {
  need(pin.memberName === 'usc11A.xml' && pin.shape === undefined && pin.creditProfile === undefined && Number.isSafeInteger(pin.memberBytes) &&
    pin.memberBytes > 0 && pin.memberBytes <= 1024 * 1024 && source.byteLength === pin.memberBytes &&
    /^[a-f0-9]{64}$/.test(pin.memberSha256) && createHash('sha256').update(source).digest('hex') === pin.memberSha256,
    'Wrong appendix whole-member byte pin');
  const projection = projectObservedPlainCourtRule(observedRaw, pin);
  const observed = JSON.parse(observedRaw) as {
    ancestry: Pick<Native,'qname'|'attrs'>[]; ordinal: number[]; owner: Native;
  };
  const root = parseOrdered(source);
  need(root.length === 1 && root[0]!.name === 'uscDoc', 'Wrong appendix native root');
  const doc = root[0]!;
  const exactAttrs = (el: Entry, want: string[]) =>
    need(Object.keys(el.attrs).sort().join(',') === [...want].sort().join(','), 'Wrong appendix native attributes');
  exactAttrs(doc, ['xmlns','xmlns:dc','xmlns:dcterms']);
  need(doc.attrs.xmlns === USLM && doc.attrs['xmlns:dc'] === 'http://purl.org/dc/elements/1.1/' &&
    doc.attrs['xmlns:dcterms'] === 'http://purl.org/dc/terms/', 'Wrong appendix member namespaces');
  const docs = parts(doc.data);
  need(docs.length === 2 && docs[0]!.name === 'meta' && docs[1]!.name === 'appendix',
    'Wrong appendix member structure');
  const meta = docs[0]!, appendix = docs[1]!;
  exactAttrs(meta, []);
  const metadata = parts(meta.data), metadataNames = [
    'dc:title','dc:type','docNumber','docPublicationName','property','dc:publisher','dcterms:created','dc:creator',
  ];
  need(metadata.length === metadataNames.length && metadata.every((e,i)=>e.name === metadataNames[i]),
    'Wrong appendix publication metadata slots');
  const literal = (el: Entry) => {
    need(el.data.length === 1 && Object.keys(el.data[0]!).length === 1 &&
      typeof el.data[0]!['#text'] === 'string' && el.data[0]!['#text'].length > 0,
      'Wrong plain appendix metadata');
    return el.data[0]!['#text'];
  };
  for (const e of metadata) { exactAttrs(e, e.name === 'property' ? ['role'] : []); literal(e); }
  need(literal(metadata[0]!) === 'Title 11 Appendix' && literal(metadata[1]!) === 'USCTitleAppendix' &&
    literal(metadata[2]!) === '11a' && literal(metadata[3]!) === pin.edition &&
    metadata[4]!.attrs.role === 'is-positive-law' && literal(metadata[4]!) === 'no' &&
    literal(metadata[5]!) === 'OLRC', 'Wrong appendix edition/member identity');
  const titleId = '/us/usc/t11a', uuid = /^id[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
  exactAttrs(appendix, ['id','identifier']);
  need(appendix.attrs.identifier === titleId, 'Wrong appendix owner');
  // Authenticate the complete native identity domain once. This independently
  // rejects duplicate ID/locator and foreign/uppercase aliases even when they
  // occur in an unselected group. No interpreting unknown status or namespaces.
  const ids = new Set<string>(), identifiers = new Set<string>();
  let nodes = 0, ruleNodes = 0;
  const census = (el:Entry, depth:number) => {
    need(++nodes <= 4096 && depth <= 32, 'Appendix member identity census bound');
    scoped(el);
    const structuralNames: Record<string,string> = {
      appendix:'appendix', courtrules:'courtRules', title:'title', courtrule:'courtRule',
    };
    const structural = structuralNames[el.name.toLowerCase()];
    need(structural === undefined || el.name === structural, 'Folded appendix structural alias');
    for (const [k,value] of Object.entries(el.attrs)) {
      const key=k.toLowerCase();
      if (key === 'status') throw new Error('Appendix native status held');
      if (key!=='id'&&key!=='identifier') continue;
      need(k===key && value.length>0 && value.length<=512 && value.trim()===value,
        'Wrong appendix identity alias');
      const set=key==='id'?ids:identifiers, folded=value.toLowerCase();
      need(!set.has(folded) && (key==='id'?uuid.test(value):/^\/us\/usc\/t11a(?:\/[A-Za-z0-9][A-Za-z0-9.-]*)*$/.test(value)),
        'Duplicate or invalid appendix native identity');
      set.add(folded);
    }
    if (el.name==='courtRule') ruleNodes++;
    for(const row of el.data){
      if ('#text' in row) need(Object.keys(row).length===1&&typeof row['#text']==='string','Wrong native text node');
      else census(entry(row),depth+1);
    }
  };
  census(appendix, 0);
  const appendixParts=parts(appendix.data);
  need(appendixParts.length>=4&&appendixParts[0]!.name==='num'&&appendixParts[1]!.name==='heading'&&
    appendixParts.slice(2).every(e=>e.name==='courtRules'), 'Wrong appendix rule-set roster');
  need(appendixParts.length<=18, 'Appendix rule-set roster bound');
  // Native observation tail is the text following the selected owner in its
  // actual parent, not the owner's interior closing text. The existing role
  // projector requires null: even whitespace after that element is held.
  const followingText = (parent:Entry, position:number):string|null => {
    let elementPosition=0,found=false,tail:string|null=null;
    for(const row of parent.data){
      if ('#text' in row) {
        if (found) {
          const value=row['#text'];
          need(typeof value==='string', 'Wrong selected owner parent text');
          tail=(tail??'')+value;
        }
      } else {
        if (found) break;
        found=++elementPosition===position;
      }
    }
    need(found, 'Wrong selected owner parent position');
    return tail;
  };
  const selected: {parts:Entry[];ordinal:number[];parentTail:string|null}[]=[];
  let accounted=0;
  for(let gi=2;gi<appendixParts.length;gi++){
    const group=appendixParts[gi]!;
    exactAttrs(group,['id','identifier']);
    const groupId=group.attrs.identifier;
    need(typeof groupId==='string'&&new RegExp('^'+titleId+'/courtRules/[A-Za-z][A-Za-z0-9-]*$').test(groupId),
      'Wrong appendix rule-set identity');
    const titles=parts(group.data);
    need(titles.length>=1&&titles.length<=16&&titles.every(e=>e.name==='title'), 'Wrong appendix title roster');
    for(const [ti,title] of titles.entries()){
      exactAttrs(title,['id','identifier']);
      need(typeof title.attrs.identifier==='string'&&title.attrs.identifier.startsWith(groupId+'/')&&
        /^[A-Za-z0-9][A-Za-z0-9.-]*$/.test(title.attrs.identifier.slice(groupId.length+1)), 'Wrong appendix title family');
      const rules=parts(title.data);
      need(rules.length>=3&&rules[0]!.name==='num'&&rules[1]!.name==='heading'&&
        rules.slice(2).every(e=>e.name==='courtRule'), 'Wrong appendix rule roster');
      for(let ri=2;ri<rules.length;ri++){
        const owner=rules[ri]!,number=parts(owner.data)[0];
        need(number?.name==='num'&&typeof number.attrs.value==='string'&&/^[0-9]+$/.test(number.attrs.value)&&
          owner.attrs.id&&owner.attrs.identifier===groupId+'/rule'+number.attrs.value,
          'Wrong appendix rule-set owner identity');
        accounted++;
        const ordinal=[2,gi+1,ti+1,ri+1];
        if(equal(ordinal,observed.ordinal))selected.push({parts:[appendix,group,title,owner],ordinal,parentTail:followingText(title,ri+1)});
      }
    }
  }
  need(accounted===ruleNodes&&selected.length===1, 'Wrong selected appendix owner coordinate');
  const chosen=selected[0]!;
  need(equal(chosen.parts.map(scoped),observed.ancestry), 'Crossed appendix rule-set ancestry');
  const actual=native(chosen.parts[3]!,{count:0});
  need(chosen.parentTail===null&&observed.owner.tail===null&&equal(actual,observed.owner), 'Wrong selected appendix native observation');
  return {scope:'appendix-invented-whole-member-owner-only' as const, wholeMemberBytePinVerified:true as const,
    allOwnersQualified:false as const, sourceRoleAuthority:false as const, routeAuthority:false as const,
    releaseEligible:false as const, ruleOwnerCount:accounted, projection};
}
