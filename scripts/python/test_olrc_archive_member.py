import hashlib
from io import BytesIO
from pathlib import Path
import tempfile
import subprocess
import sys
import unittest
from warnings import catch_warnings, simplefilter
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo
from zlib import crc32

import olrc_archive_member
from olrc_archive_member import extract_member, read_pinned

BODY=b'<uscDoc><main/></uscDoc>'
NAME='usc09.xml'
PIN=hashlib.sha256(BODY).hexdigest()


def zip_bytes(names):
    output=BytesIO()
    with catch_warnings():
        simplefilter('ignore', UserWarning)
        with ZipFile(output,'w',ZIP_DEFLATED) as box:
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


if __name__=='__main__':
    unittest.main()
