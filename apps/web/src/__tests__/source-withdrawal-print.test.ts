import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('keeps the current-source withdrawal section printable without revealing generic reader controls', () => {
  const css = readFileSync(new URL('../styles/global.css', import.meta.url), 'utf8');
  const route = readFileSync(new URL('../pages/statute/[...slug].astro', import.meta.url), 'utf8');
  const printRules = css.match(/^@media print \{\n([\s\S]*?)^\}/m)?.[1];
  expect(printRules).toBeDefined();
  const omitControls = 'aside, footer, nav, .not-prose { display: none !important; }';
  const showWarning = 'section[data-current-source-fallback].not-prose { display: block !important; }';
  expect(printRules).toContain(omitControls);
  expect(printRules).toContain(showWarning);
  expect(printRules!.indexOf(showWarning)).toBeGreaterThan(printRules!.indexOf(omitControls));
  expect(css.split(showWarning)).toHaveLength(2);
  expect(route.match(/<section data-current-source-fallback data-pagefind-ignore class="not-prose [^"]+">/g)).toHaveLength(1);
});
