"""Report complete package measurements; never establish publication authorization."""
import hashlib
import importlib.util
from io import BytesIO
from pathlib import Path
import subprocess
import tarfile
import tempfile
import unittest

SPEC = importlib.util.spec_from_file_location(
    'reader_archive', Path(__file__).resolve().parents[1] / 'verify-reader-archive.py')
GATE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(GATE)


class PagesPackageMeter(unittest.TestCase):
    def test_gnu_tar_full_package_and_refusals(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            root = base / 'site'
            statute = root / 'statute/title-1/section-2'
            statute.mkdir(parents=True)
            (statute / 'index.html').write_bytes(b'law')
            (root / 'index.html').write_bytes(b'home')
            (root / ('a' * 101)).write_bytes(b'asset')
            (root / '.omitted').write_bytes(b'not packaged')
            target = base / 'site.tar'

            def gnu(*paths, tar_format='gnu'):
                return subprocess.check_output([
                    'tar', f'--format={tar_format}', '--sort=name', '--mtime=@0',
                    '--owner=0', '--group=0', '--numeric-owner', '--dereference', '--hard-dereference',
                    '--directory', str(root), '-cf', '-', '--exclude=.git', '--exclude=.github',
                    '--exclude=.[^/]*', *paths,
                ])

            raw = gnu('.')
            self.assertEqual(gnu('.'), raw)
            digest = hashlib.sha256(raw).hexdigest()
            target.write_bytes(raw)
            self.assertEqual(GATE.measure_archive(target, archive_sha256=digest), {
                'scope': 'complete-tar-measurements-only', 'releaseEligible': False,
                'archiveBytes': len(raw), 'archiveSha256': digest,
                'remainingArchiveBytes': 1_000_000_000 - len(raw), 'regularFiles': 3,
                'directories': 4, 'payloadBytes': 12, 'statuteFiles': 1,
            })
            with self.assertRaisesRegex(ValueError, 'pinned archive digest'):
                GATE.measure_archive(target, archive_sha256='0' * 64)
            for tar_format in ('ustar', 'posix'):
                # A basic short-name file isolates raw format magic, not PAX extensions.
                target.write_bytes(gnu('./index.html', tar_format=tar_format))
                with self.subTest(tar_format=tar_format), self.assertRaisesRegex(ValueError, 'GNU TAR header magic'):
                    GATE.measure_archive(target)
            target.write_bytes(gnu('.', './index.html'))
            with self.assertRaisesRegex(ValueError, 'duplicate or unsupported'):
                GATE.measure_archive(target)
            target.write_bytes(raw + b'X' + b'\0' * 511)
            with self.assertRaisesRegex(ValueError, 'after the TAR terminator'):
                GATE.measure_archive(target)
            for raw_root in (b'/', b'//', b'', b'././'):
                buf = BytesIO()
                with tarfile.open(fileobj=buf, mode='w', format=tarfile.GNU_FORMAT) as archive:
                    root_dir = tarfile.TarInfo('.')
                    root_dir.type = tarfile.DIRTYPE
                    archive.addfile(root_dir)
                # Set physical bytes, including the empty name tarfile would otherwise rewrite.
                data = bytearray(buf.getvalue())
                data[:100] = raw_root.ljust(100, b'\0')
                data[148:156] = b' ' * 8
                data[148:156] = f'{sum(data[:512]):06o}'.encode() + b'\0 '
                self.assertEqual(bytes(data[:100]).split(b'\0', 1)[0], raw_root)
                target.write_bytes(data)
                with self.subTest(raw_root=raw_root), self.assertRaisesRegex(ValueError, 'invalid root path'):
                    GATE.measure_archive(target)
            buf = BytesIO()
            with tarfile.open(fileobj=buf, mode='w', format=tarfile.GNU_FORMAT) as archive:
                archive.addfile(tarfile.TarInfo('../bad'))
            target.write_bytes(buf.getvalue())
            with self.assertRaisesRegex(ValueError, 'unsafe archive path'):
                GATE.measure_archive(target)


if __name__ == '__main__':
    unittest.main()
