import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { projectObservedPlainCourtRule } from '../candidate-observed-court-rule.js';

const raw = readFileSync(new URL('./fixtures/court-rule-native-observation.json', import.meta.url), 'utf8');
const expected = JSON.parse(readFileSync(new URL(
  '../../../../scripts/__tests__/fixtures/genuine-olrc/rule2-typed-evidence.json', import.meta.url,
), 'utf8'));
const pin = {
  edition: 'Online@119-154', memberName: 'usc18a.xml',
  memberSha256: 'fcc5809f248e3b1cea51546bf65c2d961b2c5bf4ca567a76012f64aa38e6eda1',
  observationSha256: 'b702f973ca411c0b3c2d02eede3efc1bda7b4d7e90f747a09ba64ca950e89fd9',
} as const;

it('projects the independently observed native court rule, not the expected typed packet', () => {
  const result = projectObservedPlainCourtRule(raw, pin);
  expect(result.content).toEqual(expected.content);
  expect(result).toMatchObject({ candidateOnly: true, releaseEligible: false, source: {
    publisherId: expected.selected.owner, identifier: expected.selected.identifier,
    memberSha256: expected.selected.memberSha256, ordinal: [2, 8, 5, 4],
    contextOwner: expected.sourceContext.owner, creditId: 'id99d4d8aa-f24e-11f1-841c-9e54cabf3cf6',
    notesWrapper: expected.sourceNotesWrapper, noteIds: expected.sourceNoteIds,
  } });

  const foreign = JSON.parse(raw);
  const date = foreign.owner.children[3].children[0];
  date.attrs['{urn:foreign}date'] = date.attrs.date;
  delete date.attrs.date;
  const foreignRaw = JSON.stringify(foreign);
  expect(() => projectObservedPlainCourtRule(foreignRaw, {
    ...pin, observationSha256: createHash('sha256').update(foreignRaw).digest('hex'),
  })).toThrow('Unsupported native court-rule date shape');

  // Same display/publisher text, wrong owner identity. Keep the separate native
  // observation pin fixed; the test does not invent new trusted provenance.
  const swapped = JSON.parse(raw);
  const [a, b] = swapped.owner.children[4].children;
  [a.attrs.id, b.attrs.id] = [b.attrs.id, a.attrs.id];
  expect(() => projectObservedPlainCourtRule(JSON.stringify(swapped), pin))
    .toThrow('Unbound court-rule source observation');
});
