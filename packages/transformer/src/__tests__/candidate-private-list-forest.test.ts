import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import * as forest from '../candidate-private-list-forest.js';

// These two small preflatten records are selected from the authenticated PL119-154
// retained member. The digests, routes, three ancestor UUIDs and §201 bookmark
// come from independent source/route evidence, not from this adapter's output.
const chapterRaw = Buffer.from("[{\"owner\":\"idf17bcca0-d790-11f0-bdae-a8987afac842\",\"identifier\":\"/us/usc/t27/s121\",\"ancestors\":[[\"title\",\"/us/usc/t27\",\"idf174a020-d790-11f0-bdae-a8987afac842\"],[\"chapter\",\"/us/usc/t27/ch6\",\"idf17bcc9e-d790-11f0-bdae-a8987afac842\"]],\"heading\":\" State statutes as operative on termination of transportation; original packages\",\"number\":\"§ 121.\",\"creditId\":\"idf17bcca1-d790-11f0-bdae-a8987afac842\",\"credit\":[{\"kind\":\"text\",\"text\":\"(\"},{\"kind\":\"locator\",\"locator\":\"/us/act/1890-08-08/ch728\",\"text\":\"Aug. 8, 1890, ch. 728\"},{\"kind\":\"text\",\"text\":\", \"},{\"kind\":\"locator\",\"locator\":\"/us/stat/26/313\",\"text\":\"26 Stat. 313\"},{\"kind\":\"text\",\"text\":\".)\"}],\"blocks\":[{\"kind\":\"paragraph\",\"runs\":[{\"kind\":\"text\",\"text\":\"All fermented, distilled, or other intoxicating liquors or liquids transported into any State or Territory or remaining therein for use, consumption, sale, or storage therein, shall upon arrival in such State or Territory be subject to the operation and effect of the laws of such State or Territory enacted in the exercise of its police powers, to the same extent and in the same manner as though such liquids or liquors had been produced in such State or Territory, and shall not be exempt therefrom by reason of being introduced therein in original packages or otherwise.\"}]}]}]");
const subchapterRaw = Buffer.from("[{\"owner\":\"idf17e15e4-d790-11f0-bdae-a8987afac842\",\"identifier\":\"/us/usc/t27/s201\",\"ancestors\":[[\"title\",\"/us/usc/t27\",\"idf174a020-d790-11f0-bdae-a8987afac842\"],[\"chapter\",\"/us/usc/t27/ch8\",\"idf17e15e1-d790-11f0-bdae-a8987afac842\"],[\"subchapter\",\"/us/usc/t27/ch8/schI\",\"idf17e15e3-d790-11f0-bdae-a8987afac842\"]],\"heading\":\" Short title\",\"number\":\"§ 201.\",\"creditId\":\"idf17e15e5-d790-11f0-bdae-a8987afac842\",\"credit\":[{\"kind\":\"text\",\"text\":\"(\"},{\"kind\":\"locator\",\"locator\":\"/us/act/1935-08-29/ch814\",\"text\":\"Aug. 29, 1935, ch. 814\"},{\"kind\":\"text\",\"text\":\", title I, § 101, formerly § 1, \"},{\"kind\":\"locator\",\"locator\":\"/us/stat/49/977\",\"text\":\"49 Stat. 977\"},{\"kind\":\"text\",\"text\":\"; renumbered title I, § 101, and amended \"},{\"kind\":\"locator\",\"locator\":\"/us/pl/100/690/tVIII/s8001/a/1\",\"text\":\"Pub. L. 100–690, title VIII, § 8001(a)(1)\"},{\"kind\":\"text\",\"text\":\", (2), (b)(1), \"},{\"kind\":\"date\",\"iso\":\"1988-11-18\",\"text\":\"Nov. 18, 1988\"},{\"kind\":\"text\",\"text\":\", \"},{\"kind\":\"locator\",\"locator\":\"/us/stat/102/4517\",\"text\":\"102 Stat. 4517\"},{\"kind\":\"text\",\"text\":\", 4521.)\"}],\"blocks\":[{\"kind\":\"paragraph\",\"runs\":[{\"kind\":\"text\",\"text\":\"This subchapter may be cited as the “Federal Alcohol Administration Act”.\"}]}]}]");
const memberSha256 = '3fb529fc14e35bc45fe4e80d7e3118434f435bb210acb45bc3ed2a6711b70d6e';
const chapterPosition = {
  owner: 'idf17bcca0-d790-11f0-bdae-a8987afac842',
  identifier: '/us/usc/t27/s121',
  ancestors: [
    ['title', '/us/usc/t27', 'idf174a020-d790-11f0-bdae-a8987afac842'],
    ['chapter', '/us/usc/t27/ch6', 'idf17bcc9e-d790-11f0-bdae-a8987afac842'],
  ] as [string, string, string][],
  route: 'statute/title-27/chapter-6/section-121/',
};
const signed = {
  schema: 'usct.private-subchapter-legal-forest/v1',
  edition: 'PL 119-154',
  headingId: '-201-short-title',
  forest: {
    memberSha256,
    modelSha256: 'db0e8b6bd713228e633cc0491888593af4929eb3f3afb5909c40a5e310a866e6',
    positions: [{
      owner: 'idf17e15e4-d790-11f0-bdae-a8987afac842',
      identifier: '/us/usc/t27/s201',
      ancestors: [
        ['title', '/us/usc/t27', 'idf174a020-d790-11f0-bdae-a8987afac842'],
        ['chapter', '/us/usc/t27/ch8', 'idf17e15e1-d790-11f0-bdae-a8987afac842'],
        ['subchapter', '/us/usc/t27/ch8/schI', 'idf17e15e3-d790-11f0-bdae-a8987afac842'],
      ],
      route: 'statute/title-27/chapter-8/section-201/',
    }],
  },
};
const wire = (v: unknown) => Buffer.from(JSON.stringify(v));
const hash = (raw: Uint8Array) => createHash('sha256').update(raw).digest('hex');
const signedRaw = wire(signed);
const signedPin = '1f7d503bdbd4e391e0558fa41f42f16a03f03d91c3b10ef747f39f57fd5dc118';

test('retains the chapter-only legal output and does not silently opt in to a third ancestor', () => {
  const before = forest.adaptIssuedLegalForest(chapterRaw, {
    modelSha256: '6eea1d6091e5e8e9b53280f00c0f3629eabe65987e8583f846873a2d419a0a2d', memberSha256, positions: [chapterPosition],
  });
  expect(before).toStrictEqual({
    creditId: 'idf17bcca1-d790-11f0-bdae-a8987afac842',
    payload: {
      route: chapterPosition.route,
      selected: {role: 'statute', owner: chapterPosition.owner, identifier: chapterPosition.identifier,
        memberSha256, label: "§ 121. State statutes as operative on termination of transportation; original packages"},
      presentation: undefined,
      content: [
        {tag: 'h1', attrs: {id: chapterPosition.owner}, children: [{text: "§ 121. State statutes as operative on termination of transportation; original packages"}]},
        {tag: 'p', attrs: {}, children: [{text: "All fermented, distilled, or other intoxicating liquors or liquids transported into any State or Territory or remaining therein for use, consumption, sale, or storage therein, shall upon arrival in such State or Territory be subject to the operation and effect of the laws of such State or Territory enacted in the exercise of its police powers, to the same extent and in the same manner as though such liquids or liquors had been produced in such State or Territory, and shall not be exempt therefrom by reason of being introduced therein in original packages or otherwise."}]},
      ],
    },
  });
  expect(() => forest.adaptIssuedLegalForest(subchapterRaw, {
    ...signed.forest,
    positions: [{...signed.forest.positions[0]!,
      ancestors: signed.forest.positions[0]!.ancestors as [string, string, string][] }],
  })).toThrow('Independent exact route/ancestry mismatch');
});

test('authenticated private subchapter keeps the authored bookmark and exact legal projection', () => {
  expect(hash(signedRaw)).toBe(signedPin);
  const result = forest.adaptIssuedSubchapterLegalForest(subchapterRaw, signedRaw, signedPin);
  expect(result.edition).toBe('PL 119-154');
  expect(result.payload.content).toStrictEqual([
    {tag: 'h1', attrs: {id: '-201-short-title'}, children: [{text: '§ 201. Short title'}]},
    {tag: 'p', attrs: {}, children: [{text: 'This subchapter may be cited as the “Federal Alcohol Administration Act”.'}]},
  ]);
  expect(hash(wire(result))).toBe('4c4c72e6dcaf503cec28f90ed087805eb1201b0871d9c024f4aa4fce6729a956');
});

test('same visible legal body cannot rebind the edition, member, owner, ancestor, route, or bookmark', () => {
  const replacements = [
    ['PL 119-154', 'PL 119-142'],
    [memberSha256, '0'.repeat(64)],
    ['idf17e15e4-', 'idf17e15ea-'],
    ['idf17e15e3-', 'idf17e15ea-'],
    ['chapter-8/', 'chapter-6/'],
    ['-201-short-title', '-201-other-title'],
  ];
  for (const [from, to] of replacements) {
    const changed = signedRaw.toString().replace(from!, to!);
    expect(changed).not.toBe(signedRaw.toString());
    expect(() => forest.adaptIssuedSubchapterLegalForest(subchapterRaw, Buffer.from(changed), signedPin))
      .toThrow('Independent subchapter envelope pin');
  }
});

test('even under a new evidence digest, wrong-shaped ancestry and bookmark coordinates fail', () => {
  const alternatives = [
    ['ch8/schI', 'ch8/sch-i', 'Independent exact route/ancestry mismatch'],
    ['idf17e15e3-', 'idf17e15e1-', 'Independent exact route/ancestry mismatch'],
    ['-201-short-title', '-202-short-title', 'Independent heading bookmark coordinate'],
  ];
  for (const [from, to, reason] of alternatives) {
    const changed = Buffer.from(signedRaw.toString().replace(from!, to!));
    expect(() => forest.adaptIssuedSubchapterLegalForest(subchapterRaw, changed, hash(changed))).toThrow(reason!);
  }
});

test('a coherent independently repinned body and envelope cannot add a nested subchapter suffix', () => {
  const replacePath = (raw: Buffer) => raw.toString().replace('ch8/schI', 'ch8/schI/schII');
  const badBody = Buffer.from(replacePath(subchapterRaw));
  const changed = JSON.parse(replacePath(signedRaw)) as typeof signed;
  changed.forest.modelSha256 = hash(badBody);
  const env = wire(changed);
  expect(() => forest.adaptIssuedSubchapterLegalForest(badBody, env, hash(env)))
    .toThrow('Independent exact route/ancestry mismatch');
});
