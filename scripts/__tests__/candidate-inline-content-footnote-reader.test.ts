import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { withSourceFootnoteLinks, withSubsectionAnchors } from '../../apps/web/src/lib/anchored-entry.js';
import { projectReviewedContentFootnote } from '../../packages/transformer/src/candidate-inline-content-footnote.js';
import { decodeDetachedOwner } from '../../packages/transformer/src/owned-owner-frame.js';
import { findElements } from '../../packages/transformer/src/xml-utils.js';

const ns = '{http://xml.house.gov/schemas/uslm/1.0}';
const edition = 'PL 999-1'; // Synthetic protocol identity, not an edition or publication assertion.
const sha = (value: string) => createHash('sha256').update(value).digest('hex');
const cases = [
  {
    label: 'A', title: '4', section: '8001', role: 'subsection',
    nativeOwner: 'idSyntheticOwnerA', nativeParent: 'idSyntheticParentA', id: 'fnSyntheticA',
    heading: 'Synthetic owner A', left: 'Alpha begins ', right: ' and alpha continues.',
    definition: 'Alpha footnote body.', credit: 'Alpha source credit.', notes: 'Alpha ordinary notes.',
    memberPin: 'a'.repeat(64),
    bodyPin: '3011067949ccf8ff85c4aa3adf638f111a6f335ea3cc6e5edbe29b1bf864b3f3',
    proofPin: 'b945e9d03e1b06f468fd6bc78d3477fef6829512fb83a41db665711a1962b144',
  },
  {
    label: 'B', title: '52', section: '9001', role: 'paragraph',
    nativeOwner: 'idSyntheticOwnerB', nativeParent: 'idSyntheticParentB', id: 'fnSyntheticB',
    heading: 'Synthetic owner B', left: 'Beta begins ', right: ' and beta continues.',
    definition: 'Beta footnote body.', credit: 'Beta source credit.', notes: 'Beta ordinary notes.',
    memberPin: 'b'.repeat(64),
    bodyPin: '456968f01caa9228ac3b597b5f9695b7e02a5c9e53efe282df1cc5e18011009f',
    proofPin: '968af6b3b42eb2500cd3385e2e6b430357b4ed73dcedd4d3c458bb1257b13162',
  },
] as const;
type Witness = typeof cases[number];
type TextEvent = ['text', string];
type StartEvent = ['start', string, Record<string, string>];
type EndEvent = ['end', string];
type Mark = TextEvent | StartEvent | EndEvent;

const domReadback = String.raw`
from html.parser import HTMLParser
import json, sys

class Fragment(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack=[]
        self.events=[]
    def handle_starttag(self, tag, attrs):
        fields=dict(attrs)
        if tag not in {'article','h1','h2','p','a'} or len(fields)!=len(attrs) or not all(type(v) is str for v in fields.values()):
            raise ValueError
        self.stack.append(tag)
        self.events.append(['start',tag,fields])
    def handle_endtag(self, tag):
        if not self.stack or self.stack.pop()!=tag:
            raise ValueError
        self.events.append(['end',tag])
    def handle_startendtag(self, _tag, _attrs):
        raise ValueError
    def handle_data(self, data):
        if not self.stack or self.stack==['article']:
            if data.strip():
                raise ValueError
            return
        if self.events and self.events[-1][0]=='text':
            self.events[-1][1]+=data
        elif data:
            self.events.append(['text',data])
    def handle_comment(self, _data):
        raise ValueError
    def handle_decl(self, _data):
        raise ValueError
    def handle_pi(self, _data):
        raise ValueError
    def unknown_decl(self, _data):
        raise ValueError

try:
    raw=sys.stdin.buffer.read(8193)
    if not 0<len(raw)<=8192:
        raise ValueError
    f=Fragment()
    f.feed(raw.decode('utf-8'))
    f.close()
    if f.stack or not 0<len(f.events)<=64:
        raise ValueError
    print(json.dumps(f.events,ensure_ascii=False,separators=(',',':')))
except (UnicodeError,ValueError):
    raise SystemExit('Closed synthetic owner fragment refused') from None
`;

function readback(fragment: string): Mark[] {
  const result = spawnSync('python3', ['-I', '-S', '-B', '-c', domReadback], {
    input: fragment, encoding: 'utf8', timeout: 2500, maxBuffer: 16 * 1024,
    env: { PATH: process.env.PATH ?? '/usr/bin:/bin', LC_ALL: 'C.UTF-8' },
  });
  if (result.error) throw result.error;
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
  return JSON.parse(result.stdout) as Mark[];
}

type NativeEvent = unknown[];
function el(role: string, attrs: [string, string][], ...body: NativeEvent[]): NativeEvent[] {
  return [['open', ns + role, attrs], ...body, ['close', ns + role]];
}

function literalElement(nodes: unknown[], role: string): string {
  const matches = findElements(nodes, role);
  if (matches.length !== 1 || Object.keys(matches[0]!.attrs).length || matches[0]!.children.length !== 1) {
    throw new Error('Unexpected synthetic literal role');
  }
  const text = matches[0]!.children[0] as Record<string, unknown>;
  if (Object.keys(text).length !== 1 || typeof text['#text'] !== 'string'
      || !/^[A-Za-z .]+$/.test(text['#text'])) throw new Error('Unexpected synthetic literal slot');
  return text['#text'];
}

function synthetic(w: Witness) {
  const sourceOwner = '/us/usc/t' + w.title + '/s' + w.section; // Canonical synthetic coordinate, never raw UUID.
  const ancestors = [
    ['title', '/us/usc/t' + w.title, 'idSyntheticTitle' + w.label],
    ['chapter', '/us/usc/t' + w.title + '/ch1', 'idSyntheticChapter' + w.label],
  ] as const;
  const events = el('section', [['id', w.nativeOwner], ['identifier', sourceOwner]],
    ...el('heading', [], ['text', w.heading]),
    ...el(w.role, [['id', w.nativeParent]],
      ...el('content', [],
        ['text', w.left],
        ...el('ref', [['class', 'footnoteRef'], ['idref', w.id]], ['text', '1']),
        ...el('note', [['id', w.id], ['type', 'footnote']],
          ...el('num', [], ['text', '1']), ['tail', w.definition]),
        ['tail', w.right])),
    ...el('sourceCredit', [], ['text', w.credit]),
    ...el('notes', [], ...el('note', [], ['text', w.notes])),
  );
  const owner = decodeDetachedOwner(JSON.stringify({
    ownerOrdinal: 0, outcome: 'ordinary',
    context: ancestors.map(([role, id, publisher]) => [ns + role, id, publisher]), events,
  }), { batchOrdinal: 0, ancestors });
  const placement = Object.freeze({
    ownerIdentifier: sourceOwner, publisherId: w.nativeOwner, contentPath: Object.freeze([1, 0]),
    parentPublisherId: w.nativeParent,
  });
  const projected = projectReviewedContentFootnote(owner, placement);
  expect([projected.candidateOnly, projected.releaseEligible, projected.refTail]).toEqual([true, false, null]);
  const [head, ref, tail] = projected.operative;
  const definition = projected.definition;
  const ordinary = findElements(owner.children, 'notes');
  if (ordinary.length !== 1) throw new Error('Missing synthetic ordinary Notes');
  // Narrow synthetic test adapter only, not an alternate Markdown emitter for public owners.
  if ([head.text, tail.text, definition.text].some(s => !/^[A-Za-z .]+$/.test(s))
      || ref.id !== definition.id || ref.marker !== definition.marker) throw new Error('Synthetic slot escaped scope');
  const body = [
    '# ' + literalElement(owner.children, 'heading'),
    head.text + '[' + ref.marker + '](#civic-fn-' + ref.id + ')' + tail.text,
    '## Source Credit', literalElement(owner.children, 'sourceCredit'),
    '## Notes', '[' + definition.marker + '](#civic-fnref-' + definition.id + ') ' + definition.text,
    literalElement(ordinary[0]!.children, 'note'),
  ].join('\n\n');

  // Independently precommitted fixture identities use constant body and proof digests, never the output hash.
  const proof = {
    owner: sourceOwner, bodySha256: w.bodyPin, edition, memberSha256: w.memberPin, ownerLocator: sourceOwner,
    occurrences: [{ noteId: w.id, locator: sourceOwner + '/element/1/element/0/element/0' }],
    edges: [{ id: w.id, count: 1, marker: '1' }],
  };
  const pin = { edition, memberSha256: w.memberPin, proofSha256: w.proofPin };
  expect(sha(body)).toBe(w.bodyPin);
  expect(sha(JSON.stringify(proof))).toBe(w.proofPin);
  return { owner, placement, entry: { sourceOwner, body, rendered: { html: '' } }, proof, pin };
}

function expectedDom(w: Witness): Mark[] {
  const rid = 'civic-fnref-' + w.id, did = 'civic-fn-' + w.id;
  return [
    ['start', 'article', { id: 'synthetic-owner-' + w.label }],
    ['start', 'h1', { id: w.label === 'A' ? 'synthetic-owner-a' : 'synthetic-owner-b' }], ['text', w.heading], ['end', 'h1'],
    ['start', 'p', {}], ['text', w.left],
    ['start', 'a', { id: rid, href: '#' + did, role: 'doc-noteref' }], ['text', '1'], ['end', 'a'],
    ['text', w.right], ['end', 'p'],
    ['start', 'h2', { id: 'source-credit' }], ['text', 'Source Credit'], ['end', 'h2'],
    ['start', 'p', {}], ['text', w.credit], ['end', 'p'],
    ['start', 'h2', { id: 'notes' }], ['text', 'Notes'], ['end', 'h2'],
    ['start', 'p', { id: did, role: 'doc-footnote' }],
    ['start', 'a', { href: '#' + rid, role: 'doc-backlink', 'aria-label': 'Back to reference 1' }],
    ['text', '1'], ['end', 'a'], ['text', ' ' + w.definition], ['end', 'p'],
    ['start', 'p', {}], ['text', w.notes], ['end', 'p'], ['end', 'article'],
  ];
}

function container(w: Witness, html: string) {
  return '<article id="synthetic-owner-' + w.label + '">' + html + '</article>';
}

describe('candidate inline footnote source atoms consumed by the signed reader in synthetic scope', () => {
  it.each(cases)('binds exact synthetic owner $label through source, proof and complete fragment events', async w => {
    const x = synthetic(w);
    const wrong = { ...x.placement, contentPath: [0, 0] };
    expect(() => projectReviewedContentFootnote(x.owner, wrong)).toThrow('operative-ancestry');
    const rendered = await withSourceFootnoteLinks(x.entry, x.proof, x.pin);
    if (!rendered.ok) throw rendered.error;
    const html = rendered.value.rendered.html;
    const oracle = expectedDom(w);
    expect(readback(container(w, html))).toEqual(oracle);
    for (const id of ['civic-fn-' + w.id, 'civic-fnref-' + w.id]) {
      const edge = 'href="#' + id + '"';
      expect(html.split(edge)).toHaveLength(2);
      const wrongEdge = html.replace(edge, 'href="#' + id + '-wrong"');
      const events = readback(container(w, wrongEdge));
      expect(events.filter(e => e[0] === 'text')).toEqual(oracle.filter(e => e[0] === 'text'));
      expect(events).not.toEqual(oracle);
    }
    for (const phrase of [w.right, w.notes]) {
      expect(html.split(phrase)).toHaveLength(2);
      const changed = readback(container(w, html.replace(phrase, '')));
      expect(changed).not.toEqual(oracle);
    }
    const tamperedBody = x.entry.body.replace(w.right, ' and an altered continuation.');
    expect((await withSourceFootnoteLinks({ ...x.entry, body: tamperedBody }, x.proof, x.pin)).ok).toBe(false);
  });

  it('refuses both same-edition cross-owner proofs and leaves the no-proof renderer without roles', async () => {
    const a = synthetic(cases[0]), b = synthetic(cases[1]);
    expect((await withSourceFootnoteLinks(a.entry, b.proof, b.pin)).ok).toBe(false);
    expect((await withSourceFootnoteLinks(b.entry, a.proof, a.pin)).ok).toBe(false);
    const ordinary = await withSubsectionAnchors({ body: '# Ordinary\n\nA paragraph.', rendered: { html: '' } });
    if (!ordinary.ok) throw ordinary.error;
    expect(readback(container(cases[0], ordinary.value.rendered.html))).toEqual([
      ['start', 'article', {id: 'synthetic-owner-A'}], ['start', 'h1', { id: 'ordinary' }],
      ['text', 'Ordinary'], ['end', 'h1'], ['start', 'p', {}], ['text', 'A paragraph.'], ['end', 'p'], ['end', 'article'],
    ]);
  });
});
