import assert from 'node:assert/strict';
import { runLegacyCh3And50A } from './native-pagefind-test-runtime.mjs';

const fresh = process.argv[3] === '--fresh-static-verified';
assert.equal(process.argv.length, fresh ? 4 : 3, 'expected a parent-owned native directory and closed fixture mode');
console.log(JSON.stringify(await runLegacyCh3And50A(process.argv[2], process.argv[3])));
