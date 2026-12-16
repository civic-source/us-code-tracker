import hashlib
import io
import json
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import unittest

SCRIPTS = Path(__file__).resolve().parents[1]
APP = "appendix/pl-119-154/title-18a/criminal-procedure/rule-22/index.html"
STATUTE = "statute/title-2/chapter-45/section-4575/index.html"
PUBLISH = "verify-reader-archive.py"
CANDIDATE = "verify-reader-candidate-archive.py"
SCOPE = "mixed-component-fixture-only"


def sha(data):
    return hashlib.sha256(data).hexdigest()


def emit_tar(path, entries):
    with tarfile.open(path, "w") as tar:
        for name, data in sorted(entries.items()):
            member = tarfile.TarInfo(name)
            member.size = len(data)
            tar.addfile(member, io.BytesIO(data))


class CandidateCLI(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.root = Path(scratch.name)
        self.manifest = self.root / "expected.json"
        self.input = self.root / "candidate.tar"
        self.pages = {
            APP: b"<!doctype html><p>Transferred to Rule 21(d).</p>",
            STATUTE: b"<!doctype html><p>Example source-owned text.</p>",
        }
        coverage = {
            "schema": "usct.reader-candidate-archive/v2", "scope": SCOPE,
            "releaseEligible": False, "wholeCorpusRenderReady": False,
            "sourceBundleSha256": "a" * 64, "sourceCensusSha256": "b" * 64,
            "fixturePolicySha256": "c" * 64, "edition": "Online@119-154",
            "maxArchiveBytes": 350000,
        }
        entries = []
        receipts = []
        for route, kind, status, number in [
            (APP, "rule-disposition", "transferred", 1), (STATUTE, "statute", "active", 2),
        ]:
            owner = {
                "status": status, "publisherId": f"id00000000-0000-0000-0000-{number:012x}",
                "sourceMemberSha256": f"{number:064x}",
                "componentArchiveSha256": f"{number + 20:064x}",
            }
            digest = sha(self.pages[route])
            entries.append(dict(owner, path=route, kind=kind, sha256=digest))
            receipts.append(dict(owner, route=route, lane=kind, pageSha256=digest,
                                 integrationKey="c" * 64, edition="Online@119-154"))
        receipt = json.dumps({"scope": "nonpublishing-two-route-composite",
                              "releaseEligible": False, "rows": receipts}).encode()
        self.pages["fixture-readback.json"] = receipt
        entries.append({"kind": "fixture-evidence", "path": "fixture-readback.json", "sha256": sha(receipt)})
        self.manifest.write_text(json.dumps(dict(coverage, entries=entries)))
        emit_tar(self.input, self.pages)

    def cli(self, path=None, manifest=None, pin=None, script=CANDIDATE):
        path = path or self.input
        manifest = manifest or self.manifest
        return subprocess.run(
            [sys.executable, "-B", str(SCRIPTS / script), str(path), str(manifest),
             "--expected-coverage-sha256", pin or sha(manifest.read_bytes())],
            capture_output=True, text=True, timeout=5, check=False,
        )

    def test_exact_fixture_archive_and_no_production_authority(self):
        out=self.cli()
        self.assertEqual(out.returncode,0,out.stderr)
        r=json.loads(out.stdout)
        self.assertEqual(r['archiveSha256'],sha(self.input.read_bytes()))
        self.assertEqual(r['lanes'],{'rule-disposition':1,'statute':1,'fixture-evidence':1})
        self.assertFalse(r['releaseEligible'])
        self.assertIn('unknown expected reader-coverage schema',self.cli(script=PUBLISH).stderr)

    def test_asset_mode_rejects_css_missing_even_from_repinned_manifest(self):
        asset = "_astro/site.css"
        page = (b'<!doctype html><link rel="stylesheet" href="/us-code-tracker/_astro/site.css">'
                b'<link rel="icon" href="/us-code-tracker/favicon.svg">'
                b'<p>Transferred to Rule 21(d).</p>')
        assets = {asset: b"p{color:black}"}
        policy = json.loads(self.manifest.read_text())
        policy["scope"] = "mixed-component-direct-page-assets-only"
        next(row for row in policy["entries"] if row["path"] == APP)["sha256"] = sha(page)
        receipt = json.loads(self.pages["fixture-readback.json"])
        next(row for row in receipt["rows"] if row["route"] == APP)["pageSha256"] = sha(page)
        receipt = json.dumps(receipt).encode()
        next(row for row in policy["entries"] if row["kind"] == "fixture-evidence")["sha256"] = sha(receipt)
        artifact = self.pages | {APP: page, "fixture-readback.json": receipt}

        # Keep another referenced asset so removal cannot fail only on missing lane.
        icon = "favicon.svg"
        assets[icon] = b"<svg></svg>"
        policy["entries"].extend({"path": path, "kind": "asset", "sha256": sha(content)}
                                 for path, content in assets.items())

        self.manifest.write_text(json.dumps(policy))
        emit_tar(self.input, artifact | assets)
        passed = self.cli()
        self.assertEqual(passed.returncode, 0, passed.stderr)
        self.assertTrue(json.loads(passed.stdout)["directPageAssetsChecked"])

        emit_tar(self.input, artifact | assets | {asset: b"tampered"})
        self.assertIn("entry bytes differ", self.cli().stderr)

        policy["entries"] = [row for row in policy["entries"] if row["path"] != asset]
        self.manifest.write_text(json.dumps(policy))
        emit_tar(self.input, artifact | {icon: assets[icon]})
        failed = self.cli()
        self.assertNotEqual(failed.returncode, 0)
        self.assertIn("direct local page assets differ from archive roster", failed.stderr)

        policy["entries"].append({"path": asset, "kind": "asset", "sha256": sha(assets[asset])})
        for suffix, reason in [
            (b'<svg><use href="/us-code-tracker/_astro/absent.svg#mark"/></svg>',
             "direct local page assets differ from archive roster"),
            (b'<svg><image xlink:href="/us-code-tracker/_astro/absent.svg"/></svg>',
             "direct local page assets differ from archive roster"),
            (b'<iframe srcdoc="&lt;img src=/us-code-tracker/_astro/absent.svg&gt;"></iframe>',
             "unsupported HTML asset reference syntax"),
            (b'<svg><use href="#defined"/></svg>', None),
        ]:
            with self.subTest(suffix=suffix):
                mutated = artifact | {APP: page + suffix}
                digest = sha(mutated[APP])
                receipt = json.loads(artifact["fixture-readback.json"])
                next(row for row in receipt["rows"] if row["route"] == APP)["pageSha256"] = digest
                mutated["fixture-readback.json"] = json.dumps(receipt).encode()
                next(row for row in policy["entries"] if row["path"] == APP)["sha256"] = digest
                next(row for row in policy["entries"] if row["kind"] == "fixture-evidence")["sha256"] = sha(
                    mutated["fixture-readback.json"])
                self.manifest.write_text(json.dumps(policy))
                emit_tar(self.input, mutated | assets)
                result = self.cli()
                if reason is None:
                    self.assertEqual(result.returncode, 0, result.stderr)
                else:
                    self.assertNotEqual(result.returncode, 0)
                    self.assertIn(reason, result.stderr)

    def test_same_count_wrong_appendix_and_unlisted_file_never_qualify(self):
        with tempfile.TemporaryDirectory() as td:
            target=Path(td)/'changed.tar'
            with tarfile.open(self.input,'r:') as original:
                entries={m.name:original.extractfile(m).read() for m in original}
            for mutation,why in [({APP:entries[APP].replace(b'21(d)',b'21(e)')},'entry bytes differ'),
                                 ({'unlisted.css':b'body{}'},'unexpected candidate archive entry')]:
                with self.subTest(why=why):
                    fields=entries|mutation
                    self.assertNotEqual(fields,entries)
                    with tarfile.open(target,'w:') as t:
                        for n,data in fields.items():
                            m=tarfile.TarInfo(n);m.size=len(data);t.addfile(m,io.BytesIO(data))
                    result=self.cli(target)
                    self.assertNotEqual(result.returncode,0)
                    self.assertIn(why,result.stderr)

    def test_rehashed_fixture_receipt_cannot_substitute_one_source_member_or_component(self):
        with tempfile.TemporaryDirectory() as td:
            archive=Path(td)/'changed.tar'
            manifest=Path(td)/'manifest.json'
            with tarfile.open(self.input,'r:') as original:
                entries={m.name:original.extractfile(m).read() for m in original}
            for field in ('sourceMemberSha256','componentArchiveSha256','integrationKey'):
                with self.subTest(field=field):
                    source=json.loads(entries['fixture-readback.json'])
                    source['rows'][0][field]='a'*64
                    receipt=json.dumps(source).encode()
                    policy=json.loads(self.manifest.read_bytes())
                    next(r for r in policy['entries'] if r['kind']=='fixture-evidence')['sha256']=sha(receipt)
                    manifest.write_text(json.dumps(policy))
                    with tarfile.open(archive,'w:') as t:
                        for entry,payload in (entries|{'fixture-readback.json':receipt}).items():
                            m=tarfile.TarInfo(entry);m.size=len(payload);t.addfile(m,io.BytesIO(payload))
                    refused=self.cli(archive,manifest)
                    self.assertNotEqual(refused.returncode,0)
                    self.assertIn('disagrees with independently pinned source',refused.stderr)

    def test_asserted_complete_mixed_pin_and_budget_stay_fail_closed(self):
        with tempfile.TemporaryDirectory() as td:
            altered=Path(td)/'manifest.json'
            before=self.manifest.read_bytes()
            p=json.loads(before)
            p['releaseEligible']=True
            altered.write_text(json.dumps(p))
            failure=self.cli(manifest=altered)
            self.assertIn('candidate-only',failure.stderr)
            p['releaseEligible']=False
            p['maxArchiveBytes']=1024
            altered.write_text(json.dumps(p))
            self.assertIn('reviewed digest',self.cli(manifest=altered,pin=sha(before)).stderr)
            self.assertIn('archive budget',self.cli(manifest=altered).stderr)

if __name__=='__main__': unittest.main()
