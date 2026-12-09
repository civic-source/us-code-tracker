import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';
import { annotationToYaml, buildAnnotationPath } from '../../../../packages/annotator/src/index.js';
import type { PrecedentAnnotation } from '@civic-source/types';

const execute = promisify(execFile);

it('loads empty and populated writer output through the production Astro annotations collection', async () => {
  const web = fileURLToPath(new URL('../../', import.meta.url));
  await mkdir(join(web, '.workbench'), { recursive: true });
  const root = await mkdtemp(join(web, '.workbench/annotation-sidecars-'));
  const timestamp = '2026-01-01T00:00:00.000Z';
  const annotations: PrecedentAnnotation[] = [
    { targetSection: '18 U.S.C. 1', lastSyncedET: timestamp, cases: [] },
    { targetSection: '18 U.S.C. 2', lastSyncedET: timestamp, cases: [{
      caseName: 'Example v. "Sample"', citation: 'Test citation', court: 'Appellate', date: '2025-01-01',
      holdingSummary: 'Sample excerpt', sourceUrl: '', impact: 'unverified_mention',
      extractionState: 'candidate', editorialReview: 'unreviewed',
    }] },
  ];
  try {
    await mkdir(join(root, 'content-data/annotations/title-18'), { recursive: true });
    for (const annotation of annotations) {
      await writeFile(join(root, 'content-data', buildAnnotationPath(annotation.targetSection)), annotationToYaml(annotation));
    }
    await mkdir(join(root, 'src/pages'), { recursive: true });
    await copyFile(join(web, 'src/content.config.ts'), join(root, 'src/content.config.ts'));
    await writeFile(join(root, 'src/pages/annotations.json.ts'), `
      import { getCollection } from 'astro:content';
      export async function GET() {
        const rows = (await getCollection('annotations')).map(entry => entry.data);
        return new Response(JSON.stringify(rows));
      }
    `);
    await execute('pnpm', ['exec', 'astro', 'build', '--root', root], { cwd: web, timeout: 60_000 });
    const values: unknown = JSON.parse(await readFile(join(root, 'dist/annotations.json'), 'utf8'));
    expect(values).toHaveLength(annotations.length);
    expect(values).toEqual(expect.arrayContaining(annotations));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 90_000);
