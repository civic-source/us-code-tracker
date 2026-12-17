"""Synthetic byte-binding test. Neither fixture is accepted-source evidence."""
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import tarfile
from tempfile import TemporaryDirectory
import unittest

from candidate_pages_artifact import prepare_candidate


def make_tar(asset):
    raw = BytesIO()
    with tarfile.open(fileobj=raw, mode="w", format=tarfile.USTAR_FORMAT) as archive:
        for name, data in (("index.html", b"<h1>fixture</h1>"), ("_astro/fixture.css", asset)):
            entry = tarfile.TarInfo(name)
            entry.size = len(data)
            archive.addfile(entry, BytesIO(data))
    return raw.getvalue()


class CandidatePagesArtifactTest(unittest.TestCase):
    def test_same_size_asset_substitution_cannot_be_selected(self):
        a = make_tar(b"body{color:#123}")
        b = make_tar(b"body{color:#124}")
        self.assertEqual(len(a), len(b))
        self.assertEqual(sum(x != y for x, y in zip(a, b)), 1)
        with TemporaryDirectory() as scratch:
            parent = Path(scratch)
            source = parent / "input.tar"
            source.write_bytes(a)
            pin = sha256(a).hexdigest()
            staged = prepare_candidate(source, pin, parent)
            self.assertEqual(tuple(staged.parent.iterdir()), (staged,))
            self.assertEqual(staged.read_bytes(), a)
            source.write_bytes(b)
            with self.assertRaisesRegex(ValueError, "differs from independently verified"):
                prepare_candidate(source, pin, parent)
            self.assertEqual(list(parent.glob("candidate-pages-*")), [staged.parent])
            self.assertEqual(staged.read_bytes(), a)


if __name__ == "__main__":
    unittest.main()
