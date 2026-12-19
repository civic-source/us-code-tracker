import hashlib
import json
from io import BytesIO
from pathlib import Path
import tempfile
import subprocess
import sys
import unittest
from unittest.mock import patch
from warnings import catch_warnings, simplefilter
from zipfile import ZIP_BZIP2, ZIP_DEFLATED, ZIP_LZMA, ZIP_STORED, ZipFile, ZipInfo
from zlib import crc32

import olrc_archive_member
from olrc_archive_member import BLOCK, extract_member, read_pinned, verify_member_stream

BODY=b'<uscDoc><main/></uscDoc>'
NAME='usc09.xml'
PIN=hashlib.sha256(BODY).hexdigest()


def zip_bytes(names, compression=ZIP_DEFLATED):
    output=BytesIO()
    with catch_warnings():
        simplefilter('ignore', UserWarning)
        with ZipFile(output,'w',compression) as box:
            for n in names: box.writestr(n,BODY if n==NAME else b'untouched')
    return output.getvalue()


class MemberSelection(unittest.TestCase):
    def test_default_singleton_and_selected_mixed(self):
        self.assertEqual(extract_member(BytesIO(zip_bytes([NAME])),NAME,len(BODY),PIN),BODY)
        mixed=zip_bytes([NAME,'usc50A.xml'])
        with self.assertRaisesRegex(ValueError,'Unexpected or duplicate'):
            extract_member(BytesIO(mixed),NAME,len(BODY),PIN)
        self.assertEqual(extract_member(BytesIO(mixed),NAME,len(BODY),PIN,2,crc32(BODY)),BODY)

    def test_missing_duplicate_crc_and_digest(self):
        for names,crc,pin,err in (
            (['usc01.xml','usc50A.xml'],crc32(BODY),PIN,'Missing or duplicate'),
            ([NAME,NAME],crc32(BODY),PIN,'Unexpected or duplicate'),
            ([NAME,'USC09.XML'],crc32(BODY),PIN,'Unexpected or duplicate'),
            ([NAME,'usc50A.xml'],0,PIN,'CRC pin mismatch'),
            ([NAME,'usc50A.xml'],crc32(BODY),'0'*64,'Member byte pin mismatch'),
        ):
            with self.subTest(names=names,reason=err),self.assertRaisesRegex(ValueError,err):
                extract_member(BytesIO(zip_bytes(names)),NAME,len(BODY),pin,2,crc)

    def test_real_fd_raw_hash_eof_and_nofollow(self):
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)/'selected.zip'
            alias=Path(directory)/'alias.zip'
            raw=zip_bytes([NAME,'usc50A.xml'])
            path.write_bytes(raw)
            alias.symlink_to(path)
            sha=hashlib.sha256(raw).hexdigest()
            optional={'archive_entries':2,'member_crc32':crc32(BODY)}
            with self.assertRaisesRegex(ValueError,'Unexpected or duplicate'):
                read_pinned(path,len(raw),sha,NAME,len(BODY),PIN)
            self.assertEqual(read_pinned(path,len(raw),sha,NAME,len(BODY),PIN,**optional),BODY)
            with self.assertRaisesRegex(ValueError,'Archive byte pin mismatch'):
                read_pinned(path,len(raw),'0'*64,NAME,len(BODY),PIN,**optional)
            with self.assertRaisesRegex(ValueError,'Archive byte pin mismatch'):
                read_pinned(path,len(raw)-1,sha,NAME,len(BODY),PIN,**optional)
            with self.assertRaisesRegex(ValueError,'Selected member CRC requires'):
                read_pinned(path,len(raw),sha,NAME,len(BODY),PIN,member_crc32=crc32(BODY))
            with self.assertRaises(OSError):
                read_pinned(alias,len(raw),sha,NAME,len(BODY),PIN,**optional)

    def test_selected_directory_preflight(self):
        output=BytesIO()
        names=[NAME,'usc01.xml','usc02.xml','usc03.xml','usc04.xml']
        with ZipFile(output,'w') as box:
            for name in names:
                info=ZipInfo(name)
                info.comment=b'x' * (60 * 1024)
                box.writestr(info,BODY if name==NAME else b'untouched')
        raw=output.getvalue()
        with ZipFile(BytesIO(raw)) as box:
            self.assertEqual(box.namelist(),names)
            self.assertEqual(box.read(NAME),BODY)
        with self.assertRaisesRegex(ValueError,'oversized selected archive directory'):
            extract_member(BytesIO(raw),NAME,len(BODY),PIN,len(names),crc32(BODY))

    def test_cli_exact_bytes_and_empty_stdout_on_failures(self):
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)/'mixed.zip'
            single=Path(directory)/'singleton.zip'
            truncated=Path(directory)/'truncated.zip'
            link=Path(directory)/'alias.zip'
            mixed=zip_bytes([NAME,'usc50A.xml'])
            own=zip_bytes([NAME])
            path.write_bytes(mixed)
            single.write_bytes(own)
            truncated.write_bytes(mixed[:-7])
            link.symlink_to(path)
            def cli(source,raw,archive_hash=None,member_hash=PIN,crc=crc32(BODY)):
                args=[sys.executable,'-IB',olrc_archive_member.__file__,'--archive',str(source),
                      '--archive-bytes',str(len(raw)),'--archive-sha256',archive_hash or hashlib.sha256(raw).hexdigest(),
                      '--member-name',NAME,'--member-bytes',str(len(BODY)),'--member-sha256',member_hash]
                if crc is not None:args+=['--archive-entries','2','--member-crc32',format(crc,'08x')]
                return subprocess.run(args,check=False,capture_output=True,timeout=5)
            for ok in (cli(path,mixed),cli(single,own,crc=None)):
                self.assertEqual((ok.returncode,ok.stdout,ok.stderr),(0,BODY,b''))
            for label,out in (
                ('symlink',cli(link,mixed)),('wrong CRC',cli(path,mixed,crc=0)),
                ('wrong member SHA',cli(path,mixed,member_hash='0'*64)),
                ('wrong archive SHA',cli(path,mixed,archive_hash='0'*64)),
                ('truncated with recomputed archive SHA',cli(truncated,mixed[:-7])),
            ):
                with self.subTest(label=label):
                    self.assertNotEqual(out.returncode,0)
                    self.assertEqual(out.stdout,b'')
                    self.assertTrue(out.stderr)


    def test_bounded_stream_verifier_and_bad_eof(self):
        body = b'x' * (2 * BLOCK) + b'tail'
        digest = hashlib.sha256(body).hexdigest()
        crc = crc32(body)

        class BoundedReader(BytesIO):
            def read(self, size=-1):
                if not 1 <= size <= BLOCK:
                    raise AssertionError('unexpected unbounded read')
                return super().read(size)

        self.assertIsNone(verify_member_stream(BoundedReader(body), len(body), digest, crc))
        for value, expected_crc, message in (
            (body + b'!', crc, 'Unexpected member bytes after pin'),
            (body[:-1], crc, 'Member byte pin mismatch'),
            (body[:-1] + b'!', crc, 'Member byte pin mismatch'),
            (body, crc ^ 1, 'Member byte pin mismatch'),
        ):
            with self.subTest(message=message), self.assertRaisesRegex(ValueError, message):
                verify_member_stream(BoundedReader(value), len(body), digest, expected_crc)

        for compression in (ZIP_BZIP2, ZIP_LZMA):
            mixed = zip_bytes([NAME, 'usc50A.xml'], compression)
            with patch.object(ZipFile, 'open', side_effect=AssertionError('must not open the member')):
                with self.assertRaisesRegex(ValueError, 'Unsupported compression'):
                    extract_member(BytesIO(mixed), NAME, len(BODY), PIN, 2, crc32(BODY), verify_only=True)

        for error in (None, OSError('synthetic read fault')):
            calls = []

            class BrokenReader:
                def read(self, size):
                    calls.append(size)
                    if error is not None:
                        raise error
                    return b'oversized'  # Deliberately break this tiny reader's read-size contract.

            def swallowing_observer(read):
                with self.assertRaisesRegex((OSError, ValueError), 'read fault|Unexpected member bytes'):
                    read(1)
                for _ in range(2):
                    with self.assertRaisesRegex(ValueError, 'stream already failed'):
                        read(BLOCK)
                return object()

            with self.assertRaisesRegex(ValueError, 'did not reach authenticated member EOF'):
                olrc_archive_member._consume_member_stream(BrokenReader(), 1, digest, crc,
                                                          _observer=swallowing_observer)
            self.assertEqual(calls, [1])

    def test_verify_only_stable_receipt_and_no_partial_output(self):
        body = b'<uscDoc>' + b'x' * (2 * BLOCK + 3) + b'</uscDoc>'
        digest = hashlib.sha256(body).hexdigest()
        crc = crc32(body)

        def payload(data, compression=ZIP_DEFLATED):
            output = BytesIO()
            with ZipFile(output, 'w', compression) as box:
                box.writestr(NAME, data)
                box.writestr('usc50A.xml', b'untouched')
            return output.getvalue()

        raw = payload(body)
        bad_tail = body[:-1] + b'!'
        wrong_member = payload(bad_tail)
        altered_neighbor = raw.replace(b'usc50A.xml', b'usc50B.xml')
        self.assertEqual(len(altered_neighbor), len(raw))
        self.assertNotEqual(altered_neighbor, raw)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'source.zip'

            def cli(zip_data, *options, archive_hash=None, member_crc=crc, selected=True):
                path.write_bytes(zip_data)
                args = [sys.executable, '-IB', olrc_archive_member.__file__, '--archive', str(path),
                        '--archive-bytes', str(len(zip_data)),
                        '--archive-sha256', archive_hash or hashlib.sha256(zip_data).hexdigest(),
                        '--member-name', NAME, '--member-bytes', str(len(body)), '--member-sha256', digest,
                        *options]
                if selected:
                    args += ['--archive-entries', '2', '--member-crc32', f'{member_crc:08x}']
                return subprocess.run(args, check=False, capture_output=True, timeout=5)

            observation = {
                'schema': 'usct.olrc-selected-member-transport/v1',
                'archive': {'bytes': len(raw), 'entries': 2, 'sha256': hashlib.sha256(raw).hexdigest()},
                'member': {'name': NAME, 'bytes': len(body), 'sha256': digest, 'crc32': f'{crc:08x}'},
                'releaseEligible': False,
            }
            receipt = (json.dumps(observation, sort_keys=True, separators=(',', ':')) + '\n').encode()
            for ok in (cli(raw, '--verify-only'), cli(raw, '--verify-only')):
                self.assertEqual((ok.returncode, ok.stdout, ok.stderr), (0, receipt, b''))
            self.assertEqual(cli(raw).stdout, body)
            stored = cli(payload(body, ZIP_STORED), '--verify-only')
            self.assertEqual((stored.returncode, stored.stderr), (0, b''))
            self.assertEqual(json.loads(stored.stdout)['member'], observation['member'])
            for compression in (ZIP_BZIP2, ZIP_LZMA):
                compressed = payload(body, compression)
                with self.subTest(compression=compression):
                    legacy = cli(compressed)
                    self.assertEqual((legacy.returncode, legacy.stdout, legacy.stderr), (0, body, b''))
                    denied = cli(compressed, '--verify-only')
                    self.assertNotEqual(denied.returncode, 0)
                    self.assertEqual(denied.stdout, b'')
                    self.assertIn(b'Unsupported compression for streaming verification', denied.stderr)
            for outcome, message in (
                (cli(raw, '--verify-only', selected=False), 'requires selected archive count and CRC'),
                (cli(altered_neighbor, '--verify-only', archive_hash=observation['archive']['sha256']),
                 'Archive byte pin mismatch'),
                (cli(wrong_member, '--verify-only', member_crc=crc32(bad_tail)), 'Member byte pin mismatch'),
                (cli(raw, '--verify-only', member_crc=crc ^ 1), 'CRC pin mismatch'),
                (cli(raw[:-2], '--verify-only'), 'selected archive directory'),
            ):
                with self.subTest(message=message):
                    self.assertNotEqual(outcome.returncode, 0)
                    self.assertEqual(outcome.stdout, b'')
                    self.assertIn(message, outcome.stderr.decode())

    def test_internal_observer_releases_only_after_verified_member_and_archive(self):
        raw = zip_bytes([NAME, 'usc50A.xml'])
        archive_digest = hashlib.sha256(raw).hexdigest()
        sentinel = object()
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'cohort.zip'

            def verify(observer, *, digest=PIN):
                path.write_bytes(raw)
                return read_pinned(path, len(raw), archive_digest, NAME, len(BODY), digest,
                                   archive_entries=2, member_crc32=crc32(BODY),
                                   verify_only=True, _observer=observer)

            def consume(read):
                observed = bytearray()
                while chunk := read(3):
                    observed.extend(chunk)
                self.assertEqual(bytes(observed), BODY)
                return sentinel

            self.assertIs(verify(consume), sentinel)
            with self.assertRaisesRegex(ValueError, 'Member byte pin mismatch'):
                verify(consume, digest='0' * 64)
            with self.assertRaisesRegex(ValueError, 'did not reach authenticated member EOF'):
                verify(lambda _read: sentinel)

            def swallowed_digest(read):
                with self.assertRaisesRegex(ValueError, 'Member byte pin mismatch'):
                    consume(read)
                with self.assertRaisesRegex(ValueError, 'stream already failed'):
                    read(1)
                return sentinel
            with self.assertRaisesRegex(ValueError, 'did not reach authenticated member EOF'):
                verify(swallowed_digest, digest='0' * 64)

            def changes_after_member_eof(read):
                observed = consume(read)
                with path.open('ab') as archive:
                    archive.write(b'X')
                return observed
            with self.assertRaisesRegex(ValueError, 'Archive changed during read'):
                verify(changes_after_member_eof)

if __name__=='__main__':
    unittest.main()
