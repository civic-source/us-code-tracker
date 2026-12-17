import { createHash } from 'node:crypto';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { describe, expect, it } from 'vitest';
import independentSlots from './fixtures/title9-mixed-content-slots.json' with { type: 'json' };
import { projectPreparedMixedContentTitle, type PreparedProseTitle } from '../candidate-mixed-content-owner.js';
import fixtures from './fixtures/title9-mixed-content-prose.json' with { type: 'json' };
import { projectCandidateMixedContentProse } from '../candidate-mixed-content-prose.js';

const pinnedMember = '817af17f4d426b6fa4a3c561cb4a22591cb6ff53f7c7ca5101ca4a587589ca2e';
const extentPins = {
  section11: ['bd44440e0969e4202beb7951b045f2ec61546f3173702c61b77bb7a85f55044d',
    'id7ca310ad-76cd-11f0-b8ae-e369934592a4', '/us/usc/t9/s11',
    'id7ca310b0-76cd-11f0-b8ae-e369934592a4'],
  section13: ['694c038a03900c0d884f7ceccb970e40928b8e573a002c87687d0ec1aeee14cb',
    'id7ca310b8-76cd-11f0-b8ae-e369934592a4', '/us/usc/t9/s13',
    'id7ca310bb-76cd-11f0-b8ae-e369934592a4'],
} as const;
const sha = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
type Ordered = Record<string, unknown>;
function children(node: Ordered, name: string): Ordered[] {
  const result = node[name];
  if (!Array.isArray(result)) throw new Error('expected retained child array: ' + name);
  return result as Ordered[];
}
function only(rows: Ordered[], name: string): Ordered {
  const found = rows.filter(row => Object.hasOwn(row, name));
  expect(found).toHaveLength(1);
  return found[0]!;
}

function readExtent(key: keyof typeof extentPins): { section: Ordered; content: Ordered } {
  const raw = Buffer.from(fixtures.fragments[key].rawBase64, 'base64');
  const [extent, sectionId, identifier, subsectionId] = extentPins[key];
  expect(fixtures.memberSha256).toBe(pinnedMember);
  expect(fixtures.fragments[key].absoluteByteRange[1]! - fixtures.fragments[key].absoluteByteRange[0]!).toBe(raw.length);
  expect(sha(raw)).toBe(extent);
  // The isolated raw closing extent inherits this publisher namespace in its captured source.
  const xml = '<extent xmlns="http://xml.house.gov/schemas/uslm/1.0">' + raw.toString('utf8') + '</extent>';
  expect(XMLValidator.validate(xml)).toBe(true);
  const parser = new XMLParser({ preserveOrder: true, trimValues: false, parseTagValue: false,
    ignoreAttributes: false, removeNSPrefix: false });
  const tree = parser.parse(xml) as Ordered[];
  const section = only(children(only(tree, 'extent'), 'extent'), 'section');
  expect(section[':@']).toMatchObject({ '@_id': sectionId, '@_identifier': identifier });
  const candidates = children(section, 'section').filter(row => Object.hasOwn(row, 'subsection')
    && (row[':@'] as Ordered | undefined)?.['@_id'] === subsectionId);
  expect(candidates).toHaveLength(1);
  const subsection = candidates[0]!;
  expect(subsection[':@']).toMatchObject({ '@_identifier': identifier + '/c' });
  expect(only(children(subsection, 'subsection'), 'num')[':@']).toEqual({ '@_value': 'c' });
  return { section, content: only(children(subsection, 'subsection'), 'content') };
}

const plain = (literal: string) => ({
  p: [{ '#text': literal }], ':@': { '@_class': 'indent0', '@_style': '-uslm-lc:I11' },
});
const lead = (literal: string) => ({ '#text': literal });
const project = (rows: unknown[]) => projectCandidateMixedContentProse({ content: rows }, 'clause');

describe('candidate source-owned mixed content, without changing ordinary exports', () => {
  it('keeps both real retained Title 9 leads and all three native paragraphs in their exact physical order', () => {
    const expected = {
      section11: [' Where the award is imperfect in matter of form not affecting the merits of the controversy.',
        'The order may modify and correct the award, so as to effect the intent thereof and promote justice between the parties.'],
      section13: [' Each notice, affidavit, or other paper used upon an application to confirm, modify, or correct the award, and a copy of each order of the court upon such an application.',
        'The judgment shall be docketed as if it was rendered in an action.',
        'The judgment so entered shall have the same force and effect, in all respects, as, and be subject to all the provisions of law relating to, a judgment in an action; and it may be enforced as if it had been rendered in an action in the court in which it is entered.'],
    };
    for (const key of ['section11', 'section13'] as const) {
      const { content } = readExtent(key);
      const result = projectCandidateMixedContentProse(content, 'subsection');
      expect(result.status).toBe('matched');
      if (result.status !== 'matched') continue;
      const [literal, ...paragraphLiterals] = expected[key];
      const [first, ...rest] = result.paragraphs;
      expect(first).toEqual({ source: 'direct-lead', childOrdinal: 0,
        block: { kind: 'paragraph', runs: [{ kind: 'text', text: literal }] } });
      expect(rest.map(row => row.source)).toEqual(paragraphLiterals.map(() => 'publisher-paragraph'));
      expect(rest.map(row => row.childOrdinal)).toEqual(paragraphLiterals.map((_, i) => 2 * i + 1));
      expect(rest.map(row => row.block.runs[0].text)).toEqual(paragraphLiterals);
      expect(rest.every(row => row.block.kind === 'paragraph')).toBe(true);
    }
  });

  it('uses numbered source structure, not any title, chapter, section or fixed p count', () => {
    const xml = '<clause xmlns="http://xml.house.gov/schemas/uslm/1.0" identifier="/us/usc/t36/s999/x">'
      + '<num value="x">(x)</num><content> Synthetic owner lead.'
      + '<p class="indent0" style="-uslm-lc:I11">First.</p>\n'
      + '<p class="indent0" style="-uslm-lc:I11">Second.</p>'
      + '<p class="indent0" style="-uslm-lc:I11">Third.</p>\t</content></clause>';
    const parsed = new XMLParser({ preserveOrder: true, trimValues: false, ignoreAttributes: false,
      parseTagValue: false, removeNSPrefix: false }).parse(xml) as Ordered[];
    const clause = only(parsed, 'clause');
    expect(clause[':@']).toMatchObject({ '@_identifier': '/us/usc/t36/s999/x' });
    const result = projectCandidateMixedContentProse(only(children(clause, 'clause'), 'content'), 'clause');
    expect(result.status).toBe('matched');
    if (result.status !== 'matched') throw new Error('no structural match');
    expect(result.paragraphs.map(row => [row.childOrdinal, row.block.runs[0].text]))
      .toEqual([[0, ' Synthetic owner lead.'], [1, 'First.'], [3, 'Second.'], [4, 'Third.']]);
  });

  it('holds unqualified lookalikes and never drops a significant source tail', () => {
    const l = lead(' Lead.'), p = plain('Same words.');
    expect(project([l, p, lead('Unexpected literal tail.')])).toMatchObject({ status: 'held', reason: 'significant-tail', childOrdinal: 2 });
    expect(project([l, { p: [{ i: [lead('Same words.')] }], ':@': p[':@'] }]))
      .toMatchObject({ status: 'held', reason: 'unsupported-paragraph', childOrdinal: 1 });
    expect(project([l, { 'foreign:p': p.p, ':@': p[':@'] }]))
      .toMatchObject({ status: 'held', reason: 'unsupported-child', childOrdinal: 1 });
    expect(project([l, { ...p, ':@': { ...p[':@'], '@_style': '-uslm-lc:I99' } }]))
      .toMatchObject({ status: 'held', reason: 'unsupported-paragraph', childOrdinal: 1 });
    expect(project([l, { ...p, ':@': { ...p[':@'], '@_href': '/us/usc/t9/s11' } }]))
      .toMatchObject({ status: 'held', reason: 'unsupported-paragraph', childOrdinal: 1 });
    expect(project([l, { ref: [lead('Mixed inline lead')] }, p]))
      .toMatchObject({ status: 'held', reason: 'unsupported-child', childOrdinal: 1 });
    expect(projectCandidateMixedContentProse({ content: [l, p] }, 'notes'))
      .toEqual({ status: 'held', reason: 'unsupported-parent' });
    expect(projectCandidateMixedContentProse({ content: [l, p], ':@': { '@_xmlns': 'foreign' } }, 'clause'))
      .toEqual({ status: 'held', reason: 'unsupported-content' });
    expect(project([l, plain(' ')]))
      .toMatchObject({ status: 'held', reason: 'unsupported-paragraph', childOrdinal: 1 });
    expect(project([lead('z'.repeat(8193)), p])).toMatchObject({ status: 'held', reason: 'bounds', childOrdinal: 0 });
    expect(project([l, ...Array.from({ length: 32 }, () => p)])).toMatchObject({ status: 'held', reason: 'bounds' });
  });

  it('distinguishes unclaimed prose from a matched run; separately pinned order sees same-count swaps', () => {
    expect(project([lead('Same visible words; collapsed into one run.')]))
      .toEqual({ status: 'not-applicable', reason: 'other-content-shape' });
    expect(project([lead('\n'), plain('Plain p-only is a different shape.')]))
      .toEqual({ status: 'not-applicable', reason: 'no-direct-lead' });
    const { content } = readExtent('section13');
    const before = projectCandidateMixedContentProse(content, 'subsection');
    const incoming = children(content, 'content').slice();
    [incoming[1], incoming[3]] = [incoming[3]!, incoming[1]!];
    const after = projectCandidateMixedContentProse({ content: incoming }, 'subsection');
    expect([before.status, after.status]).toEqual(['matched', 'matched']);
    // Structural eligibility is not independent source-order/owner admission.
    expect(sha(JSON.stringify(before))).not.toBe(sha(JSON.stringify(after)));
  });
});

const sourcePin = { authoritySha256: '7f90934da09211168dfa3087091abf6603c47cc9382a704cbf165c8e9b1c4352',
  memberSha256: pinnedMember };
function preparedTitle(): PreparedProseTitle {
  return { edition:'PL 119-154', titleIdentifier:'/us/usc/t9',memberSha256:pinnedMember,
    scopes:(['section11','section13'] as const).map(key=>({
      extentSha256:extentPins[key][0],namespace:'http://xml.house.gov/schemas/uslm/1.0',section:readExtent(key).section,
    })) };
}

describe('independently scoped prepared-title projection through the actual typed forest', ()=>{
  it('emits exactly one existing (c) list owner per scoped fragment, not a new site page', ()=>{
    expect(independentSlots.sha256).toBe(sourcePin.authoritySha256);
    const result=projectPreparedMixedContentTitle(preparedTitle(),independentSlots.authority,sourcePin);
    expect(result).toMatchObject({candidateOnly:true,releaseEligible:false,census:{matched:2,held:0,unclaimed:0}});
    for (const [i,row] of result.outcomes.entries()) {
      expect(row.status).toBe('matched');
      if(row.status!=='matched')throw new Error('not admitted as scoped native fragment');
      expect(row.identifier).toBe(extentPins[i===0?'section11':'section13'][2]+'/c');
      expect(row.ownerId).toBe(extentPins[i===0?'section11':'section13'][3]);
      expect(row.source).toHaveLength(i+2);
      expect(row.nodes).toEqual([{tag:'ul',attrs:{},children:[{tag:'li',attrs:{id:'subsec-c'},children:[
        {tag:'strong',attrs:{},children:[{text:'(c)'}]},
        ...row.source.map(p=>({tag:'p',attrs:{},children:[{text:p.block.runs[0].text}]})),
      ]}]}]);
      expect(row).not.toHaveProperty('route');
    }
  });

  it('rejects wrong root, actual owner UUID, foreign effective scope, wrong ordinal and same-count reordering', ()=>{
    const run=(make:()=>PreparedProseTitle, receipt=independentSlots.authority)=>
      projectPreparedMixedContentTitle(make(),receipt,sourcePin);
    expect(()=>run(()=>({...preparedTitle(),memberSha256:'a'.repeat(64)}))).toThrow('untrusted prepared member');
    expect(()=>run(()=>({...preparedTitle(),titleIdentifier:'/us/usc/t17'}))).toThrow('untrusted scoped roster');
    expect(()=>run(preparedTitle, independentSlots.authority.replace('"ordinal":5','"ordinal":4'))).toThrow('untrusted prepared member');
    expect(()=>run(()=>{const x=preparedTitle();return {...x,scopes:[...x.scopes].reverse()};})).toThrow('wrong captured extent');
    expect(()=>run(()=>{const x=preparedTitle();return {...x,scopes:[{...x.scopes[0]!,namespace:'urn:foreign'},x.scopes[1]!]};})).toThrow('wrong captured extent');
    expect(()=>run(()=>{
      const x=preparedTitle();
      const section=x.scopes[1]!.section as Ordered;
      const atoms=children(section,'section').filter(row=>!Object.hasOwn(row,'#text'));
      const parent=atoms[5]!;
      const content=only(children(parent,'subsection'),'content');
      const slots=children(content,'content');
      [slots[1],slots[3]]=[slots[3]!,slots[1]!];
      return x;
    })).toThrow('independent ordered role/digest mismatch');
    expect(()=>run(()=>{
      const x=preparedTitle();
      const section=x.scopes[0]!.section as Ordered;
      const parent=children(section,'section').filter(row=>!Object.hasOwn(row,'#text'))[5]!;
      (parent[':@'] as Ordered)['@_id']=extentPins.section13[3];
      return x;
    })).toThrow('wrong numbered owner or ordinal');
    expect(()=>run(()=>{
      const x=preparedTitle();
      const section=x.scopes[0]!.section as Ordered;
      const parent=children(section,'section').filter(row=>!Object.hasOwn(row,'#text'))[5]!;
      children(parent,'subsection').splice(1,0,{'#text':' ',content:[]});
      return x;
    })).toThrow('ambiguous source text event');
  });

  it('counts explicitly pinned matched, held and unclaimed fixture scopes without inventing legal output', ()=>{
    const title='/us/usc/t36', memberSha256='1'.repeat(64),edition='PL 119-154';
    const rows=[
      {pins:[lead('Lead'),plain('P.')],expected:{status:'matched',paragraphs:[
        {source:'direct-lead',childOrdinal:0,block:{kind:'paragraph',runs:[{kind:'text',text:'Lead'}]}},
        {source:'publisher-paragraph',childOrdinal:1,block:{kind:'paragraph',runs:[{kind:'text',text:'P.'}]}},
      ]}},
      {pins:[lead('Lead'),plain('P.'),lead('illegal tail')],expected:{status:'held',reason:'significant-tail',childOrdinal:2}},
      {pins:[lead('other shape without a direct p')],expected:{status:'not-applicable',reason:'other-content-shape'}},
    ];
    const fakeId=(n:number)=>'id00000000-0000-0000-0000-'+String(n).padStart(12,'0');
    const scoped=rows.map((row,i)=>{
      const sectionIdentifier=`${title}/s${99+i}`,id=fakeId(i+41),extentSha256=sha('synthetic '+i);
      const slot={role:'clause',ownerId:fakeId(i+71),identifier:sectionIdentifier+'/a',marker:'(a)',ordinal:0,contentOrdinal:1};
      return {
        pin:{sectionId:id,sectionIdentifier,extentSha256,slot,projectedSha256:sha(JSON.stringify(row.expected))},
        frame:{extentSha256,namespace:'http://xml.house.gov/schemas/uslm/1.0',section:{section:[
          {clause:[{num:[lead('(a)')],':@':{'@_value':'a'}},{content:row.pins}],
            ':@':{'@_id':slot.ownerId,'@_identifier':slot.identifier}},
        ],':@':{'@_id':id,'@_identifier':sectionIdentifier}}},
      };
    });
    const raw=JSON.stringify({schema:'usct.candidate-mixed-content-slots/v1',edition,
      titleIdentifier:title,memberSha256,rows:scoped.map(row=>row.pin)});
    const prepared={edition,titleIdentifier:title,memberSha256,scopes:scoped.map(row=>row.frame)};
    const result=projectPreparedMixedContentTitle(prepared,raw,{authoritySha256:sha(raw),memberSha256});
    expect(result.census).toEqual({matched:1,held:1,unclaimed:1});
    expect(result.outcomes[1]).toMatchObject({status:'held',reason:'significant-tail',childOrdinal:2});
    expect(result.outcomes[2]).toMatchObject({status:'unclaimed',reason:'other-content-shape'});
    for(const row of result.outcomes.slice(1))expect(row).not.toHaveProperty('nodes');
  });
});
