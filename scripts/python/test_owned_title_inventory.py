"""Bounds and source pin checks for the independent ownership witness."""
import hashlib
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import owned_title_inventory as inventory


class InventoryInputTest(unittest.TestCase):
    def test_rejects_oversize_before_source_hash(self):
        with tempfile.TemporaryDirectory() as workspace:
            path = Path(workspace) / "oversize.xml"
            path.write_bytes(b"x" * 33)
            with patch.object(inventory, "MAX_XML_BYTES", 32, create=True):
                with self.assertRaisesRegex(ValueError, "oversized"):
                    inventory.read_source(path, "0" * 64)

    @unittest.skipUnless(hasattr(os, "mkfifo"), "requires a POSIX FIFO")
    def test_rejects_fifo_without_waiting(self):
        with tempfile.TemporaryDirectory() as workspace:
            path = Path(workspace) / "stream"
            os.mkfifo(path)
            with self.assertRaisesRegex(ValueError, "regular"):
                inventory.read_source(path, "0" * 64)

    def test_binds_the_actual_bytes_and_refuses_declarations(self):
        with tempfile.TemporaryDirectory() as workspace:
            path = Path(workspace) / "fixture.xml"
            data = b"<uscDoc/>"
            path.write_bytes(data)
            self.assertEqual(inventory.read_source(path, hashlib.sha256(data).hexdigest()), data)
            with self.assertRaisesRegex(ValueError, "digest mismatch"):
                inventory.read_source(path, "0" * 64)
            data = b"<!DOCTYPE uscDoc><uscDoc/>"
            path.write_bytes(data)
            with self.assertRaisesRegex(ValueError, "declaration"):
                inventory.read_source(path, hashlib.sha256(data).hexdigest())


if __name__ == "__main__":
    unittest.main()
