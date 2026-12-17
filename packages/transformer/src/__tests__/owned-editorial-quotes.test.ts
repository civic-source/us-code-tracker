
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { compileOwnedTitle, traceOwnedTitleAdmission } from '../owned-title.js';

const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const uid = (n: number) => 'id00000000-0000-0000-0000-' + String(n).padStart(12, '0');
const title = '/us/usc/t13';
const chapter = title + '/ch1';
const origin = '/us/pl/85/207/s5';
const scope = { title: '13', release: 'PL 119-154', generatedAt: '2026-12-16T23:40:00.000Z' };
const find = '<quotedContent origin="' + origin + '">';
const xml = '<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"><meta><docPublicationName>Online@119-154</docPublicationName></meta>' +
  '<main><title identifier="' + title + '" id="' + uid(1) + '"><num value="13">13</num><chapter identifier="' + chapter +
  '" id="' + uid(2) + '"><num value="1">1</num>' +
  '<section identifier="' + title + '/s1" id="' + uid(3) + '"><num value="1">§ 1.</num><heading> First example</heading>' +
  '<content><p>Actual operative law.</p></content><notes id="' + uid(4) + '" type="uscNote"><note id="' + uid(5) +
  '" style="-uslm-lc:I74" topic="miscellaneous"><heading class="centered smallCaps">Quoted context</heading><p>' +
  '<ref href="' + origin + '">Pub. L. 85–207, § 5</ref>, <date date="1957-08-28">Aug. 28, 1957</date>, ' +
  '<ref href="/us/stat/71/481">71 Stat. 481</ref>, provided that: ' + find + '\n<inline>“Original introduction:</inline>\n' +
  '<paragraph class="indent1" style="-uslm-lc:I22"><num value="1">“(1)</num><content> Original words.”</content>\n</paragraph>\n' +
  '</quotedContent>\n</p></note></notes></section>' +
  '<section identifier="' + title + '/s2" id="' + uid(6) + '"><num value="2">§ 2.</num><heading> Second example</heading>' +
  '<content><p>Another statute.</p></content></section></chapter></title></main></uscDoc>';

// Original authored structure, independently stated, not extracted from the projected XML/HTML.
const model = {
  heading: [{ kind: 'text', text: 'Quoted context' }],
  intro: [
    { kind: 'locator', locator: origin, text: 'Pub. L. 85–207, § 5' }, { kind: 'text', text: ', ' },
    { kind: 'date', iso: '1957-08-28', text: 'Aug. 28, 1957' }, { kind: 'text', text: ', ' },
    { kind: 'locator', locator: '/us/stat/71/481', text: '71 Stat. 481' }, { kind: 'text', text: ', provided that: ' },
  ],
  quote: { origin, openTail: '\n', lead: '“Original introduction:', leadTail: '\n', paragraphs: [
    { marker: '“(1)', content: ' Original words.”', contentTail: '\n', tail: '\n' },
  ], after: '\n' },
};
const owners: Array<{owner:string;identifier:string;chapter:string;occurrences:Array<{wrapper:string;note:string;position:number[];role:string;reason:string|null;modelSha256:string|null}>}> = [
  { owner: uid(3), identifier: title + '/s1', chapter, occurrences: [
    { wrapper: uid(4), note: uid(5), position: [0, 1, 3], role: 'quoted-editorial-paragraphs', reason: null, modelSha256: sha(JSON.stringify(model)) },
  ] },
  { owner: uid(6), identifier: title + '/s2', chapter, occurrences: [] },
];

function stage(source = xml, expected = owners) {
  const sourceSha256 = sha(source), options = { ...scope, sourceSha256 };
  const inv = JSON.stringify({ schema: 'usct.publisher-owner-inventory/v1', title: scope.title, release: scope.release, sourceSha256,
    records: owners.map((o, i) => ({
      publisherId: o.owner, identifier: o.identifier, chapterIdentifier: chapter, label: String(i + 1), sourceStatus: null,
      disposition: 'chapter', members: null, path: 'statutes/title-13/chapter-1/section-' + String(i + 1) + '.md',
    })) });
  const inventory = sha(inv);
  const json = JSON.stringify({ schema: 'usct.private-title-editorial-quotes/v1', source: sourceSha256, inventory, edition: scope.release, owners: expected });
  return { source, options, inv, inventory, auth: { json, sha256: sha(json) } };
}
function run(s = stage()) {
  return traceOwnedTitleAdmission(s.source, s.options, s.inv, s.inventory, undefined, undefined, s.auth);
}

describe('private owner-first editorial block quotes from the established title admission entry', () => {
  it('projects exact source order, line roles and text without adding default output', () => {
    const r = run();
    if (!r.ok) throw r.error;
    expect(r.value.typedEditorialQuotes?.map(o => o.owner)).toEqual(owners.map(o => o.owner));
    expect(r.value.typedEditorialQuotes?.[0]?.occurrences[0]?.model).toEqual(model);
    expect(r.value.typedEditorialQuotes?.[1]?.occurrences).toEqual([]);
    expect(r.value.releaseEligible).toBe(false);
    const t = stage();
    const plain = traceOwnedTitleAdmission(t.source, t.options, t.inv, t.inventory);
    if (!plain.ok) throw plain.error;
    expect(plain.value.typedEditorialQuotes).toBeUndefined();
    const old = compileOwnedTitle(t.source,t.options);
    if (!old.ok) throw old.error;
    expect(old.value.sections[0]?.bodyMarkdown).toContain('Actual operative law.');
  });

  it.each([
    ['Original words.', 'Replaced words.', /quote occurrence\/owner\/role mismatch/],
    [find, find.replace('origin=', 'xmlns="urn:foreign" origin='), /expanded name inside typed notice/],
  ] as const)('rejects fresh source and inventory pins around a mutated exact author occurrence %s', (before, after, reason) => {
    const changed = xml.replace(before, after);
    const r = run(stage(changed));
    expect(r.ok ? '' : r.error.message).toMatch(reason);
  });

  it('holds a well-formed unsupported block and refuses a falsely admitted roster', () => {
    const changed = xml.replace('<paragraph class=', '<subsection class=').replace('</paragraph>', '</subsection>');
    const unapproved = run(stage(changed));
    expect(unapproved.ok ? '' : unapproved.error.message).toMatch(/quote occurrence\/owner\/role mismatch/);
    const held = structuredClone(owners);
    // Same occurrence, structurally different source; never label it as typed.
    held[0]!.occurrences[0] = { ...held[0]!.occurrences[0]!, role: 'held', reason: 'unsupported-native-quote-shape', modelSha256: null };
    const accepted = run(stage(changed,held));
    if (!accepted.ok) throw accepted.error;
    expect(accepted.value.typedEditorialQuotes?.[0]?.occurrences[0]).toMatchObject({ role: 'held', model: null });
  });


  it.each([
    ['</num><content>', '</num>NEW ORIGINAL SOURCE WORDS<content>', 'before quote paragraph content'],
    ['</num><content>', '</num><![CDATA[NEW ORIGINAL SOURCE WORDS]]><content>', 'CDATA before quote paragraph content'],
    ['indent1" style="-uslm-lc:I22"><num', 'indent1" style="-uslm-lc:I22">NEW ORIGINAL SOURCE WORDS<num', 'before quote paragraph marker'],
    ['</content>\n</paragraph>', '</content>NEW ORIGINAL SOURCE WORDS\n</paragraph>', 'after quote paragraph content'],
    ['</heading><p>', '</heading>NEW ORIGINAL SOURCE WORDS<p>', 'between Notes heading and paragraph'],
    ['type="uscNote"><note', 'type="uscNote">NEW ORIGINAL SOURCE WORDS<note', 'before first publisher Note'],
    ['</inline>\n<paragraph', '</inline>NEW ORIGINAL SOURCE WORDS\n<paragraph', 'between quote lead and paragraph'],
    ['</quotedContent>\n</p>', '</quotedContent>NEW ORIGINAL SOURCE WORDS\n</p>', 'after quote inside original note paragraph'],
  ] as const)('does not silence source words %s → %s (%s)', (before, after, position) => {
    const changed = xml.replace(before, after);
    expect(changed, position).not.toBe(xml);
    const r = run(stage(changed));
    expect(r.ok ? '' : r.error.message).toMatch(/quote occurrence\/owner\/role mismatch|publisher editorial structural text/);
  });

  it('rejects a newly pinned wrong occurrence coordinate against original owned source', () => {
    const wrong = structuredClone(owners);
    wrong[0]!.occurrences[0]!.position[2] = 2;
    const r = run(stage(xml,wrong));
    expect(r.ok ? '' : r.error.message).toMatch(/quote occurrence\/owner\/role mismatch/);
  });
});
