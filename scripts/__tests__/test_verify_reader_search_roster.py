"""CLI tests. Native fixture uses a retained Pagefind 1.5.2 fragment, no index run."""
import base64
import gzip
import hashlib
import io
import json
from pathlib import Path
import subprocess
import shutil
import sys
import tarfile
import tempfile
import unittest

from test_verify_reader_archive import ArchiveTests, EXPECT, HTML, RECEIPT, SLUG

CLI = Path(__file__).resolve().parents[1] / "verify-reader-search-roster.py"
URI = "/us-code-tracker/statute/" + SLUG + "/"
FRAG = "pagefind/fragment/en_d7fef96.pf_fragment"
MAGIC = b"pagefind_dcd"
# Captured from independently reviewed private #471 exact 106-member fixture.
NATIVE = base64.b64decode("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")

def sha(x):
    return hashlib.sha256(x).hexdigest()


def fragment(url):
    original = gzip.decompress(NATIVE)
    if not original.startswith(MAGIC):
        raise ValueError("retained native fixture envelope")
    obj = json.loads(original[len(MAGIC):])
    obj["url"] = url
    return gzip.compress(MAGIC + json.dumps(obj).encode(), mtime=0)


def base():
    return {
        "publication-receipt.json": RECEIPT,
        f"statute/{SLUG}/index.html": HTML.encode(),
        "browse/title-18/index.html": b"Browse",
        FRAG: fragment(URI),
        "pagefind/pagefind-entry.json": b'{"version":"1.5.2","languages":{"en":{"hash":"en_01234","wasm":"en","page_count":1}}}',
        "pagefind/pagefind.en_01234.pf_meta": b"opaque fixture metadata",
        "pagefind/pagefind.js": b"opaque fixture script",
        "pagefind/wasm.en.pagefind": b"opaque fixture wasm",
        "pagefind/index/en_1234.pf_index": b"opaque fixture index",
    }


def pack(files, append=b"", extra=(), fmt=tarfile.USTAR_FORMAT, comment=False):
    blob = io.BytesIO()
    with tarfile.open(fileobj=blob, mode="w:", format=fmt) as t:
        for name, data in [*files.items(), *extra]:
            m = tarfile.TarInfo(name)
            m.size = len(data)
            if comment and name == FRAG:
                m.pax_headers = {"comment":"extra physical record with unmodified effective member"}
            t.addfile(m, io.BytesIO(data))
    return blob.getvalue() + append


def run_cli(raw, files, *, digest=None, expected_raw=None, deny_tarfile=False):
    policy = json.dumps({"schema":"usct.reader-search-roster/v1",
                         "archiveSha256":sha(raw if expected_raw is None else expected_raw),
                         "assets":{n:sha(x) for n,x in files.items() if n.startswith("pagefind/")},
                         "urls":[URI]}, sort_keys=True).encode()
    with tempfile.TemporaryDirectory() as d:
        root = Path(d)
        (root/"artifact.tar").write_bytes(raw)
        (root/"policy.json").write_bytes(policy)
        argv = [sys.executable, "-BO"]
        if deny_tarfile:
            argv += [
                "-c",
                "import runpy,sys,tarfile; from pathlib import Path;"
                "tarfile.open=lambda *a,**kw: (_ for _ in ()).throw(SystemExit(73));"
                "sys.argv=sys.argv[1:];sys.path.insert(0,str(Path(sys.argv[0]).parent));"
                "runpy.run_path(sys.argv[0],run_name='__main__')",
            ]
        return subprocess.run([*argv, str(CLI), str(root/"artifact.tar"),
                               str(root/"policy.json"), "--policy-sha256", digest or sha(policy)],
                              capture_output=True, text=True, check=False)


class SearchRosterCLI(unittest.TestCase):
    def test_good_and_wrong_archive(self):
        files = base()
        raw = pack(files)
        ok = run_cli(raw, files)
        self.assertEqual(ok.returncode, 0, ok.stderr)
        self.assertEqual(json.loads(ok.stdout)["archiveSha256"], sha(raw))
        self.assertFalse(json.loads(ok.stdout)["releaseEligible"])
        bad = run_cli(raw, files, expected_raw=raw+b"x")
        self.assertNotEqual(bad.returncode, 0)
        self.assertIn("wrong physical Pages TAR digest", bad.stderr)

    def test_existing_455_accepts_repinned_browse_but_cli_rejects_it(self):
        files = base()
        files[FRAG] = fragment("/us-code-tracker/browse/title-18/")
        extras = tuple((p,b) for p,b in files.items() if p not in {"publication-receipt.json",f"statute/{SLUG}/index.html"})
        self.assertEqual(ArchiveTests().run_archive(extra=extras, expected=EXPECT)["currentPages"],1)
        result = run_cli(pack(files), files)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("native fragment URL roster mismatch", result.stderr)

    def test_unpinned_mixed_foreign_conflict_and_trailer(self):
        files = base()
        extra = {**files,"pagefind/pagefind.en_other.pf_meta":b"foreign"}
        mixed = {**files,"pagefind/pagefind.en_abcde.pf_meta":b"other generation"}
        for raw, policy_files, digest, why in (
            (pack(files),files,"0"*64,"untrusted search-roster policy"),
            (pack(extra),files,None,"unplanned or foreign Pagefind asset"),
            (pack(mixed),mixed,None,"mixed or incomplete Pagefind entry generation"),
            (pack(files,extra=(("pagefind/fragment",b"x"),)),files,None,"archive path kind conflict"),
            (pack(files,extra=(("./"+FRAG,files[FRAG]),)),files,None,"duplicate or unsupported archive path"),
            (pack(files,append=pack(files)),files,None,"unexpected content after the TAR terminator"),
        ):
            with self.subTest(why=why):
                result=run_cli(raw,policy_files,digest=digest)
                self.assertNotEqual(result.returncode,0)
                self.assertIn(why,result.stderr)

    def test_physical_profiles_and_explicit_integer(self):
        files = base()
        b = files["pagefind/pagefind-entry.json"]
        bool_entry = {**files, "pagefind/pagefind-entry.json":b.replace(b'"page_count":1',b'"page_count":true')}
        bad = run_cli(pack(bool_entry), bool_entry)
        self.assertNotEqual(bad.returncode, 0)
        self.assertIn("wrong reviewed Pagefind entry generation",bad.stderr)
        pax = pack(files, fmt=tarfile.PAX_FORMAT, comment=True)
        with tarfile.open(fileobj=io.BytesIO(pax)) as r:
            self.assertEqual({m.name:r.extractfile(m).read() for m in r}, files)
        bad = run_cli(pax, files)
        self.assertNotEqual(bad.returncode, 0)
        self.assertIn("unsupported physical TAR type or extension",bad.stderr)
        long = "pagefind/" + "x"*92 + "/" + "y"*20
        prefixed = {**files,long:b"reviewed prefix-form asset"}
        good = run_cli(pack(prefixed), prefixed)
        self.assertEqual(good.returncode,0,good.stderr)
        good = run_cli(pack(files,fmt=tarfile.GNU_FORMAT),files)
        self.assertEqual(good.returncode,0,good.stderr)
        bad = run_cli(pack(prefixed,fmt=tarfile.GNU_FORMAT),prefixed)
        self.assertNotEqual(bad.returncode,0)
        self.assertIn("unsupported physical TAR type or extension",bad.stderr)
        mutated = bytearray(pack(files))
        mutated[124] = 128
        bad = run_cli(bytes(mutated), files)
        self.assertNotEqual(bad.returncode,0)
        self.assertIn("invalid physical TAR size encoding",bad.stderr)

    @unittest.skipUnless(shutil.which("tar"), "pinned Linux action uses GNU tar")
    def test_linux_uploader_command_profile(self):
        version = subprocess.check_output(["tar","--version"], text=True)
        if "GNU tar" not in version:
            self.skipTest("Linux upload command profile needs GNU tar")
        files = base()
        with tempfile.TemporaryDirectory() as d:
            for name, data in files.items():
                out = Path(d)/name
                out.parent.mkdir(parents=True, exist_ok=True)
                out.write_bytes(data)
            raw = subprocess.check_output(["tar","--dereference","--hard-dereference",
                                           "--directory",d,"-cf","-","--exclude=.git",
                                           "--exclude=.github","--exclude=.[^/]*","."])
        ok=run_cli(raw,files)
        self.assertEqual(ok.returncode,0,ok.stderr)
        self.assertEqual(json.loads(ok.stdout)["archiveSha256"],sha(raw))

    def test_raw_path_aliases_cannot_supply_physical_routes(self):
        files = base()
        route = f"statute/{SLUG}/index.html"
        renamed = {p + "/" if p == route else p: content for p, content in files.items()}
        bad = run_cli(pack(renamed), files)
        self.assertEqual(bad.returncode, 1, bad.stderr)
        self.assertIn("unsafe physical TAR path spelling", bad.stderr)

        for name in ("/", "browse//", "browse/../fake/", "././"):
            with self.subTest(name=name):
                header = bytearray(tarfile.TarInfo("placeholder").tobuf(tarfile.USTAR_FORMAT))
                header[:100] = name.encode("ascii").ljust(100, b"\0")
                header[156] = ord("5")
                header[148:156] = b" " * 8
                header[148:156] = f"{sum(header):06o}".encode("ascii") + b"\0 "
                bad = run_cli(bytes(header) + pack(files), files)
                self.assertEqual(bad.returncode, 1, bad.stderr)
                self.assertIn("unsafe", bad.stderr)

    def test_same_stream_without_interpreter_and_selected_integrity(self):
        files = base()
        raw = pack(files)
        good = run_cli(raw, files, deny_tarfile=True)
        self.assertEqual(good.returncode, 0, good.stderr)
        pax = pack(files, fmt=tarfile.PAX_FORMAT, comment=True)
        bad = run_cli(pax, files, deny_tarfile=True)
        self.assertEqual(bad.returncode, 1, bad.stderr)
        self.assertIn("unsupported physical TAR type or extension", bad.stderr)
        selected = {**files, "pagefind/pagefind.js": b"X" + files["pagefind/pagefind.js"][1:]}
        bad = run_cli(pack(selected), files, deny_tarfile=True)
        self.assertEqual(bad.returncode, 1, bad.stderr)
        self.assertIn("Pagefind member digest mismatch", bad.stderr)
        unselected = {**files, "browse/title-18/index.html": b"Browze"}
        bad = run_cli(pack(unselected), files, expected_raw=raw, deny_tarfile=True)
        self.assertEqual(bad.returncode, 1, bad.stderr)
        self.assertIn("wrong physical Pages TAR digest", bad.stderr)

    def test_unplanned_and_oversized_native_input(self):
        files = base()
        oversize={**files, FRAG:gzip.compress(MAGIC+b"x"*(2*1024*1024),mtime=0)}
        result=run_cli(pack(oversize),oversize)
        self.assertNotEqual(result.returncode,0)
        self.assertIn("invalid native fragment envelope",result.stderr)
        missing={p:b for p,b in files.items() if p!="pagefind/index/en_1234.pf_index"}
        result=run_cli(pack(missing),files)
        self.assertNotEqual(result.returncode,0)
        self.assertIn("missing Pagefind asset",result.stderr)


if __name__ == "__main__":
    unittest.main()
