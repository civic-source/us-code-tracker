import assert from 'node:assert/strict';
import { runCurrentCh2 } from './native-pagefind-test-runtime.mjs';

assert.equal(process.argv.length, 5, 'expected owned native directory, detached physical receipt pin and trusted installed web package');
console.log(JSON.stringify(await runCurrentCh2(process.argv[2], process.argv[3], process.argv[4])));
