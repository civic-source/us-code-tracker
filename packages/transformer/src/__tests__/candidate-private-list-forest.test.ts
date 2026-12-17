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

test('chapter native legal-only adapter preserves source a/b text and reviewed bookmarks without paragraph substitution', () => {
  // Exact retained source-derived dto and separate presentation scope. They are test expectations only.
  const dtoRaw = Buffer.from("{\"profile\":\"private-composite-owner-v1\",\"owner\":\"id7ca5821c-76cd-11f0-b8ae-e369934592a4\",\"identifier\":\"/us/usc/t9/s303\",\"path\":\"statutes/title-9/chapter-3/section-303.md\",\"operative\":{\"profile\":\"ordered-two-subsections-v1\",\"roots\":[{\"attrs\":{\"class\":\"indent0\",\"id\":\"id7ca5821d-76cd-11f0-b8ae-e369934592a4\",\"identifier\":\"/us/usc/t9/s303/a\",\"style\":\"-uslm-lc:I11\"},\"children\":[{\"attrs\":{\"value\":\"a\"},\"children\":[],\"position\":[2,0],\"qname\":\"{http://xml.house.gov/schemas/uslm/1.0}num\",\"tail\":null,\"text\":\"(a)\"},{\"attrs\":{},\"children\":[],\"position\":[2,1],\"qname\":\"{http://xml.house.gov/schemas/uslm/1.0}content\",\"tail\":\"\\n\",\"text\":\" A court having jurisdiction under this chapter may direct that arbitration be held in accordance with the agreement at any place therein provided for, whether that place is within or without the United States. The court may also appoint arbitrators in accordance with the provisions of the agreement.\"}],\"position\":[2],\"qname\":\"{http://xml.house.gov/schemas/uslm/1.0}subsection\",\"tail\":\"\\n\",\"text\":null},{\"attrs\":{\"class\":\"indent0\",\"id\":\"id7ca5821e-76cd-11f0-b8ae-e369934592a4\",\"identifier\":\"/us/usc/t9/s303/b\",\"style\":\"-uslm-lc:I11\"},\"children\":[{\"attrs\":{\"value\":\"b\"},\"children\":[],\"position\":[3,0],\"qname\":\"{http://xml.house.gov/schemas/uslm/1.0}num\",\"tail\":null,\"text\":\"(b)\"},{\"attrs\":{},\"children\":[],\"position\":[3,1],\"qname\":\"{http://xml.house.gov/schemas/uslm/1.0}content\",\"tail\":\"\\n\",\"text\":\" In the event the agreement does not make provision for the place of arbitration or the appointment of arbitrators, the court shall direct that the arbitration shall be held and the arbitrators be appointed in accordance with Article 3 of the Inter-American Convention.\"}],\"position\":[3],\"qname\":\"{http://xml.house.gov/schemas/uslm/1.0}subsection\",\"tail\":\"\\n\",\"text\":null}]},\"credit\":{\"id\":\"id7ca5821f-76cd-11f0-b8ae-e369934592a4\",\"atoms\":[{\"kind\":\"text\",\"text\":\"(Added \"},{\"kind\":\"inert-locator\",\"locator\":\"/us/pl/101/369/s1\",\"text\":\"Pub. L. 101–369, § 1\"},{\"kind\":\"text\",\"text\":\", \"},{\"kind\":\"date\",\"date\":\"1990-08-15\",\"text\":\"Aug. 15, 1990\"},{\"kind\":\"text\",\"text\":\", \"},{\"kind\":\"inert-locator\",\"locator\":\"/us/stat/104/448\",\"text\":\"104 Stat. 448\"},{\"kind\":\"text\",\"text\":\".)\"}]},\"notes\":{\"owner\":\"id7ca5821c-76cd-11f0-b8ae-e369934592a4\",\"identifier\":\"/us/usc/t9/s303\",\"edition\":\"PL 119-154\",\"memberSha256\":\"817af17f4d426b6fa4a3c561cb4a22591cb6ff53f7c7ca5101ca4a587589ca2e\",\"chapterIdentifier\":\"/us/usc/t9/ch3\",\"chapterId\":\"id7ca5820d-76cd-11f0-b8ae-e369934592a4\",\"wrapper\":\"id7ca58220-76cd-11f0-b8ae-e369934592a4\",\"notes\":[{\"id\":\"id7ca58221-76cd-11f0-b8ae-e369934592a4\",\"topic\":\"statutoryNotes\",\"publisherRole\":\"crossHeading\",\"heading\":{\"level\":3,\"text\":\"Statutory Notes and Related Subsidiaries\",\"strong\":true},\"paragraph\":null},{\"id\":\"id7ca58222-76cd-11f0-b8ae-e369934592a4\",\"topic\":\"effectiveDate\",\"publisherRole\":null,\"heading\":{\"level\":4,\"text\":\"Effective Date\",\"strong\":false},\"paragraph\":[{\"kind\":\"text\",\"text\":\"Section effective upon the entry into force of the Inter-American Convention on International Commercial Arbitration of \"},{\"kind\":\"date\",\"iso\":\"1975-01-30\",\"text\":\"January 30, 1975\"},{\"kind\":\"text\",\"text\":\", with respect to the United States (\"},{\"kind\":\"date\",\"iso\":\"1990-10-27\",\"text\":\"Oct. 27, 1990\"},{\"kind\":\"text\",\"text\":\"), see \"},{\"kind\":\"locator\",\"locator\":\"/us/pl/101/369/s3\",\"text\":\"section 3 of Pub. L. 101–369\"},{\"kind\":\"text\",\"text\":\", set out as a note under \"},{\"kind\":\"locator\",\"locator\":\"/us/usc/t9/s301\",\"text\":\"section 301 of this title\"},{\"kind\":\"text\",\"text\":\".\"}]}],\"titleId\":\"id7c9e5670-76cd-11f0-b8ae-e369934592a4\",\"wrapperSlot\":5},\"candidateOnly\":true,\"releaseEligible\":false,\"stageEligible\":false}");
  const scopeRaw = Buffer.from("{\"schema\":\"usct.private-chapter-native-legal-forest/v1\",\"edition\":\"PL 119-154\",\"memberSha256\":\"817af17f4d426b6fa4a3c561cb4a22591cb6ff53f7c7ca5101ca4a587589ca2e\",\"inventorySha256\":\"890a3131a287aa24022e61a29a62b4bdb8cf9939478caf8d60940ccf959c69c3\",\"operativeSha256\":\"a2020a13d4c4240714ef75644e44e2831a0db2b47d08d5585cbf42bb6d543327\",\"dtoSha256\":\"e0bf0f06e69aab8a18e610589c885a0f73407d719e433fe81ae51bf1879aa467\",\"creditId\":\"id7ca5821f-76cd-11f0-b8ae-e369934592a4\",\"owner\":\"id7ca5821c-76cd-11f0-b8ae-e369934592a4\",\"identifier\":\"/us/usc/t9/s303\",\"route\":\"statute/title-9/chapter-3/section-303/\",\"ancestors\":[[\"title\",\"/us/usc/t9\",\"id7c9e5670-76cd-11f0-b8ae-e369934592a4\"],[\"chapter\",\"/us/usc/t9/ch3\",\"id7ca5820d-76cd-11f0-b8ae-e369934592a4\"]],\"sourceLabel\":{\"number\":\"§ 303.\",\"heading\":\" Order to compel arbitration; appointment of arbitrators; locale\"},\"heading\":{\"id\":\"-303-order-to-compel-arbitration-appointment-of-arbitrators-locale\",\"text\":\"§ 303. Order to compel arbitration; appointment of arbitrators; locale\"},\"bookmarks\":[{\"id\":\"subsec-a\",\"slot\":[2],\"owner\":\"id7ca5821d-76cd-11f0-b8ae-e369934592a4\"},{\"id\":\"subsec-b\",\"slot\":[3],\"owner\":\"id7ca5821e-76cd-11f0-b8ae-e369934592a4\"}],\"expectedExternalHrefs\":[],\"stageEligible\":false,\"releaseEligible\":false}");
  const scopePin = 'a169a4b6c39966ee0fa9eec61f40213ebb9715e69d007d2b539795b8cc9307bf';
  const hashBytes = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
  const wire = (v: unknown) => Buffer.from(JSON.stringify(v));
  const accepted = forest.adaptIssuedChapterNativeLegalForest(dtoRaw, scopeRaw, scopePin);
  expect(hashBytes(wire(accepted.payload.content))).toBe('b36f9841ffe3897b3a291d4d78f29103c0be50e8e6b751a64a6e9ab7ba91e8b0');
  expect(accepted).toMatchObject({ candidateOnly: true, stageEligible: false, releaseEligible: false });
  const read = <T,>(b: Buffer): T => JSON.parse(b.toString()) as T;
  type NativeLeaf = { qname: string; tail: string | null; attrs: Record<string, string> };
  type DraftDTO = { operative: { roots: (NativeLeaf & { children: NativeLeaf[] })[] } };
  type Scope = { ancestors: string[][]; bookmarks: { id: string }[]; dtoSha256: string; operativeSha256: string; memberSha256: string;
    heading: { id: string; text: string } };
  const original = read<Scope>(scopeRaw);
  const deny = (mutate: (scope: Scope, dto: DraftDTO) => void, error: string) => {
    const scope = structuredClone(original);
    const dto = read<DraftDTO>(dtoRaw);
    mutate(scope, dto);
    // Deliberately replay with coherent new synthetic outer hashes: role constraints still hold.
    const raw = wire(dto);
    scope.dtoSha256 = hashBytes(raw);
    scope.operativeSha256 = hashBytes(wire(dto.operative.roots));
    const newScope = wire(scope);
    expect(() => forest.adaptIssuedChapterNativeLegalForest(raw, newScope, hashBytes(newScope))).toThrow(error);
  };
  deny(s => { s.ancestors[1]![1] = '/us/usc/t9/ch4'; }, 'Independent native route/ancestry mismatch');
  deny(s => { s.memberSha256 = 'd'.repeat(64); }, 'Exact authenticated native legal DTO scope');
  deny((_, d) => {
    const [a, b] = d.operative.roots;
    [a!.attrs.id, b!.attrs.id] = [b!.attrs.id!, a!.attrs.id!];
  }, 'Exact native bookmark owner or subsection placement');
  deny((s, d) => { d.operative.roots.reverse(); s.bookmarks.reverse(); }, 'Exact native source QName, position or role');
  deny((_, d) => { d.operative.roots[0]!.children[1]!.tail = null; }, 'Exact native subsection label, content or retained tail');
  deny((_, d) => { d.operative.roots[0]!.tail = null; }, 'Exact native subsection label, content or retained tail');
  deny((_, d) => { d.operative.roots[1]!.children[1]!.qname = '{http://xml.house.gov/schemas/uslm/1.0}p'; },
    'Exact native source QName, position or role');
  deny(s => { s.heading.text = '§ 303. Invented'; }, 'Independent native heading presentation');
  deny(s => { s.bookmarks[0]!.id = 'subsec-x'; }, 'Exact native bookmark owner or subsection placement');
  deny((_, d) => { d.operative.roots[1]!.children[1]!.attrs.href = '/fake'; }, 'Exact native source QName, position or role');
  const wrong = wire({ ...original, heading: { ...original.heading, id: '-303-unapproved' } });
  expect(() => forest.adaptIssuedChapterNativeLegalForest(dtoRaw, wrong, scopePin)).toThrow('Independent chapter native scope pin');
});
