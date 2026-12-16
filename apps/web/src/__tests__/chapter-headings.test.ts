import { describe, expect, it } from 'vitest';
import { chapterLabelParts, officialChapterHeading } from '../lib/chapter-headings';

describe('publisher-witnessed chapter labels', () => {
  it.each(['pl-119-142', 'pl-119-154'])('uses the official labels for %s', release => {
    expect(officialChapterHeading(release, '18', '1')).toBe('GENERAL PROVISIONS');
    expect(officialChapterHeading(release, '18', '7')).toBe('ASSAULT');
    expect(officialChapterHeading(release, '18', '11b')).toBe('CHEMICAL WEAPONS');
    expect(officialChapterHeading(release, '18', '12')).toBe('CIVIL DISORDERS');
    expect(officialChapterHeading(release, '18', '47')).toBe('FRAUD AND FALSE STATEMENTS');
    expect(officialChapterHeading(release, '18', '96')).toBe('RACKETEER INFLUENCED AND CORRUPT ORGANIZATIONS');
  });

  it.each(['pl-119-142', 'pl-119-154'])('preserves all eight OLRC chapter-wide repeal brackets for %s', release => {
    for (const chapter of ['68', '89', '99', '231', '309', '311', '314', '402']) {
      const heading = officialChapterHeading(release, '18', chapter);
      expect(heading).toEqual({ label: 'REPEALED', bracketed: true });
      expect(chapterLabelParts(`Ch. ${chapter}`, heading)).toEqual({
        number: `[Ch. ${chapter}`, caption: '—\u00a0REPEALED]',
      });
      expect(chapterLabelParts(`Chapter ${chapter}`, heading)).toEqual({
        number: `[Chapter ${chapter}`, caption: '—\u00a0REPEALED]',
      });
    }
  });

  it.each(['pl-119-142', 'pl-119-154'])('uses exact publisher headings across regular titles for %s', release => {
    expect(officialChapterHeading(release, '1', '1')).toBe('RULES OF CONSTRUCTION');
    expect(officialChapterHeading(release, '5', '5')).toBe('ADMINISTRATIVE PROCEDURE');
    expect(officialChapterHeading(release, '10', '47a')).toBe('MILITARY COMMISSIONS');
    expect(officialChapterHeading(release, '12', '1')).toBe('THE COMPTROLLER OF THE CURRENCY');
    expect(officialChapterHeading(release, '12', '11')).toBe('FEDERAL HOME LOAN BANKS');
    expect(officialChapterHeading(release, '54', '1001')).toBe('GENERAL PROVISIONS');
    expect(officialChapterHeading(release, '26', '0')).toBeNull();
    expect(officialChapterHeading(release, '26', '38')).toBeNull();
    expect(officialChapterHeading(release, '36', '233')).toBeNull();
  });

  it('does not borrow headings for another edition, title, or unknown chapter', () => {
    expect(officialChapterHeading('pl-119-73', '18', '7')).toBeNull();
    expect(officialChapterHeading('pl-119-999', '18', '7')).toBeNull();
    expect(officialChapterHeading('pl-119-142', '53', '7')).toBeNull();
    expect(officialChapterHeading('pl-119-142', '18', '0')).toBeNull();
    expect(officialChapterHeading('pl-119-142', '18', 'constructor')).toBeNull();
    expect(officialChapterHeading('constructor', '18', '7')).toBeNull();
  });
});
