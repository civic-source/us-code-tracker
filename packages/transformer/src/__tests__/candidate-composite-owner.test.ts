import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import { traceOwnedTitleAdmission } from '../owned-title.js';
import { admitTwoPublicationCredit, type TwoPublicationCreditProof, type TwoPublicationCreditRun } from '../candidate-two-publication-credit.js';

const sha = (raw: string) => createHash('sha256').update(raw).digest('hex');
const hash = (v: unknown) => sha(JSON.stringify(v));
const id = (n: number) => 'id00000000-0000-0000-0000-' + String(n).padStart(12, '0');
const title = '/us/usc/t9';
const chapter = title + '/ch2';
const release = 'PL 119-154';
const first = title + '/s201';
const creditRef = '/us/pl/1/1/s1';
const statRef = '/us/stat/1/1';
const prefix = 'Effective ';
const date = 'June 10, 1958';
const tail = ', the rule applies.';
const iso = '1958-06-10';
const p = '<p class="indent0" style="-uslm-lc:I11">';
const credit = (n: number) => `<sourceCredit id="${id(n)}">(Added <ref href="${creditRef}">Pub. L. 1–1</ref>, <date date="2000-01-01">Jan. 1, 2000</date>, <ref href="${statRef}">1 Stat. 1</ref>.)</sourceCredit>`;
const notes = `<notes type="uscNote" id="${id(7)}"><note id="${id(8)}" topic="statutoryNotes" role="crossHeading" style="-uslm-lc:I74"><heading class="centered"><b>Statutory Notes and Related Subsidiaries</b></heading></note><note id="${id(9)}" topic="effectiveDate" style="-uslm-lc:I74"><heading class="centered smallCaps">Effective Date</heading><p class="indent0" style="-uslm-lc:I21">Effective <date date="2000-01-01">Jan. 1, 2000</date>, see <ref href="${creditRef}">Pub. L. 1–1</ref> and <ref href="${first}">section 201</ref>.</p></note></notes>`;
const xml = `<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0" identifier="${title}"><meta><docPublicationName>Online@119-154</docPublicationName></meta><main><title id="${id(1)}" identifier="${title}"><num value="9">9</num><chapter id="${id(2)}" identifier="${chapter}"><num value="2">2</num><section id="${id(3)}" identifier="${first}"><num value="201">§ 201. </num><heading>Fixture dated owner</heading><content>${p}${prefix}<date date="${iso}">${date}</date>${tail}</p></content>${credit(5)}${notes}</section><section id="${id(4)}" identifier="${title}/s202"><num value="202">§ 202. </num><heading>Fixture other owner</heading><content>${p}Different body.</p></content>${credit(6)}</section></chapter></title></main></uscDoc>`;
const sourceSha256=sha(xml);
const options={ title:'9', release, sourceSha256, generatedAt:'2026-12-02T00:00:00.000Z' };
const manifest = {schema:'usct.publisher-owner-inventory/v1',title:'9',release,sourceSha256,
  records:[201,202].map((section,i)=>({publisherId:id(3+i),identifier:title+'/s'+section,chapterIdentifier:chapter,
    label:String(section),sourceStatus:null,disposition:'chapter',members:null,path:`statutes/title-9/chapter-2/section-${section}.md`}))};
const manifestRaw=JSON.stringify(manifest);
const inventorySha256=sha(manifestRaw);
const t=(text: string)=>({kind:'text',text});
const d=(date: string,text: string)=>({kind:'date',date,text});
const ref=(locator: string,text: string)=>({kind:'inert-locator',locator,text});
const body=[t(prefix),d(iso,date),t(tail)];
const expectedCredit={id:id(5),atoms:[t('(Added '),ref(creditRef,'Pub. L. 1–1'),t(', '),d('2000-01-01','Jan. 1, 2000'),
  t(', '),ref(statRef,'1 Stat. 1'),t('.)')]};
const expectedNotes={owner:id(3),identifier:first,edition:release,memberSha256:sourceSha256,chapterIdentifier:chapter,chapterId:id(2),
  wrapper:id(7),notes:[
    {id:id(8),topic:'statutoryNotes',publisherRole:'crossHeading',heading:{level:3,text:'Statutory Notes and Related Subsidiaries',strong:true},paragraph:null},
    {id:id(9),topic:'effectiveDate',publisherRole:null,heading:{level:4,text:'Effective Date',strong:false},paragraph:[
      t('Effective '),{kind:'date',iso:'2000-01-01',text:'Jan. 1, 2000'},t(', see '),{kind:'locator',locator:creditRef,text:'Pub. L. 1–1'},
      t(' and '),{kind:'locator',locator:first,text:'section 201'},t('.')]}],titleId:id(1),wrapperSlot:4};
const expected={schema:'usct.private-composite-owner-v1',edition:release,sourceSha256,inventorySha256,
  owner:id(3),identifier:first,ancestors:[['title',title,id(1)],['chapter',chapter,id(2)]],path:manifest.records[0]!.path,
  operativeSha256:hash(body),creditSha256:hash(expectedCredit),notesSha256:hash(expectedNotes)};
// Test-only independently constructed expectation; not a real permit or producer-reported pin.
const fixtureProfile=(record=expected, pin=hash(record))=>({
  profile:'private-composite-owner-v1' as const,receiptJson:JSON.stringify(record),expectedReceiptSha256:pin,
});
const check=(profile=fixtureProfile(),source=xml,inv=manifestRaw,pin=inventorySha256)=>
  traceOwnedTitleAdmission(source,options,inv,pin,undefined,undefined,profile);
function refused(result: ReturnType<typeof check>, message: string) {
  if (result.ok) throw new Error('unexpected admitted compiler result');
  expect(result.error.message).toContain(message);
}

test('composite candidate output preserves exact roles and still reconciles the whole roster', () => {
  const legacy=traceOwnedTitleAdmission(xml,options,manifestRaw,inventorySha256);
  const current=check();
  if (!current.ok) throw current.error;
  if (!legacy.ok) throw legacy.error;
  expect(legacy.value).not.toHaveProperty('compositeOwner');
  const { compositeOwner, ...baseline }=current.value;
  expect(baseline).toEqual(legacy.value);
  expect(compositeOwner).toEqual({profile:'private-composite-owner-v1',owner:id(3),identifier:first,path:expected.path,
    operative:body,credit:expectedCredit,notes:expectedNotes,candidateOnly:true,releaseEligible:false,stageEligible:false});
  refused(check(fixtureProfile(expected,'0'.repeat(64)),'not XML'),'Independent composite owner receipt');
  refused(check(fixtureProfile({...expected,operativeSha256:hash([t(prefix),d('1958-06-11',date),t(tail)])})),'operative or Credit roles differ');
  refused(check(fixtureProfile({...expected,creditSha256:hash({...expectedCredit,id:id(6)})})),'operative or Credit roles differ');
  const roster=structuredClone(manifest);
  roster.records[1]!.publisherId=id(10);
  const bad=JSON.stringify(roster);
  refused(check(fixtureProfile({...expected,inventorySha256:sha(bad)}),xml,bad,sha(bad)),'ordinal 1');
  const foreign=xml.replace('<date date="' + iso + '">','<date xmlns="urn:foreign" date="' + iso + '">');
  const foreignOptions={...options,sourceSha256:sha(foreign)};
  const foreignInv=JSON.stringify({...manifest,sourceSha256:foreignOptions.sourceSha256});
  const foreignManifestPin=sha(foreignInv);
  refused(traceOwnedTitleAdmission(foreign,foreignOptions,foreignInv,foreignManifestPin,undefined,undefined,
    fixtureProfile({...expected,sourceSha256:foreignOptions.sourceSha256,inventorySha256:foreignManifestPin})),
  'Unsupported expanded name');
  const moved=xml.replace(credit(5)+notes,notes+credit(5));
  const movedOptions={...options,sourceSha256:sha(moved)};
  const movedInv=JSON.stringify({...manifest,sourceSha256:movedOptions.sourceSha256});
  const movedManifestPin=sha(movedInv);
  refused(traceOwnedTitleAdmission(moved,movedOptions,movedInv,movedManifestPin,undefined,undefined,
    fixtureProfile({...expected,sourceSha256:movedOptions.sourceSha256,inventorySha256:movedManifestPin})),
  'Unexpected direct composite owner roles');
  refused(traceOwnedTitleAdmission(xml,options,manifestRaw,inventorySha256,{json:'',sha256:''},undefined,fixtureProfile()),
    'Separate typed candidate decisions required');
});

test('one native USC locator remains inert under original expected role digest', () => {
  const target = '/us/usc/t9/s202';
  const source = xml.replace('<date date="'+iso+'">'+date+'</date>', '<ref href="'+target+'">'+date+'</ref>');
  const sourceOptions = {...options,sourceSha256:sha(source)};
  const sourceManifest = JSON.stringify({...manifest,sourceSha256:sourceOptions.sourceSha256});
  const sourceInventoryPin=sha(sourceManifest);
  const atoms=[t(prefix),ref(target,date),t(tail)];
  const sourceReceipt={...expected,sourceSha256:sourceOptions.sourceSha256,inventorySha256:sourceInventoryPin,
    operativeSha256:hash(atoms),notesSha256:hash({...expectedNotes,memberSha256:sourceOptions.sourceSha256})};
  const read=(e=sourceReceipt)=>traceOwnedTitleAdmission(source,sourceOptions,sourceManifest,sourceInventoryPin,undefined,undefined,
    fixtureProfile(e));
  const actual=read();
  if (!actual.ok) throw actual.error;
  expect(actual.value.compositeOwner?.operative).toEqual(atoms);
  for (const inline of [
    '<em>unknown object</em><ref href="'+target+'">'+date+'</ref>',
    '<ref href="'+target+'">'+date+'</ref><ref href="'+target+'">extra</ref>',
  ]) {
    const mutated=source.replace('<ref href="'+target+'">'+date+'</ref>',inline);
    const mutatedOptions={...sourceOptions,sourceSha256:sha(mutated)};
    const manifestBytes=JSON.stringify({...manifest,sourceSha256:mutatedOptions.sourceSha256});
    const manifestPin=sha(manifestBytes);
    const altered=traceOwnedTitleAdmission(mutated,mutatedOptions,manifestBytes,manifestPin,undefined,undefined,
      fixtureProfile({...sourceReceipt,sourceSha256:mutatedOptions.sourceSha256,inventorySha256:manifestPin}));
    refused(altered,inline.startsWith('<em>')?'Unsupported expanded name':'Unsupported composite operative inline role');
  }
  refused(read({...sourceReceipt,operativeSha256:hash([t(prefix),ref('/us/usc/t9/s203',date),t(tail)])}),
    'operative or Credit roles differ');
});

test('explicit composite candidate accepts only the pinned literal paragraph when there is no inline role', () => {
  const dateElement = '<date date="'+iso+'">'+date+'</date>';
  const whole = prefix+date+tail;
  const atoms = [t(whole)];
  const read = (source: string, operativeSha256 = hash(atoms)) => {
    const sourceOptions = {...options,sourceSha256:sha(source)};
    const sourceManifest = JSON.stringify({...manifest,sourceSha256:sourceOptions.sourceSha256});
    const sourceInventoryPin = sha(sourceManifest);
    return traceOwnedTitleAdmission(source,sourceOptions,sourceManifest,sourceInventoryPin,undefined,undefined,
      fixtureProfile({...expected,sourceSha256:sourceOptions.sourceSha256,inventorySha256:sourceInventoryPin,
        operativeSha256,notesSha256:hash({...expectedNotes,memberSha256:sourceOptions.sourceSha256})}));
  };
  const plain = xml.replace(dateElement,date);
  expect(plain).not.toBe(xml);
  const actual = read(plain);
  if (!actual.ok) throw actual.error;
  expect(actual.value.compositeOwner?.operative).toEqual(atoms);
  refused(read(plain,hash([t(whole+' ')])),'operative or Credit roles differ');
  refused(read(xml.replace(dateElement,date+' ')),'operative or Credit roles differ');
  refused(read(xml.replace(dateElement,'<ref xmlns="urn:foreign" href="/us/usc/t9/s1">'+date+'</ref>')),
    'Unsupported expanded name');
  refused(read(xml.replace(dateElement,'<date date="'+iso+'">'+date+'</date>'+dateElement)),
    'Unsupported composite operative inline role');
});

// Synthetic is deliberately not publication authority. Expected roles are constructed apart from XML.
test('composite mixed Notes and two dated Credit groups require all independent pins', () => {
  const law = '/us/pl/117/90';
  const nestedLaw = law + '/s2/b/1/B';
  const lateDate = '2022-03-03';
  const added = '(Added ';
  const amended = '; amended ';
  const secondText = 'Pub. L. 117–90, section 2(b)(1)(B)';
  const twoCredit = `<sourceCredit id="${id(5)}">${added}<ref href="${creditRef}">Pub. L. 1–1</ref>, <date date="2000-01-01">Jan. 1, 2000</date>, <ref href="${statRef}">1 Stat. 1</ref>${amended}<ref href="${nestedLaw}">${secondText}</ref>, <date date="${lateDate}">Mar. 3, 2022</date>, <ref href="/us/stat/136/27">136 Stat. 27</ref>.)</sourceCredit>`;
  const cross = (idNumber: number, topic: string, label: string) =>
    `<note id="${id(idNumber)}" topic="${topic}" role="crossHeading" style="-uslm-lc:I74"><heading class="centered"><b>${label}</b></heading></note>`;
  const child = (idNumber: number, topic: string, label: string, para: string) =>
    `<note id="${id(idNumber)}" topic="${topic}" style="-uslm-lc:I74"><heading class="centered smallCaps">${label}</heading><p class="indent0" style="-uslm-lc:I21">${para}</p></note>`;
  const editor = cross(11,'editorialNotes','Editorial Notes');
  const statutory = cross(8,'statutoryNotes','Statutory Notes and Related Subsidiaries');
  const amend = child(12,'amendments','Amendments',`2022—<ref href="${law}">Pub. L. 117–90</ref> amended the heading.`);
  const effective = child(13,'effectiveDateOfAmendment','Effective Date of 2022 Amendment',
    `Amendment by <ref href="${law}">Pub. L. 117–90</ref> effective <date date="${lateDate}">Mar. 3, 2022</date>, see <ref href="${law}/s3">section 3</ref> under <ref href="${first}">section 201</ref>.`);
  const finalNote = notes.slice(notes.indexOf('<note id="'+id(9)+'"'),-'</notes>'.length);
  const mixedNotes = `<notes type="uscNote" id="${id(7)}">${editor}${amend}${statutory}${effective}${finalNote}</notes>`;
  const source = xml.replace(credit(5),twoCredit).replace(notes,mixedNotes);
  const locator=(locator:string,text:string)=>({kind:'locator',locator,text});
  const model = {...expectedNotes,memberSha256:sha(source),notes:[
    {id:id(11),topic:'editorialNotes',publisherRole:'crossHeading',heading:{level:3,text:'Editorial Notes',strong:true},paragraph:null},
    {id:id(12),topic:'amendments',publisherRole:null,heading:{level:4,text:'Amendments',strong:false},
      paragraph:[t('2022—'),locator(law,'Pub. L. 117–90'),t(' amended the heading.')]},
    expectedNotes.notes[0],
    {id:id(13),topic:'effectiveDateOfAmendment',publisherRole:null,heading:{level:4,text:'Effective Date of 2022 Amendment',strong:false},
      paragraph:[t('Amendment by '),locator(law,'Pub. L. 117–90'),t(' effective '),{kind:'date',iso:lateDate,text:'Mar. 3, 2022'},
        t(', see '),locator(law+'/s3','section 3'),t(' under '),locator(first,'section 201'),t('.')]},
    expectedNotes.notes[1],
  ]};
  const creditAtoms=[...expectedCredit.atoms.slice(0,-1),t(amended),ref(nestedLaw,secondText),t(', '),d(lateDate,'Mar. 3, 2022'),
    t(', '),ref('/us/stat/136/27','136 Stat. 27'),t('.)')];
  const creditModel = {id:id(5),atoms:creditAtoms};
  const artifact = (sourceHash:string)=>({owner:id(3),identifier:first,memberSha256:sourceHash,creditId:id(5),
    runs:[t(added),locator(creditRef,'Pub. L. 1–1'),t(', '),{kind:'date',iso:'2000-01-01',text:'Jan. 1, 2000'},
      t(', '),locator(statRef,'1 Stat. 1'),t(amended),locator(nestedLaw,secondText),t(', '),{kind:'date',iso:lateDate,text:'Mar. 3, 2022'},
      t(', '),locator('/us/stat/136/27','136 Stat. 27'),t('.)')]});
  const readerLaneFixturePin = 'b'.repeat(64); // detached later renderer expectation; no fixture grant.
  const readMixed = (raw:string, omitProfile=false, detachedArtifactPin?:string) => {
    const sourceHash=sha(raw), sourceOptions={...options,sourceSha256:sourceHash};
    const sourceManifest=JSON.stringify({...manifest,sourceSha256:sourceHash});
    const inventoryPin=sha(sourceManifest);
    const receipt={...expected,sourceSha256:sourceHash,inventorySha256:inventoryPin,creditSha256:hash(creditModel),
      notesSha256:hash({...model,memberSha256:sourceHash}),
      ...(omitProfile ? {} : {mixed:{profile:'two-publication-mixed-notes-v1',
        creditArtifactSha256:detachedArtifactPin ?? hash(artifact(sourceHash)),expectedNotesLaneSha256:readerLaneFixturePin}})};
    return traceOwnedTitleAdmission(raw,sourceOptions,sourceManifest,inventoryPin,undefined,undefined,fixtureProfile(receipt));
  };
  const result=readMixed(source);
  if(!result.ok) throw result.error;
  expect(result.value.compositeOwner?.credit).toEqual(creditModel);
  expect(result.value.compositeOwner?.notes).toEqual(model);
  expect(result.value.compositeOwner?.mixed?.expectedNotesLaneSha256).toBe(readerLaneFixturePin);
  expect(result.value.compositeOwner?.stageEligible).toBe(false);
  refused(readMixed(source,true), 'Unexpected notice inline role order');
  refused(readMixed(source.replace(nestedLaw,nestedLaw.toLowerCase())), 'independent atom artifact pin');
  const originalArtifact = artifact(sha(source));
  const originalArtifactPin = hash(originalArtifact);
  const wrongDate = source.replace('date="'+lateDate+'"', 'date="2022-03-04"');
  expect(wrongDate).not.toBe(source);
  refused(readMixed(wrongDate), 'independent atom artifact pin');

  const firstGroupStart = twoCredit.indexOf('<ref ');
  const separator = twoCredit.indexOf(amended);
  const lastGroupEnd = twoCredit.indexOf('.)</sourceCredit>');
  const swappedCredit = twoCredit.slice(0, firstGroupStart) +
    twoCredit.slice(separator + amended.length, lastGroupEnd) + amended +
    twoCredit.slice(firstGroupStart, separator) + twoCredit.slice(lastGroupEnd);
  expect(swappedCredit).not.toBe(twoCredit);
  refused(readMixed(source.replace(twoCredit, swappedCredit)), 'independent atom artifact pin');

  // Text and all runs stay identical; the detached fixture belongs to a different provenance.
  for (const foreign of [{owner:id(4)}, {memberSha256:'c'.repeat(64)}, {creditId:id(6)}]) {
    const foreignPin = hash({...originalArtifact, ...foreign});
    expect(foreignPin).not.toBe(originalArtifactPin);
    refused(readMixed(source, false, foreignPin), 'independent atom artifact pin');
  }
  refused(readMixed(source.replace(editor+amend+statutory,statutory+amend+editor)), 'unsupported editorial attributes, role or provenance');
});

test('candidate ordered native subsections require source UUID slots, official numbers and literal tails', () => {
  const nativeIdA = id(20);
  const nativeIdB = id(21);
  const marker = 'ordered-two-subsections-v1';
  const role = { profile: marker, publisherIds: [nativeIdA, nativeIdB] };
  const qname = '{http://xml.house.gov/schemas/uslm/1.0}';
  const forest = (['a', 'b'] as const).map((label, i) => {
    const slot = 2 + i;
    return {
      attrs: { class: 'indent0', id: i === 0 ? nativeIdA : nativeIdB, identifier: first + '/' + label, style: '-uslm-lc:I11' },
      children: [
        { attrs: { value: label }, children: [], position: [slot, 0], qname: qname + 'num', tail: null, text: '(' + label + ')' },
        { attrs: {}, children: [], position: [slot, 1], qname: qname + 'content', tail: '\n', text: i === 0 ? ' First.' : ' Second.' },
      ], position: [slot], qname: qname + 'subsection', tail: '\n', text: null,
    };
  });
  const part = (label: string, uuid: string, content: string) =>
    '<subsection class="indent0" id="' + uuid + '" identifier="' + first + '/' + label
    + '" style="-uslm-lc:I11"><num value="' + label + '">(' + label + ')</num><content>'
    + content + '</content>\n</subsection>\n';
  const aa = part('a', nativeIdA, ' First.');
  const bb = part('b', nativeIdB, ' Second.');
  const section = (children: string) => xml.replace('<content>' + p + prefix + '<date date="'
    + iso + '">' + date + '</date>' + tail + '</p></content>', children);
  const call = (children: string, forestHash = hash(forest), profile: typeof role | null = role) => {
    const source = section(children);
    const sourceOptions = { ...options, sourceSha256: sha(source) };
    const sourceManifest = JSON.stringify({ ...manifest, sourceSha256: sourceOptions.sourceSha256 });
    const actualInventoryPin = sha(sourceManifest);
    const receipt = { ...expected, sourceSha256: sourceOptions.sourceSha256, inventorySha256: actualInventoryPin,
      operativeSha256: forestHash, notesSha256: hash({ ...expectedNotes, wrapperSlot: 5, memberSha256: sourceOptions.sourceSha256 }),
      ...(profile === null ? {} : { nativeForest: profile }) };
    return traceOwnedTitleAdmission(source, sourceOptions, sourceManifest, actualInventoryPin, undefined, undefined, fixtureProfile(receipt));
  };
  expect(section(aa + bb)).not.toBe(xml);
  const got = call(aa + bb);
  if (!got.ok) throw got.error;
  expect(got.value.compositeOwner?.operative).toEqual({ profile: marker, roots: forest });
  expect(got.value.compositeOwner?.stageEligible).toBe(false);
  refused(call(aa + bb, hash(forest), null), 'Unexpected direct composite owner roles');
  const idsSwapped = structuredClone(forest);
  idsSwapped[0]!.attrs.id = nativeIdB;
  idsSwapped[1]!.attrs.id = nativeIdA;
  refused(call(part('a', nativeIdB, ' First.') + part('b', nativeIdA, ' Second.'), hash(idsSwapped)), 'Native subsection identity');
  refused(call(bb + aa, hash([...forest].reverse()), { ...role, publisherIds: [nativeIdB, nativeIdA] }), 'Native subsection identity');
  refused(call(aa.replace('<subsection ', '<subsection xmlns="urn:foreign" ') + bb, hash([...forest, 'foreign'])), 'Unsupported expanded name');
  refused(call(aa.replace('<num value="a">(a)</num>', '(a)') + bb, hash([...forest, 'bare-label'])), 'Unexpected native subsection structural text');
  const wrongNumber = structuredClone(forest);
  wrongNumber[0]!.children[0]!.attrs.value = 'b';
  refused(call(aa.replace('<num value="a">', '<num value="b">') + bb, hash(wrongNumber)), 'original label or body');
  refused(call(aa.replace('</content>\n', '</content>\n ') + bb), 'Independent composite operative or Credit roles differ');
});

test('candidate native subsection inline slots retain separately pinned date, inert code locator, and tails', () => {
  const uslm = '{http://xml.house.gov/schemas/uslm/1.0}';
  const roles = ['date', 'ref'] as const;
  const markers = ['a', 'b'] as const;
  const ids = [id(20), id(21)];
  type Node = { attrs: Record<string, string>; children: Node[]; position: number[]; qname: string; tail: string | null; text: string | null };
  const forest: Node[] = markers.map((letter, i) => {
    const slot = 2 + i;
    const native: Node = {
      attrs: i === 0 ? { date: '1988-07-01' } : { href: '/us/usc/t5/s553' }, children: [], position: [slot,1,0],
      qname: uslm + roles[i], tail: i === 0 ? '.' : ', applies.', text: i === 0 ? 'July 1, 1988' : 'section 553',
    };
    return {
      attrs: { class: 'indent0', id: ids[i]!, identifier: first + '/' + letter, style: '-uslm-lc:I11' },
      children: [
        { attrs: { value: letter }, children: [], position: [slot,0], qname: uslm+'num', tail: null, text: '('+letter+')' },
        { attrs: {}, children: [native], position: [slot,1], qname: uslm+'content', tail: '\n', text: ' Applicable on ' },
      ], position: [slot], qname: uslm+'subsection', tail: '\n', text: null,
    };
  });
  const xmlNode = (n: Node): string => {
    const name = n.qname.slice(n.qname.indexOf('}') + 1);
    const attrs = Object.entries(n.attrs).map(([k,v]) => ' '+k+'="'+v+'"').join('');
    return '<'+name+attrs+'>'+(n.text ?? '')+n.children.map(xmlNode).join('')+'</'+name+'>'+(n.tail ?? '');
  };
  const call = (observed: Node[], independent: Node[] = forest) => {
    const source = xml.replace('<content>'+p+prefix+'<date date="'+iso+'">'+date+'</date>'+tail+'</p></content>',
      observed.map(xmlNode).join(''));
    const sourceOptions = { ...options, sourceSha256: sha(source) };
    const inventory = JSON.stringify({ ...manifest,sourceSha256: sourceOptions.sourceSha256 });
    const roster = sha(inventory);
    const authority = { ...expected,sourceSha256: sourceOptions.sourceSha256,inventorySha256: roster,
      operativeSha256: hash(independent),notesSha256: hash({ ...expectedNotes, wrapperSlot: 5, memberSha256: sourceOptions.sourceSha256 }),
      nativeForest: { profile: 'ordered-two-subsections-inline-v1', publisherIds: ids, inlineRoles: roles } };
    return traceOwnedTitleAdmission(source,sourceOptions,inventory,roster,undefined,undefined,fixtureProfile(authority));
  };
  const got = call(forest);
  if (!got.ok) throw got.error;
  expect(got.value.compositeOwner?.operative).toEqual({ profile: 'ordered-two-subsections-inline-v1', roots: forest });
  expect(got.value.compositeOwner?.releaseEligible).toBe(false);
  const dateLeaf = (f: Node[]) => f[0]!.children[1]!.children[0]!;
  const refLeaf = (f: Node[]) => f[1]!.children[1]!.children[0]!;
  const changed = structuredClone(forest);
  dateLeaf(changed).attrs.date = '1988-07-02';
  refused(call(changed), 'Independent composite operative');
  const uri = structuredClone(forest);
  refLeaf(uri).attrs.href = '/us/usc/t5/s554';
  refused(call(uri), 'Independent composite operative');
  const invalid = structuredClone(forest);
  dateLeaf(invalid).attrs.date = '1988-02-31';
  refused(call(invalid,invalid), 'Incompatible notice inline atom');
  const wrongRole = structuredClone(forest);
  wrongRole[0]!.children[1]!.children[0] = refLeaf(wrongRole);
  refused(call(wrongRole,wrongRole), 'Native subsection inline role or lexical placement differs');
  const noTail = structuredClone(forest);
  dateLeaf(noTail).tail = null;
  refused(call(noTail,noTail), 'Native subsection inline role or lexical placement differs');
  const foreign = structuredClone(forest);
  dateLeaf(foreign).attrs.xmlns = 'urn:foreign';
  refused(call(foreign,foreign), 'Unsupported expanded name');
});

test('candidate dated heading and chapeau preserve three native date positions and ordered numbered paragraphs', () => {
  const q = '{http://xml.house.gov/schemas/uslm/1.0}';
  type Node = { attrs: Record<string,string>; children: Node[]; position: number[]; qname: string; tail: string | null; text: string | null };
  const node = (tag: string, attrs: Node['attrs'], position: number[], text: Node['text'],
    tail: Node['tail'], children: Node[] = []): Node => ({attrs,children,position,qname:q+tag,tail,text});
  const nativeDate = (position: number[], tail: string | null) =>
    node('date',{date:'1958-06-10'},position,'June 10, 1958',tail);
  const firstNative = id(20);
  const secondNative = id(21);
  const forest = [
    node('heading',{},[1],'Convention of ','\n',[nativeDate([1,0],null)]),
    node('chapeau',{class:'indent0',style:'-uslm-lc:I11'},[2],'If the Convention of ',null,[nativeDate([2,0],', applies:')]),
    node('paragraph',{class:'indent1',id:firstNative,identifier:first+'/1',style:'-uslm-lc:I12'},[3],null,'\n',[
      node('num',{value:'1'},[3,0],'(1)',null),node('content',{},[3,1],' The plain rule.','\n'),
    ]),
    node('paragraph',{class:'indent1',id:secondNative,identifier:first+'/2',style:'-uslm-lc:I12'},[4],null,'\n',[
      node('num',{value:'2'},[4,0],'(2)',null),node('content',{},[4,1],' Convention of ','\n',[nativeDate([4,1,0],', shall apply.')]),
    ]),
  ];
  const xmlNode = (n: Node): string => {
    const name = n.qname.slice(n.qname.indexOf('}') + 1);
    const attrs = Object.entries(n.attrs).map(([k,v]) => ' '+k+'="'+v+'"').join('');
    return '<'+name+attrs+'>'+(n.text ?? '')+n.children.map(xmlNode).join('')+'</'+name+'>'+(n.tail ?? '');
  };
  const call = (observed: Node[], independent: Node[] = forest, claimChapter = chapter) => {
    const source = xml.replace('<heading>Fixture dated owner</heading><content>'+p+prefix+
      '<date date="'+iso+'">'+date+'</date>'+tail+'</p></content>',observed.map(xmlNode).join(''));
    const opts = { ...options,sourceSha256:sha(source) };
    const inventory = JSON.stringify({ ...manifest,sourceSha256:opts.sourceSha256 });
    const roster = sha(inventory);
    const authority = { ...expected,sourceSha256:opts.sourceSha256,inventorySha256:roster,
      ancestors: [['title',title,id(1)],['chapter',claimChapter,id(2)]],
      operativeSha256:hash(independent),notesSha256:hash({ ...expectedNotes,wrapperSlot:6,memberSha256:opts.sourceSha256 }),
      nativeForest: { profile:'dated-heading-chapeau-numbered-v1',publisherIds:[firstNative,secondNative],paragraphRoles:['plain','date'] } };
    return traceOwnedTitleAdmission(source,opts,inventory,roster,undefined,undefined,fixtureProfile(authority));
  };
  const got = call(forest);
  if (!got.ok) throw got.error;
  expect(got.value.compositeOwner?.operative).toEqual({profile:'dated-heading-chapeau-numbered-v1',roots:forest});
  expect(got.value.compositeOwner?.stageEligible).toBe(false);
  const edit = (f: (nodes: Node[]) => void) => {const x=structuredClone(forest);f(x);return x;};
  const differentISO = edit(x => { x[0]!.children[0]!.attrs.date = '1958-06-11'; });
  refused(call(differentISO), 'Independent composite operative');
  const invalid = edit(x => { x[0]!.children[0]!.attrs.date = '1958-02-31'; });
  refused(call(invalid,invalid), 'Incompatible notice inline atom');
  const switched = edit(x => { [x[2],x[3]] = [x[3]!,x[2]!]; });
  refused(call(switched,switched), 'Native subsection identity or numbered position');
  refused(call(forest,forest,title+'/ch4'), 'Composite owner identity or direct roles');
  const noTail = edit(x => { x[1]!.children[0]!.tail = null; });
  refused(call(noTail,noTail), 'Native subsection inline role or lexical placement');
  const smallcaps = edit(x => { x[0]!.children[0]!.qname=q+'inline'; x[0]!.children[0]!.attrs={class:'small-caps'}; });
  refused(call(smallcaps,smallcaps), 'Unsupported expanded name');
});

test('candidate native smallcaps headings share the exact heading role across both closed branch topologies', () => {
  const q = '{http://xml.house.gov/schemas/uslm/1.0}';
  type Node = { attrs: Record<string,string>; children: Node[]; position: number[]; qname: string; tail: string | null; text: string | null };
  const node = (tag: string, attrs: Node['attrs'], position: number[], text: Node['text'],
    tail: Node['tail'], children: Node[] = []): Node => ({attrs,children,position,qname:q+tag,tail,text});
  const xmlNode = (n: Node): string => {
    const name = n.qname.slice(n.qname.indexOf('}') + 1);
    const attrs = Object.entries(n.attrs).map(([k,v]) => ' '+k+'="'+v+'"').join('');
    return '<'+name+attrs+'>'+(n.text ?? '')+n.children.map(xmlNode).join('')+'</'+name+'>'+(n.tail ?? '');
  };
  for (const numbered of [false,true]) {
    const profile = numbered ? 'smallcaps-numbered-chapeau-v1' : 'smallcaps-lettered-subsections-v1';
    const labels = numbered ? ['1','2','3','4'] : ['a','b'];
    const ids = labels.map((_,i) => id(20+i));
    const lead = numbered ? [node('chapeau',{class:'indent0',style:'-uslm-lc:I11'},[2],'In this chapter:',null)] : [];
    const branches = labels.map((label,i) => {
      const slot = i + (numbered ? 3 : 2);
      return node(numbered ? 'paragraph' : 'subsection',
        {class:numbered?'indent1':'indent0',id:ids[i]!,identifier:first+'/'+label,style:numbered?'-uslm-lc:I12':'-uslm-lc:I11'},
        [slot],null,'\n',[
          node('num',{value:label},[slot,0],'('+label+')',null),
          node('heading',{},[slot,1],' ',null,[node('inline',{class:'small-caps'},[slot,1,0],'Original '+label,'.—')]),
          node('content',{},[slot,2],' The rule is ','\n',numbered && i===2
            ? [node('ref',{href:'/us/usc/t18/s2246'},[slot,2,0],'section 2246',' applies.')] : []),
        ]);
    });
    const forest = [node('heading',{},[1],'Native headings fixture',null),...lead,...branches];
    const call = (data: Node[], expectedForest: Node[] = forest) => {
      const src = xml.replace('<heading>Fixture dated owner</heading><content>'+p+prefix+
        '<date date="'+iso+'">'+date+'</date>'+tail+'</p></content>',data.map(xmlNode).join(''));
      const opts = { ...options,sourceSha256:sha(src) };
      const inventory = JSON.stringify({ ...manifest,sourceSha256:opts.sourceSha256 });
      const roster = sha(inventory);
      const authority = { ...expected,sourceSha256:opts.sourceSha256,inventorySha256:roster,
        operativeSha256:hash(expectedForest),notesSha256:hash({ ...expectedNotes,wrapperSlot:numbered?8:5,memberSha256:opts.sourceSha256 }),
        nativeForest: {profile,publisherIds:ids,...(numbered?{paragraphRoles:['plain','plain','ref','plain']}: {})} };
      return traceOwnedTitleAdmission(src,opts,inventory,roster,undefined,undefined,fixtureProfile(authority));
    };
    const actual = call(forest);
    if (!actual.ok) throw actual.error;
    expect(actual.value.compositeOwner?.operative).toEqual({profile,roots:forest});
    expect(actual.value.compositeOwner?.stageEligible).toBe(false);
    const leafAt = (data: Node[]) => data[numbered?2:1]!.children[1]!.children[0]!;
    const badClass = structuredClone(forest); leafAt(badClass).attrs.class='smallCaps';
    refused(call(badClass,badClass), 'Unsupported native smallcaps heading class');
    const badLabel = structuredClone(forest); leafAt(badLabel).text='Other authored label';
    refused(call(badLabel), 'Independent composite operative');
    const badTail = structuredClone(forest); leafAt(badTail).tail='.— ';
    refused(call(badTail,badTail), 'Unsupported native smallcaps heading placement');
    const foreign = structuredClone(forest); leafAt(foreign).attrs.xmlns='urn:foreign';
    refused(call(foreign,foreign), 'Unsupported expanded name');
    if(numbered) {
      const moved = structuredClone(forest);
      const third = moved[4]!.children[2]!, fourth = moved[5]!.children[2]!;
      [third.children,fourth.children] = [fourth.children,third.children];
      refused(call(moved,moved), 'Native subsection inline role or lexical placement');
    } else {
      const extra = structuredClone(forest);
      extra[1]!.children[2]!.children = [node('ref',{href:'/us/usc/t18/s2246'},[2,2,0],'section 2246',' applies.')];
      refused(call(extra,extra), 'Unexpected native subsection lexical token');
    }
  }
});

// Real 42 U.S.C. §1983 Credit, OLRC Online@119-162not155, usc42.xml SHA 38c65900….
// Derived independently from the held native source tape (0e550f17…), not the projector/HTML.
const revisedStatutesAtoms = "{\"creditId\":\"id4a9c85fa-ea6e-11f1-bf7e-9a3f52dcd5af\",\"identifier\":\"/us/usc/t42/s1983\",\"memberSha256\":\"38c65900c645205dbb2ba10fdc11081235f05b5d846cbee18bf77dd068661879\",\"owner\":\"id4a9c85f9-ea6e-11f1-bf7e-9a3f52dcd5af\",\"runs\":[{\"kind\":\"text\",\"text\":\"(R.S. § 1979; \"},{\"kind\":\"locator\",\"locator\":\"/us/pl/96/170/s1\",\"text\":\"Pub. L. 96–170, § 1\"},{\"kind\":\"text\",\"text\":\", \"},{\"kind\":\"date\",\"iso\":\"1979-12-29\",\"text\":\"Dec. 29, 1979\"},{\"kind\":\"text\",\"text\":\", \"},{\"kind\":\"locator\",\"locator\":\"/us/stat/93/1284\",\"text\":\"93 Stat. 1284\"},{\"kind\":\"text\",\"text\":\"; \"},{\"kind\":\"locator\",\"locator\":\"/us/pl/104/317/tIII/s309/c\",\"text\":\"Pub. L. 104–317, title III, § 309(c)\"},{\"kind\":\"text\",\"text\":\", \"},{\"kind\":\"date\",\"iso\":\"1996-10-19\",\"text\":\"Oct. 19, 1996\"},{\"kind\":\"text\",\"text\":\", \"},{\"kind\":\"locator\",\"locator\":\"/us/stat/110/3853\",\"text\":\"110 Stat. 3853\"},{\"kind\":\"text\",\"text\":\".)\"}]}";
const revisedStatutesPin = 'c77bbce2eb1794ca20ea0af8f7bcfeba677736bb13b50056d1e4ef7b84de92b8';
type CreditAtomFixture = Omit<TwoPublicationCreditProof, 'atomArtifactSha256'> & { runs: TwoPublicationCreditRun[] };
const revisedProfile = 'revised-statutes-section-lead-v1';

function revisedStatutesFixture(): CreditAtomFixture {
  return JSON.parse(revisedStatutesAtoms) as CreditAtomFixture;
}

function tryCredit(value: CreditAtomFixture, profile?: typeof revisedProfile) {
  const raw = JSON.stringify(value);
  const { owner, identifier, memberSha256, creditId } = value;
  // Deliberately re-pinned synthetic mutation, used only to reach later structural guards.
  return admitTwoPublicationCredit(Buffer.from(raw),
    { owner, identifier, memberSha256, creditId, atomArtifactSha256: sha(raw) }, profile);
}

test('keeps an exact native Revised Statutes lead inert ahead of two unchanged publication groups', () => {
  const v = revisedStatutesFixture();
  const { runs, ...scope } = v;
  const proof = { ...scope, atomArtifactSha256: revisedStatutesPin };
  const raw = Buffer.from(revisedStatutesAtoms);
  const result = admitTwoPublicationCredit(raw, proof, revisedProfile);
  expect(result).toEqual(runs);
  expect(result).toHaveLength(13);
  expect(result[0]).toEqual({kind:'text',text:'(R.S. § 1979; '});
  expect(result[3]).toEqual({kind:'date',iso:'1979-12-29',text:'Dec. 29, 1979'});
  expect(result[12]).toEqual({kind:'text',text:'.)'});
  expect(() => admitTwoPublicationCredit(raw, proof)).toThrow(/exact bounded publisher punctuation profile/);
  expect(() => admitTwoPublicationCredit(raw, proof, 'unsupported' as unknown as typeof revisedProfile))
    .toThrow(/unsupported punctuation profile/);

  const equalByteChanged = revisedStatutesAtoms.replace('1979; ', '1978; ');
  expect(Buffer.byteLength(equalByteChanged)).toBe(raw.byteLength);
  expect(() => admitTwoPublicationCredit(Buffer.from(equalByteChanged), proof, revisedProfile))
    .toThrow(/independent atom artifact pin/);
  expect(() => admitTwoPublicationCredit(raw, {...proof, identifier:'/us/usc/t42/s1985'}, revisedProfile))
    .toThrow(/exact source identity identifier/);
  // Edition is bound by the external source-member pin, not a mutable label or route in this DTO.
  expect(() => admitTwoPublicationCredit(raw, {...proof, memberSha256:'0'.repeat(64)}, revisedProfile))
    .toThrow(/exact source identity memberSha256/);
});

test('rejects wrong re-pinned Revised Statutes grammar without widening either legacy lead', () => {
  for (const lead of ['(Q.S. § 1979; ', '(R.S. § 1979; ', '(R.S. § 0001979; ', '(R.S. § 1979; \n']) {
    const v = revisedStatutesFixture();
    v.runs[0] = {kind:'text', text:lead};
    expect(() => tryCredit(v, revisedProfile)).toThrow(/exact bounded publisher punctuation profile/);
  }
  const role = revisedStatutesFixture();
  role.runs[1] = {kind:'locator', locator:'/us/stat/93/1284', text:'Wrong law locator'};
  expect(() => tryCredit(role, revisedProfile)).toThrow(/ordered inert publication locator/);
  const badDate = revisedStatutesFixture();
  badDate.runs[3] = {kind:'date', iso:'1979-02-31', text:'Dec. 29, 1979'};
  expect(() => tryCredit(badDate, revisedProfile)).toThrow(/source date/);
  const badEnd = revisedStatutesFixture();
  badEnd.runs[12] = {kind:'text', text:',)'};
  expect(() => tryCredit(badEnd, revisedProfile)).toThrow(/exact bounded publisher punctuation profile/);

  for (const [lead, separator] of [['(', '; '], ['(Added ', '; amended ']] as const) {
    const legacy = revisedStatutesFixture();
    legacy.runs[0] = {kind:'text',text:lead};
    legacy.runs[6] = {kind:'text',text:separator};
    expect(tryCredit(legacy)).toEqual(legacy.runs);
    expect(() => tryCredit(legacy, revisedProfile)).toThrow(/exact bounded publisher punctuation profile/);
  }
});
