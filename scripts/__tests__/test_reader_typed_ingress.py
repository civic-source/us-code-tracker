"""Generated TAR fixture; real scopes and group roster, not saved Appendix HTML."""
from copy import deepcopy
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import subprocess
import sys
import tarfile
from tempfile import TemporaryDirectory
import unittest

CLI = Path(__file__).resolve().parents[1] / "preflight-reader-partitions.py"
STAT = "private-reader/pl-119-154/title9-proof/statute/title-9/chapter-1/section-2/index.html"
BROWSE = "private-reader/pl-119-154/title9-proof/browse/title-9/chapter-1/index.html"
GROUP = "appendix/pl-119-154/title-5a/dispositions/index.html"
SINGLETON = "appendix/pl-119-154/title-18a/dispositions/index.html"
# Independently observed in the exact PL119-154 registry and recovered HTML archive.
SINGLETON_ID = "id99cb630f-f24e-11f1-841c-9e54cabf3cf6"
NOTICE = "appendix/pl-119-154/title-50a/index.html"
# Scoped subset copied from registry pinned by independent SHA 0709f9cb…; not fixture-derived.
GROUP_BINDINGS = [
    ["id60cc7267-f339-11ed-984b-a59ba06d886c","id60cc7267-f339-11ed-984b-a59ba06d886c"],
    ["id60cc726b-f339-11ed-984b-a59ba06d886c","id60cc726b-f339-11ed-984b-a59ba06d886c"],
    ["id60cc727b-f339-11ed-984b-a59ba06d886c","id60cc727b-f339-11ed-984b-a59ba06d886c"],
    ["id60cee380-f339-11ed-984b-a59ba06d886c","id60cee380-f339-11ed-984b-a59ba06d886c"],
    ["id60cee384-f339-11ed-984b-a59ba06d886c","id60cee384-f339-11ed-984b-a59ba06d886c"],
    ["id60cee38d-f339-11ed-984b-a59ba06d886c","id60cee38d-f339-11ed-984b-a59ba06d886c"],
    ["id60d12c81-f339-11ed-984b-a59ba06d886c","id60d12c81-f339-11ed-984b-a59ba06d886c"],
    ["id60d39d8c-f339-11ed-984b-a59ba06d886c","id60d39d8c-f339-11ed-984b-a59ba06d886c"],
    ["id60d39d91-f339-11ed-984b-a59ba06d886c","id60d39d91-f339-11ed-984b-a59ba06d886c"],
    ["id60d39d97-f339-11ed-984b-a59ba06d886c","id60d39d97-f339-11ed-984b-a59ba06d886c"],
    ["id60d39d9b-f339-11ed-984b-a59ba06d886c","id60d39d9b-f339-11ed-984b-a59ba06d886c"],
    ["id60d39d9f-f339-11ed-984b-a59ba06d886c","id60d39d9f-f339-11ed-984b-a59ba06d886c"],
    ["id60d39da6-f339-11ed-984b-a59ba06d886c","id60d39da6-f339-11ed-984b-a59ba06d886c"],
    ["id60d39db3-f339-11ed-984b-a59ba06d886c","id60d39db3-f339-11ed-984b-a59ba06d886c"],
    ["id60d60ec3-f339-11ed-984b-a59ba06d886c","id60d60ec3-f339-11ed-984b-a59ba06d886c"],
    ["id60d60eca-f339-11ed-984b-a59ba06d886c","id60d60eca-f339-11ed-984b-a59ba06d886c"],
    ["id60d60ece-f339-11ed-984b-a59ba06d886c","id60d60ece-f339-11ed-984b-a59ba06d886c"],
    ["id60d60ed2-f339-11ed-984b-a59ba06d886c","id60d60ed2-f339-11ed-984b-a59ba06d886c"],
    ["id60d60ed6-f339-11ed-984b-a59ba06d886c","id60d60ed6-f339-11ed-984b-a59ba06d886c"],
]
BODY = b"<p>Fixture only</p>"
FIXED = {"edition": "Online@119-154", "recipe": "a"*64}


def digest(data):
    return sha256(data).hexdigest()


def seal(files):
    out = BytesIO()
    with tarfile.open(fileobj=out, mode="w:", format=tarfile.USTAR_FORMAT) as tar:
        for path, content in files.items():
            item = tarfile.TarInfo(path)
            item.size = len(content)
            tar.addfile(item, BytesIO(content))
    return out.getvalue()


class TypedPhysicalIngress(unittest.TestCase):
    def setUp(self):
        self.files = {p: bytes([65+i]) + BODY[1:] for i, p in enumerate((STAT, BROWSE, GROUP, NOTICE))}
        self.parts = {"title9": {"routes": {
            STAT: self.row(STAT, "statute", [["id7c9e5687-76cd-11f0-b8ae-e369934592a4", None]]),
            BROWSE: self.row(BROWSE, "browse", []),
        }, "assets": {}}, "appendix": {"routes": {
            GROUP: self.row(GROUP, "grouped", GROUP_BINDINGS), NOTICE: self.row(NOTICE, "notice", []),
        }, "assets": {}}}
        self.claims = [{**FIXED, "id": key, **deepcopy(part)} for key, part in self.parts.items()]

    def row(self, path, role, bindings):
        return {"role": role, "bindings": deepcopy(bindings), "file": {"bytes": len(BODY), "sha256": digest(self.files[path])}}

    def run_cli(self, replacement=None):
        raw = seal(self.files if replacement is None else replacement)
        plan = {**FIXED, "schema": "usct.reader-partitions-physical/v1", "archiveSha256": digest(raw),
                "cap": 100000, "partitions": self.parts}
        encoded = json.dumps(plan).encode()
        with TemporaryDirectory() as d:
            paths = [Path(d) / name for name in ("plan", "claims", "archive")]
            for p, value in zip(paths, (encoded, json.dumps(self.claims).encode(), raw), strict=True):
                p.write_bytes(value)
            return subprocess.run([sys.executable, "-BO", str(CLI), *map(str, paths),
                                   "--plan-sha256", digest(encoded)], capture_output=True, text=True, check=False)

    def refused(self, result, why):
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn(why, result.stderr)

    def test_exact_scoped_physical_fixture(self):
        # Independently repin a synthetic old-edition HTML member and the new TAR.
        # The declared edition stays current; the CLI checks physical bytes only.
        data = b'<meta name="edition" content="Online@119-142">'
        self.files[STAT] = data
        for row in (self.parts["title9"], self.claims[0]):
            row["routes"][STAT]["file"] = {"bytes": len(data), "sha256": digest(data)}
        result = self.run_cli()
        self.assertEqual(result.returncode, 0, result.stderr)
        report = json.loads(result.stdout)
        self.assertEqual((report["ownerCount"], report["fileCount"]), (20, 4))
        self.assertTrue(report["fileBytesVerified"])
        self.assertFalse(report["htmlFidelityChecked"])
        self.assertFalse(report["sourceIdentityChecked"])
        self.assertFalse(report["writerRecipeVerified"])
        self.assertEqual(report["edition"], "Online@119-154")
        self.assertIn("chosenWriterProjectedUstarBytes", report)
        self.assertEqual(report["archiveBytes"], len(seal(self.files)))
        self.assertFalse(report["releaseEligible"])

    def test_owner_role_fragment_and_physical_bytes_are_bound(self):
        group = self.claims[1]["routes"][GROUP]["bindings"]
        group[0][0] = "id-same-count-replacement"
        self.refused(self.run_cli(), "member mismatch")
        self.setUp()
        group = self.claims[1]["routes"][GROUP]["bindings"]
        group[0][1] = group[1][1]
        self.refused(self.run_cli(), "duplicate owner fragment")
        self.setUp()
        self.claims[0]["routes"][BROWSE]["role"] = "statute"
        self.refused(self.run_cli(), "literal destination role")
        self.setUp()
        self.claims[1]["routes"][NOTICE]["role"] = "appendix-index"
        self.refused(self.run_cli(), "literal destination role")
        self.setUp()
        self.refused(self.run_cli({**self.files, GROUP: self.files[NOTICE], NOTICE: self.files[GROUP]}),
                     "member digest")
        self.refused(self.run_cli({(p + "/" if p == STAT else p): b for p, b in self.files.items()}),
                     "physical TAR path spelling")

    def test_genuine_singleton_group_and_independently_pinned_binding(self):
        self.files[SINGLETON] = b"S" + BODY[1:]
        single = self.row(SINGLETON, "grouped", [[SINGLETON_ID, SINGLETON_ID]])
        self.parts["appendix"]["routes"][SINGLETON] = deepcopy(single)
        self.claims[1]["routes"][SINGLETON] = deepcopy(single)
        result = self.run_cli()
        self.assertEqual(result.returncode, 0, result.stderr)
        report = json.loads(result.stdout)
        self.assertEqual((report["ownerCount"], report["fileCount"]), (21, 5))
        self.assertTrue(report["fileBytesVerified"])
        for name in ("releaseEligible", "htmlFidelityChecked", "sourceIdentityChecked", "writerRecipeVerified"):
            self.assertFalse(report[name])

        for coordinate in (0, 1):
            with self.subTest(coordinate=coordinate):
                wrong = deepcopy(single)
                wrong["bindings"][0][coordinate] = "id-wrong-same-count"
                self.claims[1]["routes"][SINGLETON] = wrong
                # Same physical fixture and independently pinned plan; changed claim alone is insufficient.
                self.refused(self.run_cli(), "member mismatch")

        # Even a freshly pinned empty plan and matching empty claim cannot make a group ownerless.
        for partition in (self.parts["appendix"], self.claims[1]):
            partition["routes"][SINGLETON] = self.row(SINGLETON, "grouped", [])
        self.refused(self.run_cli(), "missing grouped bindings")
