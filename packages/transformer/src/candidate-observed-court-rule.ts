import { createHash } from 'node:crypto';

const USLM = '{http://xml.house.gov/schemas/uslm/1.0}';
const UUID = /^id[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const SHA = /^[0-9a-f]{64}$/;
type Attrs = Record<string, string>;
type Native = { qname: string; attrs: Attrs; children: Native[]; text: string|null; tail: string|null };
type Content = { text: string } | { tag: string; attrs: Attrs; children: Content[] };
type Pin = {
  edition: `Online@${number}-${number}`; memberName: string; memberSha256: string;
  observationSha256: string;
};

function need(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}

const node = (tag: string, attrs: Attrs, ...children: Content[]): Content => ({ tag, attrs, children });
const text = (value: string): Content => ({ text: value });

/** Private candidate only. Input is a decoded, separately authenticated native observation, not XML bytes. */
export function projectObservedPlainCourtRule(raw: string, pin: Pin) {
  need(/^Online@[1-9]\d{1,2}-[1-9]\d*$/.test(pin.edition) &&
    /^usc\d{2}[aA]\.xml$/.test(pin.memberName) && SHA.test(pin.memberSha256) &&
    SHA.test(pin.observationSha256) && Buffer.byteLength(raw) <= 16_384 &&
    createHash('sha256').update(raw, 'utf8').digest('hex') === pin.observationSha256,
    'Unbound court-rule source observation');
  const observed = JSON.parse(raw) as {
    admitted: false; ancestry: Pick<Native, 'qname' | 'attrs'>[]; ordinal: number[]; owner: Native;
  };
  need(observed.admitted === false && observed.ordinal.length === 4 &&
    observed.ordinal.every(n => Number.isInteger(n) && n > 0), 'Wrong court-rule source placement');
  const [appendix, rules, title, ancestryOwner] = observed.ancestry;
  const owner = observed.owner;
  const titleId = '/us/usc/t' + pin.memberName.slice(3, -4).replace(/^0/, '').toLowerCase();
  need(observed.ancestry.length === 4 && appendix?.qname === USLM + 'appendix' &&
    rules?.qname === USLM + 'courtRules' && title?.qname === USLM + 'title' &&
    ancestryOwner?.qname === USLM + 'courtRule' &&
    appendix.attrs.identifier === titleId &&
    rules.attrs.identifier?.startsWith(titleId + '/courtRules/') &&
    title.attrs.identifier?.startsWith(rules.attrs.identifier + '/') &&
    ancestryOwner.attrs.identifier === owner.attrs.identifier &&
    ancestryOwner.attrs.id === owner.attrs.id &&
    owner.attrs.identifier?.startsWith(rules.attrs.identifier + '/rule'),
    'Wrong court-rule source ancestry');
  const ids = new Set<string>();
  const addId = (id: string | undefined) => {
    need(id && UUID.test(id) && !ids.has(id), 'Invalid or reused native court-rule owner ID');
    ids.add(id);
    return id;
  };
  addId(appendix.attrs.id); addId(rules.attrs.id); const contextOwner = addId(title.attrs.id);
  const publisherId = addId(owner.attrs.id);
  const identifier = owner.attrs.identifier;
  need(identifier, 'Missing court-rule source identifier');

  const check = (n: Native | undefined, name: string, keys: string[], tail: string|null) => {
    need(n && n.qname === USLM + name &&
      Object.keys(n.attrs).sort().join(' ') === [...keys].sort().join(' ') && n.tail === tail &&
      Array.isArray(n.children), 'Unsupported native court-rule ' + name + ' shape');
    return n;
  };
  const leaf = (n: Native | undefined, name: string, keys: string[], tail: string|null) => {
    const item = check(n, name, keys, tail);
    need(item.children.length === 0 && typeof item.text === 'string' && item.text.trim(),
      'Unsupported native court-rule leaf ' + name);
    return item.text as string;
  };
  check(owner, 'courtRule', ['id','identifier','style'], null);
  need(owner.text === null && owner.children.length === 5, 'Unsupported native court-rule slots');
  const [num, heading, operative, credit, notes] = owner.children;
  const printed = leaf(num, 'num', ['value'], null);
  const caption = leaf(heading, 'heading', [], null);
  need(num && /^[0-9]+$/.test(num.attrs.value ?? '') &&
    identifier === rules.attrs.identifier + '/rule' + num.attrs.value,
    'Wrong court-rule number binding');
  const law = check(operative, 'content', [], null);
  need(law.text === '\n' && law.children.length === 1, 'Unsupported native court-rule operative content');
  const prose = (p: Native|undefined, style: string) => {
    const words = leaf(p, 'p', ['class','style'], '\n');
    need(p?.attrs.class === 'indent0' && p.attrs.style === style, 'Unsupported native court-rule paragraph style');
    return node('p', {}, text(words));
  };
  const signature = check(credit, 'sourceCredit', ['id'], '\n');
  const creditId = addId(signature.attrs.id);
  need(typeof signature.text === 'string' && signature.text.trim() && signature.children.length === 2,
    'Unsupported native court-rule Credit atoms');
  const dates = signature.children.flatMap((item, i) => {
    const tail = i === 0 ? ', eff. ' : '.)';
    const literal = leaf(item, 'date', ['date'], tail);
    const iso = item.attrs.date ?? '';
    const instant = new Date(iso);
    need(/^\d{4}-\d\d-\d\d$/.test(iso) && Number.isFinite(+instant) &&
      instant.toISOString().slice(0, 10) === iso, 'Invalid native court-rule Credit date');
    return [node('time', { datetime: iso }, text(literal)), text(tail)];
  });
  const notesNode = check(notes, 'notes', ['id','type'], '\n');
  const notesWrapper = addId(notesNode.attrs.id);
  need(notesNode.attrs.type === 'uscNote' && notesNode.text === '\n' && notesNode.children.length > 0 &&
    notesNode.children.length <= 8, 'Unsupported native court-rule Notes wrapper');
  const noteIds: string[] = [];
  const sections = notesNode.children.map(item => {
    const note = check(item, 'note', ['id','style','topic'], '\n');
    noteIds.push(addId(note.attrs.id));
    const [head, ...paragraphs] = note.children;
    const titleText = leaf(head, 'heading', ['class'], null);
    need(note.attrs.topic === 'miscellaneous' && note.text === null && head?.attrs.class === 'centered smallCaps' &&
      paragraphs.length > 0 && paragraphs.length <= 8, 'Unsupported native court-rule Notes topic');
    return node('section', {}, node('h3', {}, text(titleText)), ...paragraphs.map(p => prose(p, '-uslm-lc:I21')));
  });
  return {
    candidateOnly: true as const, releaseEligible: false as const,
    source: { ...pin, publisherId, identifier, ordinal: [...observed.ordinal], contextOwner, creditId, notesWrapper, noteIds },
    content: [
      node('h1', {}, text(printed + ' '), text(caption)),
      node('div', { class: 'operative' }, prose(law.children[0], '-uslm-lc:I11')),
      node('p', { class: 'source-credit' }, text(signature.text), ...dates),
      node('aside', { 'data-pagefind-ignore': '', 'aria-labelledby': 'source-notes' },
        node('h2', { id: 'source-notes' }, text('Source notes')), ...sections),
    ],
  };
}
