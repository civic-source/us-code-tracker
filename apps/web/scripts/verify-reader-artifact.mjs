import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { assertReaderArtifact } from '../assert-reader-artifact.mjs';

const path = process.argv[2];
if (!path) throw new Error('Pass the built Tracker artifact directory');
await assertReaderArtifact(pathToFileURL(resolve(path)));
