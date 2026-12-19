"""Synthetic checked-snapshot stand-in; no authority or new static builds."""
import hashlib
from io import BytesIO
import json
from pathlib import Path, PurePosixPath
import runpy
import tarfile
import tempfile
import unittest

gate = runpy.run_path(str(Path(__file__).resolve().parents[1] / 'verify-reader-archive.py'))
approved = b'{"schema":"usct.private-static-scope-roster/v1","edition":"pl-119-162not155","scopes":{"synthetic-ch2":{"statute/title-9/chapter-2/section-201/index.html":"statute"},"synthetic-ch4":{"browse/title-9/chapter-4/index.html":"browse"}}}'
pin = '50e7f8640182775c5e5e5ada94e4e5709b27d3d7fd4dbcb6e406a86fc75b64d1'
section = 'statute/title-9/chapter-2/section-201/index.html'
browse = 'browse/title-9/chapter-4/index.html'
snapshots = {'synthetic-ch2': {section: b'legal'}, 'synthetic-ch4': {browse: b'links'}}


def pack(entries, duplicate=False, omit_directory=False):
    buf = BytesIO()
    dirs = {parent.as_posix() for path, _ in entries for parent in PurePosixPath(path).parents}
    if omit_directory:
        dirs.remove('browse')
    with tarfile.open(fileobj=buf, mode='w', format=tarfile.GNU_FORMAT) as tar:
        for path in sorted(dirs):
            directory = tarfile.TarInfo(path)
            directory.type = tarfile.DIRTYPE
            tar.addfile(directory)
        for path, raw in entries + ([entries[-1]] if duplicate else []):
            info = tarfile.TarInfo(path)
            info.size = len(raw)
            tar.addfile(info, BytesIO(raw))
    return buf.getvalue()


def exercise(test, record, verifier=gate['verify_static_scope_archive']):
    entries = [(section, b'legal'), (browse, b'links')]

    def run(raw, *, snapshot=snapshots, roster_sha=pin):
        return verifier(record(raw), approved_roster_raw=approved,
                        approved_roster_sha256=roster_sha, snapshots=snapshot)

    report = run(pack(entries))
    test.assertEqual(report['scope'], 'static-snapshot-readback-only')
    test.assertEqual(report['scopeCount'], 2)
    test.assertEqual((report['regularFiles'], report['statuteFiles'], report['payloadBytes']), (2, 1, 10))
    test.assertFalse(report['releaseEligible'])
    test.assertFalse(report['artifactDigestIndependentlyPinned'])
    test.assertFalse(report['sourceFidelityReverified'])
    test.assertFalse(report['nativeSearchChecked'])
    with test.assertRaisesRegex(ValueError, 'unbound independently approved'):
        run(pack(entries), roster_sha='0'*64)
    with test.assertRaisesRegex(ValueError, 'scope snapshot path roster differs'):
        run(pack(entries), snapshot={'synthetic-ch2': snapshots['synthetic-ch4'],
                                     'synthetic-ch4': snapshots['synthetic-ch2']})
    with test.assertRaisesRegex(ValueError, 'duplicate or unsupported archive entry'):
        run(pack(entries, duplicate=True))
    with test.assertRaisesRegex(ValueError, 'wrong static scope archive bytes'):
        run(pack([(section, b'leGal'), entries[1]]))
    with test.assertRaisesRegex(ValueError, 'incomplete static scope physical roster'):
        run(pack(entries, omit_directory=True))
    with test.assertRaisesRegex(ValueError, 'unapproved static scope archive directory'):
        run(pack([entries[0], ('pagefind/index.html', b'links')]))


class StaticScopes(unittest.TestCase):
    def test_closed_two_scope_readback_without_rendering(self):
        with tempfile.TemporaryDirectory() as scratch:
            target = Path(scratch) / 'scope.tar'

            def record(raw):
                target.write_bytes(raw)
                return target

            exercise(self, record)

    def test_refuses_cross_scope_duplicate_even_with_coherent_synthetic_roster_pin(self):
        altered = json.loads(approved)
        altered['scopes']['synthetic-ch4'] = {section: 'statute'}
        raw = json.dumps(altered, sort_keys=True, separators=(',', ':')).encode()
        claimed = {'synthetic-ch2': {section: b'legal'}, 'synthetic-ch4': {section: b'legal'}}
        # Coherent synthetic trust isolates the schema conflict before the archive opens.
        with self.assertRaisesRegex(ValueError, 'duplicate static scope route'):
            gate['verify_static_scope_archive'](
                Path('does-not-need-to-exist.tar'), approved_roster_raw=raw,
                approved_roster_sha256=hashlib.sha256(raw).hexdigest(), snapshots=claimed)


if __name__ == '__main__':
    unittest.main()
