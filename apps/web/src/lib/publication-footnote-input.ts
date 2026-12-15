import { constants, closeSync, fstatSync, lstatSync, openSync, readSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { err, ok, type Result } from '@civic-source/types';
import { acceptedRoutePublication } from './accepted-route-publication.js';
import { trackedBuildGit } from './tracked-build-git.js';
import { MAX_PUBLICATION_FOOTNOTE_BYTES, verifyFootnotePublication } from './publication-footnotes.js';
import type { FootnotePublicationEntry, PublicationFootnoteBinding } from './publication-footnotes.js';

const PIN = 'apps/web/build-inputs/source-footnotes/pin.json';
const BUNDLE = 'apps/web/build-inputs/source-footnotes/bundle.json';
const MAX_PIN = 32 * 1024;

function present(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch (error: unknown) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  }
}

function readLocalInput(path: string, maxBytes: number): string {
  if (realpathSync(path) !== path) throw new Error('Publication footnote input traverses a symbolic link');
  const file = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = fstatSync(file);
    if (!info.isFile() || info.nlink !== 1 || info.size > maxBytes) throw new Error('Invalid publication footnote input file');
    const bytes = Buffer.alloc(info.size + 1);
    let length = 0;
    while (length < bytes.length) {
      const count = readSync(file, bytes, length, bytes.length - length, length);
      if (!count) break;
      length += count;
    }
    if (length !== info.size) throw new Error('Publication footnote input changed size during read');
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, length));
  } finally {
    closeSync(file);
  }
}

/** Server-side build input. Only a pin committed to this Tracker checkout can authorize a bundle. */
export function loadPublicationFootnotes(input: {
  trackerRoot: string; entries: readonly FootnotePublicationEntry[];
}): Result<ReadonlyMap<string, PublicationFootnoteBinding>> {
  try {
    const root = realpathSync(input.trackerRoot);
    const pin = resolve(root, PIN);
    const bundle = resolve(root, BUNDLE);
    const git = (args: string[]) => trackedBuildGit(root, args, MAX_PIN);
    if (git(['rev-parse', '--show-toplevel']).trim() !== root) throw new Error('Publication footnote pin is not in the tracker checkout');
    const pinEntry = git(['ls-tree', 'HEAD', '--', PIN]).trim();
    const hasPin = present(pin);
    const hasBundle = present(bundle);
    if (!pinEntry && !hasPin && !hasBundle) return ok(new Map());
    const pinnedBlob = /^100644 blob ([a-f0-9]{40})\t/.exec(pinEntry)?.[1];
    if (!pinnedBlob || !hasPin || !hasBundle) throw new Error('Both a committed footnote pin and a proof bundle are required');
    const trusted = git(['cat-file', 'blob', pinnedBlob]);
    if (trusted !== readLocalInput(pin, MAX_PIN)) throw new Error('Footnote pin is not the committed tracker pin');
    const receipt = acceptedRoutePublication({
      dataDirectory: resolve(root, 'apps/web/content-data'),
      receiptPath: resolve(root, 'apps/web/public/publication-receipt.json'),
    });
    if (!receipt.ok) throw receipt.error;
    const gitlink = git(['ls-tree', 'HEAD', '--', 'apps/web/content-data']).trim();
    if (gitlink !== `160000 commit ${receipt.value.acceptedDataCommitSha}\tapps/web/content-data`) {
      throw new Error('Footnote receipt does not match the committed tracker data pin');
    }
    return verifyFootnotePublication({ entries: input.entries, receipt: receipt.value, trustedPin: JSON.parse(trusted) as unknown,
      bundle: readLocalInput(bundle, MAX_PUBLICATION_FOOTNOTE_BYTES) });
  } catch (error: unknown) {
    return err(error instanceof Error ? error : new Error(String(error)));
  }
}
