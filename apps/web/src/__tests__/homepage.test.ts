import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const template = readFileSync(new URL('../pages/index.astro', import.meta.url), 'utf8');

const layout = readFileSync(new URL('../layouts/BaseLayout.astro', import.meta.url), 'utf8');

describe('reader homepage', () => {
  it('uses ordinary links to the prefixed reader and its publication receipt', () => {
    expect(template).toContain('const base = import.meta.env.BASE_URL');
    expect(template).toMatch(/<a\s+href=\{\x60\$\{base\}browse\/\x60\}/);
    expect(template).toMatch(/<a\s+href=\{\x60\$\{base\}publication-receipt\.json\x60\}/);
  });

  it('links directly to the independent catalog without implying complete coverage', () => {
    expect(template).toMatch(/<a\s+href="https:\/\/civic-source\.github\.io\/us-code-compare\/"/);
    expect(template).toContain('Compare selected editions');
    expect(template).toContain('In development');
    expect(template).not.toMatch(/(?:client:|<script\b)/i);
  });

  it('does not promise exhaustive change tracking in the shared footer', () => {
    expect(layout).toContain('providing access to selected published editions of the U.S. Code');
    expect(layout).not.toMatch(/tracking every change/i);
  });

  it('does not use sample legal text or claim features not shown by the reader', () => {
    expect(template).not.toMatch(
      /chapter-7\/section-111|sample legislative redline|all 54 titles|court-admissible|CourtListener|\beCFR\b|every federal statute|59954|releasePointCount/i,
    );
  });
});
