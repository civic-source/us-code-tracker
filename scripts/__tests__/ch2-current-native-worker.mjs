import assert from 'node:assert/strict';
import { runCurrentCh2 } from './native-pagefind-test-runtime.mjs';

const retain = process.argv[5] === '--emit-validated-assets-fd3';
assert.equal(process.argv.length, retain ? 6 : 5, 'unexpected current native test invocation');
console.log(JSON.stringify(await runCurrentCh2(process.argv[2], process.argv[3], process.argv[4], retain)));
