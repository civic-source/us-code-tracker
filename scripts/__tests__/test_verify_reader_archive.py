"""Fixture tests for the exact, pre-deploy Pages archive readback."""

import hashlib
import importlib.util
import io
import json
from pathlib import Path
import tarfile
import tempfile
import unittest

spec = importlib.util.spec_from_file_location(
    "verify_reader_archive", Path(__file__).resolve().parents[1] / "verify-reader-archive.py",
)
assert spec and spec.loader
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)

SLUG = "title-18/chapter-47/section-1002"
TAG = "pl-119-154"
DATA = "a" * 40
HTML = f"""<!doctype html><html><head><meta name="accepted-release" content="{TAG}">
<link rel="canonical" href="https://civic-source.github.io/us-code-tracker/statute/{SLUG}/">
</head><body><div id="current-statute-body" data-statute-route="{SLUG}"
data-statute-edition="PL 119-154" data-statute-status="active"><h1>18 U.S.C. § 1002</h1>
<p>First <strong>operative</strong> sentence.</p><p id="subsec-a">Second sentence.</p></div></body></html>"""
RECEIPT = json.dumps({"acceptedDataTag": TAG, "acceptedDataCommitSha": DATA, "trackerSubmodulePinSha": DATA,
                     "validationPassed": True, "requiredScopesComplete": True}).encode()
DIGEST = lambda b: hashlib.sha256(b).hexdigest()
EXPECT = {"schema": "usct.reader-archive-coverage/v1", "release": TAG, "dataCommit": DATA,
          "receiptSha256": DIGEST(RECEIPT),
          "pages": [{"slug": SLUG, "edition": "PL 119-154", "status": "active",
                     "textSha256": DIGEST("18 U.S.C. § 1002 First operative sentence. Second sentence.".encode())}]}


class ArchiveTests(unittest.TestCase):
    def run_archive(self, pages=((f"statute/{SLUG}/index.html", HTML),), extra=(), receipt=RECEIPT,
                    expected=EXPECT, limit=1_000_000, trailer=b""):
        with tempfile.TemporaryDirectory() as scratch:
            artifact = Path(scratch) / "artifact.tar"
            with tarfile.open(artifact, "w") as tar:
                for name, payload in (*pages, ("./publication-receipt.json", receipt), *extra):
                    payload = payload.encode() if isinstance(payload, str) else payload
                    item = tarfile.TarInfo(name)
                    item.size = len(payload)
                    tar.addfile(item, io.BytesIO(payload))
            if trailer:
                with artifact.open("ab") as output:
                    output.write(trailer)
            proof = gate.verify_archive(artifact, expected, limit)
            self.assertEqual(proof["archiveSha256"], DIGEST(artifact.read_bytes()))
            return proof

    def test_checks_exact_current_route_and_receipt(self):
        self.assertEqual(self.run_archive()["currentPages"], 1)

    def test_rejects_same_shape_with_different_operative_words(self):
        with self.assertRaisesRegex(ValueError, "visible statute text"):
            self.run_archive(pages=((f"statute/{SLUG}/index.html", HTML.replace("operative", "invented")),))

    def test_rejects_missing_unplanned_and_duplicate_routes(self):
        for pages in ((), (("statute/title-18/chapter-47/section-1/index.html", HTML),),
                      ((f"statute/{SLUG}/index.html", HTML), (f"./statute/{SLUG}/index.html", HTML))):
            with self.subTest(pages=len(pages)), self.assertRaises(ValueError):
                self.run_archive(pages=pages)

    def test_rejects_release_mismatch_on_page_or_receipt(self):
        with self.assertRaisesRegex(ValueError, "release marker"):
            self.run_archive(pages=((f"statute/{SLUG}/index.html", HTML.replace(TAG, "pl-119-142")),))
        with self.assertRaisesRegex(ValueError, "receipt"):
            self.run_archive(receipt=RECEIPT.replace(b"154", b"142"))

    def test_rejects_a_second_archive_after_the_end_marker(self):
        with self.assertRaisesRegex(ValueError, "after the TAR terminator"):
            self.run_archive(trailer=b"hidden content" + b"\x00" * 498)

    def test_rejects_traversal_and_over_budget(self):
        with self.assertRaisesRegex(ValueError, "unsafe archive path"):
            self.run_archive(extra=(("../outside", "no"),))
        with self.assertRaisesRegex(ValueError, "budget"):
            self.run_archive(limit=50)


if __name__ == "__main__":
    unittest.main()
