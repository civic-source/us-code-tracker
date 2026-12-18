import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { compareAppendixCourtRuleFragment } from '../candidate-appendix-court-rule-fragment.js';

it('matches the authentic Rule 2 lexical extent without claiming the full member', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
  const rawB64 = read('./fixtures/court-rule-native-fragment.b64');
  const bytes = Buffer.from(rawB64, 'base64');
  expect(bytes).toHaveLength(2083);
  expect(bytes.toString('base64')).toBe(rawB64);
  const observation = read('./fixtures/court-rule-native-observation.json');
  const expected = JSON.parse(read('../../../../scripts/__tests__/fixtures/genuine-olrc/rule2-typed-evidence.json'));
  const pin = {
    edition: 'Online@119-154', memberName: 'usc18a.xml', memberBytes: 2034700,
    memberSha256: 'fcc5809f248e3b1cea51546bf65c2d961b2c5bf4ca567a76012f64aa38e6eda1',
    observationSha256: 'b702f973ca411c0b3c2d02eede3efc1bda7b4d7e90f747a09ba64ca950e89fd9',
    fragmentSha256: '3f86ed97bebe3ccf42fa7bc9f7aa864f3ef109b40d1eee781cb41343db932e94',
    inheritedDefaultNamespace: 'http://xml.house.gov/schemas/uslm/1.0',
    start: 148897, end: 150980,
  } as const;
  const result = compareAppendixCourtRuleFragment(bytes, observation, pin);
  expect(result).toMatchObject({ scope: 'appendix-court-rule-fragment-only',
    wholeMemberVerified: false, projection: { candidateOnly: true, releaseEligible: false } });
  expect(result.projection.content).toEqual(expected.content);
  expect(result.projection.source).toMatchObject({ publisherId: expected.selected.owner,
    notesWrapper: expected.sourceNotesWrapper, noteIds: expected.sourceNoteIds, ordinal: [2, 8, 5, 4] });
  const literal = bytes.toString('utf8');
  const anchor = Buffer.from('2002-04-29', 'ascii');
  const offset = bytes.indexOf(anchor);
  expect(offset).toBeGreaterThan(-1);
  expect(bytes.lastIndexOf(anchor)).toBe(offset);
  const changed = Buffer.from(bytes);
  changed[offset + anchor.length - 1] = 0x38; // same displayed date; source date changed
  expect(() => compareAppendixCourtRuleFragment(changed, observation, pin)).toThrow('Wrong exact court-rule fragment bytes');
  const slot = '<date date="2002-04-29">';
  expect(literal.split(slot)).toHaveLength(2);
  const requalified = Buffer.from(literal.replace(slot, '<date xmlns="urn:foreign" date="2002-04-29">'));
  expect(() => compareAppendixCourtRuleFragment(requalified, observation, {
    ...pin, end: pin.start + requalified.length,
    fragmentSha256: createHash('sha256').update(requalified).digest('hex'),
  })).toThrow('Unexpected scoped XML namespace');
  expect(() => compareAppendixCourtRuleFragment(bytes, observation, {
    ...pin, inheritedDefaultNamespace: 'urn:foreign' as typeof pin.inheritedDefaultNamespace,
  })).toThrow('Wrong court-rule fragment scope');
});
