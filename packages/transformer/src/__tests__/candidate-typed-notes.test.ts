import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { candidateNotesProjectionSha256, projectCandidateNotes } from '../candidate-typed-notes.js';
import type { CandidateNotes } from '../candidate-typed-notes.js';

const OWNER = 'id10000000-0000-0000-0000-000000000001';
const WRAP = 'id10000000-0000-0000-0000-000000000002';
const FIRST = 'id10000000-0000-0000-0000-000000000003';
const SECOND = 'id10000000-0000-0000-0000-000000000004';
const IDENT = '/us/usc/t1/s1';
const EDITION = 'PL 119-154';
const CHAPTER = '/us/usc/t1/ch1';
const CHAPTER_ID = 'id10000000-0000-0000-0000-00000000000c';
const NS = 'http://xml.house.gov/schemas/uslm/1.0';
const sha = (xml: string) => createHash('sha256').update(xml).digest('hex');
const bytes = (xml: string) => new TextEncoder().encode(xml);
const document = (notes: string) => `<uscDoc xmlns="${NS}" identifier="/us/usc/t1"><meta><docPublicationName>Online@119-154</docPublicationName></meta><main><title identifier="/us/usc/t1"><chapter identifier="${CHAPTER}" id="${CHAPTER_ID}"><section id="${OWNER}" identifier="${IDENT}"><num>1</num><heading>Law text is outside this projection</heading><content>Untouched operative text.</content><notes type="uscNote" id="${WRAP}">${notes}</notes></section></chapter></title></main></uscDoc>`;
const cross = `<note style="-uslm-lc:I74" role="crossHeading" topic="statutoryNotes" id="${FIRST}"><heading class="centered"><b>Statutory Notes</b></heading></note>`;
const effective = `<note style="-uslm-lc:I74" topic="effectiveDate" id="${SECOND}"><heading class="centered smallCaps">Effective Date</heading><p style="-uslm-lc:I21" class="indent0">On <date date="2020-02-29">Feb. 29</date>, see <ref href="/us/pl/117/90/s3">the law</ref> and <ref href="/us/usc/t1/s2">section 2</ref>.</p></note>`;
const derivation = `<note style="-uslm-lc:I74" topic="derivation" id="${FIRST}"><heading class="centered smallCaps">Derivation</heading><p style="-uslm-lc:I21" class="indent0"><ref href="/us/act/1925-02-12/ch213/s3">Act section</ref>, <ref href="/us/stat/43/883">&lt;a href=&quot;/redirect&quot;&gt;literal&lt;/a&gt;</ref>.</p></note>`;
const pair: CandidateNotes['notes'] = [
  { id: FIRST, topic: 'statutoryNotes', publisherRole: 'crossHeading',
    heading: { level: 3, text: 'Statutory Notes', strong: true }, paragraph: null },
  { id: SECOND, topic: 'effectiveDate', publisherRole: null,
    heading: { level: 4, text: 'Effective Date', strong: false }, paragraph: [
      { kind: 'text', text: 'On ' }, { kind: 'date', iso: '2020-02-29', text: 'Feb. 29' },
      { kind: 'text', text: ', see ' }, { kind: 'locator', locator: '/us/pl/117/90/s3', text: 'the law' },
      { kind: 'text', text: ' and ' }, { kind: 'locator', locator: '/us/usc/t1/s2', text: 'section 2' },
      { kind: 'text', text: '.' },
    ] },
];
const deriv: CandidateNotes['notes'] = [
  { id: FIRST, topic: 'derivation', publisherRole: null,
    heading: { level: 3, text: 'Derivation', strong: false }, paragraph: [
      { kind: 'locator', locator: '/us/act/1925-02-12/ch213/s3', text: 'Act section' }, { kind: 'text', text: ', ' },
      { kind: 'locator', locator: '/us/stat/43/883', text: '<a href="/redirect">literal</a>' }, { kind: 'text', text: '.' },
    ] },
];
function owned(original: string, notes: CandidateNotes['notes'], input = original) {
  const pinned = { owner: OWNER, identifier: IDENT, edition: EDITION, memberSha256: sha(input), chapterIdentifier: CHAPTER, chapterId: CHAPTER_ID, wrapper: WRAP, notes };
  return {
    expected: pinned,
    request: { owner: pinned.owner, identifier: pinned.identifier, edition: pinned.edition,
      memberSha256: pinned.memberSha256, chapterIdentifier: CHAPTER, chapterId: CHAPTER_ID, projectionSha256: candidateNotesProjectionSha256(pinned) },
  };
}

describe('candidate-only source Notes', () => {
  it('preserves exact note data and treats even anchor-like content as literal data', () => {
    for (const [xml, roles] of [[document(cross + effective), pair], [document(derivation), deriv]] as const) {
      const { expected, request } = owned(xml, roles);
      const input = bytes(xml);
      expect(projectCandidateNotes(input, request)).toEqual(expected);
      expect(new TextDecoder().decode(input)).toEqual(xml);
    }
  });

  it('rejects independently re-pinned XML mutations, not just changed transport bytes', () => {
    const clean = document(cross + effective);
    const decl = '<?xml version="1.0" encoding="UTF-8"?>';
    const inert = '<?xml-stylesheet type="text/css" href="usctitle.css"?>';
    const canonicalPreamble = decl + '\r\n' + inert + '\r\n' + clean;
    expect(projectCandidateNotes(bytes(canonicalPreamble), owned(canonicalPreamble, pair).request).notes).toEqual(pair);
    const vectors: [string, RegExp][] = [
      ['<foreign/>' + clean, /root envelope/],
      [decl + inert + inert + clean, /root envelope/],
      [inert + clean, /root envelope/],
      [decl + inert.replace('xml-stylesheet', 'xml-stylesheet-lookalike') + clean, /root envelope/],
      [decl + inert.replace('usctitle.css', 'https://example.invalid/unreviewed.css') + clean, /root envelope/],
      [decl + inert.replace('"text/css"', "'text/css'") + clean, /root envelope/],
      [decl + clean.replace('<main>', inert + '<main>'), /root envelope/],
      [clean + '<foreign/>', /root envelope/],
      [clean + clean, /sole USLM source root|unapproved source XML/],
      [clean.replace('<main>', '<?unapproved arbitrary="value"?><main>'), /root envelope/],
      [clean.replace('<title identifier="/us/usc/t1">', '<title identifier="/us/usc/t18">'), /physical source title/],
      [clean.replace(CHAPTER, '/us/usc/t18/ch1'), /physical source chapter/],
      [clean.replace(CHAPTER_ID, 'id10000000-0000-0000-0000-00000000000d'), /physical source chapter/],
      [clean.replace('<content>', `<content id="${FIRST}">`), /duplicate projected publisher ID/],
      [clean.replace('<content>', `<content xml:id="${WRAP}">`), /duplicate projected publisher ID/],
      [clean.replace('Untouched operative text.', '<b/>'.repeat(65_537)), /traversal bound/],
      [clean.replace('Untouched operative text.', '<b>'.repeat(50) + 'deep' + '</b>'.repeat(50)), /traversal bound/],
      [document(effective + cross), /attributes, role/],
      [clean.replace(SECOND, 'id10000000-0000-0000-0000-000000000005'), /literal note witness/],
      [clean.replace('On ', 'Near '), /literal note witness/],
      [clean.replace('/us/usc/t1/s2', '/us/usc/t1/s3'), /literal note witness/],
      [clean.replace('/us/usc/t1/s2', 'https://example.invalid/unsafe'), /locator class/],
      [clean.replace('2020-02-29', '2020-02-30'), /printed note date/],
      [clean.replace('<date date=', '<date hidden="hidden" date='), /attributes, role/],
      [clean.replace('<p style=', '<p xmlns="urn:foreign" style='), /attributes, role/],
      [clean.replace('<p style=', '<p aria-hidden="true" style='), /attributes, role/],
      [clean.replace('<p style=', '<p role="document" style='), /attributes, role/],
      [clean.replace('the law</ref>', '<quotedContent origin="/us/pl/117/90/s3">the law</quotedContent></ref>'), /inline literal/],
      [clean.replace(OWNER, 'id10000000-0000-0000-0000-000000000006'), /publisher owner/],
      [clean.replace('<section ', '<section hidden="true" '), /source owner shell attribute/],
      [clean.replace('<section ', '<section style="display:none" '), /source owner shell style/],
      [clean.replace('<section ', '<section xmlns="urn:foreign" '), /source owner shell attribute/],
      [clean.replace('Online@119-154', 'Online@119-142'), /source edition/],
      [clean.replace('topic="effectiveDate"', 'topic="derivation"'), /attributes, role/],
      [clean.replace('topic="effectiveDate"', 'topic="effectiveDate" topic="effectiveDate"'), /source XML/],
    ];
    for (const [input, error] of vectors) {
      expect(() => projectCandidateNotes(bytes(input), owned(clean, pair, input).request)).toThrow(error);
    }
    expect(projectCandidateNotes(bytes(clean), owned(clean, pair).request).notes).toEqual(pair);
  });
});
