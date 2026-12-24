import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { projectReviewedContentFootnote, projectReviewedParagraphFootnote } from '../../packages/transformer/src/candidate-inline-content-footnote.js';
import { generateReviewedSinglePairFootnoteBody } from '../lib/source-audit-footnote-body.js';
import { auditFootnote, footnotePlan } from '../lib/source-audit-footnote-plan.js';
import { withSourceFootnoteLinks } from '../../apps/web/src/lib/anchored-entry.js';

const txt = (text: string) => ({ '#text': text });
const reference = () => ({ ref: [txt('1')], ':@': { '@_class': 'footnoteRef', '@_idref': 'fn1' } });
const definition = () => ({ note: [{ num: [txt('1')] }, txt(' See note below.')], ':@': { '@_id': 'fn1', '@_type': 'footnote' } });
const directPlace = { ownerIdentifier: '/us/usc/t13/s2', publisherId: 'owner', parentPublisherId: 'para', contentPath: [2, 1] };
const paragraphPlace = { ownerIdentifier: '/us/usc/t13/s1', publisherId: 'owner', parentPublisherId: 'owner', contentPath: [2, 0] };
const directOwner = () => ({ attrs: { '@_identifier': directPlace.ownerIdentifier, '@_id': 'owner' }, children: [
  { num: [txt('2')] }, { heading: [txt('Heading')] }, { paragraph: [
    { num: [txt('(a)')] }, { content: [txt('Before '), reference(), definition(), txt(' after.')] },
  ], ':@': { '@_id': 'para' } },
] });
const paragraphOwner = () => ({ attrs: { '@_identifier': paragraphPlace.ownerIdentifier, '@_id': 'owner' }, children: [
  { num: [txt('1')] }, { heading: [txt('Heading')] }, { content: [txt('\n'), { p: [
    txt('Before '), reference(), definition(), txt(' on '), { date: [txt('January 1, 2000')], ':@': {'@_date':'2000-01-01'} },
    txt(' ('), { ref: [txt('1 Stat. 2')], ':@': {'@_href':'/us/stat/1/2'} }, txt(') after.'),
  ], ':@': { '@_class':'indent0','@_style':'-uslm-lc:I11' } }, txt('\n')] },
  { notes: [{ note: [{ heading:[txt('Other note')] }, txt(' preserved.')] }] },
] });
const digest = (text: string) => createHash('sha256').update(text).digest('hex');

describe('exact single native source footnote diagnostic', () => {
  it('retains the existing direct pair model and supports paragraph date/stat geometry without text reconstruction', () => {
    expect(projectReviewedContentFootnote(directOwner(), directPlace)).toEqual({
      candidateOnly:true,releaseEligible:false,refTail:null,
      operative:[{kind:'text',text:'Before '},{kind:'footnote-reference',id:'fn1',marker:'1'},{kind:'text',text:' after.'}],
      definition:{kind:'footnote-definition',id:'fn1',marker:'1',text:' See note below.'}
    });
    const p=projectReviewedParagraphFootnote(paragraphOwner(),paragraphPlace);
    expect(p.operative).toEqual([{kind:'text',text:'Before '},{kind:'footnote-reference',id:'fn1',marker:'1'},
      {kind:'text',text:' on '},{kind:'date',date:'2000-01-01',text:'January 1, 2000'},
      {kind:'text',text:' ('},{kind:'citation',locator:'/us/stat/1/2',text:'1 Stat. 2'},{kind:'text',text:') after.'}]);
    expect(p.definition.text).toBe(' See note below.');
    expect(()=>projectReviewedContentFootnote(paragraphOwner(),paragraphPlace)).toThrow();
  });
  it('emits definition once and renders actual source-bound links, preserving other notes', async () => {
    const candidate=generateReviewedSinglePairFootnoteBody(paragraphOwner(),paragraphPlace,'paragraph-date-stat');
    expect(candidate.body.split('See note below.')).toHaveLength(2);
    expect(candidate.body.split('## Notes')[0]).not.toContain('See note below.');
    expect(candidate.body).toContain('January 1, 2000 (1 Stat. 2) after.');
    expect(candidate.body).toContain('Other note preserved.');
    const proof={owner:'owner',bodySha256:digest(candidate.body),edition:'Online@120-1',memberSha256:'a'.repeat(64),
      ownerLocator:'/us/usc/t13/s1',occurrences:[{noteId:'fn1',locator:'/us/usc/t13/s1/content[3]/p[1]/ref[1]'}],
      edges:[{id:'fn1',marker:'1',count:1}]};
    const rendered=await withSourceFootnoteLinks({body:candidate.body,rendered:{html:''},sourceOwner:'owner'},proof,
      {edition:proof.edition,memberSha256:proof.memberSha256,proofSha256:digest(JSON.stringify(proof))});
    expect(rendered.ok).toBe(true);
    if (!rendered.ok) throw rendered.error;
    expect(rendered.value.rendered.html).toContain('role="doc-noteref"');
    expect(rendered.value.rendered.html).toContain('role="doc-footnote"');
    expect(rendered.value.rendered.html).toContain('role="doc-backlink"');
    expect(rendered.value.rendered.html.split('See note below.')).toHaveLength(2);
    const d=generateReviewedSinglePairFootnoteBody(directOwner(),directPlace,'direct-content');
    expect(d.body.split('See note below.')).toHaveLength(2);
    expect(d.body.split('## Notes')[0]).not.toContain('See note below.');
  });
  it('holds changed pair, date, Stat locator and paragraph shape', () => {
    for (const old of ['2000-01-01','/us/stat/1/2','-uslm-lc:I11','footnoteRef']) {
      const replacements: Record<string,string>={'2000-01-01':'2000-02-30','/us/stat/1/2':'/us/stat/01/2','-uslm-lc:I11':'wrong','footnoteRef':'other'};
      const owner=JSON.parse(JSON.stringify(paragraphOwner()).replace(old,replacements[old]!));
      expect(()=>projectReviewedParagraphFootnote(owner,paragraphPlace)).toThrow();
    }
  });

  it('requires an exact independently pinned source edge and physical slot', () => {
    const row = { ...paragraphPlace, profile: 'paragraph-date-stat', noteId: 'fn1', marker: '1',
      occurrenceLocator: '/us/usc/t13/s1/content[3]/p[1]/ref[1]' };
    const scope = { sourceSha: 'a'.repeat(64), edition: 'PL 120-1', owners: [row.ownerIdentifier] };
    const wire = (rows: unknown[]) => Buffer.from(JSON.stringify({ schemaVersion: 'usct.audit-footnote-plan/v1',
      sourceSha: scope.sourceSha, edition: scope.edition, rows }, null, 2) + '\n');
    const valid = wire([row]);
    expect(footnotePlan(valid,digest(valid.toString()),scope).get(row.ownerIdentifier)).toEqual(row);
    expect(()=>footnotePlan(valid,'b'.repeat(64),scope)).toThrow();
    expect(()=>footnotePlan(valid,digest(valid.toString()),{...scope,edition:'PL 120-2'})).toThrow();
    for (const rows of [[{...row, contentPath:[1,0]}],[{...row, ownerIdentifier:'/us/usc/t13/s9'}],
      [{...row, noteId:'owner'}], [row,row], [{...row, unreviewed:true}]]) {
      const raw=wire(rows);
      expect(()=>footnotePlan(raw,digest(raw.toString()),scope)).toThrow();
    }
    expect(()=>auditFootnote(row,'/us/usc/t13/s2')).toThrow();
  });
});
