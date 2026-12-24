"""Invented-only selected member stream to private file tests and opt-in scale."""
import hashlib
import json
import os
from pathlib import Path
import resource
import stat
import sys
import tempfile
import time
import unittest
from unittest.mock import patch
import zipfile
import zlib

import private_audit_member_materialize as m

MEMBER="usc99.xml"
CHUNK=(b"Invented source bytes, not publisher text. " * 2000)[:65536]


def hash_file(path):
    h=hashlib.sha256()
    with path.open("rb") as f:
        while True:
            chunk=f.read(65536)
            if not chunk:break
            h.update(chunk)
    return h.hexdigest()


def fixture(root,width,compression=zipfile.ZIP_DEFLATED):
    path=root/"invented.zip";digest=hashlib.sha256();crc=0
    with zipfile.ZipFile(path,"x",compression=compression,allowZip64=False) as z:
        with z.open(MEMBER,"w") as out:
            left=width
            while left:
                chunk=CHUNK[:min(left,len(CHUNK))]
                out.write(chunk);digest.update(chunk);crc=zlib.crc32(chunk,crc);left-=len(chunk)
        z.writestr("usc98.xml",b"invented distinct untouched control")
    output=root/"out";output.mkdir(mode=0o700)
    pins=dict(archive_bytes=path.stat().st_size,archive_sha256=hash_file(path),archive_stamp=m.stamp(path.lstat()),
        archive_entries=2,member=MEMBER,member_bytes=width,member_sha256=digest.hexdigest(),
        member_crc32=crc,output_identity=m.directory_identity(output.lstat()))
    return path,output,pins


class TestMaterialize(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory(prefix="invented-audit-member-")
        self.root=Path(self.temp.name).resolve()
        self.path,self.out,self.pins=fixture(self.root,2*65536+17)

    def tearDown(self):self.temp.cleanup()

    def call(self,**patches):
        return m.materialize_selected_member(self.path,self.out,**{**self.pins,**patches})

    def empty(self):self.assertEqual(list(self.out.iterdir()),[])

    def test_exact_stream_readback_and_no_replace(self):
        result=self.call();final=self.out/m.FINAL
        self.assertEqual(set(x.name for x in self.out.iterdir()),{m.FINAL})
        self.assertEqual(stat.S_IMODE(final.lstat().st_mode),0o400)
        self.assertEqual(final.lstat().st_nlink,1)
        self.assertEqual(hash_file(final),self.pins["member_sha256"])
        self.assertEqual(result["retained"]["stamp"],list(m.stamp(final.lstat())))
        self.assertEqual(result["member"]["bytes"],self.pins["member_bytes"])
        self.assertTrue(result["originalMemberEofVerified"])
        self.assertTrue(result["outerCustodyVerified"])
        self.assertTrue(result["retainedReadbackVerified"])
        self.assertFalse(result["releaseAuthority"])
        self.assertFalse(result["publisherAcquisitionVerified"])
        old=final.lstat()
        with self.assertRaises(ValueError):self.call()
        self.assertEqual(m.stamp(final.lstat()),m.stamp(old))

    def test_pins_and_unsupported_compression(self):
        for options in [dict(archive_sha256="0"*64),dict(member_sha256="0"*64),
                        dict(member_crc32=self.pins["member_crc32"]^1),dict(member_bytes=self.pins["member_bytes"]+1),
                        dict(archive_entries=3),dict(archive_stamp=self.pins["archive_stamp"][:-1]+(0,)),
                        dict(output_identity=self.pins["output_identity"][:-1]+(99999,)),dict(member="usc100.xml"),
                        dict(member_bytes=True),dict(archive_entries=True)]:
            with self.subTest(options=options),self.assertRaises(ValueError):self.call(**options)
            self.empty()
        other=self.root/"other";other.mkdir()
        p,out,pins=fixture(other,65536,zipfile.ZIP_BZIP2)
        with self.assertRaises(ValueError):m.materialize_selected_member(p,out,**pins)
        self.assertEqual(list(out.iterdir()),[])

    def test_failed_partial_and_late_readback_no_accepted_file(self):
        def failed_write(fd,data):
            os.write(fd,data[:7]);raise OSError("invented write failure")
        with patch.object(m,"write_all",failed_write),self.assertRaises(OSError):self.call()
        self.empty()
        with patch.object(m,"read_retained_member",return_value=0),self.assertRaises(ValueError):self.call()
        self.empty()

    def test_no_unreceipted_final_if_link_succeeds_then_raises(self):
        original=m.os.link
        def link_then_fail(*args,**kwargs):
            original(*args,**kwargs)
            raise OSError("invented interruption after no-replace link")
        with patch.object(m.os,"link",link_then_fail),self.assertRaises(OSError):
            self.call()
        self.empty()

    def test_existing_foreign_output_and_symlink_held(self):
        final=self.out/m.FINAL;final.write_bytes(b"unrelated")
        with self.assertRaises(ValueError):self.call()
        self.assertEqual(final.read_bytes(),b"unrelated");final.unlink()
        pending=self.out/m.PENDING;pending.symlink_to(self.path)
        with self.assertRaises(ValueError):self.call()
        self.assertTrue(pending.is_symlink());pending.unlink()
        alias=self.root/"alias";alias.symlink_to(self.out,target_is_directory=True)
        with self.assertRaises(ValueError):m.materialize_selected_member(self.path,alias,**self.pins)
        self.empty()

    def test_archive_changes_after_observation_held(self):
        original=m._extract_member
        def changed(stream,*args,**kwargs):
            result=original(stream,*args,**kwargs)
            os.utime(self.path,ns=(self.path.stat().st_atime_ns,self.path.stat().st_mtime_ns+1))
            return result
        with patch.object(m,"_extract_member",changed),self.assertRaises(ValueError):self.call()
        self.empty()


def scale(width,compression):
    # Explicit invented-only optical benchmark, one requested width per process.
    # Root must separately enforce normal process group/time/disk caps.
    need_width={16*1024**2,32*1024**2,64*1024**2,113756773}
    if width not in need_width or compression not in ("stored","deflated"):raise ValueError("invented scale scope")
    with tempfile.TemporaryDirectory(prefix="invented-audit-member-scale-") as temp:
        root=Path(temp).resolve()
        path,out,pins=fixture(root,width,zipfile.ZIP_STORED if compression=="stored" else zipfile.ZIP_DEFLATED)
        start=time.monotonic()
        result=m.materialize_selected_member(path,out,**pins)
        elapsed=round((time.monotonic()-start)*1000)
        final=out/m.FINAL
        if result["member"]["bytes"]!=width or hash_file(final)!=pins["member_sha256"]:
            raise ValueError("invented scale mismatch")
        print(json.dumps({"memberBytes":width,"archiveBytes":pins["archive_bytes"],"compression":compression,
            "elapsedMs":elapsed,"processPeakRssKiB":resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,
            "sourceEof":result["originalMemberEofVerified"],"outerCustody":result["outerCustodyVerified"],
            "retainedReadback":result["retainedReadbackVerified"],"releaseAuthority":False},sort_keys=True))


if __name__=="__main__":
    if len(sys.argv)==4 and sys.argv[1]=="--scale":scale(int(sys.argv[2]),sys.argv[3])
    else:unittest.main()
