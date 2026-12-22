import assert from 'node:assert/strict';
import { runCurrentCh2 } from './native-pagefind-test-runtime.mjs';

const rest = process.argv.slice(5);
const retain = rest[0] === '--emit-validated-assets-fd3';
const following = rest.slice(retain ? 1 : 0);
const appendixPair = following[0] === '--current-appendix-pair';
assert.equal(following.length, appendixPair ? 1 : 0, 'unexpected current native test invocation');
console.log(JSON.stringify(await runCurrentCh2(process.argv[2], process.argv[3], process.argv[4], retain,
  appendixPair ? 'ch2-appendix-pair' : 'ch2')));
