import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { XMLParser } from 'fast-xml-parser';
import { expect, it } from 'vitest';

import { projectMixedOrderedNotesChildren } from '../candidate-typed-notes.js';

// Exact reduced current PL 119-162 except 119-155 (usc42.xml) Notes for 42 USC §1983.
// The selected member SHA-256 is 38c65900c645205dbb2ba10fdc11081235f05b5d846cbee18bf77dd068661879.
// Both XML and expected atoms were independently reduced from the retained, verified
// native source-event tape, not from this projector or from rendered HTML.
const raw = readFileSync(new URL('./fixtures/title42-editorial-paragraph-notes.json', import.meta.url));
const fixture = JSON.parse(raw.toString('utf8')) as {sourceFrameSha256: string; notesXml: string; expected: unknown};
const sha = (s: Uint8Array) => createHash('sha256').update(s).digest('hex');
const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', preserveOrder: true,
  trimValues: false, parseTagValue: false, removeNSPrefix: false });
const parse = (xml: string): unknown[] => parser.parse(xml);
const project = (xml: string) => projectMixedOrderedNotesChildren(parse(xml), 'editorial-paragraphs-v1');

it('projects the exact reduced genuine native Notes with five ordered topics and both paragraph boundaries', () => {
  expect(sha(raw)).toBe('2021f0fcaf5de1c16b40c40c1d4c12b8e80dd6e07007a306ff6910c369cd47e5');
  expect(fixture.sourceFrameSha256).toBe('0e550f17a7498a4f259eff477b2fdd5f01a43d46b733d08a6f9d72bb6f6cd859');
  const observation = project(fixture.notesXml);
  expect(observation).toEqual(fixture.expected);
  expect(observation.notes.map((n) => n.topic)).toEqual([
    'editorialNotes','codification','amendments','statutoryNotes','effectiveDateOfAmendment',
  ]);
  expect(observation.notes.map((n) => n.paragraphs.length)).toEqual([0, 2, 2, 0, 1]);
  expect(() => projectMixedOrderedNotesChildren(parse(fixture.notesXml))).toThrow(/editorial attributes|note block/);
});

it('preserves the existing hold on wrong roles, paragraph count and linked effective law', () => {
  for (const [novel, reason] of [
    [fixture.notesXml.replace('topic="codification"', 'topic="derivation"'), /unsupported editorial attributes/],
    [fixture.notesXml.replace(/(<p\b[^>]*>Section was formerly classified to.*?)<\/p>/s, ''), /unsupported two-paragraph editorial note/],
    [fixture.notesXml.replace('href="/us/pl/96/170/s3"', 'href="/us/pl/104/317/s3"'), /amendment section belongs to another source law/],
    [fixture.notesXml.replace('role="crossHeading"', 'role="operative"'), /unsupported editorial attributes/],
    [fixture.notesXml.replace('id4a9c85ff-ea6e-11f1-bf7e-9a3f52dcd5af', 'id4a9c85fc-ea6e-11f1-bf7e-9a3f52dcd5af'), /duplicate publisher editorial paragraph Notes ID/],
  ] as const) {
    expect(novel).not.toBe(fixture.notesXml);
    expect(() => project(novel)).toThrow(reason);
  }
  const sameVisibleDifferentDate = fixture.notesXml.replace('date="1979-12-29"', 'date="1979-12-30"');
  expect(project(sameVisibleDifferentDate)).not.toEqual(fixture.expected);
});

it('accepts the one-argument legacy mixed shape and refuses an unknown runtime profile', () => {
  // Synthetic old-profile control, using the same role grammar as the maintained composite fixture.
  const key = (i: number) => 'id00000000-0000-0000-0000-' + String(i).padStart(12, '0');
  const cross = (i: number, topic: string, text: string) =>
    `<note id="${key(i)}" topic="${topic}" role="crossHeading" style="-uslm-lc:I74"><heading class="centered"><b>${text}</b></heading></note>`;
  const body = (i: number, topic: string, text: string, paragraph: string) =>
    `<note id="${key(i)}" topic="${topic}" style="-uslm-lc:I74"><heading class="centered smallCaps">${text}</heading><p class="indent0" style="-uslm-lc:I21">${paragraph}</p></note>`;
  const law = '<ref href="/us/pl/117/90">Pub. L. 117–90</ref>';
  const date = '<date date="2022-03-03">Mar. 3, 2022</date>';
  const references = '<ref href="/us/pl/117/90/s3">section 3</ref>, under <ref href="/us/usc/t9/s201">section 201</ref>.';
  const legacy = '<notes type="uscNote" id="' + key(1) + '">' + cross(2, 'editorialNotes', 'Editorial Notes')
    + body(3, 'amendments', 'Amendments', '2022—' + law + ' amended the text.')
    + cross(4, 'statutoryNotes', 'Statutory Notes')
    + body(5, 'effectiveDateOfAmendment', 'Effective Date of Amendment', law + ' effective ' + date + ', see ' + references)
    + body(6, 'effectiveDate', 'Effective Date', date + ', see ' + references) + '</notes>';
  const nodes = parse(legacy);
  const ordinary = projectMixedOrderedNotesChildren(nodes);
  expect(ordinary.notes.map((part) => part.topic)).toEqual([
    'editorialNotes','amendments','statutoryNotes','effectiveDateOfAmendment','effectiveDate',
  ]);
  expect(ordinary.notes.every((part) => Object.hasOwn(part, 'paragraph') && !Object.hasOwn(part, 'paragraphs'))).toBe(true);
  expect(() => projectMixedOrderedNotesChildren(nodes, 'unsupported' as unknown as 'editorial-paragraphs-v1'))
    .toThrow(/unsupported mixed Notes profile/);
});
