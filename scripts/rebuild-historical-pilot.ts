import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { materializePinnedHistory } from './lib/olrc-history-materialize.js';
import { compareHistoricalReplay, verifyEquivalentReader, verifyReviewedReplay } from './lib/historical-reuse.js';
import { readHistoricalGenerations, requireHistoricalQualification } from './lib/historical-qualification.js';

const { values } = parseArgs({ options: { cache: { type: 'string' }, output: { type: 'string' }, equivalence: { type: 'boolean', default: false }, 'reader-directory': { type: 'string' }, candidate: { type: 'boolean', default: false } } });
if (!values.cache || !values.output) throw new Error('Specify --cache and a NEW --output directory; --candidate emits unaccepted proposals');
const result = await materializePinnedHistory({ cacheDir: resolve(values.cache) });
if (!result.ok) throw result.error;
const recipe = result.value[0]!.version.sourceQualification!.recipeSha256;
if (values.equivalence && (!values['reader-directory'] || values.candidate)) {
  throw new Error('Equivalence proposal requires the independently built historical reader fixture and no candidate flag');
}
let products = result.value;
if (values.equivalence || (!values.candidate && Object.values(readHistoricalGenerations().active).some(active => active !== recipe))) {
  const { products: approved, attestation } = compareHistoricalReplay(recipe, products);
  if (values.equivalence) {
    verifyEquivalentReader(resolve(values['reader-directory']!));
    await mkdir(values.output);
    await writeFile(join(values.output, recipe + '.json'), attestation, { flag: 'wx' });
    console.log(JSON.stringify({ accepted: false, equivalentSections: approved.length, output: values.output }));
    process.exit(0);
  }
  if (attestation !== verifyReviewedReplay(recipe)) throw new Error('Unreviewed replay');
  products = approved;
}
if (!values.candidate) for (const item of products) requireHistoricalQualification(item.version);
await mkdir(values.output);
await writeFile(join(values.output, 'materializations.json'), JSON.stringify({
  schemaVersion: 'usct.historical-materializations/v1', records: products.map(({ version, recordSha256 }) => ({ version, recordSha256 })),
}, null, 2) + '\n', { flag: 'wx' });
await writeFile(join(values.output, 'qualification.json'), JSON.stringify({
  schemaVersion: values.candidate ? 'usct.candidate-history-materializations/v1' : 'usct.reviewed-history-materializations/v1', records: products.map(({ version, recordSha256 }) => ({
    provisionVersionId: version.provisionVersionId, recordSha256, sourceQualification: version.sourceQualification,
  })),
}, null, 2) + '\n', { flag: 'wx' });
for (const { version, witness } of products) await writeFile(join(values.output, `${version.sourceQualification!.releaseId}-${version.uscSection}-witness.json`), witness, { flag: 'wx' });
console.log(JSON.stringify({ accepted: !values.candidate, qualifiedSections: products.length, output: values.output }));
