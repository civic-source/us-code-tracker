import { parseArgs } from 'node:util';
import { stageOwnedTitle } from './lib/owned-title-staging.js';

const result = parseArgs({
  options: {
    xml: { type: 'string' }, inventory: { type: 'string' }, output: { type: 'string' },
    title: { type: 'string' }, release: { type: 'string' }, 'generated-at': { type: 'string' },
    'source-sha256': { type: 'string' }, 'inventory-sha256': { type: 'string' },
    help: { type: 'boolean', short: 'h' }, 'body-profile': { type: 'string' },
  },
});

function requireArg(key: keyof typeof result.values): string {
  const value = result.values[key];
  if (typeof value !== 'string' || !value) throw new Error(`Missing required option --${key}`);
  return value;
}

try {
  if (result.values.help) {
    console.log('Stage one pinned title locally (no release or deployment). Required: --xml --inventory --output --title --release --generated-at --source-sha256 --inventory-sha256. Optional: --body-profile source-fidelity-v1');
  } else {
    const profile = result.values['body-profile'];
    if (profile !== undefined && profile !== 'source-fidelity-v1') throw new Error('Unknown --body-profile');
    const receipt = await stageOwnedTitle({
      xml: requireArg('xml'), inventory: requireArg('inventory'), output: requireArg('output'),
      title: requireArg('title'), release: requireArg('release'), generatedAt: requireArg('generated-at'),
      sourceSha256: requireArg('source-sha256'), inventorySha256: requireArg('inventory-sha256'),
      ...(profile === undefined ? {} : { bodyProfile: profile }),
    });
    console.log(JSON.stringify(receipt));
  }
} catch (error: unknown) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
