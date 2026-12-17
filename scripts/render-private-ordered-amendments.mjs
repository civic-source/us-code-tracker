/**
 * Render one proposed-edition Amendments note to stdout. Not a site route or release writer.
 * node scripts/render-private-ordered-amendments.mjs ZIP INVENTORY RECEIPT TRUSTED_RECEIPT_SHA256
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { admitOrderedAmendments } from '../packages/transformer/src/candidate-ordered-amendments.ts';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
async function run() {
  const [zip, inventory, receipt, pin, ...extra] = process.argv.slice(2);
  if (!zip || !inventory || !receipt || !pin || !/^[a-f0-9]{64}$/.test(pin) || extra.length) {
    throw Error('expected ZIP INVENTORY RECEIPT and externally trusted RECEIPT_SHA256');
  }
  const emitted = spawnSync('python3', ['-BO', here('./issue-private-ordered-amendments.py'),
    '--receipt-sha256', pin, '--consumer-envelope', '--', zip, inventory, receipt],
    {encoding:'utf8', timeout:20000, killSignal:'SIGKILL', maxBuffer:272*1024});
  if (emitted.status !== 0 || emitted.stderr || emitted.error) {
    throw Error('source issuer refused candidate: ' + (emitted.stderr || emitted.error?.message || 'no result').slice(0,400));
  }
  // Only the verified issuer can supply this closed envelope; opaque XML text is never executable.
  const {artifact, proof} = JSON.parse(emitted.stdout);
  const note = admitOrderedAmendments(Buffer.from(artifact, 'base64'), proof);
  const req = createRequire(here('../apps/web/package.json'));
  const astroReq = createRequire(req.resolve('astro/package.json'));
  const from = (name) => pathToFileURL(req.resolve(name));
  const { transform } = await import(pathToFileURL(astroReq.resolve('@astrojs/compiler-rs')));
  const { experimental_AstroContainer } = await import(from('astro/container'));
  const layout = here('../apps/web/src/components/candidate/PrivateOrderedAmendments.astro');
  const compiled = await transform(readFileSync(layout,'utf8'),
    {filename:'PrivateOrderedAmendments.astro',internalURL:from('astro/runtime/server/index.js').href});
  if (compiled.diagnostics?.length !== 0) throw Error('candidate Astro compile diagnostics');
  // Use the installed server compiler only for the checked-in assetless component. Never evaluate uploaded HTML.
  const empty = /export const \$\$metadata = \$\$createMetadata\("[^"]+", \{\s*modules: \[\],\s*hydratedComponents: \[\],\s*clientOnlyComponents: \[\],\s*hydrationDirectives: new Set\(\[\]\),\s*hoisted: \[\]\s*\}\);\n/;
  if (!empty.test(compiled.code)) throw Error('candidate component requires module, asset or hydration metadata');
  const code = compiled.code.replace(empty,'').replace(/,\s*createMetadata as \$\$createMetadata/,'');
  const { default: Layout } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
  const container = await experimental_AstroContainer.create();
  const rendered = (await container.renderToString(Layout,{props:{note}})).trim();
  if (!rendered || Buffer.byteLength(rendered) > 160*1024) throw Error('candidate fragment size');
  process.stdout.write(rendered);
}
run().catch((error) => {
  console.error(error instanceof Error ? error.message : 'candidate rendering failed');
  process.exitCode = 1;
});
