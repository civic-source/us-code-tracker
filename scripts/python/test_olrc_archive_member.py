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
from olrc_candidate_roster import observe_pinned_roster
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


# Independent offline ElementTree count and literal owner/path expectations for a tiny synthetic ZIP.
# This is structural test data, not a fixture from the actual Title 42 publisher member.
ROSTER_XML = "<uscDoc xmlns=\"http://xml.house.gov/schemas/uslm/1.0\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\" xmlns:d=\"http://purl.org/dc/terms/\" xmlns:h=\"http://www.w3.org/1999/xhtml\" identifier=\"/us/usc/t42\"><meta><dc:title>Example</dc:title><d:created>2026-12-01</d:created><docNumber>42</docNumber><docPublicationName>Online@119-162not155</docPublicationName></meta><main><title id=\"t\" identifier=\"/us/usc/t42\"><num value=\"42\"/><chapter id=\"c\" identifier=\"/us/usc/t42/ch21\"><num value=\"21\"/><subchapter id=\"s\" identifier=\"/us/usc/t42/ch21/schI\"><num value=\"I\"/><heading>Example</heading><section id=\"s1\" identifier=\"/us/usc/t42/s1\"><num value=\"1\"/><content><h:table/></content></section><section id=\"s2\" identifier=\"/us/usc/t42/s2\" status=\"omitted\"><num value=\"2\"/><notes/></section></subchapter></chapter><chapter id=\"other\" identifier=\"/us/usc/t42/ch22\"><num value=\"22\"/><section id=\"s3\" identifier=\"/us/usc/t42/s3\"><num value=\"3\"/><content><h:table/></content></section></chapter></title></main></uscDoc>".encode()
ROSTER_QUOTA = "{\"aggregate\":{\"end\":27,\"start\":27,\"upper\":27},\"archiveBytes\":1223,\"archiveEntries\":2,\"archiveSha256\":\"789e9b8e48ff3aa43f13668fe8354ca7a055e9625b94ff307c0f57ff9daacc4d\",\"candidateOnly\":true,\"edition\":\"PL 119-162not155\",\"envelope\":{\"end\":8,\"start\":8,\"upper\":8},\"maxAttributeChars\":41,\"maxAttrs\":3,\"maxDepth\":8,\"member\":\"usc42.xml\",\"memberBytes\":999,\"memberCrc32\":\"9dabef70\",\"memberSha256\":\"1f577fbfa67b77ddc9ae0d53505e67308867a69932c33035f545b3bec4daa4fb\",\"namespaces\":{\"http://purl.org/dc/elements/1.1/\":1,\"http://purl.org/dc/terms/\":1,\"http://www.w3.org/1999/xhtml\":2,\"http://xml.house.gov/schemas/uslm/1.0\":23},\"profile\":\"title-direct-or-minimal-native-recursive-split\",\"releaseEligible\":false,\"rosterSha256\":\"cbf9a45dd67a84069bc09e76c417c85f44baaf994c2c6b2d332e6b9215155aeb\",\"schema\":\"usct.detached-native-structural-meter/v1\",\"subtrees\":[{\"end\":1,\"identifier\":null,\"kind\":\"whole-subtree\",\"ordinalPath\":[0],\"publisherId\":null,\"qname\":\"{http://xml.house.gov/schemas/uslm/1.0}num\",\"start\":1,\"upper\":1},{\"end\":12,\"identifier\":\"/us/usc/t42/ch21\",\"kind\":\"whole-subtree\",\"ordinalPath\":[1],\"publisherId\":\"c\",\"qname\":\"{http://xml.house.gov/schemas/uslm/1.0}chapter\",\"start\":12,\"upper\":12},{\"end\":6,\"identifier\":\"/us/usc/t42/ch22\",\"kind\":\"whole-subtree\",\"ordinalPath\":[2],\"publisherId\":\"other\",\"qname\":\"{http://xml.house.gov/schemas/uslm/1.0}chapter\",\"start\":6,\"upper\":6}]}".encode()
ROSTER_QUOTA_SHA = '37e61e5068062feae04653269af0ef608e5bf40582e5c91859bbdb06edcdf177'
ROSTER_EXPECTED = "{\"candidateOnly\":true,\"completeDirectCohort\":true,\"edition\":\"PL 119-162not155\",\"excludedEditorialOwnerlike\":0,\"member\":\"usc42.xml\",\"memberBytes\":999,\"memberSha256\":\"1f577fbfa67b77ddc9ae0d53505e67308867a69932c33035f545b3bec4daa4fb\",\"records\":[{\"directRoles\":[\"num\",\"content\"],\"disposition\":\"chapter\",\"groupMembers\":null,\"identifier\":\"/us/usc/t42/s1\",\"label\":\"1\",\"path\":\"statutes/title-42/chapter-21/section-1.md\",\"publisherId\":\"s1\",\"slot\":2,\"sourceStatus\":null},{\"directRoles\":[\"num\",\"notes\"],\"disposition\":\"chapter\",\"groupMembers\":null,\"identifier\":\"/us/usc/t42/s2\",\"label\":\"2\",\"path\":null,\"publisherId\":\"s2\",\"slot\":3,\"sourceStatus\":\"omitted\"}],\"releaseEligible\":false,\"scope\":[[\"title\",\"/us/usc/t42\",\"t\"],[\"chapter\",\"/us/usc/t42/ch21\",\"c\"],[\"subchapter\",\"/us/usc/t42/ch21/schI\",\"s\"]]}".encode()
ROSTER_EXPECTED_SHA = 'cbf9a45dd67a84069bc09e76c417c85f44baaf994c2c6b2d332e6b9215155aeb'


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

            def cli(zip_data, *options, archive_hash=None, member_crc=crc, selected=True, alternate=None):
                path.write_bytes(zip_data)
                args = [sys.executable, '-IB', olrc_archive_member.__file__, '--archive', str(alternate or path),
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
            binary = cli(raw)
            self.assertEqual((binary.returncode, binary.stdout, binary.stderr), (0, body, b''))

            def diagnostic_event(run, phase, reason, *, status=1, member=NAME):
                self.assertEqual((run.returncode, run.stdout), (status, receipt if status == 0 else b''))
                self.assertLess(len(run.stderr), 512)
                self.assertEqual(len(run.stderr.splitlines()), 1)
                got = json.loads(run.stderr)
                elapsed = got.pop('elapsedMs')
                self.assertIs(type(elapsed), int)
                self.assertGreaterEqual(elapsed, 0)
                self.assertLessEqual(elapsed, 600_000)
                self.assertEqual(got, {
                    'event': 'olrc-selected-member-transport', 'phase': phase, 'reasonCode': reason,
                    'outcome': 'verified' if status == 0 else 'held', 'releaseEligible': False,
                    'pinnedArchiveBytes': len(raw), 'pinnedMemberBytes': len(body), 'pinnedArchiveEntries': 2,
                    **({'member': member} if member else {}),
                })

            diagnostic_event(cli(raw, '--verify-only', '--diagnostics'), 'member-readback',
                             'selected-member-verified', status=0)
            diagnostic_event(cli(raw, '--verify-only', '--diagnostics', archive_hash='0'*64),
                             'archive-custody', 'archive-pin-mismatch')
            secret_path = Path(directory) / 'private-source-token-19428.zip'
            missing = cli(raw, '--verify-only', '--diagnostics', alternate=secret_path)
            diagnostic_event(missing, 'transport-io', 'source-io-failed')
            self.assertNotIn(str(secret_path).encode(), missing.stderr)
            default_missing = cli(raw, '--verify-only', alternate=secret_path)
            self.assertEqual((default_missing.returncode, default_missing.stdout), (1, b''))
            self.assertIn(str(secret_path).encode(), default_missing.stderr)
            invalid_name = cli(raw, '--verify-only', '--diagnostics', '--member-name', 'raw-token-19428')
            diagnostic_event(invalid_name, 'input', 'invalid-source-pins', member=None)
            self.assertNotIn(b'raw-token-19428', invalid_name.stderr)

            member_mismatch = cli(raw, '--verify-only', '--diagnostics',
                                  '--member-sha256', '0'*64)
            diagnostic_event(member_mismatch, 'member-readback', 'member-pin-mismatch')
            def input_diagnostic(run, reason):
                self.assertEqual((run.returncode, run.stdout), (2, b''))
                self.assertLess(len(run.stderr), 256)
                self.assertEqual(len(run.stderr.splitlines()), 1)
                self.assertEqual(json.loads(run.stderr), {
                    'event': 'olrc-selected-member-transport', 'phase': 'input',
                    'reasonCode': reason, 'outcome': 'held', 'releaseEligible': False,
                })

            input_diagnostic(cli(raw, '--diagnostics'), 'diagnostics-require-verify-only')
            for invalid in (('--archive-bytes', 'private-number-token'),
                            ('--member-crc32', 'private-crc-token'), ('--private-option-token',)):
                redacted = cli(raw, '--verify-only', '--diagnostics', *invalid)
                input_diagnostic(redacted, 'invalid-cli-arguments')
                self.assertNotIn(b'private-', redacted.stderr)
            after_separator = cli(raw, '--verify-only', '--', '--diagnostics', '--private-option-token', selected=False)
            self.assertEqual((after_separator.returncode, after_separator.stdout), (2, b''))
            self.assertIn(b'private-option-token', after_separator.stderr)
            self.assertNotIn(b'olrc-selected-member-transport', after_separator.stderr)

            truncated = cli(raw[:-2], '--verify-only', '--diagnostics')
            self.assertEqual((truncated.returncode, truncated.stdout), (1, b''))
            self.assertEqual(json.loads(truncated.stderr)['reasonCode'], 'invalid-selected-directory')
            self.assertLess(len(truncated.stderr), 512)

            # No malformed archive is needed to check the expected decompressor EOF
            # control path in isolation.
            import contextlib
            import io
            args = [olrc_archive_member.__file__, '--archive', str(path), '--archive-bytes', str(len(raw)),
                    '--archive-sha256', hashlib.sha256(raw).hexdigest(), '--member-name', NAME,
                    '--member-sha256', digest, '--member-bytes', str(len(body)), '--archive-entries', '2',
                    '--member-crc32', f'{crc:08x}', '--verify-only']
            with patch.object(olrc_archive_member, 'read_pinned', side_effect=EOFError('private-eof-token')):
                with patch.object(sys, 'argv', args + ['--diagnostics']), contextlib.redirect_stderr(io.StringIO()) as err:
                    with self.assertRaises(SystemExit) as stopped:
                        olrc_archive_member.main()
                self.assertEqual(stopped.exception.code, 1)
                self.assertEqual(json.loads(err.getvalue())['reasonCode'], 'invalid-zip-content')
                self.assertNotIn('private-eof-token', err.getvalue())
                with patch.object(sys, 'argv', args), self.assertRaisesRegex(EOFError, 'private-eof-token'):
                    olrc_archive_member.main()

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

    def test_private_structural_cohort_uses_direct_held_observer(self):
        H = lambda b: hashlib.sha256(b).hexdigest()
        J = lambda x: json.dumps(x,sort_keys=True,separators=(',',':')).encode()
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/'tiny-owned.zip'

            def archive(source):
                buf=BytesIO()
                with ZipFile(buf,'w',ZIP_STORED) as z:
                    z.writestr(ZipInfo('usc42.xml'),source)
                    z.writestr(ZipInfo('usc50A.xml'),b'<untouched/>')
                raw=buf.getvalue()
                path.write_bytes(raw)
                return raw

            def observe(quota=ROSTER_QUOTA, quota_pin=ROSTER_QUOTA_SHA,
                        roster=ROSTER_EXPECTED, roster_pin=ROSTER_EXPECTED_SHA):
                return observe_pinned_roster(path,quota_raw=quota,quota_sha256=quota_pin,
                                              roster_raw=roster,roster_sha256=roster_pin)

            raw=archive(ROSTER_XML)
            result=observe()
            self.assertEqual(result['records'],json.loads(ROSTER_EXPECTED)['records'])
            self.assertEqual([x['path'] for x in result['records']],
                             ['statutes/title-42/chapter-21/section-1.md',None])
            self.assertFalse(result['releaseEligible'])
            with self.assertRaisesRegex(ValueError,'Unbound private structural input'):
                observe(roster_pin='0'*64)

            # Test-only re-pins isolate semantics. They are not live source authority.
            def altered(quota,roster):
                er=J(roster)
                quota['rosterSha256']=H(er)
                eq=J(quota)
                return observe(eq,H(eq),er,H(er))

            same_count=json.loads(ROSTER_EXPECTED)
            same_count['records'][0]['path']='statutes/title-42/chapter-99/section-1.md'
            with self.assertRaisesRegex(ValueError,'Pinned owner identity, path or disposition differs'):
                altered(json.loads(ROSTER_QUOTA),same_count)

            source_bad=ROSTER_XML.replace(b'<h:table/>',b'<h:style/>',1)
            bad_raw=archive(source_bad)
            qr,rr=json.loads(ROSTER_QUOTA),json.loads(ROSTER_EXPECTED)
            rr.update(memberSha256=H(source_bad),memberBytes=len(source_bad))
            qr.update(memberSha256=H(source_bad),memberBytes=len(source_bad),
                      memberCrc32=f'{crc32(source_bad):08x}',archiveSha256=H(bad_raw),archiveBytes=len(bad_raw))
            with self.assertRaisesRegex(ValueError,'Unreviewed namespace or presentation role'):
                altered(qr,rr)

            def repin_source(source):
                raw = archive(source)
                quota, roster = json.loads(ROSTER_QUOTA), json.loads(ROSTER_EXPECTED)
                roster.update(memberSha256=H(source), memberBytes=len(source))
                quota.update(memberSha256=H(source), memberBytes=len(source),
                             memberCrc32=f'{crc32(source):08x}', archiveSha256=H(raw), archiveBytes=len(raw))
                return quota, roster

            # The extra native element is part of the pinned envelope, not a quota failure.
            nested = ROSTER_XML.replace(b'<docNumber>42</docNumber>',
                                        b'<docNumber>4<num>99</num>2</docNumber>', 1)
            quota, roster = repin_source(nested)
            quota['aggregate'] = dict(start=28, end=28, upper=28)
            quota['envelope'] = dict(start=9, end=9, upper=9)
            quota['namespaces']['http://xml.house.gov/schemas/uslm/1.0'] = 24
            with self.assertRaisesRegex(ValueError, 'Native metadata must be a leaf'):
                altered(quota, roster)

            # Same physical quota and member shape, but the independently pinned cohort is absent.
            absent = ROSTER_XML.replace(b'/ch21/schI', b'/ch21/schV', 1)
            with self.assertRaisesRegex(ValueError, 'Incomplete exact candidate comparison'):
                altered(*repin_source(absent))

            path.write_bytes(raw)
            qr,rr=json.loads(ROSTER_QUOTA),json.loads(ROSTER_EXPECTED)
            qr['memberSha256']=rr['memberSha256']='0'*64
            with self.assertRaisesRegex(ValueError,'Member byte pin mismatch'):
                altered(qr,rr)

class SelectedCohortPairTest(unittest.TestCase):
    def test_two_closed_observations_and_atomic_late_custody_or_budget_failure(self):
        import olrc_candidate_roster as candidate

        other = (ROSTER_XML.replace(b'/t42', b'/t41')
                 .replace(b'<docNumber>42</docNumber>', b'<docNumber>41</docNumber>')
                 .replace(b'<num value="42"/>', b'<num value="41"/>'))
        contents = BytesIO()
        with ZipFile(contents, 'w', compression=ZIP_STORED) as out:
            out.writestr('usc42.xml', ROSTER_XML)
            out.writestr('usc41.xml', other)
        raw = contents.getvalue()
        h = lambda data: hashlib.sha256(data).hexdigest()

        def inputs(second_quota_edit=None):
            wires, pins = [], []
            for title, body in [('42', ROSTER_XML), ('41', other)]:
                def local(text):
                    return (text.decode('utf-8').replace('/t42', '/t' + title).replace('title-42', 'title-' + title)
                            .replace('usc42.xml', 'usc' + title + '.xml'))
                shell = dict(memberSha256=h(body), memberBytes=len(body))
                roster = json.loads(local(ROSTER_EXPECTED))
                roster.update(shell)
                roster_raw = candidate.wire(roster)
                quota = json.loads(local(ROSTER_QUOTA))
                quota.update(shell, archiveBytes=len(raw), archiveSha256=h(raw),
                             archiveEntries=2, memberCrc32=f'{crc32(body):08x}', rosterSha256=h(roster_raw))
                if title == '41' and second_quota_edit is not None:
                    second_quota_edit(quota)
                    roster.update({key: quota[key] for key in ('memberBytes', 'memberSha256')})
                    roster_raw = candidate.wire(roster)
                    quota['rosterSha256'] = h(roster_raw)
                quota_raw = candidate.wire(quota)
                wires.append((quota_raw, roster_raw))
                pins.append((h(quota_raw), h(roster_raw)))
            return dict(scope_wires=tuple(wires), expected_pins=tuple(pins))

        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'paired.zip'
            path.write_bytes(raw)
            expected = inputs()
            results = candidate.observe_pinned_roster_pair(path, **expected)
            self.assertEqual([r['scope'][0][1] for r in results], ['/us/usc/t42', '/us/usc/t41'])
            self.assertTrue(all(r['candidateOnly'] is True and r['releaseEligible'] is False
                                and len(r['records']) == 2 for r in results))
            with patch.object(candidate, '_hold_pinned_archive', side_effect=AssertionError('must not open')):
                malformed = inputs(lambda q: q.update(memberSha256='G' * 64))
                with self.assertRaisesRegex(ValueError, 'Unsupported selected regular member'):
                    candidate.observe_pinned_roster_pair(path, **malformed)
                oversized = inputs(lambda q: q.update(memberBytes=olrc_archive_member.MAX_BYTES))
                with self.assertRaisesRegex(ValueError, 'aggregate work limits'):
                    candidate.observe_pinned_roster_pair(path, **oversized)
                def over_events(q):
                    original = q['subtrees'][0]
                    # Keep independently shaped quotas internally coherent but excessive in aggregate.
                    q['subtrees'] = [dict(original, ordinalPath=[i], start=10000, end=10000, upper=10000)
                                     for i in range(201)]
                    q['aggregate'] = dict.fromkeys(('start', 'end', 'upper'), 2_010_000 + q['envelope']['upper'])
                    q['namespaces'] = {candidate.NS: q['aggregate']['upper']}
                with self.assertRaisesRegex(ValueError, 'aggregate work limits'):
                    candidate.observe_pinned_roster_pair(path, **inputs(over_events))

            wrong_member = inputs(lambda q: q.update(memberSha256='0' * 64))
            with self.assertRaisesRegex(ValueError, 'Member byte pin mismatch'):
                candidate.observe_pinned_roster_pair(path, **wrong_member)

            real_observe = candidate._observe_scope
            visited = []
            def rename_after_second(read, quota, roster, title):
                got = real_observe(read, quota, roster, title)
                visited.append(title)
                if title == '41':
                    path.rename(Path(tmp) / 'held.zip')
                    path.write_bytes(raw)  # Same bytes, different named inode.
                return got
            with patch.object(candidate, '_observe_scope', side_effect=rename_after_second):
                with self.assertRaisesRegex(ValueError, 'Archive changed during read'):
                    candidate.observe_pinned_roster_pair(path, **expected)
            self.assertEqual(visited, ['42', '41'])


if __name__=='__main__':
    unittest.main()
