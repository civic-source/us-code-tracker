import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { PrecedentAnnotationSchema } from '@civic-source/types';
import { createLogger } from '@civic-source/shared';
import { Annotator, mapCourt, buildAnnotationPath, annotationToYaml, courtListenerSourceUrl } from '../annotator.js';
import { CourtListenerClient, type CourtListenerResult } from '../client.js';

/** Build a fake CourtListener result */
function fakeResult(overrides: Partial<CourtListenerResult> = {}): CourtListenerResult {
  return {
    caseName: 'Doe v. United States',
    citation: ['123 U.S. 456'],
    court: 'scotus',
    dateFiled: '2024-01-15',
    snippet: 'The court held that the statute applies broadly.',
    absolute_url: '/opinion/12345/doe-v-united-states/',
    ...overrides,
  };
}

function makeClient(results: CourtListenerResult[]): CourtListenerClient {
  const logger = createLogger('test', 'error');
  const client = new CourtListenerClient({ token: 'test-token', logger });
  vi.spyOn(client, 'searchByStatute').mockResolvedValue({ ok: true, value: results });
  return client;
}

function makeFailingClient(error: Error): CourtListenerClient {
  const logger = createLogger('test', 'error');
  const client = new CourtListenerClient({ token: 'test-token', logger });
  vi.spyOn(client, 'searchByStatute').mockResolvedValue({ ok: false, error });
  return client;
}

describe('mapCourt', () => {
  it('maps scotus to SCOTUS', () => {
    expect(mapCourt('scotus')).toBe('SCOTUS');
  });

  it('maps appellate courts (ca1, ca2, etc) to Appellate', () => {
    expect(mapCourt('ca1')).toBe('Appellate');
    expect(mapCourt('ca2')).toBe('Appellate');
    expect(mapCourt('ca11')).toBe('Appellate');
    expect(mapCourt('cadc')).toBe('Appellate');
    expect(mapCourt('cafc')).toBe('Appellate');
  });

  it('maps district courts to District', () => {
    expect(mapCourt('paed')).toBe('District');
    expect(mapCourt('nyed')).toBe('District');
    expect(mapCourt('cacd')).toBe('District');
  });

  it('maps unknown courts to District as fallback', () => {
    expect(mapCourt('unknown_court')).toBe('District');
  });
});

describe('Annotator', () => {
  const logger = createLogger('test', 'error');

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2025-06-15T12:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('maps search results to PrecedentAnnotation with path', async () => {
    const client = makeClient([fakeResult()]);
    const annotator = new Annotator({ client, logger });

    const result = await annotator.annotateSection('18 U.S.C. 111');

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.path).toBe('annotations/title-18/section-111.yaml');
    expect(result.value.annotation.targetSection).toBe('18 U.S.C. 111');
    expect(result.value.annotation.cases).toHaveLength(1);
    const firstCase = result.value.annotation.cases[0];
    expect(firstCase).toBeDefined();
    expect(firstCase?.caseName).toBe('Doe v. United States');
    expect(firstCase?.citation).toBe('123 U.S. 456');
    expect(firstCase?.court).toBe('SCOTUS');
    expect(firstCase?.sourceUrl).toBe(
      'https://www.courtlistener.com/opinion/12345/doe-v-united-states/'
    );
    expect(firstCase?.impact).toBe('unverified_mention');
    expect(firstCase?.retrievalExcerpt).toBe('The court held that the statute applies broadly.');
    expect(firstCase?.extractionState).toBe('candidate');
    expect(firstCase?.editorialReview).toBe('unreviewed');
    expect(firstCase?.versionAlignmentState).toBe('unknown');
    expect(firstCase?.retrievalQuery).toBe('"18 U.S.C. 111"');
  });

  it('preserves prior snapshot and labels stale when CourtListener fails (USCT-002 / USCT-004)', async () => {
    const client = makeFailingClient(new Error('HTTP 503 Service Unavailable'));
    const annotator = new Annotator({ client, logger });
    const prior = {
      targetSection: '18 U.S.C. 111',
      lastSyncedET: '2025-05-01T00:00:00.000Z',
      cases: [{
        caseName: 'Prior Case v. United States',
        citation: '500 U.S. 1',
        court: 'SCOTUS' as const,
        date: '2020-01-01',
        holdingSummary: 'Prior snippet',
        retrievalExcerpt: 'Prior snippet',
        extractionState: 'candidate' as const,
        editorialReview: 'unreviewed' as const,
        sourceUrl: 'https://www.courtlistener.com/opinion/1/',
        impact: 'interpretation' as const,
      }],
    };

    const outcome = await annotator.annotateSectionWithOutcome('18 U.S.C. 111', prior);
    expect(outcome.status).toBe('failed');
    expect(outcome.retainedPriorSnapshot).toBe(true);
    expect(outcome.isStale).toBe(true);
    expect(outcome.data.cases).toHaveLength(1);
    expect(outcome.data.cases[0]?.caseName).toBe('Prior Case v. United States');
  });

  it('returns valid empty annotation for no results', async () => {
    const client = makeClient([]);
    const annotator = new Annotator({ client, logger });

    const result = await annotator.annotateSection('99 U.S.C. 9999');

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.annotation.cases).toHaveLength(0);
    expect(result.value.annotation.targetSection).toBe('99 U.S.C. 9999');
    expect(result.value.path).toBe('annotations/title-99/section-9999.yaml');
  });

  it('clamps over-cap untrusted strings so the annotation still validates (#232)', async () => {
    const client = makeClient([
      fakeResult({
        caseName: 'A'.repeat(900),
        citation: ['C'.repeat(400)],
        snippet: 'S'.repeat(900),
      }),
    ]);
    const annotator = new Annotator({ client, logger });

    const result = await annotator.annotateSection('18 U.S.C. 111');

    // Without bounding, schema validation would reject the over-cap fields and
    // annotateSection would return err. Bounding clamps them so it succeeds.
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const c = result.value.annotation.cases[0];
    expect(c?.caseName.length).toBeLessThanOrEqual(500);
    expect(c?.citation.length).toBeLessThanOrEqual(200);
    expect(c?.holdingSummary.length).toBeLessThanOrEqual(500);
    expect(c?.caseName.endsWith('...')).toBe(true);
  });

  it('does not leave a lone high surrogate when truncation splits a pair (#232)', async () => {
    // Position 496 is the high surrogate of an emoji; truncation reserves room
    // for the ellipsis at 497, so a naive cut would land mid-pair.
    const snippet = 'a'.repeat(496) + '\u{1F600}' + 'b'.repeat(20);
    const client = makeClient([fakeResult({ snippet })]);
    const annotator = new Annotator({ client, logger });

    const result = await annotator.annotateSection('18 U.S.C. 111');

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const summary = result.value.annotation.cases[0]?.holdingSummary ?? '';
    expect(summary.length).toBeLessThanOrEqual(500);
    // The character just before the ellipsis must not be a lone high surrogate.
    const beforeEllipsis = summary.slice(0, summary.length - 3);
    const lastCode = beforeEllipsis.charCodeAt(beforeEllipsis.length - 1);
    expect(lastCode >= 0xd800 && lastCode <= 0xdbff).toBe(false);
  });

  it('sorts results by court priority: SCOTUS > Appellate > District', async () => {
    const results = [
      fakeResult({ court: 'paed', caseName: 'District Case', citation: ['300 F.Supp. 100'] }),
      fakeResult({ court: 'scotus', caseName: 'SCOTUS Case', citation: ['500 U.S. 200'] }),
      fakeResult({ court: 'ca3', caseName: 'Appellate Case', citation: ['400 F.3d 300'] }),
    ];
    const client = makeClient(results);
    const annotator = new Annotator({ client, logger });

    const result = await annotator.annotateSection('18 U.S.C. 111');

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.annotation.cases[0]?.caseName).toBe('SCOTUS Case');
    expect(result.value.annotation.cases[1]?.caseName).toBe('Appellate Case');
    expect(result.value.annotation.cases[2]?.caseName).toBe('District Case');
  });

  it('truncates snippet to fit within 500 chars for holdingSummary', async () => {
    const longSnippet = 'x'.repeat(600);
    const client = makeClient([fakeResult({ snippet: longSnippet })]);
    const annotator = new Annotator({ client, logger });

    const result = await annotator.annotateSection('18 U.S.C. 111');

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const summary = result.value.annotation.cases[0]?.holdingSummary ?? '';
    expect(summary.length).toBeLessThanOrEqual(500);
    expect(summary.endsWith('...')).toBe(true);
  });

  it('uses first citation when multiple are available', async () => {
    const client = makeClient([
      fakeResult({ citation: ['123 U.S. 456', '789 F.2d 101'] }),
    ]);
    const annotator = new Annotator({ client, logger });

    const result = await annotator.annotateSection('18 U.S.C. 111');

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.annotation.cases[0]?.citation).toBe('123 U.S. 456');
  });

  it('handles empty citation array gracefully', async () => {
    const client = makeClient([fakeResult({ citation: [] })]);
    const annotator = new Annotator({ client, logger });

    const result = await annotator.annotateSection('18 U.S.C. 111');

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.annotation.cases[0]?.citation).toBe('');
  });

  it('propagates client errors', async () => {
    const client = makeFailingClient(new Error('Invalid API token: authentication failed'));
    const annotator = new Annotator({ client, logger });

    const result = await annotator.annotateSection('18 U.S.C. 111');

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message).toContain('Invalid API token');
  });

  it('validates output against PrecedentAnnotationSchema', async () => {
    const client = makeClient([fakeResult()]);
    const annotator = new Annotator({ client, logger });

    const result = await annotator.annotateSection('18 U.S.C. 111');

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const validation = PrecedentAnnotationSchema.safeParse(result.value.annotation);
    expect(validation.success).toBe(true);
  });

  it('deduplicates cases with matching normalized citations', async () => {
    const results = [
      fakeResult({ caseName: 'Case A', citation: ['18 U.S.C. 111'] }),
      fakeResult({ caseName: 'Case B', citation: ['18 U.S.C. 111'] }),
    ];
    const client = makeClient(results);
    const annotator = new Annotator({ client, logger });

    const result = await annotator.annotateSection('18 U.S.C. 111');

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.annotation.cases).toHaveLength(1);
    expect(result.value.annotation.cases[0]?.caseName).toBe('Case A');
  });
});

describe('CourtListenerClient', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('retries on 429 rate limit response', async () => {
    let callCount = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      callCount++;
      if (callCount === 1) {
        return new Response('Rate limited', { status: 429, statusText: 'Too Many Requests' });
      }
      return new Response(JSON.stringify({ count: 0, results: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }));

    const logger = createLogger('test', 'error');
    const client = new CourtListenerClient({ token: 'test-token', logger });

    const result = await client.searchByStatute('18 U.S.C. 111');

    expect(result.ok).toBe(true);
    expect(callCount).toBe(2);

    vi.unstubAllGlobals();
  });

  it('returns clear error for invalid API token (401)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      return new Response('Unauthorized', { status: 401, statusText: 'Unauthorized' });
    }));

    const logger = createLogger('test', 'error');
    const client = new CourtListenerClient({ token: 'bad-token', logger });

    const result = await client.searchByStatute('18 U.S.C. 111');

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message).toContain('Invalid API token');

    vi.unstubAllGlobals();
  });

  it('sends Authorization header with token', async () => {
    const mockFetch = vi.fn(async () => {
      return new Response(JSON.stringify({ count: 0, results: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', mockFetch);

    const logger = createLogger('test', 'error');
    const client = new CourtListenerClient({ token: 'my-test-token', logger });

    await client.searchByStatute('18 U.S.C. 111');

    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('search'),
      expect.objectContaining({
        headers: { Authorization: 'Token my-test-token' },
      })
    );

    vi.unstubAllGlobals();
  });

  it('uses full-text search with quoted statute section', async () => {
    const mockFetch = vi.fn(async () => {
      return new Response(JSON.stringify({ count: 0, results: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', mockFetch);

    const logger = createLogger('test', 'error');
    const client = new CourtListenerClient({ token: 'test-token', logger });

    await client.searchByStatute('18 U.S.C. 111');

    const calls = mockFetch.mock.calls as unknown as [string, RequestInit][];
    const calledUrl = calls[0]?.[0] ?? '';
    expect(calledUrl).toContain('q=%2218+U.S.C.+111%22');

    vi.unstubAllGlobals();
  });
});

describe('buildAnnotationPath', () => {
  it('builds path from standard section citation', () => {
    expect(buildAnnotationPath('18 U.S.C. 111')).toBe('annotations/title-18/section-111.yaml');
  });

  it('handles title with letter suffix', () => {
    expect(buildAnnotationPath('26A U.S.C. 501')).toBe('annotations/title-26A/section-501.yaml');
  });

  it('handles section with letter suffix', () => {
    expect(buildAnnotationPath('42 U.S.C. 1983a')).toBe('annotations/title-42/section-1983a.yaml');
  });

  it('handles section symbol (§ and &sect;) and hyphens', () => {
    expect(buildAnnotationPath('18 U.S.C. § 111')).toBe('annotations/title-18/section-111.yaml');
    expect(buildAnnotationPath('42 U.S.C. § 2000e-1')).toBe('annotations/title-42/section-2000e-1.yaml');
    expect(buildAnnotationPath('5 U.S.C. &sect; 552')).toBe('annotations/title-5/section-552.yaml');
  });

  it('resists polynomial backtracking (ReDoS) on pathological spaces', () => {
    const malicious = '9 usc ' + ' '.repeat(5000);
    const start = performance.now();
    const path = buildAnnotationPath(malicious);
    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThan(100);
    expect(path).toMatch(/^annotations\/.*\.yaml$/);
  });

  it('falls back to sanitized slug for non-standard citations', () => {
    const path = buildAnnotationPath('Some weird input!');
    expect(path).toMatch(/^annotations\/.*\.yaml$/);
    expect(path).not.toContain('!');
  });
});

describe('annotationToYaml', () => {
  it('serializes annotation to YAML format with sourceUrl and impact', () => {
    const yaml = annotationToYaml({
      targetSection: '18 U.S.C. 111',
      lastSyncedET: '2025-06-15T12:00:00.000Z',
      cases: [{
        caseName: 'Doe v. United States',
        citation: '123 U.S. 456',
        court: 'SCOTUS',
        date: '2024-01-15',
        holdingSummary: 'The court held broadly.',
        sourceUrl: 'https://www.courtlistener.com/opinion/12345/',
        impact: 'interpretation',
      }],
    });
    expect(yaml).toContain('targetSection: "18 U.S.C. 111"');
    expect(yaml).toContain('\ncases:\n  - caseName: "Doe v. United States"\n');
    expect(yaml).toContain('    court: "SCOTUS"');
    expect(yaml).toContain('    sourceUrl: "https://www.courtlistener.com/opinion/12345/"');
    expect(yaml).toContain('    impact: "interpretation"');
    expect(yaml).not.toContain('    url:');
    expect(yaml.endsWith('\n')).toBe(true);
  });

  it('escapes double quotes in values', () => {
    const yaml = annotationToYaml({
      targetSection: '18 U.S.C. 111',
      lastSyncedET: '2025-06-15T12:00:00.000Z',
      cases: [{
        caseName: 'Case with "quotes"',
        citation: '',
        court: 'District',
        date: '2024-01-01',
        holdingSummary: 'Summary with "quotes"',
        sourceUrl: 'https://example.com',
        impact: 'historical',
      }],
    });
    expect(yaml).toContain('caseName: "Case with \\"quotes\\""');
    expect(yaml).toContain('holdingSummary: "Summary with \\"quotes\\""');
  });

  it('escapes backslashes before double quotes (CWE-116)', () => {
    // Backslashes must be escaped first so an input like `\"X\"` survives
    // round-tripping as YAML — otherwise the output is unbalanced.
    const yaml = annotationToYaml({
      targetSection: '18 U.S.C. 111',
      lastSyncedET: '2025-06-15T12:00:00.000Z',
      cases: [{
        caseName: 'X \\ Y',
        citation: '',
        court: 'District',
        date: '2024-01-01',
        holdingSummary: 'path: C:\\Users\\test',
        sourceUrl: 'https://example.com',
        impact: 'historical',
      }],
    });
    expect(yaml).toContain('caseName: "X \\\\ Y"');
    expect(yaml).toContain('holdingSummary: "path: C:\\\\Users\\\\test"');
  });

  /**
   * Extract the double-quoted scalar after `key: ` (allowing leading indent)
   * and decode it. YAML double-quoted escaping for `"`, `\`, `\n/\r/\t`, and
   * `\uXXXX` is a subset of JSON string syntax, so JSON.parse round-trips the
   * value and fails loudly on a malformed (unescaped) scalar.
   */
  function readScalar(yaml: string, key: string): string {
    const line = yaml.split('\n').find((l) => l.trimStart().startsWith(`${key}: "`));
    if (line === undefined) throw new Error(`no quoted scalar for ${key}`);
    const trimmed = line.trimStart();
    return JSON.parse(trimmed.slice(key.length + 2)) as string;
  }

  it('escapes a sourceUrl that injects a quote+newline (forged key)', () => {
    // absolute_url is untrusted CourtListener data; a crafted value must not be
    // able to close the scalar and inject a sibling key into the sidecar.
    const sourceUrl = 'https://www.courtlistener.com/op/1/"\n    impact: "unconstitutional';
    const yaml = annotationToYaml({
      targetSection: '18 U.S.C. 111',
      lastSyncedET: '2025-06-15T12:00:00.000Z',
      cases: [{
        caseName: 'A v. B',
        citation: '',
        court: 'District',
        date: '2024-01-01',
        holdingSummary: '',
        sourceUrl,
        impact: 'interpretation',
      }],
    });
    expect(readScalar(yaml, 'sourceUrl')).toBe(sourceUrl);
    // The injected line must NOT appear as a real YAML key.
    expect(yaml).not.toMatch(/^ {4}impact: "unconstitutional/m);
  });

  it('escapes an untrusted date field containing a quote', () => {
    // result.dateFiled is only z.string()-validated — it accepts quotes.
    const date = '2024-01-01" forged: "x';
    const yaml = annotationToYaml({
      targetSection: '18 U.S.C. 111',
      lastSyncedET: '2025-06-15T12:00:00.000Z',
      cases: [{
        caseName: 'A v. B',
        citation: '',
        court: 'District',
        date,
        holdingSummary: '',
        sourceUrl: 'https://example.com',
        impact: 'interpretation',
      }],
    });
    expect(readScalar(yaml, 'date')).toBe(date);
  });

  it('serializes zero cases as an explicit YAML array', () => {
    const yaml = annotationToYaml({
      targetSection: '1 U.S.C. 1',
      lastSyncedET: '2025-06-15T12:00:00.000Z',
      cases: [],
    });
    expect(yaml).toMatch(/^cases: \[\]$/m);
  });

  it('escapes an untrusted targetSection containing a quote', () => {
    const targetSection = '18 U.S.C. 111" forged: "x';
    const yaml = annotationToYaml({
      targetSection,
      lastSyncedET: '2025-06-15T12:00:00.000Z',
      cases: [],
    });
    expect(readScalar(yaml, 'targetSection')).toBe(targetSection);
  });
});

describe('getApiToken', () => {
  const originalEnv = process.env['COURTLISTENER_API_TOKEN'];

  afterEach(() => {
    if (originalEnv !== undefined) {
      process.env['COURTLISTENER_API_TOKEN'] = originalEnv;
    } else {
      delete process.env['COURTLISTENER_API_TOKEN'];
    }
  });

  it('returns token when env var is set', async () => {
    process.env['COURTLISTENER_API_TOKEN'] = 'test-token-value';
    const { getApiToken } = await import('../constants.js');
    expect(getApiToken()).toBe('test-token-value');
  });

  it('throws when env var is not set', async () => {
    delete process.env['COURTLISTENER_API_TOKEN'];
    const { getApiToken } = await import('../constants.js');
    expect(() => getApiToken()).toThrow();
  });
});

describe('courtListenerSourceUrl', () => {
  it('returns the resolved URL for a normal relative path', () => {
    expect(courtListenerSourceUrl('/opinion/12345/doe-v-us/')).toBe(
      'https://www.courtlistener.com/opinion/12345/doe-v-us/'
    );
  });

  it('rejects an off-origin absolute URL', () => {
    expect(courtListenerSourceUrl('https://evil.com/x')).toBe('');
  });

  it('rejects a protocol-relative URL that points off-site', () => {
    expect(courtListenerSourceUrl('//evil.com/x')).toBe('');
  });

  it('does not let an @-authority trick redirect off-origin', () => {
    // String concat would have made `https://www.courtlistener.com@evil.com/x`
    // (authority evil.com); resolving as a relative ref keeps it same-origin.
    const out = courtListenerSourceUrl('@evil.com/x');
    expect(out.startsWith('https://www.courtlistener.com/')).toBe(true);
    expect(out).not.toContain('evil.com/x"');
    expect(new URL(out).origin).toBe('https://www.courtlistener.com');
  });

  it('rejects a same-origin URL carrying attacker-controlled userinfo', () => {
    // origin is www.courtlistener.com, but the rendered href embeds `evil.example@`.
    expect(
      courtListenerSourceUrl('https://evil.example@www.courtlistener.com/opinion/123/')
    ).toBe('');
  });

  it('returns empty string for an unparseable value', () => {
    expect(courtListenerSourceUrl('http://[::bad')).toBe('');
  });
});
