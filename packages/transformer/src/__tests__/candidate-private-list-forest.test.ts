import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import * as forest from '../candidate-private-list-forest.js';
import nativeTitle9 from './fixtures/native-title9-305-306.json' with { type: 'json' };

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

test('chapter native inline scope retains exact date and inert locator slots, without broadening existing scope', () => {
  const ownerId = (n: number) => 'id00000000-0000-0000-0000-' + String(n).padStart(12,'0');
  const identifier = '/us/usc/t9/s900';
  const member = 'a'.repeat(64), inv = 'b'.repeat(64);
  const sourceQName = '{http://xml.house.gov/schemas/uslm/1.0}';
  const roots = ['a','b'].map((letter,i) => {
    const slot = i+2;
    const leaf = i===0
      ? {attrs:{date:'1988-07-01'},children:[],position:[slot,1,0],qname:sourceQName+'date',tail:'.',text:'July 1, 1988'}
      : {attrs:{href:'/us/usc/t5/s553'},children:[],position:[slot,1,0],qname:sourceQName+'ref',tail:', applies.',text:'section 553'};
    return {
      attrs:{class:'indent0',id:ownerId(slot+4),identifier:identifier+'/'+letter,style:'-uslm-lc:I11'},
      children:[
        {attrs:{value:letter},children:[],position:[slot,0],qname:sourceQName+'num',tail:null,text:'('+letter+')'},
        {attrs:{},children:[leaf],position:[slot,1],qname:sourceQName+'content',tail:'\n',text:' Source lead '},
      ],position:[slot],qname:sourceQName+'subsection',tail:'\n',text:null,
    };
  });
  const dto = {profile:'private-composite-owner-v1',owner:ownerId(3),identifier,path:'statutes/title-9/chapter-3/section-900.md',
    operative:{profile:'ordered-two-subsections-inline-v1',roots},credit:{id:ownerId(4)},notes:{
      owner:ownerId(3),identifier,edition:'PL 119-154',memberSha256:member,titleId:ownerId(1),chapterId:ownerId(2),chapterIdentifier:'/us/usc/t9/ch3',
    },candidateOnly:true,releaseEligible:false,stageEligible:false};
  const scope = {schema:'usct.private-chapter-native-legal-forest-inline/v1',edition:dto.notes.edition,memberSha256:member,
    inventorySha256:inv,operativeSha256:hash(wire(roots)),dtoSha256:hash(wire(dto)),creditId:dto.credit.id,owner:dto.owner,
    identifier,route:'statute/title-9/chapter-3/section-900/',ancestors:[
      ['title','/us/usc/t9',ownerId(1)],['chapter','/us/usc/t9/ch3',ownerId(2)],
    ],sourceLabel:{number:'§\u202f900.',heading:' Fixture inline native record'},heading:{id:'-900-fixture',text:'§ 900. Fixture inline native record'},
    bookmarks:roots.map((item,i)=>({id:i===0?'subsec-a':'subsec-b',slot:item.position,owner:item.attrs.id})),
    expectedExternalHrefs:[],stageEligible:false,releaseEligible:false,inlineRoles:['date','ref']};
  // Test-only scope, not an issued role or authority.
  const raw=wire(dto), b=wire(scope), p=hash(b);
  const got = forest.adaptIssuedChapterNativeLegalForest(raw,b,p);
  expect(got.payload.content).toStrictEqual([
    {tag:'h1',attrs:{id:'-900-fixture'},children:[{text:'§ 900. Fixture inline native record'}]},
    {tag:'ul',attrs:{},children:[
      {tag:'li',attrs:{id:'subsec-a'},children:[
        {tag:'strong',attrs:{},children:[{text:'(a)'}]}, {text:' Source lead '},
        {tag:'time',attrs:{datetime:'1988-07-01'},children:[{text:'July 1, 1988'}]}, {text:'.'}, {text:'\n'},
      ]}, {text:'\n'},
      {tag:'li',attrs:{id:'subsec-b'},children:[
        {tag:'strong',attrs:{},children:[{text:'(b)'}]}, {text:' Source lead '},
        {tag:'span',attrs:{'data-source-locator':'/us/usc/t5/s553'},children:[{text:'section 553'}]}, {text:', applies.'}, {text:'\n'},
      ]}, {text:'\n'},
    ]},
  ]);
  expect(got).toMatchObject({candidateOnly:true,stageEligible:false,releaseEligible:false});
  const plainScope=wire({...scope,schema:'usct.private-chapter-native-legal-forest/v1',inlineRoles:undefined});
  expect(() => forest.adaptIssuedChapterNativeLegalForest(raw,plainScope,hash(plainScope)))
    .toThrow('Exact authenticated native legal DTO scope');
  // Coherently pin the changed DTO, operative roots and scope so the ordered profile itself must refuse.
  const denyDuplicate = (keep: 0 | 1, role: 'date' | 'ref') => {
    const duplicate=structuredClone(dto);
    const other=duplicate.operative.roots[1-keep]!.children[1]!.children;
    const replacement=structuredClone(duplicate.operative.roots[keep]!.children[1]!.children[0]!);
    replacement.position=other[0]!.position;
    other[0]=replacement;
    const changed=wire(duplicate);
    const bound=wire({...scope,inlineRoles:[role,role],dtoSha256:hash(changed),
      operativeSha256:hash(wire(duplicate.operative.roots))});
    expect(() => forest.adaptIssuedChapterNativeLegalForest(changed,bound,hash(bound)))
      .toThrow('Exact independently pinned native inline roles');
  };
  denyDuplicate(0,'date');
  denyDuplicate(1,'ref');
  const moved=structuredClone(dto);
  moved.operative.roots[0]!.children[1]!.children[0]!.position=[3,1,0];
  const w=wire(moved), control=wire({...scope,dtoSha256:hash(w),operativeSha256:hash(wire(moved.operative.roots))});
  expect(() => forest.adaptIssuedChapterNativeLegalForest(w,control,hash(control))).toThrow('Exact native source QName, position or role');
  const wrongDate=Buffer.from(raw.toString().replace('1988-07-01','1988-07-02'));
  expect(() => forest.adaptIssuedChapterNativeLegalForest(wrongDate,b,p)).toThrow('Independent native DTO pin');
});

test('dated numbered chapter scope keeps source time and chapeau separate from historical bookmarks', () => {
  const q='{http://xml.house.gov/schemas/uslm/1.0}';
  const node=(tag:string,position:number[],attrs:Record<string,string>,text:string|null,
    tail:string|null,children:unknown[]=[])=>({attrs,children,position,qname:q+tag,tail,text});
  const id=(n:number)=>'id00000000-0000-0000-0000-'+String(n).padStart(12,'0');
  const identifier='/us/usc/t9/s900', member='a'.repeat(64), iso='1958-06-10', words='June 10, 1958';
  const date=(position:number[],tail:string|null)=>node('date',position,{date:iso},words,tail);
  const head=node('heading',[1],{},' Example ending ', '\n',[date([1,0],null)]);
  const lead=node('chapeau',[2],{class:'indent0',style:'-uslm-lc:I11'},'Effective ',null,[date([2,0],':')]);
  const para=(n:number)=>node('paragraph',[n+2],{class:'indent1',style:'-uslm-lc:I12',id:id(n+4),
    identifier:identifier+'/'+n},null,'\n',[node('num',[n+2,0],{value:String(n)},'('+n+')',null),
    node('content',[n+2,1],{},' Before ', '\n',n===2?[date([4,1,0],'.')]:[])]);
  const roots=[head,lead,para(1),para(2)];
  const dto={profile:'private-composite-owner-v1',owner:id(3),identifier,path:'statutes/title-9/chapter-3/section-900.md',
    operative:{profile:'dated-heading-chapeau-numbered-v1',roots},credit:{id:id(4)},notes:{
      owner:id(3),identifier,edition:'PL 119-154',memberSha256:member,titleId:id(1),chapterId:id(2),chapterIdentifier:'/us/usc/t9/ch3',
    },candidateOnly:true,releaseEligible:false,stageEligible:false};
  const scope={schema:'usct.private-chapter-native-legal-forest-dated-numbered/v1',edition:dto.notes.edition,memberSha256:member,
    inventorySha256:'b'.repeat(64),operativeSha256:hash(wire(roots)),dtoSha256:hash(wire(dto)),creditId:dto.credit.id,
    owner:dto.owner,identifier,route:'statute/title-9/chapter-3/section-900/',ancestors:[
      ['title','/us/usc/t9',id(1)],['chapter','/us/usc/t9/ch3',id(2)],
    ],sourceLabel:{number:'§\u202f900.',heading:' Example ending '+words},
    heading:{id:'-900-'+('historic-'.repeat(16))+'bookmark',text:'§ 900. Example ending '+words},
    bookmarks:[{id:'subsec-1',slot:[3],owner:id(5)},{id:'subsec-2',slot:[4],owner:id(6)}],
    sourceHeadingSha256:hash(wire(head)),expectedExternalHrefs:[],stageEligible:false,releaseEligible:false};
  const raw=wire(dto), b=wire(scope), p=hash(b);
  const got=forest.adaptIssuedChapterNativeLegalForest(raw,b,p);
  const time={tag:'time',attrs:{datetime:iso},children:[{text:words}]};
  expect(got.payload.content).toStrictEqual([
    {tag:'h1',attrs:{id:scope.heading.id},children:[{text:'§ 900. Example ending '},time]}, {text:'\n'},
    {tag:'p',attrs:{},children:[{text:'Effective '},time,{text:':'}]},
    {tag:'ul',attrs:{},children:[
      {tag:'li',attrs:{id:'subsec-1'},children:[{tag:'strong',attrs:{},children:[{text:'(1)'}]},{text:' Before '},{text:'\n'}]},
      {text:'\n'},
      {tag:'li',attrs:{id:'subsec-2'},children:[{tag:'strong',attrs:{},children:[{text:'(2)'}]},{text:' Before '},
        time,{text:'.'},{text:'\n'}]}, {text:'\n'},
    ]},
  ]);
  const wrong=Buffer.from(raw.toString().replace(iso,'1958-06-11'));
  const expectedDto=JSON.parse(wrong.toString()) as typeof dto;
  const coherent=wire({...scope,dtoSha256:hash(wrong),operativeSha256:hash(wire(expectedDto.operative.roots))});
  expect(() => forest.adaptIssuedChapterNativeLegalForest(wrong,coherent,hash(coherent)))
    .toThrow('Exact independent dated source heading');
  const wrongBookmark=wire({...scope,heading:{...scope.heading,id:'-900-shortened'}});
  expect(() => forest.adaptIssuedChapterNativeLegalForest(raw,wrongBookmark,p))
    .toThrow('Independent chapter native scope pin');
});

test('flat chapter scopes admit only one authored paragraph and no provision bookmarks', () => {
  const id=(n:number)=>'id00000000-0000-0000-0000-'+String(n).padStart(12,'0');
  const identifier='/us/usc/t9/s900', member='a'.repeat(64);
  const text=(value:string)=>({kind:'text',text:value});
  const day={kind:'date',date:'1958-06-10',text:'June 10, 1958'};
  const head={id:'-900-fixture',text:'§ 900. Fixture'};
  const dto={profile:'private-composite-owner-v1',owner:id(3),identifier,path:'statutes/title-9/chapter-3/section-900.md',
    operative:[text('Before '),day,text(', after.')],credit:{id:id(4)},notes:{
      owner:id(3),identifier,edition:'PL 119-154',memberSha256:member,titleId:id(1),chapterId:id(2),chapterIdentifier:'/us/usc/t9/ch3',
    },candidateOnly:true,stageEligible:false,releaseEligible:false};
  const scope={schema:'usct.private-chapter-flat-legal-date/v1',edition:dto.notes.edition,memberSha256:member,
    inventorySha256:'b'.repeat(64),creditId:dto.credit.id,owner:dto.owner,identifier,route:'statute/title-9/chapter-3/section-900/',
    ancestors:[['title','/us/usc/t9',id(1)],['chapter','/us/usc/t9/ch3',id(2)]],sourceLabel:{number:'§\u202f900.',heading:' Fixture'},
    heading:head,bookmarks:[],expectedExternalHrefs:[],stageEligible:false,releaseEligible:false};
  const w=(operative:unknown,scopeChanges:Record<string,unknown>={})=>{
    const raw=wire({...dto,operative}), wrapped=wire({...scope,...scopeChanges,dtoSha256:hash(raw),operativeSha256:hash(wire(operative))});
    return {raw,wrapped,pin:hash(wrapped)};
  };
  const call=(input:ReturnType<typeof w>)=>forest.adaptIssuedChapterNativeLegalForest(input.raw,input.wrapped,input.pin);
  const scoped=w(dto.operative);
  expect(call(scoped).payload.content).toStrictEqual([
    {tag:'h1',attrs:{id:head.id},children:[{text:head.text}]},
    {tag:'p',attrs:{},children:[{text:'Before '},{tag:'time',attrs:{datetime:day.date},children:[{text:day.text}]},{text:', after.'}]},
  ]);
  expect(call(w([text('Before only.')],{schema:'usct.private-chapter-flat-legal-plain/v1'})).payload.content).toStrictEqual([
    {tag:'h1',attrs:{id:head.id},children:[{text:head.text}]},
    {tag:'p',attrs:{},children:[{text:'Before only.'}]},
  ]);
  const mixedRolePins={creditArtifactSha256:'c'.repeat(64),expectedNotesLaneSha256:'d'.repeat(64)};
  const mixed={profile:'two-publication-mixed-notes-v1',...mixedRolePins};
  const mixedRaw=wire({...dto,operative:[text('Before only.')],mixed});
  const flatMixed={...scope,schema:'usct.private-chapter-flat-legal-plain-mixed/v1',mixedRolePins,
    dtoSha256:hash(mixedRaw),operativeSha256:hash(wire([text('Before only.')]))};
  const mixedScope=wire(flatMixed);
  expect(forest.adaptIssuedChapterNativeLegalForest(mixedRaw,mixedScope,hash(mixedScope)).payload.content)
    .toStrictEqual(call(w([text('Before only.')],{schema:'usct.private-chapter-flat-legal-plain/v1'})).payload.content);
  const mismatched=wire({...flatMixed,mixedRolePins:{...mixedRolePins,expectedNotesLaneSha256:'e'.repeat(64)}});
  expect(()=>forest.adaptIssuedChapterNativeLegalForest(mixedRaw,mismatched,hash(mismatched)))
    .toThrow('Exact authenticated native legal DTO scope');
  const noScopeRole=wire({...flatMixed,schema:'usct.private-chapter-flat-legal-plain/v1',mixedRolePins:undefined});
  expect(()=>forest.adaptIssuedChapterNativeLegalForest(mixedRaw,noScopeRole,hash(noScopeRole)))
    .toThrow('Exact authenticated native legal DTO scope');
  const moved=w([dto.operative[0],dto.operative[2],day]);
  expect(()=>call(moved)).toThrow('Exact flat operative date role');
  const malformed=w([dto.operative[0],{...day,date:'1958-02-30'},dto.operative[2]]);
  expect(()=>call(malformed)).toThrow('Exact flat operative date role');
  const wrongISO=w([dto.operative[0],{...day,date:'1958-06-11'},dto.operative[2]]);
  expect(()=>forest.adaptIssuedChapterNativeLegalForest(wrongISO.raw,scoped.wrapped,scoped.pin)).toThrow('Independent native DTO pin');
  expect(()=>call(w(dto.operative,{owner:id(5)}))).toThrow('Exact authenticated native legal DTO scope');
  expect(()=>call(w(dto.operative,{bookmarks:[{id:'subsec-a',owner:id(6),slot:[2]}]}))).toThrow('Independent native bookmark count');
  expect(()=>call(w([...dto.operative,text('Extra')]))).toThrow('Exact authenticated flat legal DTO scope');
  expect(()=>call(w([text('Before '),{...day,href:'/us/usc/t9/s9'},text(', after.')]))).toThrow('Exact flat operative date role');
});

const nativePublicExpected = [
  { section: 305, scope: 'ca08dd472c4e07f49397b8b39455d365696f46111383060ffebd94863ad8750d',
    dto: '3e2b87b51d4484b89c7d9ebf078dc4f47819c34c28c2309d45c277eb3794b742',
    law: '27647d78734a36e73e2eb53ac9a04036b90420977cde2bf1a406e0fef231de4a' },
  { section: 306, scope: 'a80dc2a801ca7b2734d6ae0722123911ef528ef5e9b56b2af74593c3cc654216',
    dto: 'c012665d31056031e63980eace9974553a0738154055cc8476ffa94f189d14b6',
    law: '3e17381518b33331ce009b425d611172c741163cab31dda5f5738addca52b7e7' },
];

test.each(nativePublicExpected)('preserves public OLRC §$section native law and bookmarks', expected => {
  const { provenance, cases } = nativeTitle9;
  const row = cases.find(item => item.section === expected.section)!;
  expect(provenance.memberSha256).toBe('817af17f4d426b6fa4a3c561cb4a22591cb6ff53f7c7ca5101ca4a587589ca2e');
  expect(row.scope.memberSha256).toBe(provenance.memberSha256);
  const digest = (s: string) => createHash('sha256').update(s).digest('hex');
  const raw = JSON.stringify(row.dto);
  const scope = Buffer.from(JSON.stringify(row.scope));
  expect(digest(raw)).toBe(expected.dto);
  const result = forest.adaptIssuedChapterNativeLegalForest(Buffer.from(raw), scope, expected.scope);
  const content = result.payload.content;
  const lexical = JSON.stringify(content);
  expect(digest(lexical)).toBe(expected.law);
  expect(result.stageEligible).toBe(false);
  expect(result.releaseEligible).toBe(false);
  expect(lexical).not.toMatch(/"href"|data-editorial-lane|Effective Date|104 Stat/);

  const heading = content[0];
  if (expected.section === 305) {
    expect(heading).toMatchObject({ tag: 'h1', attrs: {
      id: '-305-relationship-between-the-inter-american-convention-and-the-convention-on-the-recognition-and-enforcement-of-foreign-arbitral-awards-of-june-10-1958',
    }, children: [expect.anything(), {
      tag: 'time', attrs: { datetime: '1958-06-10' }, children: [{ text: 'June 10, 1958' }],
    }] });
    expect(content[1]).toEqual({ text: '\n' });
    expect(lexical).toContain('"id":"subsec-1"');
    expect(lexical).toContain('"id":"subsec-2"');
  } else {
    expect(heading).toMatchObject({ tag: 'h1', attrs: {
      id: '-306-applicable-rules-of-inter-american-commercial-arbitration-commission',
    } });
    expect(lexical).toContain('"datetime":"1988-07-01"},"children":[{"text":"July 1, 1988"}]},{"text":"."}');
    expect(lexical).toContain('"data-source-locator":"/us/usc/t5/s553"},"children":[{"text":"section 553 of title 5"}]},{"text":", consistent with');
    expect(lexical).toContain('"id":"subsec-a"');
    expect(lexical).toContain('"id":"subsec-b"');
  }

  // Change one native role without changing what a reader sees. Expected pins stay fixed.
  const [from, to] = expected.section === 305
    ? ['"date":"1958-06-10"', '"date":"1958-06-11"']
    : ['"href":"/us/usc/t5/s553"', '"href":"/us/usc/t5/s552"'];
  const changed = raw.replace(from!, to!);
  expect(changed).not.toBe(raw);
  expect(() => forest.adaptIssuedChapterNativeLegalForest(Buffer.from(changed), scope, expected.scope))
    .toThrow('Independent native DTO pin');
});

test('composes exact public §305 single-publication Credit without changing native law', () => {
  const row = nativeTitle9.cases.find(item => item.section === 305)!;
  const scope = Buffer.from(JSON.stringify(row.scope));
  const raw = Buffer.from(JSON.stringify(row.dto));
  const scopePin = 'ca08dd472c4e07f49397b8b39455d365696f46111383060ffebd94863ad8750d';
  const lanePin = '8b9257e13d3815e263ecb4311a63b6a00ec8973dd5cc72d7db237d014980dc41';
  const expectedCreditWire = "{\"tag\":\"div\",\"attrs\":{\"data-editorial-lane\":\"credit\",\"data-pagefind-ignore\":\"all\",\"id\":\"id7ca5822b-76cd-11f0-b8ae-e369934592a4\"},\"children\":[{\"tag\":\"h2\",\"attrs\":{\"id\":\"source-credit\"},\"children\":[{\"text\":\"Source Credit\"}]},{\"tag\":\"p\",\"attrs\":{},\"children\":[{\"text\":\"(Added \"},{\"tag\":\"span\",\"attrs\":{\"data-source-locator\":\"/us/pl/101/369/s1\"},\"children\":[{\"text\":\"Pub. L. 101–369, § 1\"}]},{\"text\":\", \"},{\"tag\":\"time\",\"attrs\":{\"datetime\":\"1990-08-15\"},\"children\":[{\"text\":\"Aug. 15, 1990\"}]},{\"text\":\", \"},{\"tag\":\"span\",\"attrs\":{\"data-source-locator\":\"/us/stat/104/449\"},\"children\":[{\"text\":\"104 Stat. 449\"}]},{\"text\":\".)\"}]}]}";
  const hash = (value:string) => createHash('sha256').update(value).digest('hex');
  expect(hash(expectedCreditWire)).toBe(lanePin);
  const law = forest.adaptIssuedChapterNativeLegalForest(raw,scope,scopePin);
  const composed = forest.adaptIssuedChapterNativeDatedOwnerWithCredit(raw,scope,scopePin,lanePin);
  expect(composed.payload.content.slice(0,-1)).toEqual(law.payload.content);
  expect(hash(JSON.stringify(law.payload.content))).toBe('27647d78734a36e73e2eb53ac9a04036b90420977cde2bf1a406e0fef231de4a');
  expect(JSON.stringify(composed.payload.content.at(-1))).toBe(expectedCreditWire);
  expect(JSON.stringify(composed.payload.content)).not.toMatch(/"href"|Effective Date|data-editorial-lane":"notes/);
  expect(composed.stageEligible).toBe(false);
  expect(composed.releaseEligible).toBe(false);
  for (const [from,to] of [
    [row.scope.owner, 'id7ca5822f-76cd-11f0-b8ae-e369934592a4'],
    [row.scope.creditId, 'id7ca58237-76cd-11f0-b8ae-e369934592a4'],
    ['"date":"1990-08-15"','"date":"1990-08-16"'],
    ['"kind":"inert-locator"','"kind":"text"'],
  ] as const) {
    const changed = raw.toString().replace(from,to);
    expect(changed).not.toBe(raw.toString());
    expect(() => forest.adaptIssuedChapterNativeDatedOwnerWithCredit(Buffer.from(changed),scope,scopePin,lanePin))
      .toThrow('Independent native DTO pin');
  }
  expect(() => forest.adaptIssuedChapterNativeDatedOwnerWithCredit(raw,scope,scopePin,'0'.repeat(64)))
    .toThrow('Independent native Credit lane differs');
});
