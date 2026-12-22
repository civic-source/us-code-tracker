import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';

const execute = promisify(execFile);

it('builds a statute page with the retained body and rendered HTML across store chunks', async () => {
  const web = fileURLToPath(new URL('../../', import.meta.url));
  await mkdir(join(web, '.workbench'), { recursive: true });
  const root = await mkdtemp(join(web, '.workbench/statute-store-'));
  const body = '# Test provision\n\n' + 'A bounded clause. '.repeat(32_768) + 'End of provision.';
  try {
    await mkdir(join(root, 'content-data/statutes'), { recursive: true });
    await mkdir(join(root, 'src/pages'), { recursive: true });
    await copyFile(join(web, 'src/content.config.ts'), join(root, 'src/content.config.ts'));
    await writeFile(join(root, 'astro.config.mjs'), `import config from ${JSON.stringify(join(web, 'astro.config.mjs'))};
      export default { ...config, cacheDir: './cache' };`);
    await writeFile(join(root, 'content-data/statutes/example.md'), [
      '---', 'title: Example', 'usc_title: 18', 'usc_section: "1"', 'chapter: 1',
      'current_through: "Fixture"', 'classification: "Test provision"', '---', body,
    ].join('\n'));
    await writeFile(join(root, 'src/pages/index.astro'), `---
import { getEntry, render } from 'astro:content';
const entry = await getEntry('statutes', 'example');
const { Content } = await render(entry);
---
<article data-length={entry.body.length}><Content /></article>`);
    await execute('pnpm', ['exec', 'astro', 'build', '--root', root], { cwd: web, timeout: 60_000 });
    const html = await readFile(join(root, 'dist/index.html'), 'utf8');
    expect(html).toContain(`data-length="${body.length}"`);
    expect(html).toContain('<p>' + body.split('\n\n')[1] + '</p>');
    const manifest = JSON.parse(await readFile(join(root, 'cache/data-store/manifest.json'), 'utf8')) as { statutes: string[] };
    expect(manifest.statutes.length).toBeGreaterThan(1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 90_000);
