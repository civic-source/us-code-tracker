import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import { traceOwnedTitleAdmission } from '../owned-title.js';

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
