import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test, vi } from 'vitest';
import { projectCourtRuleCredit, type Content, type Native } from '../candidate-court-rule-credit.js';

type Key = { owner: string; route: string; creditSlot: number; ownerOrdinal: number[]; nativeObservationSha256: string };
type Captured = Key & { credit: Native };
type Expected = Key & { creditId: string; sourceWrapperTail: string; expectedCredit: Content };
const batch = 'e80101afee3224e42583148382e1f4f585e8501491a3a65f45251bde7a7564a9';

function fixture(name: string, bytes: number, sha: string): string {
  const raw = readFileSync(new URL('./fixtures/' + name, import.meta.url));
  expect(raw.byteLength).toBe(bytes);
  expect(createHash('sha256').update(raw).digest('hex')).toBe(sha);
  return raw.toString('utf8');
}

function paired() {
  const actual = JSON.parse(fixture('crim-credit14-56-native.json', 3667,
    '2ac1c0c40022604db1c5f9e361e33cd1d873e03c67cb7b9e12b3b855777ac725')) as {
      batchSha256: string; typedAdmission: boolean; historicHeld: number; creditObservations: Captured[];
    };
  const expected = JSON.parse(fixture('crim-credit14-56-expected.json', 3695,
    'c5607c48e5fc8b97c23d37bca8e01300ef3302724b65af70066f6e71a94687f2')) as {
      batchSha256: string; typedAdmission: boolean; rows: Expected[];
    };
  expect(actual.batchSha256).toBe(batch);
  expect(expected.batchSha256).toBe(batch);
  expect(actual.typedAdmission).toBe(false);
  expect(expected.typedAdmission).toBe(false);
  expect(actual.historicHeld).toBe(50);
  expect(actual.creditObservations).toHaveLength(2);
  expect(expected.rows).toHaveLength(2);
  return actual.creditObservations.map((row, index) => {
    const want = expected.rows[index]!;
    const { credit, ...rest } = row;
    const { creditId, sourceWrapperTail, expectedCredit, ...key } = want;
    expect(rest).toMatchObject(key);
    expect(credit.attrs.id).toBe(creditId);
    expect(credit.tail).toBe(sourceWrapperTail);
    const issueId = vi.fn((id: string | undefined) => {
      expect(id).toBe(creditId);
      return creditId;
    });
    return { credit, creditId, expectedCredit, issueId };
  });
}

test('repeated native Credit matches both entire independently expected p nodes', () => {
  paired().forEach(({ credit, creditId, expectedCredit, issueId }, i) => {
    expect(credit.children).toHaveLength(i === 0 ? 4 : 14);
    expect(projectCourtRuleCredit(credit, true, issueId)).toEqual({ creditId, creditNode: expectedCredit });
    expect(issueId).toHaveBeenCalledExactlyOnceWith(creditId);
  });
});

test('valid authored dates and coherent pair reorder change only the expected typed wire', () => {
  const { credit, issueId, expectedCredit } = paired()[0]!;
  // Reverse pair chronology, retaining source-slot punctuation. The native grammar
  // still accepts, while the independently pinned expected p cannot match it.
  const changed = structuredClone(credit);
  const dates = changed.children.map(({ attrs, text }) => ({ attrs, text }));
  changed.children.forEach((leaf, i) => Object.assign(leaf, dates[(i+2)%dates.length]));
  const reversed = projectCourtRuleCredit(changed, true, issueId).creditNode;
  expect(reversed).not.toEqual(expectedCredit);
  if (!('children' in reversed)) throw new Error('Credit result was not an element');
  expect(reversed.children[1]).toEqual({
    tag: 'time', attrs: { datetime: dates[2]!.attrs.date }, children: [{ text: dates[2]!.text }],
  });
  const edited = structuredClone(credit);
  edited.children[0]!.attrs.date = '2000-02-29';
  expect(projectCourtRuleCredit(edited, true, issueId).creditNode).not.toEqual(expectedCredit);
});

test('wrapper, ID registration, and malformed atoms fail in original validation order', () => {
  const { credit, issueId } = paired()[0]!;
  const wrongWrapper = { ...credit, tail: null };
  expect(() => projectCourtRuleCredit(wrongWrapper, true, issueId)).toThrow('sourceCredit shape');
  expect(issueId).not.toHaveBeenCalled();
  const malformed = structuredClone(credit);
  malformed.children[0]!.tail = '; ';
  expect(() => projectCourtRuleCredit(malformed, true, () => { throw new Error('owner ID reused'); }))
    .toThrow('owner ID reused');
  expect(() => projectCourtRuleCredit(malformed, true, issueId)).toThrow('date shape');
  const foreign = structuredClone(credit);
  foreign.children[0]!.qname = '{urn:foreign}date';
  expect(() => projectCourtRuleCredit(foreign, true, issueId)).toThrow('date shape');
  const impossible = structuredClone(credit);
  impossible.children[0]!.attrs.date = '2023-02-29';
  expect(() => projectCourtRuleCredit(impossible, true, issueId)).toThrow('Credit date');
});

test('explicit repeated grammar rejects single, odd, and eight pairs; old branch still rejects repeated', () => {
  const { credit, issueId } = paired()[0]!;
  expect(() => projectCourtRuleCredit(credit, false, issueId)).toThrow('Credit atoms');
  for (const children of [credit.children.slice(0,2),credit.children.slice(0,3),
    Array.from({ length: 16 }, (_,i) => credit.children[i%4]!)]) {
    expect(() => projectCourtRuleCredit({ ...credit, children }, true, issueId)).toThrow('Credit atoms');
  }
});
