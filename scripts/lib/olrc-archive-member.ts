import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { err, ok, type Result } from '@civic-source/types';
import type { SourceBlobPin } from './olrc-source-cache.js';

const exec = promisify(execFile);
const helper = fileURLToPath(new URL('../python/olrc_archive_member.py', import.meta.url));

type ArchiveMemberPins = {
  archivePath: string; archivePin: SourceBlobPin; memberPin: SourceBlobPin & { name: string };
};
export type ArchiveMemberOptions = ArchiveMemberPins & (
  { selection?: never } | { selection: { archiveEntries: number; memberCrc32: string } }
);

export async function extractArchiveMember(options: ArchiveMemberOptions): Promise<Result<Buffer>> {
  try {
    const { archivePath, selection } = options;
    const archivePin = { ...options.archivePin };
    const memberPin = { ...options.memberPin };
    if (!/^usc\d+[A-Za-z]?\.xml$/.test(memberPin.name)) throw new Error('Invalid OLRC archive member');
    for (const pin of [archivePin, memberPin]) {
      if (!/^[a-f0-9]{64}$/.test(pin.sha256) || !Number.isSafeInteger(pin.byteLength) ||
        pin.byteLength < 1 || pin.byteLength > 128 * 1024 ** 2) throw new Error('Invalid archive/member pin');
    }
    const selected: string[] = [];
    if (selection !== undefined) {
      const { archiveEntries, memberCrc32 } = selection;
      if (!Number.isSafeInteger(archiveEntries) || archiveEntries < 2 || archiveEntries > 64
        || typeof memberCrc32 !== 'string' || !/^[a-f0-9]{8}$/.test(memberCrc32)) throw new Error('Invalid selected archive/member pins');
      selected.push('--archive-entries', String(archiveEntries), '--member-crc32', memberCrc32);
    }
    const { stdout } = await exec('python3', [helper, '--archive', archivePath,
      '--archive-sha256', archivePin.sha256, '--archive-bytes', String(archivePin.byteLength),
      '--member-sha256', memberPin.sha256, '--member-bytes', String(memberPin.byteLength),
      '--member-name', memberPin.name, ...selected],
    { encoding: 'buffer', maxBuffer: memberPin.byteLength + 8192, timeout: 30_000 });
    if (selection !== undefined && stdout.byteLength !== memberPin.byteLength) {
      throw new Error('Selected archive helper output width differs');
    }
    return ok(stdout);
  } catch (error: unknown) { return err(error instanceof Error ? error : new Error(String(error))); }
}

/** Opt-in safe selected materialization. Both passes authenticate the same
 * immutable archive/member pins; the existing streaming verifier refuses
 * compression methods whose expansion read bounds cannot be guaranteed.
 * Legacy callers of extractArchiveMember remain byte-for-byte unchanged. */
export async function extractVerifiedSelectedArchiveMember(options: ArchiveMemberPins & {
  selection: { archiveEntries: number; memberCrc32: string };
}): Promise<Result<Buffer>> {
  try {
    const snapshot = { archivePath: options.archivePath, archivePin: { ...options.archivePin },
      memberPin: { ...options.memberPin }, selection: { ...options.selection } };
    const { archivePath, archivePin, memberPin, selection } = snapshot;
    if (!/^usc\d+[A-Za-z]?\.xml$/.test(memberPin.name) ||
      ![archivePin, memberPin].every(pin => /^[a-f0-9]{64}$/.test(pin.sha256) &&
        Number.isSafeInteger(pin.byteLength) && pin.byteLength > 0 && pin.byteLength <= 128 * 1024 ** 2) ||
      !Number.isSafeInteger(selection.archiveEntries) || selection.archiveEntries < 2 || selection.archiveEntries > 64 ||
      typeof selection.memberCrc32 !== 'string' || !/^[0-9a-f]{8}$/.test(selection.memberCrc32)) {
      throw new Error('Invalid selected archive verification pins');
    }
    const { stdout } = await exec('python3', [helper, '--archive', archivePath,
      '--archive-sha256', archivePin.sha256, '--archive-bytes', String(archivePin.byteLength),
      '--member-sha256', memberPin.sha256, '--member-bytes', String(memberPin.byteLength),
      '--member-name', memberPin.name, '--archive-entries', String(selection.archiveEntries),
      '--member-crc32', selection.memberCrc32, '--verify-only'],
    { encoding: 'buffer', maxBuffer: 8192, timeout: 30_000 });
    // The signed verifier emits sorted compact JSON + LF; refuse any partial,
    // mismatched or extended receipt before the materializing invocation.
    const expected = { archive: { bytes: archivePin.byteLength, entries: selection.archiveEntries, sha256: archivePin.sha256 },
      member: { bytes: memberPin.byteLength, crc32: selection.memberCrc32, name: memberPin.name, sha256: memberPin.sha256 },
      releaseEligible: false, schema: 'usct.olrc-selected-member-transport/v1' };
    if (!stdout.equals(Buffer.from(JSON.stringify(expected) + '\n', 'utf8'))) throw new Error('Selected archive verification receipt differs');
    return await extractArchiveMember(snapshot);
  } catch (error: unknown) { return err(error instanceof Error ? error : new Error(String(error))); }
}
