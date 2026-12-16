import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { compileOwnedTitle, compileOwnedTitleCandidateAncestry } from '../owned-title.js';

const GROUP = 'id3323ca44-ac5f-11f1-b10b-bd58a4e27a07';
const DIV = 'id2bcf33b6-d94b-11f1-ae03-954cf6af1f6a';
const SECTION = '<section identifier="/us/usc/t7/s1281" id="source-section">'
  + '<num value="1281">1281</num><heading>Statement</heading><content>Source text.</content></section>';
const LEVEL = '<level id="' + GROUP + '"><heading>GENERAL PROVISIONS</heading>' + SECTION + '</level>';
const DIVISION = '<division id="' + DIV + '" identifier="/us/usc/t7/ch35/dA"><num value="A">A</num>'
  + '<heading>Grant Assistance</heading>' + SECTION + '</division>';

function document(records: string) {
  return '<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"><meta><docPublicationName>Online@119-154</docPublicationName>'
    + '</meta><main><title identifier="/us/usc/t7"><num value="7">7</num><chapter identifier="/us/usc/t7/ch35">'
    + '<num value="35">35</num>' + records + '</chapter></title></main></uscDoc>';
}
function options(xml: string) {
  return { title: '7', release: 'PL 119-154', generatedAt: '2026-12-15T00:00:00.000Z',
    sourceSha256: createHash('sha256').update(xml).digest('hex') };
}

describe('explicit candidate-only publisher ancestry profile', () => {
  it.each([LEVEL, DIVISION])('uses true chapter ownership without inventing grouping routes', records => {
    const xml = document(records);
    expect(compileOwnedTitle(xml, options(xml)).ok).toBe(false);
    const result = compileOwnedTitleCandidateAncestry(xml, options(xml));
    if (!result.ok) throw result.error;
    expect(result.value).toMatchObject({ candidateOnly: true, releaseEligible: false, notices: [] });
    expect(result.value.sections.map(row => [row.owner.publisherId,row.owner.chapterIdentifier,row.path])).toEqual([
      ['source-section','/us/usc/t7/ch35','statutes/title-7/chapter-35/section-1281.md'],
    ]);
  });

  it.each([
    LEVEL.replace('id="' + GROUP + '"', 'id="' + GROUP + '" identifier="/us/usc/t7/ch35/level"'),
    LEVEL.replace('<heading>', '<num value="1">1</num><heading>'),
    LEVEL.replace('<heading>', '<content>Not an editorial heading.</content><heading>'),
    LEVEL.replace('id="' + GROUP + '"', 'id="' + GROUP + '" status="repealed"'),
    DIVISION.replace('value="A"', 'value="B"'),
    DIVISION.replace('id="' + DIV + '"', 'id="' + DIV + '" status="reserved"'),
    DIVISION.replace('ch35/dA', 'ch36/dA'),
  ])('refuses a new shape or incorrect source coordinate', records => {
    const xml = document(records);
    expect(compileOwnedTitleCandidateAncestry(xml, options(xml)).ok).toBe(false);
  });

  it('refuses reused grouping identities even with different child identities and routes', () => {
    const secondSection = SECTION.replaceAll('1281','1282').replace('source-section','source-section-other');
    const sameLevel = LEVEL.replace(SECTION,secondSection);
    const otherDivisionId = 'id2bcf33b8-d94b-11f1-ae03-954cf6af1f6a';
    const sameDivCoordinate = DIVISION.replace(SECTION,secondSection).replace(DIV,otherDivisionId);
    const sameDivId = DIVISION.replace(SECTION,secondSection).replace('/dA','/dB').replace('value="A"','value="B"');
    const sectionWithGroupingId = secondSection.replace('source-section-other',GROUP);
    for (const records of [
      LEVEL + sameLevel, DIVISION + sameDivCoordinate, DIVISION + sameDivId,
      LEVEL + sectionWithGroupingId, sectionWithGroupingId + LEVEL,
    ]) {
      const xml = document(records);
      const result = compileOwnedTitleCandidateAncestry(xml, options(xml));
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.message).toMatch(/^Duplicate publisher grouping (?:ID|coordinate):/);
    }
    const xml = document(LEVEL).replace('<chapter identifier=', '<chapter id="' + GROUP + '" identifier=');
    const result = compileOwnedTitleCandidateAncestry(xml, options(xml));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.message).toContain('Duplicate publisher grouping ID');
  });

  it('preserves byte-exact serialized compatible owner output', () => {
    const xml = document(SECTION);
    const legacy = compileOwnedTitle(xml, options(xml));
    const candidate = compileOwnedTitleCandidateAncestry(xml, options(xml));
    if (!legacy.ok) throw legacy.error;
    if (!candidate.ok) throw candidate.error;
    const { candidateOnly, releaseEligible, ...comparable } = candidate.value;
    expect(candidateOnly).toBe(true);
    expect(releaseEligible).toBe(false);
    expect(JSON.stringify(comparable)).toBe(JSON.stringify(legacy.value));
  });
});
