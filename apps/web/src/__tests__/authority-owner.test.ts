import { describe, expect, it } from 'vitest';
import { indexAuthorityOwners, ownedAuthorityKey } from '../lib/authority-owner';

const owner = (id: string, title: number, section: string) => ({ id, data: { usc_title: title, usc_section: section } });

describe('citation-keyed authority binding', () => {
  it('binds the case and regulation lookup key to one exact owner', () => {
    const original = owner('title-18/chapter-47/section-1001', 18, '1001');
    const owners = indexAuthorityOwners([original]);
    expect(ownedAuthorityKey(owners, original)).toBe('title-18/section-1001');
    expect(ownedAuthorityKey(owners, { ...original, id: 'different-source' })).toBeNull();
  });

  it('does not attach shared case, regulation or refresh sidecars to either of two owners', () => {
    const left = owner('title-26/chapter-1/section-1400z-1', 26, '1400Z-1');
    const right = owner('title-26/chapter-2/section-1400z-1', 26, '1400z-1');
    const separate = owner('title-26/chapter-2/section-1400z-2', 26, '1400z-2');
    const owners = indexAuthorityOwners([left, right, separate]);
    const sidecars = new Map([['title-26/section-1400z-1', 'shared'], ['title-26/section-1400z-2', 'unique']]);
    const selected = [left, right, separate].map(entry => {
      const key = ownedAuthorityKey(owners, entry);
      return key ? sidecars.get(key) : undefined;
    });
    expect(selected).toEqual([undefined, undefined, 'unique']);
  });
});
