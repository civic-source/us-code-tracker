import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { projectObservedPlainCourtRule } from '../candidate-observed-court-rule.js';
import { projectCourtRuleWithCandidateBookmarks } from '../candidate-court-rule-bookmarks.js';

const rows = JSON.parse(readFileSync(new URL('./fixtures/court-rule-ordered-observations.json', import.meta.url), 'utf8')) as
  {rule: string; nativeObservation: string}[];
const fixture = "{\"schema\":\"usct.appendix-native-candidate-bookmarks/v1\",\"edition\":\"Online@119-154\",\"memberSha256\":\"fcc5809f248e3b1cea51546bf65c2d961b2c5bf4ca567a76012f64aa38e6eda1\",\"observationSha256\":\"cf960e99879fe11165e9e3a1a7135fa3436bcee7bc9c2c6dbd43266de2f31bd4\",\"route\":\"appendix/pl-119-154/title-18a/criminal-procedure/rule-8/\",\"owner\":\"id99e3309a-f24e-11f1-841c-9e54cabf3cf6\",\"identifier\":\"/us/usc/t18a/courtRules/Crim/rule8\",\"contextOwner\":\"id99dc0541-f24e-11f1-841c-9e54cabf3cf6\",\"ordinal\":[2,8,7,5],\"bookmarks\":[{\"slot\":3,\"owner\":\"id99e3309b-f24e-11f1-841c-9e54cabf3cf6\",\"identifier\":\"/us/usc/t18a/courtRules/Crim/rule8/a\",\"label\":\"(a)\",\"id\":\"subsec-a\"},{\"slot\":4,\"owner\":\"id99e3309c-f24e-11f1-841c-9e54cabf3cf6\",\"identifier\":\"/us/usc/t18a/courtRules/Crim/rule8/b\",\"label\":\"(b)\",\"id\":\"subsec-b\"}]}";
const fixed = 'd93c9288eed7a4a851dddfbe2171b02f6d2a7a6553961cb48eb78b74adf7ae89';
const sha = (value: string) => createHash('sha256').update(value).digest('hex');
const get = (rule: string) => {
  const raw = rows.find(row => row.rule === rule)?.nativeObservation;
  if (!raw) throw new Error('Missing independently observed rule');
  return raw;
};
const source = {
  edition: 'Online@119-154', memberName: 'usc18a.xml',
  memberSha256: 'fcc5809f248e3b1cea51546bf65c2d961b2c5bf4ca567a76012f64aa38e6eda1',
  observationSha256: 'cf960e99879fe11165e9e3a1a7135fa3436bcee7bc9c2c6dbd43266de2f31bd4',
  shape: 'ordered-direct-subsections-and-inline-notes-v1',
} as const;
const route = 'appendix/pl-119-154/title-18a/criminal-procedure/rule-8/';

it('adds two candidate-only heading bookmarks bound to the authentic native Rule 8 slots', () => {
  const raw = get('8');
  const base = projectObservedPlainCourtRule(raw, source);
  const actual = projectCourtRuleWithCandidateBookmarks(raw, source, route, fixture, fixed);
  expect(actual.candidateOnly).toBe(true);
  expect(actual.releaseEligible).toBe(false);
  expect(actual.source).toEqual(base.source);
  const plain = structuredClone(actual.content);
  const law = plain[1];
  if (!law || !('tag' in law)) throw new Error('Wrong candidate operative container');
  const [a, b] = law.children;
  const h2a = a && 'tag' in a ? a.children[0] : undefined;
  const h2b = b && 'tag' in b ? b.children[0] : undefined;
  if (!h2a || !('tag' in h2a) || !h2b || !('tag' in h2b)) throw new Error('Wrong candidate subsection headings');
  expect(h2a.attrs).toEqual({ id: 'subsec-a' });
  expect(h2b.attrs).toEqual({ id: 'subsec-b' });
  h2a.attrs = {};
  h2b.attrs = {};
  expect(plain).toEqual(base.content); // every non-bookmark field unchanged

  const swapped = JSON.parse(fixture);
  [swapped.bookmarks[0].owner, swapped.bookmarks[1].owner] = [swapped.bookmarks[1].owner, swapped.bookmarks[0].owner];
  const compiled = JSON.stringify(swapped);
  expect(() => projectCourtRuleWithCandidateBookmarks(raw, source, route, compiled, fixed))
    .toThrow('Wrong detached candidate bookmark policy pin');
  // Synthetic negative only: structural owner check is necessary even with a matching hash.
  expect(() => projectCourtRuleWithCandidateBookmarks(raw, source, route, compiled, sha(compiled)))
    .toThrow('Wrong candidate bookmark slot or destination');
  expect(() => projectCourtRuleWithCandidateBookmarks(raw, source, route.replace('rule-8/', 'rule-36/'), fixture, fixed))
    .toThrow('Wrong candidate bookmark scope');

  const rule36 = get('36');
  const source36 = {...source, observationSha256: 'cc1b40b70d5e075fa74bf1c063e0a4a168bfb3c61ffc689cfb625fa8cb78c866'};
  const v36 = projectObservedPlainCourtRule(rule36, source36);
  expect(v36.source.subsections).toEqual([]);
  expect(JSON.stringify(v36.content)).not.toContain('subsec-');
  expect(() => projectCourtRuleWithCandidateBookmarks(rule36, source36, route, fixture, fixed))
    .toThrow('Wrong candidate bookmark scope');
});
