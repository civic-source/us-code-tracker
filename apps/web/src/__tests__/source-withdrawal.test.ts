import { describe, expect, it } from 'vitest';
import withdrawnBodies from './fixtures/withdrawn-current-bodies.json' with { type: 'json' };
import incomplete521 from './fixtures/withdrawn-521-pl119142.json' with { type: 'json' };
import { editionBoundSourceWithdrawal, requiresCurrentSourceFallback } from '../lib/source-withdrawal';

const faultyData = '7297bf86fe00c0f850e1da9df5af5a03383fea70';
describe('current source withdrawal', () => {
  it('withholds the three proven incomplete bodies only for the affected data publication', () => {
    expect(requiresCurrentSourceFallback({ dataCommit: faultyData, title: '18', section: '19', body: withdrawnBodies['19'] })).toBe(true);
    expect(requiresCurrentSourceFallback({ dataCommit: faultyData, title: '18', section: '111', body: withdrawnBodies['111'] })).toBe(true);
    expect(requiresCurrentSourceFallback({ dataCommit: faultyData, title: '18', section: '1001', body: 'Independently accepted corrected body' })).toBe(true);
    expect(requiresCurrentSourceFallback({ dataCommit: faultyData, title: '18', section: '371', body: 'Unrelated legacy control' })).toBe(false);
    expect(requiresCurrentSourceFallback({ dataCommit: 'a'.repeat(40), title: '18', section: '1001', body: 'Independently accepted corrected body' })).toBe(false);
  });
  it('keeps identical faulty bodies withdrawn after an annotation-only or timestamp-only data commit', () => {
    for (const [section, body] of Object.entries(withdrawnBodies)) {
      expect(requiresCurrentSourceFallback({ dataCommit: 'b'.repeat(40), title: '18', section, body })).toBe(true);
      expect(requiresCurrentSourceFallback({ dataCommit: 'b'.repeat(40), title: '18', section,
        body: `---\ngenerated_at: updated-only\n---\n${body}\n` })).toBe(true);
    }
  });
});

describe('bounded same-edition §521 text withdrawal', () => {
  const input = {
    dataCommit: faultyData, acceptedTag: 'pl-119-142', edition: 'PL 119-142',
    title: '18', section: '521', sourcePath: 'statutes/title-18/chapter-26/section-521.md',
    body: incomplete521.body,
  };
  it('withholds the exact known incomplete body and preserves the actual bookmark targets', () => {
    expect(input.body).toContain('“conviction” includes');
    expect(input.body).not.toContain('“criminal street gang” means');
    expect(input.body).not.toContain('“State” means');
    const result = editionBoundSourceWithdrawal(input);
    expect(result?.reason).toContain('definition of “State”');
    expect(result?.officialUrl).toBe('https://uscode.house.gov/us/usc/119-142/t18/s521/');
    expect(result?.bookmarks).toEqual(incomplete521.bookmarks);
    expect(result?.bookmarks).toContain('subsec-a');
    expect(result?.bookmarks).toContain('subsec-a-A');
    expect(result?.bookmarks).toContain('source-credit');
    expect(new Set(result?.bookmarks).size).toBe(22);
    expect(result?.officialUrl).not.toContain('#subsec-a'); // local anchors do not imply OLRC anchor names
  });

  it('does not extend this containment to the identical bad body under a newly proposed commit', () => {
    expect(editionBoundSourceWithdrawal(input)).not.toBeNull();
    // A route mitigation tied to the old accepted snapshot is not a promotion/fidelity gate.
    expect(editionBoundSourceWithdrawal({ ...input, dataCommit: 'b'.repeat(40) })).toBeNull();
  });

  it('does not withdraw a wrong edition, source owner, or a different body', () => {
    for (const changed of [
      { acceptedTag: 'pl-119-154' }, { edition: 'PL 119-154' },
      { title: '19' }, { section: '520' }, { sourcePath: 'statutes/title-18/chapter-27/section-521.md' },
      { body: input.body.replace('“conviction”', '“different”') },
    ]) expect(editionBoundSourceWithdrawal({ ...input, ...changed })).toBeNull();
    expect(editionBoundSourceWithdrawal({ ...input, body: input.body.replace(/\n/g, '\r\n') })).not.toBeNull();
  });
});
