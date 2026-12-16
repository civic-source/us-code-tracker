import { describe, expect, it } from 'vitest';
import { shouldWarnMissingPinpoint } from '../lib/slim-reader-pinpoint';

const accepted = 'pl-119-142';

describe('current-reader subsection bookmarks', () => {
  it('warns for a missing subsection even if the URL explicitly names the accepted edition', () => {
    for (const search of ['', '?release=pl-119-142']) {
      expect(shouldWarnMissingPinpoint({ search, hash: '#subsec-a-1' }, accepted, () => false)).toBe(true);
    }
  });

  it('lets the browser handle real owned fragment targets', () => {
    const owns = (id: string) => id === 'subsec-b-3';
    expect(shouldWarnMissingPinpoint({ search: '', hash: '#subsec-b-3' }, accepted, owns)).toBe(false);
    expect(shouldWarnMissingPinpoint({ search: '', hash: '#subsec-%62-3' }, accepted, owns)).toBe(false);
  });

  it('leaves other editions, ambiguous queries, other controls, and malformed hashes alone', () => {
    for (const loc of [
      { search: '?release=pl-119-73', hash: '#subsec-a' },
      { search: '?release=pl-119-142&release=pl-119-73', hash: '#subsec-a' },
      { search: '', hash: '#statute-inspector' },
      { search: '', hash: '#subsec-%' },
      { search: '', hash: '#subsec-%3C' },
    ]) expect(shouldWarnMissingPinpoint(loc, accepted, () => false)).toBe(false);
  });
});
