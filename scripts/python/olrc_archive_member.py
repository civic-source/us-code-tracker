"""Read an exact pinned OLRC ZIP member, including streaming data-descriptor entries."""
import argparse
from contextlib import contextmanager
import hashlib
import json
import os
import re
import stat
import sys
import struct
import time
import zipfile
import zlib

MAX_BYTES = 128 * 1024 * 1024
BLOCK = 64 * 1024


def file_stamp(metadata):
    return (metadata.st_dev, metadata.st_ino, metadata.st_mode, metadata.st_size,
            metadata.st_mtime_ns, metadata.st_ctime_ns)


MAX_CENTRAL_BYTES = 256 * 1024
EOCD_BYTES = 22


def bound_selected_directory(stream, entries):
    """Limit ZipFile central-record materialization before its constructor."""
    size = stream.seek(0, os.SEEK_END)
    width = min(size, EOCD_BYTES + 0xffff)
    stream.seek(size - width)
    tail = stream.read(width)
    sig = b'PK\x05\x06'
    at = tail.rfind(sig)
    if at < 0 or at + EOCD_BYTES > width:
        raise ValueError('Missing selected archive directory')
    _, disk, central_disk, local_count, count, central_bytes, central_offset, comment = struct.unpack_from(
        '<4s4H2IH', tail, at)
    if at + EOCD_BYTES + comment != width:
        raise ValueError('Ambiguous selected archive directory')
    eocd_offset = size - width + at
    stream.seek(max(0,eocd_offset - 20))
    if stream.read(4) == b'PK\x06\x07':
        raise ValueError('Unsupported ZIP64 selected archive directory')
    if (disk != 0 or central_disk != 0 or local_count != entries or count != entries
            or not 0 < central_bytes <= MAX_CENTRAL_BYTES
            or central_offset + central_bytes != eocd_offset):
        raise ValueError('Unsupported or oversized selected archive directory')
    # The selected mode does not accept ZIP64 or split archives.


def _consume_member_stream(member, width, digest, crc, *, _observer=None):
    """Authenticate one logical member; an internal observer sees only bounded reads."""
    if _observer is not None and not callable(_observer):
        raise ValueError('Invalid internal member observer')
    hasher = hashlib.sha256()
    count = checksum = 0
    authenticated = failed = False

    def read(size):
        nonlocal count, checksum, authenticated, failed
        if failed:
            raise ValueError('Internal member stream already failed')
        if not isinstance(size, int) or not 1 <= size <= BLOCK:
            failed = True
            raise ValueError('Internal member reads must be bounded')
        if authenticated:
            return b''
        # Fail closed before calling through. A caught error must not permit a retry
        # with an invalid length, or make a partial observation returnable.
        failed = True
        requested = min(size, width - count + 1)
        if requested <= 0:
            raise ValueError('Internal member has no valid read bound')
        chunk = member.read(requested)
        if not isinstance(chunk, bytes):
            raise ValueError('Internal member read did not return bytes')
        if chunk:
            if len(chunk) > requested or count + len(chunk) > width:
                raise ValueError('Unexpected member bytes after pin')
            count += len(chunk)
            hasher.update(chunk)
            checksum = zlib.crc32(chunk, checksum)
            failed = False
            return chunk
        if count != width or hasher.hexdigest() != digest or checksum != crc:
            raise ValueError('Member byte pin mismatch')
        authenticated = True
        failed = False
        return b''

    if _observer is None:
        while read(BLOCK):
            pass
        return None
    observed = _observer(read)
    if not authenticated or failed:
        raise ValueError('Internal observation did not reach authenticated member EOF')
    return observed


def verify_member_stream(member, width, digest, crc):
    _consume_member_stream(member, width, digest, crc)


def _selected_rows(archive, entries):
    rows = archive.infolist()
    if len(rows) != entries or len({row.filename.casefold() for row in rows}) != entries:
        raise ValueError('Unexpected or duplicate archive members')
    return {row.filename: row for row in rows}


def _read_archive_row(archive, info, name, width, digest, crc, *, verify_only, _observer=None):
    if crc is not None and info.CRC != crc:
        raise ValueError('Selected member CRC pin mismatch')
    if info.orig_filename != name:
        raise ValueError('Ambiguous archive member name')
    if info.file_size != width or info.flag_bits & 1 or info.is_dir():
        raise ValueError('Invalid member size or encryption')
    # ZipExtFile does not bound BZIP2/LZMA expansion by its read() size.
    if verify_only and info.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED):
        raise ValueError('Unsupported compression for streaming verification')
    with archive.open(info) as member:
        if verify_only:
            return _consume_member_stream(member, width, digest, crc, _observer=_observer)
        data = member.read(width + 1)
        if member.read(1) != b'':
            raise ValueError('Unexpected member bytes after pin')
    if len(data) != width or hashlib.sha256(data).hexdigest() != digest:
        raise ValueError('Member byte pin mismatch')
    return data


def _extract_member(stream, name, width, digest, entries=None, crc=None, *, verify_only=False, _observer=None):
    """Selection operates on a held archive whose raw byte pin is checked by read_pinned."""
    if _observer is not None and not verify_only:
        raise ValueError('Internal observation requires selected streaming verification')
    if verify_only and (entries is None or crc is None):
        raise ValueError('Streaming verification requires selected archive count and CRC pins')
    if entries is not None:
        bound_selected_directory(stream, entries)
    with zipfile.ZipFile(stream) as archive:
        if entries is None:
            rows = archive.infolist()
            if [row.filename for row in rows] != [name]:
                raise ValueError('Unexpected or duplicate archive members')
            info = rows[0]
        else:
            info = _selected_rows(archive, entries).get(name)
            if info is None:
                raise ValueError('Missing or duplicate selected member')
            if crc is None:
                raise ValueError('Selected member CRC pin mismatch')
        return _read_archive_row(archive, info, name, width, digest, crc if entries is not None else None,
                                 verify_only=verify_only, _observer=_observer)

def extract_member(stream, name, width, digest, entries=None, crc=None, *, verify_only=False):
    return _extract_member(stream, name, width, digest, entries, crc, verify_only=verify_only)


def read_pinned(path, archive_bytes, archive_sha256, member_name, member_bytes,
                member_sha256, *, archive_entries=None, member_crc32=None, verify_only=False, _observer=None):
    if not 0 < archive_bytes <= MAX_BYTES or not 0 < member_bytes <= MAX_BYTES:
        raise ValueError('Invalid source byte bounds')
    if not re.fullmatch(r'usc[0-9]+[A-Za-z]?\.xml', member_name):
        raise ValueError('Invalid source member name')
    if not all(re.fullmatch(r'[a-f0-9]{64}', digest) for digest in (archive_sha256, member_sha256)):
        raise ValueError('Invalid source digest pin')
    if _observer is not None and (not verify_only or not callable(_observer)):
        raise ValueError('Internal observation requires selected streaming verification')
    if verify_only and archive_entries is None:
        raise ValueError('Streaming verification requires selected archive count and CRC pins')
    if archive_entries is not None:
        if not 1 < archive_entries <= 64 or not isinstance(member_crc32, int) or not 0 <= member_crc32 <= 0xffffffff:
            raise ValueError('Missing or invalid selected archive count or CRC pin')
    elif member_crc32 is not None:
        raise ValueError('Selected member CRC requires an archive entry count')
    with _hold_pinned_archive(path, archive_bytes, archive_sha256) as stream:
        return _extract_member(stream, member_name, member_bytes, member_sha256, archive_entries, member_crc32,
                               verify_only=verify_only, _observer=_observer)


def read_retained_member(path, member_bytes, member_sha256, member_crc32, *, _observer):
    """Observe a separately authenticated retained member, not an archive receipt.

    Exact caller pins and a stable held private regular file are required.
    As for selected ZIP observation, nothing can return before authenticated EOF.
    """
    if (type(member_bytes) is not int or not 0 < member_bytes <= MAX_BYTES
            or type(member_sha256) is not str or not re.fullmatch(r'[a-f0-9]{64}', member_sha256)
            or type(member_crc32) is not int or not 0 <= member_crc32 <= 0xffffffff
            or not callable(_observer)):
        raise ValueError('Invalid retained member pin')
    flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC
    with os.fdopen(os.open(path, flags), 'rb') as stream:
        def checked_stamp(metadata):
            if (not stat.S_ISREG(metadata.st_mode) or metadata.st_size != member_bytes
                    or metadata.st_nlink != 1 or metadata.st_mode & 0o022):
                raise ValueError('Retained member custody rejected')
            return file_stamp(metadata)
        expected = checked_stamp(os.fstat(stream.fileno()))
        if checked_stamp(os.lstat(path)) != expected:
            raise ValueError('Retained member custody rejected')
        result = _consume_member_stream(stream, member_bytes, member_sha256, member_crc32, _observer=_observer)
        if (checked_stamp(os.fstat(stream.fileno())) != expected
                or checked_stamp(os.lstat(path)) != expected):
            raise ValueError('Retained member changed during read')
    return result


@contextmanager
def _hold_pinned_archive(path, archive_bytes, archive_sha256, *, _preflight=None):
    flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC
    with os.fdopen(os.open(path, flags), 'rb') as stream:
        metadata = os.fstat(stream.fileno())
        expected = file_stamp(metadata)
        if not stat.S_ISREG(metadata.st_mode) or metadata.st_size != archive_bytes or file_stamp(os.lstat(path)) != expected:
            raise ValueError('Archive byte pin mismatch')
        if _preflight is not None:
            _preflight(stream)
        hasher = hashlib.sha256()
        remaining = archive_bytes
        while remaining:
            chunk = stream.read(min(remaining, BLOCK))
            if not chunk:
                raise ValueError('Archive byte pin mismatch')
            remaining -= len(chunk)
            hasher.update(chunk)
        if stream.read(1) or hasher.hexdigest() != archive_sha256 or file_stamp(os.fstat(stream.fileno())) != expected:
            raise ValueError('Archive byte pin mismatch')
        yield stream
        if file_stamp(os.fstat(stream.fileno())) != expected or file_stamp(os.lstat(path)) != expected:
            raise ValueError('Archive changed during read')


_DIAGNOSTIC_REASONS = {
    'Archive byte pin mismatch': ('archive-custody', 'archive-pin-mismatch'),
    'Archive changed during read': ('archive-custody', 'archive-changed'),
    'Missing selected archive directory': ('archive-directory', 'invalid-selected-directory'),
    'Ambiguous selected archive directory': ('archive-directory', 'invalid-selected-directory'),
    'Unsupported ZIP64 selected archive directory': ('archive-directory', 'invalid-selected-directory'),
    'Unsupported or oversized selected archive directory': ('archive-directory', 'invalid-selected-directory'),
    'Unexpected or duplicate archive members': ('member-selection', 'member-roster-mismatch'),
    'Missing or duplicate selected member': ('member-selection', 'member-roster-mismatch'),
    'Ambiguous archive member name': ('member-selection', 'member-roster-mismatch'),
    'Selected member CRC pin mismatch': ('member-selection', 'member-crc-mismatch'),
    'Invalid member size or encryption': ('member-selection', 'invalid-member-envelope'),
    'Unsupported compression for streaming verification': ('member-selection', 'unsupported-compression'),
    'Member byte pin mismatch': ('member-readback', 'member-pin-mismatch'),
    'Unexpected member bytes after pin': ('member-readback', 'member-pin-mismatch'),
    'Invalid source byte bounds': ('input', 'invalid-source-pins'),
    'Invalid source member name': ('input', 'invalid-source-pins'),
    'Invalid source digest pin': ('input', 'invalid-source-pins'),
    'Streaming verification requires selected archive count and CRC pins': ('input', 'missing-selected-pins'),
    'Missing or invalid selected archive count or CRC pin': ('input', 'missing-selected-pins'),
}


def _write_transport_event(phase, outcome, reason, fields=None):
    event = {'event': 'olrc-selected-member-transport', 'phase': phase, 'outcome': outcome,
             'reasonCode': reason, 'releaseEligible': False}
    if fields:
        event.update(fields)
    sys.stderr.write(json.dumps(event, sort_keys=True, separators=(',', ':')) + '\n')


class _TransportArgumentParser(argparse.ArgumentParser):
    def __init__(self, *, diagnostics, **kwargs):
        super().__init__(**kwargs)
        self._diagnostics_requested = diagnostics

    def error(self, message):
        if self._diagnostics_requested:
            # An argparse error can include an unvalidated filename or option value.
            _write_transport_event('input', 'held', 'invalid-cli-arguments')
            self.exit(2)
        super().error(message)


def _bare_diagnostics_before_separator(argv):
    for arg in argv:
        if arg == '--':
            return False
        if arg == '--diagnostics':
            return True
    return False


def _transport_diagnostic(args, started, error=None):
    """Emit one closed-schema event; never include arbitrary input or exception text."""
    if error is None:
        stage, code = 'member-readback', 'selected-member-verified'
    elif isinstance(error, OSError):
        stage, code = 'transport-io', 'source-io-failed'
    elif isinstance(error, (zipfile.BadZipFile, zlib.error, EOFError)):
        stage, code = 'zip-transport', 'invalid-zip-content'
    elif type(error) is ValueError and len(error.args) == 1 and type(error.args[0]) is str:
        stage, code = _DIAGNOSTIC_REASONS.get(error.args[0], ('verification', 'verification-refused'))
    else:
        stage, code = 'verification', 'verification-refused'
    fields = {}
    # Edition is intentionally absent: this byte transport does not validate it.
    if re.fullmatch(r'usc(?:0[1-9]|[1-9][0-9])[Aa]?\.xml', args.member_name):
        fields['member'] = args.member_name
    for key, amount, upper in (
            ('pinnedArchiveBytes', args.archive_bytes, MAX_BYTES),
            ('pinnedMemberBytes', args.member_bytes, MAX_BYTES), ('pinnedArchiveEntries', args.archive_entries, 64)):
        if type(amount) is int and 0 < amount <= upper:
            fields[key] = amount
    elapsed = (time.monotonic_ns() - started) // 1_000_000
    if 0 <= elapsed <= 600_000:
        fields['elapsedMs'] = elapsed
    _write_transport_event(stage, 'verified' if error is None else 'held', code, fields)


def main():
    diagnostics = _bare_diagnostics_before_separator(sys.argv[1:])
    parser = _TransportArgumentParser(diagnostics=diagnostics, description=__doc__)
    parser.add_argument('--archive', required=True)
    parser.add_argument('--archive-sha256', required=True)
    parser.add_argument('--archive-bytes', type=int, required=True)
    parser.add_argument('--member-sha256', required=True)
    parser.add_argument('--member-bytes', type=int, required=True)
    parser.add_argument('--member-name', default='usc18.xml')
    parser.add_argument('--archive-entries', type=int)
    parser.add_argument('--member-crc32', type=lambda value: int(value, 16))
    parser.add_argument('--verify-only', action='store_true', help='emit selected-member transport metadata, not XML')
    parser.add_argument('--diagnostics', action='store_true', help='one structured transport event on stderr; verify-only')
    args = parser.parse_args()
    if args.diagnostics and not diagnostics:
        parser.error('--diagnostics requires an exact bare opt-in')
    if diagnostics and not args.verify_only:
        _write_transport_event('input', 'held', 'diagnostics-require-verify-only')
        parser.exit(2)
    started = time.monotonic_ns() if diagnostics else None
    try:
        member = read_pinned(args.archive, args.archive_bytes, args.archive_sha256, args.member_name,
                             args.member_bytes, args.member_sha256, archive_entries=args.archive_entries,
                             member_crc32=args.member_crc32, verify_only=args.verify_only)
        if args.verify_only:
            # This is a transport observation bound to caller's pins, never source/owner authority.
            result = {
                'schema': 'usct.olrc-selected-member-transport/v1',
                'archive': {'bytes': args.archive_bytes, 'sha256': args.archive_sha256,
                            'entries': args.archive_entries},
                'member': {'name': args.member_name, 'bytes': args.member_bytes,
                           'sha256': args.member_sha256, 'crc32': format(args.member_crc32, '08x')},
                'releaseEligible': False,
            }
            sys.stdout.write(json.dumps(result, sort_keys=True, separators=(',', ':')) + '\n')
            if started is not None:
                _transport_diagnostic(args, started)
        else:
            sys.stdout.buffer.write(member)
    except (OSError, ValueError, zipfile.BadZipFile, RuntimeError, zlib.error, EOFError) as error:
        if started is not None:
            _transport_diagnostic(args, started, error)
            parser.exit(1)
        if isinstance(error, (zlib.error, EOFError)):
            raise  # Preserve the non-diagnostic contract.
        parser.exit(1, str(error) + '\n')


if __name__ == '__main__':
    main()
