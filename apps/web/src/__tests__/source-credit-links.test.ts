import { describe, expect, it } from 'vitest';
import { statuteMarkdown, withSubsectionAnchors } from '../lib/anchored-entry.js';

const gov = 'https://www.govinfo.gov';
const credit = [
  '# § 342. Sample',
  '',
  '[Outside the source credit](' + gov + '/link/plaw/99/public/570)',
  '',
  '## Source Credit',
  '',
  '*(Added [Pub. L. 99–570](' + gov + '/link/plaw/99/public/570), [100 Stat. 3207–59](' +
    gov + '/link/statute/100/3207); amended [Pub. L. 100–690](' + gov + '/link/plaw/100/public/690), ' +
    '[102 Stat. 4379](' + gov + '/link/statute/102/4379), 4382.)*',
  '',
  '[Modern](' + gov + '/link/plaw/104/public/292) [Other](/relative) [Unproved 100 Stat. 3207–193](' +
    gov + '/link/statute/100/3207) [Mismatched 100 Stat. 3207–59](' + gov + '/link/statute/102/4379)',
  '',
  '## Notes',
  '',
  '[Note](' + gov + '/link/plaw/99/public/570)',
].join('\n');

describe('source-credit citations from retained Markdown', () => {
  it('repairs historical law and exact scanned page links on a standalone current statute', async () => {
    const output = await withSubsectionAnchors({ body: credit, rendered: { html: '' } });
    expect(output.ok).toBe(true);
    if (!output.ok) throw output.error;
    const html = output.value.rendered.html;
    expect(html).toContain(gov + '/link/statute/99/public/570');
    expect(html).toContain(gov + '/link/statute/100/public/690');
    expect(html).toContain(gov + '/content/pkg/STATUTE-100/pdf/STATUTE-100-Pg3207.pdf#page=60');
    expect(html).toContain(gov + '/link/statute/102/4379');
    expect(html).toContain(gov + '/link/plaw/104/public/292');
    expect(html).toContain('href="/relative">Other');
    expect(html).toContain(gov + '/link/statute/100/3207">Unproved');
    expect(html).toContain(gov + '/link/statute/102/4379">Mismatched');
    expect(html).toContain(gov + '/link/plaw/99/public/570">Outside');
    expect(html).toContain(gov + '/link/plaw/99/public/570">Note');
    expect(html).toContain('4382.');
  });

  it('does not change the default Markdown renderer', async () => {
    const compiled = await (await statuteMarkdown.createRenderer({})).render(credit);
    expect(compiled.code).toContain(gov + '/link/plaw/99/public/570');
    expect(compiled.code).not.toContain(gov + '/content/pkg/STATUTE-100');
  });
});
