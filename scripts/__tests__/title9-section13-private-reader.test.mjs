import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { decodeDetachedOwner } from '../../packages/transformer/src/owned-owner-frame.js';
import { projectOrderedNotesChildren } from '../../packages/transformer/src/candidate-typed-notes.js';
import { verifyStaticReader } from './private-single-reader-test-support.mjs';

// OLRC PL 119-162 except 119-155. Two compact private test fixtures; not route or release authority.
// The detached native frame came from the independently checked physical owner [6,16],
// within-chapter ordinal 12. This regression does not repeat archive/coordinate verification.
const memberSha256 = '3745b8ab3e76a6e7626c9000abd8c2471954fb62f75da80b06eaa231640e6b58';
const owner = 'id7ca310b8-76cd-11f0-b8ae-e369934592a4';
const identifier = '/us/usc/t9/s13';
const wrapper = 'id7ca310bd-76cd-11f0-b8ae-e369934592a4';
const edition = 'pl-119-162not155';
const route = 'statute/title-9/chapter-1/section-13/';
const sha = b => createHash('sha256').update(b).digest('hex');
const hash = o => sha(JSON.stringify(o));
const read = f => readFileSync(new URL('./fixtures/genuine-olrc/' + f, import.meta.url));
const frame = read('title9-section13-detached-frame.json');
const body = read('title9-section13-private-bookmarked-content.json');
const bodyPin = '6961b060c8d607b24a607a76b53cd4c61984c5159877d2b50f13cd575fd2b153';
const notesPin = 'bac26119eded2dd8311198cfad521f02ac3a856ced549713a9b36c155d759ec2';
const role = x => Object.keys(x).find(k => k !== ':@');
const elements = xs => xs.filter(x => role(x) !== '#text');
const only = (xs, k) => {
  const a = xs.filter(x => role(x) === k);
  expect(a).toHaveLength(1);
  return a[0];
};
const t = text => ({ text });
const n = (tag, attrs, ...children) => ({ tag, attrs, children });
const literal = xs => {
  expect(xs.every(x => role(x) === '#text')).toBe(true);
  return xs.map(x => x['#text']).join('');
};

function materialize() {
  expect(frame.length).toBe(5693);
  expect(sha(frame)).toBe('80d3f75b0394f49414fe0bb3d657ac2928ebfb537c4b649350f986c734dfb851');
  expect(body.length).toBe(2955);
  expect(sha(body)).toBe(bodyPin);
  const source = decodeDetachedOwner(frame.toString('utf8'), { batchOrdinal: 12, ancestors: [
    ['title', '/us/usc/t9', 'id7c9e5670-76cd-11f0-b8ae-e369934592a4'],
    ['chapter', '/us/usc/t9/ch1', 'id7c9e567c-76cd-11f0-b8ae-e369934592a4'],
  ] });
  expect(source.attrs['@_id']).toBe(owner);
  expect(source.attrs['@_identifier']).toBe(identifier);
  const content = JSON.parse(body);
  const label = literal(only(source.children, 'heading').heading).replace(/^ +| +$/g, '');
  const selected = { role: 'statute', owner, identifier, memberSha256, label };
  const common = { edition, memberSha256, owner, identifier, route };
  const profile = 'private-single-owner-mixed-notes-v1';
  return { source, input: { approvedRoutes: { [route]: { ...selected, externalHrefs: [] } },
    base: '/us-code-tracker/', content, edition, route, selected },
  policy: { ...common, profile, contentSha256: bodyPin, notesPosition: 4, notesWrapper: wrapper, notesLaneSha256: notesPin },
  grant: { ...common, profile, position: 4, wrapper, notesLaneSha256: notesPin } };
}

function checkRoles(source, content) {
  const [num, heading, lead, ...rest] = elements(source.children);
  expect([num, heading, lead, ...rest].map(role))
    .toEqual(['num','heading','chapeau','subsection','subsection','subsection','sourceCredit','notes']);
  // Whole detached-frame pin covers formatting-only XML head/tails. The projected
  // model comparison also closes every authored character and opaque locator.
  const items = rest.slice(0, 3).map((s, i) => {
    const [label, carrier] = elements(s.subsection);
    expect(elements(s.subsection).map(role)).toEqual(['num','content']);
    const letter = 'abc'[i];
    expect(label[':@']['@_value']).toBe(letter);
    expect(literal(label.num)).toBe('(' + letter + ')');
    expect(s[':@']['@_identifier']).toBe(identifier + '/' + letter);
    const sourceId = ['id7ca310b9-76cd-11f0-b8ae-e369934592a4',
      'id7ca310ba-76cd-11f0-b8ae-e369934592a4','id7ca310bb-76cd-11f0-b8ae-e369934592a4'][i];
    expect(s[':@']['@_id']).toBe(sourceId);
    const ps = elements(carrier.content);
    expect(ps.map(role)).toEqual(i === 2 ? ['p','p'] : []);
    const head = carrier.content.slice(0, ps.length ? carrier.content.indexOf(ps[0]) : undefined);
    const children = [n('strong', {}, t(literal(label.num)))];
    if (literal(head).trim()) children.push(n('p', {}, t(literal(head))));
    for (const p of ps) children.push(n('p', {}, t(literal(p.p))));
    return n('li', { id: 'subsec-' + letter }, ...children);
  });
  const credit = rest[3];
  expect(credit.sourceCredit.map(role)).toEqual(['#text','ref','#text','ref','#text']);
  const creditRuns = credit.sourceCredit.map(x => role(x) === '#text' ? t(x['#text'])
    : n('span', { 'data-source-locator': x[':@']['@_href'] }, t(literal(x.ref))));
  const c = n('div', { id: credit[':@']['@_id'], 'data-editorial-lane': 'credit', 'data-pagefind-ignore': 'all' },
    n('p', {}, ...creditRuns));
  const projected = projectOrderedNotesChildren(source.children, true);
  const notes = projected.notes.map(({ paragraph, ...g }) => ({ ...g, paragraphs: [paragraph] }));
  expect(hash({ wrapper: projected.wrapper, notes })).toBe('601a2c4db636fd9b6feec82e520ae7feb9d08e1ba97986a53d0e94af4b3a0b8a');
  expect(projected.wrapper).toBe(wrapper);
  expect(projected.notes).toHaveLength(1);
  const g = projected.notes[0];
  expect(g.topic).toBe('derivation');
  const nr = g.paragraph.map(a => a.kind === 'text' ? t(a.text)
    : n('span', { 'data-source-locator': a.locator }, t(a.text)));
  const d = n('div', { 'data-editorial-lane': 'notes', 'data-pagefind-ignore': 'all' },
    n('h2', { id: 'notes' }, t('Notes')),
    n('div', { id: wrapper, 'data-editorial-notes': '', 'data-pagefind-ignore': '' },
      n('div', { id: g.id, 'data-note-topic': 'derivation' }, n('h3', {}, t(g.heading.text)), n('p', {}, ...nr))));
  expect(hash(d)).toBe(notesPin);
  expect(content).toEqual([
    n('h1', {}, t(literal(num.num)), t(' '), t(literal(heading.heading))),
    n('p', {}, t(literal(lead.chapeau))),
    n('ol', { style: 'list-style: none' }, ...items), c, d,
  ]);
}

test('binds genuine Title 9 §13 role text, locators, tails and native bookmark order', () => {
  const {source, input} = materialize();
  checkRoles(source, input.content);
  const wrong = structuredClone(input.content);
  [wrong[2].children[0].attrs.id, wrong[2].children[1].attrs.id] =
    [wrong[2].children[1].attrs.id, wrong[2].children[0].attrs.id];
  expect(() => checkRoles(source, wrong)).toThrow();
  const changed = structuredClone(source);
  only(changed.children, 'sourceCredit').sourceCredit[1][':@']['@_href'] = '/us/act/2000-01-01/ch999';
  expect(() => checkRoles(changed, input.content)).toThrow();
});

test('renders exactly the three private section 13 bookmarks without search or public authority', () => {
  const prepared = materialize();
  checkRoles(prepared.source, prepared.input.content);
  const html = verifyStaticReader(prepared, { relative: route.slice(0, -1), size: 2981,
    digest: '1b578d30cdeba0bc3286019defe4cd0f244d0a58d4401457dc0a4e9e90508f56' }).toString('utf8');
  expect([...html.matchAll(/<li id="(subsec-[abc])">/g)].map(m => m[1])).toEqual(['subsec-a','subsec-b','subsec-c']);
}, 35_000);
