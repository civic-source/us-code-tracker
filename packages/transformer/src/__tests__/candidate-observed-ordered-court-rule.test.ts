import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { projectObservedPlainCourtRule } from '../candidate-observed-court-rule.js';

const rows = JSON.parse(readFileSync(new URL('./fixtures/court-rule-ordered-observations.json', import.meta.url), 'utf8')) as { rule: string; nativeObservation: string }[];
const pin = { edition: 'Online@119-154', memberName: 'usc18a.xml',
  memberSha256: 'fcc5809f248e3b1cea51546bf65c2d961b2c5bf4ca567a76012f64aa38e6eda1' } as const;
const shape = 'ordered-direct-subsections-and-inline-notes-v1' as const;
const uslm = '{http://xml.house.gov/schemas/uslm/1.0}';
const rule8Sha = 'cf960e99879fe11165e9e3a1a7135fa3436bcee7bc9c2c6dbd43266de2f31bd4';
const rule36Sha = 'cc1b40b70d5e075fa74bf1c063e0a4a168bfb3c61ffc689cfb625fa8cb78c866';
const get = (rule: string) => {
  const row = rows.find(item => item.rule === rule);
  if (!row) throw new Error('Missing exact public-source court-rule observation');
  return row.nativeObservation;
};

type Content = ReturnType<typeof projectObservedPlainCourtRule>['content'][number];
const element = (value: Content | undefined, tag: string) => {
  if (!value || !('tag' in value) || value.tag !== tag) throw new Error('Wrong projected tag: ' + tag);
  return value;
};
const tags = (value: Content): string[] =>
  'tag' in value ? [value.tag, ...value.children.flatMap(tags)] : [];

it('projects real ordered direct siblings and preserves literal Notes italic tails without links', () => {
  const r8 = get('8');
  const r36 = get('36');
  const result8 = projectObservedPlainCourtRule(r8, { ...pin, shape, observationSha256: rule8Sha });
  const result36 = projectObservedPlainCourtRule(r36, { ...pin, shape, observationSha256: rule36Sha });
  expect(result8.source).toMatchObject({ ordinal: [2,8,7,5], contextOwner: 'id99dc0541-f24e-11f1-841c-9e54cabf3cf6',
    subsections: [
      { publisherId: 'id99e3309b-f24e-11f1-841c-9e54cabf3cf6', label: '(a)' },
      { publisherId: 'id99e3309c-f24e-11f1-841c-9e54cabf3cf6', label: '(b)' },
    ] });
  const law8 = element(result8.content[1], 'div');
  expect(law8.children.map(part => element(element(part, 'section').children[0], 'h2').children))
    .toEqual([[{ text: '(a)' },{ text: ' Joinder of Offenses.' }],
      [{ text: '(b)' },{ text: ' Joinder of Defendants.' }]]);
  expect(element(element(law8.children[0], 'section').children[1], 'p').children).toEqual([
    { text: ' The indictment or information may charge a defendant in separate counts with 2 or more offenses if the offenses charged—whether felonies or misdemeanors or both—are of the same or similar character, or are based on the same act or transaction, or are connected with or constitute parts of a common scheme or plan.' },
  ]);
  expect(result36.source).toMatchObject({ ordinal: [2,8,11,9], subsections: [] });
  expect(element(element(result36.content[1], 'div').children[0], 'p').children).toEqual([
    { text: 'After giving any notice it considers appropriate, the court may at any time correct a clerical error in a judgment, order, or other part of the record, or correct an error in the record arising from oversight or omission.' },
  ]);
  const italic36 = element(element(element(result36.content[3], 'aside').children[1], 'section').children[1], 'p');
  expect(italic36.children).toEqual([{ text: 'This rule continues existing law. ' },
    { tag: 'i', attrs: {}, children: [{ text: 'Rupinski v. United States' }] },
    { text: ', 4 F.2d 17 (C.C.A. 6th). The rule is similar to Rule 60(a) of the Federal Rules of Civil Procedure [28 U.S.C., Appendix].' }]);
  for (const [result, italics] of [[result8, 4], [result36, 1]] as const) {
    expect(result.releaseEligible).toBe(false);
    expect(result.content.flatMap(tags).filter(tag => tag === 'i')).toHaveLength(italics);
    expect(result.content.flatMap(tags)).not.toContain('a');
    expect(element(result.content[2], 'p').children.filter(c => 'tag' in c)).toMatchObject([
      { tag: 'time', attrs: { datetime: '2002-04-29' } },
      { tag: 'time', attrs: { datetime: '2002-12-01' } },
    ]);
  }
  expect(() => projectObservedPlainCourtRule(r8, { ...pin, observationSha256: rule8Sha }))
    .toThrow('Unsupported native court-rule slots');

  // Only an intentional test re-pin: prove structural refusals, not permission.
  const verifyMutation = (mutated: unknown) => {
    const input = JSON.stringify(mutated);
    return projectObservedPlainCourtRule(input, { ...pin, shape,
      observationSha256: createHash('sha256').update(input).digest('hex') });
  };
  const reordered = JSON.parse(r8);
  const siblings = reordered.owner.children;
  [siblings[2], siblings[3]] = [siblings[3], siblings[2]];
  expect(() => verifyMutation(reordered)).toThrow('Wrong native court-rule subsection order or identity');
  const foreign = JSON.parse(r36);
  foreign.owner.children[4].children[0].children[1].children[0].qname = uslm + 'ref';
  expect(() => verifyMutation(foreign)).toThrow('Unsupported native court-rule i shape');
  const noTail = JSON.parse(r36);
  noTail.owner.children[4].children[0].children[1].children[0].tail = null;
  expect(() => verifyMutation(noTail)).toThrow('Missing native court-rule italic tail');
});
