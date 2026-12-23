"""Invented-only tests, not executed in authoring turn."""
import os
from pathlib import Path
import tempfile
import unittest
from private_restored_batch_runner import ident,sha
from private_eight_route_output_adapter import Held,capture_output,postflight,route_manifest

def row(i):
    return dict(owner="id00000000-0000-0000-0000-"+str(i).zfill(12),
                scopeSha256=sha(("scope"+str(i)).encode()),frameSha256=sha(("frame"+str(i)).encode()),
                route="title-99/chapter-1/section-"+str(i+1)+"/",state="matched")

class TestPrivateNotesOutput(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)
        self.pin=ident(self.root.lstat())
        self.rows=[row(i) for i in range(8)]
        for r in self.rows:
            dest=self.root/"dist"/r["route"]/"index.html"
            dest.parent.mkdir(parents=True)
            dest.write_bytes(b"<html>invented</html>")
            dest.chmod(0o644)
    def capture(self):
        return capture_output(str(self.root),self.pin,self.rows)
    def test_exact_eight_and_late_change(self):
        prior=self.capture()
        self.assertEqual([x["path"] for x in prior[0]],route_manifest(self.rows))
        self.assertTrue(all(x["bytes"]==21 for x in prior[0]))
        postflight(str(self.root),self.pin,self.rows,prior)
        dest=self.root/"dist"/self.rows[0]["route"]/"index.html"
        dest.write_bytes(b"<html>changed!</html>")
        with self.assertRaisesRegex(Held,"^build-postflight-held$"):
            postflight(str(self.root),self.pin,self.rows,prior)
    def test_excess_and_missing(self):
        extra=self.root/"dist"/"unexpected.html"
        extra.write_bytes(b"extra")
        with self.assertRaisesRegex(Held,"^build-path-roster-held$"):self.capture()
        extra.unlink()
        (self.root/"dist"/self.rows[0]["route"]/"index.html").unlink()
        with self.assertRaisesRegex(Held,"^build-path-roster-held$"):self.capture()
    def test_oversize_hardlink_alias(self):
        dest=self.root/"dist"/self.rows[0]["route"]/"index.html"
        dest.write_bytes(b"x"*16385)
        with self.assertRaisesRegex(Held,"^build-output-held$"):self.capture()
        dest.write_bytes(b"x")
        extra=self.root/"link"
        os.link(dest,extra)
        with self.assertRaisesRegex(Held,"^build-output-held$"):self.capture()
        extra.unlink()
        dirpath=dest.parent
        true=self.root/"elsewhere"
        dirpath.rename(true)
        dirpath.symlink_to(true,target_is_directory=True)
        with self.assertRaisesRegex(Held,"^build-path-roster-held$"):self.capture()
    def test_manifest_controls(self):
        for rows in ([],self.rows+[row(8)],[self.rows[0],self.rows[0]],
                     [dict(self.rows[0],state="held",route=None)],
                     [dict(self.rows[0],route="../escape/")]):
            with self.assertRaisesRegex(Held,"^build-control-held$"):route_manifest(rows)

if __name__=="__main__":unittest.main()
