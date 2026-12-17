"""Generated TAR fixture; real scopes and group roster, not saved Appendix HTML."""
from contextlib import redirect_stderr, redirect_stdout
from copy import deepcopy
from hashlib import sha256
from io import BytesIO, StringIO
import json
from pathlib import Path
import runpy
import subprocess
import sys
import tarfile
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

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


def invoke_typed(*args, fresh=False):
    """Exercise real __main__ for generated permutations without starting Python each time."""
    argv = [str(CLI), *map(str, args)]
    stdout, stderr = StringIO(), StringIO()
    status = 0
    with patch.object(sys, "argv", argv.copy()), redirect_stdout(stdout), redirect_stderr(stderr):
        try:
            runpy.run_path(str(CLI), run_name="__main__")
        except SystemExit as exc:
            if not isinstance(exc.code, int):
                raise
            status = exc.code
    result = subprocess.CompletedProcess(argv, status, stdout.getvalue(), stderr.getvalue())
    if fresh:
        command = [sys.executable, "-BO", *argv]
        child = subprocess.run(command, capture_output=True, text=True, check=False)
        if (child.returncode, child.stdout, child.stderr) != (result.returncode, result.stdout, result.stderr):
            raise AssertionError(f"spawned and in-process CLI results differ: {child!r} != {result!r}")
    return result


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

    def run_cli(self, replacement=None, *, fresh=False):
        raw = seal(self.files if replacement is None else replacement)
        plan = {**FIXED, "schema": "usct.reader-partitions-physical/v1", "archiveSha256": digest(raw),
                "cap": 100000, "partitions": self.parts}
        encoded = json.dumps(plan).encode()
        with TemporaryDirectory() as d:
            paths = [Path(d) / name for name in ("plan", "claims", "archive")]
            for p, value in zip(paths, (encoded, json.dumps(self.claims).encode(), raw), strict=True):
                p.write_bytes(value)
            return invoke_typed(*paths, "--plan-sha256", digest(encoded), fresh=fresh)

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
        result = self.run_cli(fresh=True)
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

    def test_generated_cases_do_not_spawn_or_retain_argv_and_output(self):
        original_argv = sys.argv
        with patch.object(subprocess, "run", side_effect=AssertionError("generated cases must not spawn Python")):
            first = self.run_cli()
            self.claims[1]["routes"][GROUP]["bindings"][0][0] = "id-wrong-owner"
            bad = self.run_cli()
            self.setUp()
            third = self.run_cli()
        self.assertIs(sys.argv, original_argv)
        self.assertEqual((first.returncode, first.stderr), (0, ""))
        self.refused(bad, "member mismatch")
        self.assertEqual(bad.stdout, "")
        self.assertEqual((third.returncode, third.stdout, third.stderr), (0, first.stdout, ""))

    def test_owner_role_fragment_and_physical_bytes_are_bound(self):
        group = self.claims[1]["routes"][GROUP]["bindings"]
        group[0][0] = "id-same-count-replacement"
        self.refused(self.run_cli(), "member mismatch")
        self.setUp()
        group = self.claims[1]["routes"][GROUP]["bindings"]
        group[0][1] = group[1][1]
        self.refused(self.run_cli(fresh=True), "duplicate owner fragment")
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

    def test_title27_catalog_uses_only_ordered_source_bound_nonoperative_roster(self):
        path = "private-reader/pl-119-154/title27-dispositions/index.html"
        # Frozen exact publisher UUID and status roster; the enclosure HTML below is synthetic.
        # Read-only derived ledger pins actual publisher XML and separate catalog fragment readback.
        owners = [
            ("idf176ea17-d790-11f0-bdae-a8987afac842", "repealed"),
            ("idf176ea22-d790-11f0-bdae-a8987afac842", "repealed"),
            ("idf1795b42-d790-11f0-bdae-a8987afac842", "repealed"),
            ("idf1795b47-d790-11f0-bdae-a8987afac842", "repealed"),
            ("idf1795b4c-d790-11f0-bdae-a8987afac842", "omitted"),
            ("idf1795b50-d790-11f0-bdae-a8987afac842", "repealed"),
            ("idf1795b60-d790-11f0-bdae-a8987afac842", "repealed"),
            ("idf1795b65-d790-11f0-bdae-a8987afac842", "repealed"),
            ("idf1795b69-d790-11f0-bdae-a8987afac842", "repealed"),
            ("idf1795b6c-d790-11f0-bdae-a8987afac842", "transferred"),
            ("idf1795b70-d790-11f0-bdae-a8987afac842", "repealed"),
            ("idf1795b74-d790-11f0-bdae-a8987afac842", "repealed"),
            ("idf17bcc85-d790-11f0-bdae-a8987afac842", "omitted"),
            ("idf17bcc8a-d790-11f0-bdae-a8987afac842", "omitted"),
            ("idf17bcc8f-d790-11f0-bdae-a8987afac842", "repealed"),
            ("idf17bcc94-d790-11f0-bdae-a8987afac842", "repealed"),
            ("idf17e15cf-d790-11f0-bdae-a8987afac842", "repealed"),
            ("idf17e15dd-d790-11f0-bdae-a8987afac842", "omitted"),
            ("idf17e15f9-d790-11f0-bdae-a8987afac842", "repealed"),
            ("idf17e15fd-d790-11f0-bdae-a8987afac842", "omitted"),
            ("idf182f85c-d790-11f0-bdae-a8987afac842", "omitted"),
            ("idf182f874-d790-11f0-bdae-a8987afac842", "omitted"),
            ("idf185429f-d790-11f0-bdae-a8987afac842", "repealed"),
        ]
        bindings = [[owner, owner, status] for owner, status in owners]
        catalog = b"<main>Fixture only. No source rendering or search qualification.</main>"
        file = {"bytes": len(catalog), "sha256": digest(catalog)}
        row = {"role": "title27-nonoperative-catalog", "bindings": bindings, "file": file}
        self.files[path] = catalog
        self.parts["title27"] = {"routes": {path: deepcopy(row)}, "assets": {}}
        self.claims.append({**FIXED, "id": "title27", **deepcopy(self.parts["title27"])})
        result = self.run_cli(fresh=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        report = json.loads(result.stdout)
        self.assertEqual((report["ownerCount"], report["fileCount"]), (43, 5))
        self.assertTrue(report["fileBytesVerified"])
        for key in ("htmlFidelityChecked", "sourceIdentityChecked", "writerRecipeVerified", "releaseEligible"):
            self.assertFalse(report[key])

        negatives = []
        changed = deepcopy(row)
        changed["bindings"][:2] = reversed(changed["bindings"][:2])
        negatives.append((changed, "member mismatch"))
        changed = deepcopy(row)
        changed["bindings"][0][:2] = ["id00000000-0000-0000-0000-000000000001"] * 2
        negatives.append((changed, "member mismatch"))
        changed = deepcopy(row)
        changed["bindings"][0][1] = changed["bindings"][1][1]
        negatives.append((changed, "invalid Title 27 owner fragment"))
        changed = deepcopy(row)
        first = next(x for x in changed["bindings"] if x[2] == "repealed")
        other = next(x for x in changed["bindings"] if x[2] == "transferred")
        first[2], other[2] = other[2], first[2]
        negatives.append((changed, "member mismatch"))
        negatives.append(({**row, "role": "grouped"}, "wrong literal destination role"))
        negatives.append(({**row, "bindings": []}, "wrong Title 27 catalog release or cardinality"))
        negatives.append(({**row, "sourceIdentityChecked": True}, "invalid manifest fields"))
        for changed, why in negatives:
            with self.subTest(why=why):
                self.claims[-1]["routes"][path] = changed
                self.refused(self.run_cli(), why)

        # Even independently repinned inputs and a matching physical member cannot mint an alias.
        wrong = path.replace("title27-dispositions", "title-27-dispositions")
        self.parts["title27"]["routes"] = {wrong: deepcopy(row)}
        self.claims[-1]["routes"] = {wrong: deepcopy(row)}
        self.files[wrong] = self.files.pop(path)
        self.refused(self.run_cli(fresh=True), "wrong literal destination role")


class ComposedPhysicalIngress(unittest.TestCase):
    """Source roles/URLs are fixture-issued, not inferred from HTML or native file counts."""

    statute = "statute/title-9/chapter-1/section-2/index.html"
    browse = "browse/title-9/chapter-1/index.html"
    approved_url = "/us-code-tracker/statute/title-9/chapter-1/section-2/"
    browse_url = "/us-code-tracker/browse/title-9/chapter-1/"
    publisher = "id7c9e5687-76cd-11f0-b8ae-e369934592a4"
    fragment = "pagefind/fragment/en_12.pf_fragment"
    meta = "pagefind/pagefind.en_ab.pf_meta"

    def setUp(self):
        from gzip import compress
        self.compress = compress
        self.assets = {
            "pagefind/pagefind-entry.json": b'{"version":"1.5.2","languages":{"en":{"wasm":"en","hash":"en_ab","page_count":1}}}',
            "pagefind/wasm.en.pagefind": b"fixture stub; engine not run",
            "pagefind/pagefind.js": b"fixture stub; not executable",
            "pagefind/index/en_34.pf_index": b"fixture stub; not a query test",
            self.meta: b"fixture stub; not raw native execution",
            self.fragment: self.native_fragment(self.approved_url),
        }
        self.pages = {self.statute: b"<article>Fixture law only</article>", self.browse: b"<p>Fixture browse</p>"}
        self.part = {
            "routes": {
                self.statute: self.row(self.statute, "statute", [[self.publisher, None]]),
                self.browse: self.row(self.browse, "browse", []),
            },
            "assets": {},
        }

    def native_fragment(self, url):
        return self.compress(b'pagefind_dcd' + json.dumps({"url": url}).encode(), mtime=0)

    def row(self, p, role, bindings):
        return {"role": role, "bindings": bindings, "file": self.file(self.pages[p])}

    def file(self, b):
        return {"bytes": len(b), "sha256": digest(b)}

    def run_cli(self, *, remove=None, reverse=False, wrong_owner=False, schema="usct.reader-composed-query-physical/v1",
                raw_mutator=None, fresh=False):
        records = {**self.pages, **self.assets}
        if remove:
            del records[remove]
        raw = seal({p: records[p] for p in sorted(records, reverse=reverse)})
        if raw_mutator:
            raw = raw_mutator(raw)
        plan = {**FIXED, "schema": schema, "archiveSha256": digest(raw), "cap": 100_000,
                "partitions": {"title9": self.part},
                "queryAssets": {path: self.file(v) for path, v in self.assets.items()}}
        claims = [{**FIXED, "id": "title9", **deepcopy(self.part)}]
        if wrong_owner:
            claims[0]["routes"][self.statute]["bindings"] = [["id-different-owner", None]]
        encoded = json.dumps(plan).encode()
        with TemporaryDirectory() as d:
            paths = [Path(d) / name for name in ("plan", "claims", "archive")]
            for p, value in zip(paths, (encoded, json.dumps(claims).encode(), raw), strict=True):
                p.write_bytes(value)
            return invoke_typed(*paths, "--plan-sha256", digest(encoded), fresh=fresh)

    def fail_on(self, result, why):
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn(why, result.stderr)

    def test_exact_scope_with_physical_runtime_roster(self):
        result = self.run_cli(fresh=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        r = json.loads(result.stdout)
        self.assertEqual((r["fileCount"], r["ownerCount"], r["indexedStatuteCount"], r["nativeAssetCount"]), (8, 1, 1, 6))
        self.assertEqual(r["archiveBytes"], r["chosenWriterProjectedUstarBytes"])
        for k in ("releaseEligible", "sourceIdentityChecked", "htmlFidelityChecked", "writerRecipeVerified",
                  "nativePositionsChecked", "queryBehaviorChecked"):
            self.assertFalse(r[k])

    def test_separate_claims_and_canonical_physical_order(self):
        self.fail_on(self.run_cli(wrong_owner=True), "typed role, owner, fragment or member mismatch")
        self.fail_on(self.run_cli(reverse=True), "noncanonical composed regular path order")
        self.fail_on(self.run_cli(schema="usct.reader-partitions-physical/v1"), "invalid manifest fields")
        self.fail_on(self.run_cli(raw_mutator=lambda raw: raw + bytes(10240)), "wrong exact composed USTAR length")

    def test_same_count_stale_or_nonoperative_fragment_with_fresh_plan_pins(self):
        for url in (self.browse_url, "/private-reader/pl-119-154/statute/title-9/chapter-1/section-2/"):
            with self.subTest(url=url):
                self.assets[self.fragment] = self.native_fragment(url)
                self.fail_on(self.run_cli(fresh=url == self.browse_url), "native fragment URL roster mismatch")

    def test_no_ui_and_no_missing_runtime_dependency(self):
        self.fail_on(self.run_cli(remove=self.meta), "incomplete physical archive")
        self.assets["pagefind/pagefind-ui.js"] = b"not admitted just because byte-pinned"
        self.fail_on(self.run_cli(), "unsupported composed query asset")


    def test_composed_scope_refuses_unrelated_astro_partition_assets(self):
        path = "_astro/foreign-hydrated.js"
        raw = b"source role may not authorize unrelated app resource"
        self.pages[path] = raw
        self.part["assets"][path] = self.file(raw)
        self.fail_on(self.run_cli(), "composed query scope rejects partition assets")
        # Existing standalone archive profile still permits explicitly approved _astro assets.
        legacy = seal(self.pages)
        plan = {**FIXED, "schema": "usct.reader-partitions-physical/v1", "archiveSha256": digest(legacy),
                "cap": 100_000, "partitions": {"title9": self.part}}
        encoded = json.dumps(plan).encode()
        claims = [{**FIXED, "id": "title9", **deepcopy(self.part)}]
        with TemporaryDirectory() as d:
            paths = [Path(d) / name for name in ("plan", "claims", "archive")]
            for p, val in zip(paths, (encoded, json.dumps(claims).encode(), legacy), strict=True):
                p.write_bytes(val)
            result = invoke_typed(*paths, "--plan-sha256", digest(encoded))
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout)["fileCount"], 3)

    def test_composed_scope_refuses_truncated_and_corrupt_gzip_as_typed_error(self):
        genuine = self.assets[self.fragment]
        # Truncated trailer reliably causes EOFError; malformed deflate block causes zlib.error.
        bad_deflate = bytes(genuine[:10]) + b"\xff" * (len(genuine) - 10)
        for bad in (genuine[:-4], bad_deflate):
            with self.subTest(compressed=bad[:12]):
                self.assets[self.fragment] = bad
                r = self.run_cli(fresh=bad == genuine[:-4])
                self.fail_on(r, "invalid native fragment compression")
                self.assertEqual(r.stdout, "")
                self.assertTrue(r.stderr.startswith("Typed candidate refused: "), r.stderr)
                self.assertNotIn("Traceback", r.stderr)


class ScopedStyledNavigation(unittest.TestCase):
    @staticmethod
    def navigation_fixture(gate):
        original = {
            "browse/title-9/": [
                [
                    "browse/title-9/chapter-1/",
                    "Chapter 1. GENERAL PROVISIONS"
                ],
                [
                    "browse/title-9/chapter-2/",
                    "Chapter 2. CONVENTION ON THE RECOGNITION AND ENFORCEMENT OF FOREIGN ARBITRAL AWARDS"
                ],
                [
                    "browse/title-9/chapter-3/",
                    "Chapter 3. INTER-AMERICAN CONVENTION ON INTERNATIONAL COMMERCIAL ARBITRATION"
                ],
                [
                    "browse/title-9/chapter-4/",
                    "Chapter 4. ARBITRATION OF DISPUTES INVOLVING SEXUAL ASSAULT AND SEXUAL HARASSMENT"
                ]
            ],
            "browse/title-9/chapter-4/": [
                [
                    "statute/title-9/chapter-4/section-401/",
                    "§ 401. Definitions"
                ],
                [
                    "statute/title-9/chapter-4/section-402/",
                    "§ 402. No validity or enforceability"
                ]
            ]
        }
        paths = gate["STYLED_SCOPED_ROLES"]
        rows = {"sourceArtifactSha256": gate["TITLE9_NAV_ARTIFACT"], "rows": {
            p: [{"target": target, "label": label,
                 "href": "/us-code-tracker/" + target if target + "index.html" in paths else None,
                 "availabilityLabel": None if target + "index.html" in paths else "Unavailable in this rehearsal"}
                for target, label in items] for p, items in original.items()}}
        return rows

    def test_no_home_scope_keeps_authorized_browse_rows_visible_in_order(self):
        gate = runpy.run_path(str(CLI))
        rows = self.navigation_fixture(gate)
        check = gate["scoped_title9_navigation"]
        paths = gate["STYLED_SCOPED_ROLES"]
        check(rows, paths)

        def refused(change, msg):
            x = deepcopy(rows)
            change(x)
            with self.assertRaisesRegex(ValueError, msg):
                check(x, paths)

        root = "browse/title-9/"
        chapter = "browse/title-9/chapter-4/"
        refused(lambda n: n["rows"][root].pop(0), "missing or additional")
        refused(lambda n: n["rows"][root].reverse(), "publisher order")
        refused(lambda n: n["rows"][chapter][0].update(label="§ 401. Other wording"), "publisher order")
        refused(lambda n: n["rows"][chapter][0].update(target="statute/title-9/chapter-4/section-403/"), "publisher order")
        refused(lambda n: n["rows"][chapter][0].update(href="/us-code-tracker/statute/title-9/chapter-4/section-401/"), "unserved navigation")
        refused(lambda n: n["rows"][root][1].update(availabilityLabel=None), "unserved navigation")
        refused(lambda n: n["rows"][root][0].update(publicationReceipt=True), "invalid manifest fields")
        refused(lambda n: n.update(sourceArtifactSha256="0" * 64), "wrong independent Title 9 navigation")

    def test_scoped_transport_cannot_claim_home_or_old_chrome_context(self):
        gate = runpy.run_path(str(CLI))
        p, icon, css = "statute/title-9/chapter-4/section-402/index.html", "favicon.svg", "_astro/test.css"
        e = {"bytes": 1, "sha256": "1" * 64}
        row = {"role": "statute", "bindings": [["fixture-owner", None]], "file": e}
        parts = {"one": {"routes": {p: row}, "assets": {}}}
        plan = {**FIXED, "schema": gate["STYLED_SCOPED_SCHEMA"], "cap": 100_000,
                "archiveSha256": "0" * 64, "partitions": parts, "chrome": {"contextSha256": "2" * 64,
                "assets": {icon: {"role": "icon", "file": e}, css: {"role": "css", "file": e}},
                "edges": {p: [icon, css], css: [], icon: []}}}
        claim = [{**FIXED, "id": "one", "contextSha256": "2" * 64, **deepcopy(parts["one"])}]
        gate["typed_plan"](plan, claim)  # transport shape alone is not placement or serving
        altered = deepcopy(claim)
        altered[0]["contextSha256"] = "9" * 64
        with self.assertRaisesRegex(ValueError, "wrong shared chrome context"):
            gate["typed_plan"](plan, altered)
        with self.assertRaisesRegex(ValueError, "missing ownerless styled home"):
            gate["typed_plan"]({**plan, "schema": gate["STYLED_SCHEMA"]}, claim)
        altered = deepcopy(plan)
        altered["partitions"]["one"]["routes"] = {"index.html": {"role": "home", "bindings": [], "file": e}}
        fake = [{**claim[0], **deepcopy(altered["partitions"]["one"])}]
        with self.assertRaisesRegex(ValueError, "private styled scope forbids a home"):
            gate["typed_plan"](altered, fake)
        with self.assertRaisesRegex(ValueError, "requires independent source"):
            gate["physical_ingress"](plan, claim, Path("not-opened.tar"))


    def test_real_styled_scoped_cli_with_isolated_synthetic_issuer(self):
        # Exercising the complete actual entry point, not a publisher corpus or generated site.
        # The process-local trust replacement is fixture-only; genuine CLI must refuse all fixture authority.
        gate = runpy.run_path(str(CLI))
        roles = gate["STYLED_SCOPED_ROLES"]
        links = self.navigation_fixture(gate)
        law9 = "statute/title-9/chapter-4/section-402/index.html"
        law27 = "statute/title-27/chapter-8/section-201/index.html"
        catalog = "private-reader/pl-119-154/title27-dispositions/index.html"
        css, font, icon = "_astro/Fixture.css", "_astro/Fixture.woff2", "favicon.svg"
        payloads = {p: ("synthetic " + p).encode() for p in (*roles, css, font, icon)}
        def entry(p):
            return {"bytes": len(payloads[p]), "sha256": digest(payloads[p])}

        def make_synthetic_member(title, active, total, start):
            records, policy_rows, bindings = [], [], {}
            for i in range(total):
                owner = f"id{start+i:08x}-0000-0000-0000-000000000000"
                grouped = title == "27" and 1 <= i <= 23
                source_status = ("repealed" if i <= 15 else "omitted" if i <= 22 else "transferred") if grouped else None
                chapter = f"/us/usc/t{title}/ch{4 if title == '9' else 8}"
                identifier = f"/us/usc/t{title}/s{(402 if title == '9' else 201) if i == 0 else 1000+i}"
                source_path = active.replace("statute/", "statutes/").replace("/index.html", ".md") if i == 0 else None
                role = "range" if grouped else "chapter"
                records.append(dict(publisherId=owner, identifier=identifier, chapterIdentifier=chapter,
                                    sourceStatus=source_status, disposition=role, path=source_path))
                route, fragment = (active, None) if i == 0 else (catalog, owner) if grouped else (None, None)
                policy_rows.append(dict(owner=owner, identifier=identifier, chapterIdentifier=chapter,
                                        sourceStatus=source_status, disposition=role, route=route, fragment=fragment,
                                        heldReason=None if route else "common-shell-unproved"))
                if route:
                    bindings.setdefault(route, []).append([owner, fragment, source_status] if grouped else [owner, None])
            member_pin = digest(("synthetic XML identity " + title).encode())
            inventory = json.dumps(dict(schema="usct.publisher-owner-inventory/v1", release="PL 119-154", title=title,
                                        sourceSha256=member_pin, records=records)).encode()
            return inventory, dict(memberSha256=member_pin, inventorySha256=digest(inventory),
                                   ownerCount=total, rows=policy_rows), bindings

        n9, m9, b9 = make_synthetic_member("9", law9, 33, 1)
        n27, m27, b27 = make_synthetic_member("27", law27, 45, 100)
        bindings = {**b9, **b27}
        routes = {p: dict(role=role, bindings=bindings.get(p, []), file=entry(p)) for p, role in roles.items()}
        part = {"routes": routes, "assets": {}}
        raw = seal(dict(sorted(payloads.items())))
        context = "4" * 64
        manifest = {**FIXED, "schema": gate["STYLED_SCOPED_SCHEMA"], "archiveSha256": digest(raw), "cap": 100_000,
                    "partitions": {"fixture": part}, "chrome": {"contextSha256": context,
                        "assets": {p: {"role": role, "file": entry(p)}
                                   for p, role in ((css, "css"), (font, "font"), (icon, "icon"))},
                        "edges": {**{p: [icon, css] for p in roles}, css: [font], font: [], icon: []}}}
        plan = json.dumps(manifest).encode()
        claims = json.dumps([{**FIXED, "id": "fixture", "contextSha256": context, **part}]).encode()
        policy = dict(schema=gate["STYLED_SCOPED_PLACEMENT"], edition=FIXED["edition"], sourceRecipe=FIXED["recipe"],
                      physicalPlanSha256=digest(plan), assetPolicy="private-preindex-styled-scoped",
                      ownerlessPaths=[p for p, role in roles.items() if role == "browse"],
                      members={"usc09.xml": m9, "usc27.xml": m27}, contextSha256=context, sourceNavigation=links)
        policy_raw = json.dumps(policy).encode()
        with TemporaryDirectory() as tmp:
            d = Path(tmp)
            for name, value in (("plan", plan), ("claims", claims), ("archive", raw), ("policy", policy_raw),
                                ("title-9.json", n9), ("title-27.json", n27)):
                (d / name).write_bytes(value)
            args = [str(d / n) for n in ("plan", "claims", "archive")] + ["--plan-sha256", digest(plan),
                    "--source-placement", str(d / "policy"), "--source-placement-sha256", digest(policy_raw),
                    "--source-inventory-directory", tmp, "--source-placement-v2"]
            scoped = [*args, "--styled-scoped"]

            def refuse(result, symptom, status=1):
                self.assertEqual((result.returncode, result.stdout), (status, ""), result.stderr)
                self.assertIn(symptom, result.stderr)

            refuse(invoke_typed(*args, fresh=True), "styled profile requires matching explicit flag")
            refuse(invoke_typed(*args, "--styled", fresh=True), "styled profile requires matching explicit flag")
            refuse(invoke_typed(*scoped, "--styled", fresh=True), "not allowed with argument", 2)
            refuse(invoke_typed(*scoped, fresh=True), "wrong exact scoped Title 9 source inventory")
            pins = {"TITLE9_SCOPED_MEMBER": m9["memberSha256"], "TITLE9_SCOPED_INVENTORY": digest(n9),
                    "TITLE27_SOURCE_MEMBER": m27["memberSha256"], "TITLE27_SOURCE_INVENTORY": digest(n27)}
            code = ("import json,runpy,sys; cli=sys.argv[1]; pins=json.loads(sys.argv[2]);"
                    "sys.argv=[cli,*sys.argv[3:]]; entry=runpy.run_path(cli)['typed_cli'];"
                    "entry.__globals__.update(pins); entry()")
            def fixture(args):
                return subprocess.run([sys.executable, "-BO", "-c", code, str(CLI), json.dumps(pins), *args],
                                      capture_output=True, text=True, check=False)
            out = fixture(scoped)
            self.assertEqual(out.returncode, 0, out.stderr)
            actual = json.loads(out.stdout)
            self.assertEqual((actual["archiveBytes"], actual["fileCount"], actual["sourceMembersDeclared"],
                              actual["sourceOwnersBound"], actual["sourceOwnersHeld"]), (len(raw), 10, 2, 25, 53))
            self.assertEqual((actual["sourceOperativeOwnersBound"], actual["sourceCatalogOwnersBound"]), (2, 23))
            self.assertEqual(actual["sourceCatalogStatusCounts"], {"repealed": 15, "omitted": 7, "transferred": 1})
            self.assertTrue(actual["navigationClaimsChecked"])
            for key in ("releaseEligible", "navigationHtmlChecked", "scopedHomeEmitted", "assetSemanticsChecked"):
                self.assertIs(actual[key], False)
            self.assertNotIn("indexedStatuteCount", actual)
            (d / "archive").write_bytes(raw[:-512])
            refuse(fixture(scoped), "wrong exact styled USTAR length")


class StyledPhysicalIngress(unittest.TestCase):
    def test_scoped_styled_claims_do_not_transfer_or_upgrade_authority(self):
        home, law, css, icon = (
            "index.html", "statute/title-27/chapter-8/section-201/index.html",
            "_astro/Fixture.css", "favicon.svg",
        )
        editorial = b"<p>Editorial wording stays exactly the same.</p>"
        operative = b"<p>Operative fixture law.</p>"
        before = (b"<div data-pagefind-body>" + operative + b"</div>"
                  b'<div data-pagefind-ignore="all">' + editorial + b"</div>")
        moved = (b"<div data-pagefind-body>" + operative + editorial + b"</div>"
                 b'<div data-pagefind-ignore="all"></div>')
        self.assertEqual(len(before), len(moved))
        self.assertEqual(before.count(editorial), moved.count(editorial))

        def entry(payload):
            return {"bytes": len(payload), "sha256": digest(payload)}

        context = "b" * 64
        parts = {
            "home": {"routes": {home: {"role": "home", "bindings": [], "file": entry(b"home")}}, "assets": {}},
            "law": {"routes": {law: {"role": "statute", "bindings": [["fixture-owner", None]],
                                     "file": entry(before)}}, "assets": {}},
        }
        plan = {**FIXED, "schema": "usct.reader-styled-physical/v1", "cap": 100_000,
                "archiveSha256": "0" * 64, "partitions": parts,
                "chrome": {"contextSha256": context, "assets": {
                    css: {"role": "css", "file": entry(b"css")}, icon: {"role": "icon", "file": entry(b"icon")},
                }, "edges": {home: [css, icon], law: [css, icon], css: [], icon: []}}}
        claims = [{**FIXED, "id": k, "contextSha256": context, **deepcopy(p)} for k, p in parts.items()]
        check = runpy.run_path(str(CLI))["typed_plan"]
        self.assertEqual(check(plan, claims)[2], 1)

        def reject(mutator, message):
            changed = deepcopy(claims)
            mutator(changed[1])
            self.assertEqual(len(changed), len(claims))
            self.assertEqual(set(changed[1]["routes"]), {law})
            with self.assertRaisesRegex(ValueError, message):
                check(plan, changed)

        # This check is byte binding, not an HTML/index parser. The source-reviewed
        # expected digest must stay independent; re-signing both would not prove lanes.
        reject(lambda row: row["routes"][law].update(file=entry(moved)), "typed role, owner, fragment or member mismatch")
        reject(lambda row: row["routes"][law].update(bindings=[["other-owner", None]]),
               "typed role, owner, fragment or member mismatch")
        reject(lambda row: row.update(contextSha256="c" * 64), "wrong shared chrome context")
        reject(lambda row: row.update(recipe="d" * 64), "wrong edition or recipe")
        reject(lambda row: row.update(evidence="non-serving-derived-view", layoutAdmission=True), "invalid manifest fields")

    def test_styled_cli(self):
        home, css, font = "index.html", "_astro/PrivateHead.abc12345.css", "_astro/sans.abc12345.woff2"
        law = "statute/title-26/chapter-1/section-109/index.html"
        icon = "favicon.svg"
        # Generated transport fixture; not previously rendered or source-approved HTML.
        files = {home: b"Fixture home", law: b"Fixture law", css: b"Fixture CSS", font: b"Fixture font",
                 icon: b"Fixture icon"}

        def entry(p):
            return {"bytes": len(files[p]), "sha256": digest(files[p])}

        parts = {"home": {"routes": {home: {"role": "home", "bindings": [], "file": entry(home)}}, "assets": {}},
                 "law": {"routes": {law: {"role": "statute", "bindings": [["fixture-owner", None]],
                                         "file": entry(law)}}, "assets": {}}}
        context = "c" * 64
        plan = {**FIXED, "schema": "usct.reader-styled-physical/v1", "cap": 100_000, "partitions": parts,
                "chrome": {"contextSha256": context,
                           "assets": {p: {"role": r, "file": entry(p)} for p, r in
                                      [(css, "css"), (font, "font"), (icon, "icon")]},
                           "edges": {home: [css, icon], law: [css, icon], css: [font], icon: [], font: []}}}
        claims = [{**FIXED, "id": k, "contextSha256": context, **deepcopy(p)} for k, p in parts.items()]

        def call(candidate=files, mods=None, claim_mod=None, flag=True, *, fresh=False):
            raw = seal(dict(sorted(candidate.items())))
            manifest = {**deepcopy(plan), "archiveSha256": digest(raw)}
            reviews = deepcopy(claims)
            if mods:
                mods(manifest)
            if claim_mod:
                claim_mod(reviews)
            encoded = json.dumps(manifest).encode()
            with TemporaryDirectory() as d:
                paths = [Path(d) / name for name in ("plan", "claims", "archive")]
                for p, value in zip(paths, (encoded, json.dumps(reviews).encode(), raw), strict=True):
                    p.write_bytes(value)
                return invoke_typed(*paths, "--plan-sha256", digest(encoded),
                                    *(["--styled"] if flag else []), fresh=fresh)

        r = call(fresh=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        out = json.loads(r.stdout)
        self.assertEqual((out["fileCount"], out["ownerCount"], out["chromeAssetCount"]), (5, 1, 3))
        self.assertTrue(out["fileBytesVerified"])
        self.assertFalse(out["releaseEligible"])
        self.assertFalse(out["assetSemanticsChecked"])
        self.assertNotIn("nativeAssetCount", out)
        cases = [
            (call({**files, font: b"Xixture font"}), "wrong physical member digest"),
            (call(claim_mod=lambda c: c[1].update(contextSha256="d"*64), fresh=True), "wrong shared chrome context"),
            (call(mods=lambda p: p["chrome"]["edges"][css].clear()), "unreachable styled asset"),
            (call(mods=lambda p: p["chrome"]["edges"][law].append("_astro/foreign.js")), "wrong styled asset edge"),
            (call(mods=lambda p: p["chrome"]["assets"][font].update(role="script")), "wrong styled asset role"),
            (call({**files, "pagefind/pagefind.js": b"unapproved"}), "wrong physical member path or size"),
            (call(flag=False, fresh=True), "styled profile requires matching explicit flag"),
        ]
        for result, why in cases:
            with self.subTest(why=why):
                self.assertEqual(result.returncode, 1, result.stderr)
                self.assertIn(why, result.stderr)


class IndependentSourcePlacement(unittest.TestCase):
    """Tiny real CLI, transport witness only. Not a source/legal fidelity claim."""

    def execute(self, mutate=None, *, legacy=False, wrong_pin=False, wrong_chapter=False, fresh=False):
        owner = "id7c9e5687-76cd-11f0-b8ae-e369934592a4"
        held = "id00000001-0000-0000-0000-000000000000"
        actual_stat = STAT.replace("chapter-1", "chapter-2") if wrong_chapter else STAT
        raw = seal({actual_stat: BODY, BROWSE: BODY})
        digest_entry = {"sha256": digest(BODY), "bytes": len(BODY)}
        routes = {actual_stat: {"role": "statute", "bindings": [[owner, None]], "file": digest_entry},
                  BROWSE: {"role": "browse", "bindings": [], "file": digest_entry}}
        part = {"routes": routes, "assets": {}}
        plan = {**FIXED, "schema": "usct.reader-partitions-physical/v1",
                "archiveSha256": digest(raw), "cap": 100000, "partitions": {"title9": part}}
        plan_raw = json.dumps(plan).encode()
        claims = [{**FIXED, "id": "title9", **part}]
        inventories = {}
        def member(title, rows):
            inv = {"schema": "usct.publisher-owner-inventory/v1", "release": "PL 119-154",
                   "title": title, "sourceSha256": "b"*64, "records": [
                       {"publisherId": r["owner"], "disposition": r["disposition"],
                        "sourceStatus": r["sourceStatus"],
                        "path": "statutes/title-9/chapter-1/section-2.md" if title == "9" else None} for r in rows]}
            inventories[title] = json.dumps(inv).encode()
            return {"memberSha256": "b"*64, "inventorySha256": digest(inventories[title]),
                    "ownerCount": len(rows), "rows": rows}
        scope = {"schema": "usct.reader-independent-source-placement/v1", "edition": FIXED["edition"],
                 "sourceRecipe": FIXED["recipe"], "physicalPlanSha256": digest(plan_raw),
                 "assetPolicy": "private-preindex-html-only", "ownerlessPaths": [BROWSE],
                 "members": {"usc09.xml": member("9", [{"owner": owner, "disposition": "chapter",
                    "sourceStatus": None, "route": actual_stat, "heldReason": None}]),
                    "usc26.xml": member("26", [{"owner": held, "disposition": "chapterless", "sourceStatus": None,
                        "route": None, "heldReason": "chapterless-routing-required"}])}}
        if mutate:
            mutate(scope)
        scope_raw = json.dumps(scope).encode()
        with TemporaryDirectory() as d:
            paths = [Path(d) / name for name in ("plan", "claims", "archive", "sources")]
            for path, content in zip(paths, (plan_raw, json.dumps(claims).encode(), raw, scope_raw), strict=True):
                path.write_bytes(content)
            for title, evidence in inventories.items():
                (Path(d) / f"title-{title}.json").write_bytes(evidence)
            cli = [*paths[:3], "--plan-sha256", digest(plan_raw)]
            if not legacy:
                cli += ["--source-placement", str(paths[3]), "--source-placement-sha256",
                        "0"*64 if wrong_pin else digest(scope_raw),
                        "--source-inventory-directory", d]
            return invoke_typed(*cli, fresh=fresh)

    def test_pins_joined_source_and_explicit_withhold_without_adoption(self):
        positive = self.execute(fresh=True)
        self.assertEqual(positive.returncode, 0, positive.stderr)
        result = json.loads(positive.stdout)
        self.assertEqual((result["sourceMembersDeclared"], result["sourceOwnersBound"], result["sourceOwnersHeld"]),
                         (2, 1, 1))
        self.assertFalse(result["sourceIdentityChecked"])
        self.assertFalse(result["releaseEligible"])
        legacy = self.execute(legacy=True)
        self.assertEqual(legacy.returncode, 0, legacy.stderr)
        self.assertNotIn("sourcePlacementScope", json.loads(legacy.stdout))

    def test_rejects_forged_routes_scope_and_incompatible_shell(self):
        def row(scope, name):
            return scope["members"][name]["rows"][0]
        reds = [
            (None, True, "wrong independent plan digest"),
            (lambda s: s.update(sourceRecipe="1"*64), False, "incompatible pinned source"),
            (lambda s: s.update(ownerlessPaths=[]), False, "ownerless route closure"),
            (lambda s: s["members"].pop("usc09.xml"), False, "unexpected/missing independently assigned"),
            (lambda s: row(s, "usc26.xml").update(route=STAT), False, "held source owner"),
            (lambda s: row(s, "usc09.xml").update(owner=row(s, "usc26.xml")["owner"]), False, "unreviewed or mismatched"),
        ]
        def moved_row(s):
            a, b = s["members"]["usc09.xml"], s["members"]["usc26.xml"]
            a["rows"][0], b["rows"][0] = b["rows"][0], a["rows"][0]
            s["members"] = {"usc26.xml": b, "usc09.xml": a}

        def whole_bucket(s):
            a = s["members"]
            a["usc09.xml"], a["usc26.xml"] = a["usc26.xml"], a["usc09.xml"]
            s["members"] = {"usc26.xml": a["usc26.xml"], "usc09.xml": a["usc09.xml"]}

        reds.extend([
            (moved_row, False, "source member title/category does not own this route"),
            (whole_bucket, False, "source member title/category does not own this route"),
            (lambda s: s["members"].update({"usc05A.xml": s["members"].pop("usc09.xml")}),
             False, "source member title/category does not own this route"),
            (lambda s: row(s, "usc26.xml").update(disposition="range", heldReason="grouped-disposition-required"),
             False, "held source owner cannot claim"),
            (lambda s: row(s, "usc26.xml").update(disposition="range", heldReason="grouped-disposition-required",
                                                 sourceStatus="repealed"),
             False, "source owner ordinal or original disposition"),
            (lambda s: s["members"]["usc26.xml"].update(inventorySha256="1"*64),
             False, "wrong independent plan digest"),
        ])
        for mutation, wrong_pin, reason in reds:
            with self.subTest(reason=reason):
                result = self.execute(mutation, wrong_pin=wrong_pin)
                self.assertEqual(result.returncode, 1, result.stderr)
                self.assertEqual(result.stdout, "")
                self.assertIn(reason, result.stderr)

    def test_same_title_reissued_wrong_chapter_refused(self):
        result = self.execute(wrong_chapter=True, fresh=True)
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertEqual(result.stdout, "")
        self.assertIn("independent publisher chapter/section path does not own this route", result.stderr)


class ScopedCatalogSourcePlacement(unittest.TestCase):
    """Synthetic tiny transport, never original Title27 XML, HTML, owner, or chapter evidence."""

    def execute(self, mutate=None, *, synthetic=True, opt_in=True, pin_ok=True):
        path = "private-reader/pl-119-154/title27-dispositions/index.html"
        # This tests the exact #478 cardinality, using fake publisher IDs and no invented chapter paths.
        statuses = ["repealed"] * 15 + ["omitted"] * 7 + ["transferred"]
        owners = [f"id{i:08x}-0000-0000-0000-000000000000" for i in range(1, 24)]
        records = [{"publisherId": owner, "disposition": "range", "sourceStatus": status,
                    "identifier": f"synthetic-only-{i}", "chapterIdentifier": None, "path": None}
                   for i, (owner, status) in enumerate(zip(owners, statuses, strict=True))]
        expected = [{"owner": r["publisherId"], "disposition": r["disposition"],
                     "sourceStatus": r["sourceStatus"], "identifier": r["identifier"], "chapterIdentifier": None,
                     "route": path, "fragment": r["publisherId"], "heldReason": None} for r in records]
        inventory = json.dumps({"schema": "usct.publisher-owner-inventory/v1", "release": "PL 119-154",
                                "title": "27", "sourceSha256": "b" * 64, "records": records}).encode()
        body = seal({path: BODY})
        bindings = [[owner, owner, status] for owner, status in zip(owners, statuses, strict=True)]
        part = {"routes": {path: {"role": "title27-nonoperative-catalog", "bindings": bindings,
                                  "file": {"sha256": digest(BODY), "bytes": len(BODY)}}},
                "assets": {}}
        plan = {**FIXED, "schema": "usct.reader-partitions-physical/v1", "archiveSha256": digest(body),
                "cap": 100000, "partitions": {"catalog-fixture": part}}
        member = {"memberSha256": "b" * 64, "inventorySha256": digest(inventory),
                  "ownerCount": len(records), "rows": expected}
        policy = {"schema": "usct.reader-independent-source-placement/v2", "edition": FIXED["edition"],
                  "sourceRecipe": FIXED["recipe"], "assetPolicy": "private-preindex-html-only",
                  "ownerlessPaths": [], "members": {"usc27.xml": member}}
        if mutate:
            mutate(plan, bindings, member)
        plan_raw = json.dumps(plan).encode()
        policy["physicalPlanSha256"] = digest(plan_raw)
        policy_raw = json.dumps(policy).encode()
        claims = json.dumps([{**FIXED, "id": "catalog-fixture", **part}]).encode()
        with TemporaryDirectory() as tmp:
            d = Path(tmp)
            for name, content in (("plan", plan_raw), ("claims", claims), ("archive", body),
                                  ("source", policy_raw), ("title-27.json", inventory)):
                (d / name).write_bytes(content)
            args = [str(d / x) for x in ("plan", "claims", "archive")] + [
                "--plan-sha256", digest(plan_raw), "--source-placement", str(d / "source"),
                "--source-placement-sha256", digest(policy_raw) if pin_ok else "0" * 64,
                "--source-inventory-directory", tmp,
            ]
            if opt_in:
                args.append("--source-placement-v2")
            if not synthetic:
                # Prove the unchanged production trust refuses the fixture even with all caller pins recomputed.
                return invoke_typed(*args, fresh=True)
            # Change only the frozen witness for this in-process synthetic fixture, never the CLI or input pins.
            entry = runpy.run_path(str(CLI))["typed_cli"]
            fixture_pins = {"TITLE27_SOURCE_MEMBER": "b" * 64, "TITLE27_SOURCE_INVENTORY": digest(inventory)}
            stdout, stderr, status = StringIO(), StringIO(), 0
            with patch.dict(entry.__globals__, fixture_pins), patch.object(sys, "argv", [str(CLI), *args]), \
                    redirect_stdout(stdout), redirect_stderr(stderr):
                try:
                    entry()
                except SystemExit as exc:
                    status = exc.code
            return subprocess.CompletedProcess(args, status, stdout.getvalue(), stderr.getvalue())

    def test_scoped_catalog_reads_cli_and_refuses_untrusted_production_witness(self):
        genuine_entry = self.execute(synthetic=False)
        self.assertEqual((genuine_entry.returncode, genuine_entry.stdout), (1, ""))
        self.assertIn("wrong independently placed source member", genuine_entry.stderr)
        fixture = self.execute()
        self.assertEqual(fixture.returncode, 0, fixture.stderr)
        row = json.loads(fixture.stdout)
        self.assertEqual((row["fileCount"], row["archiveBytes"], row["sourceOwnersBound"]), (1, 10240, 23))
        self.assertEqual((row["sourceOperativeOwnersBound"], row["sourceCatalogOwnersBound"], row["sourceOwnersHeld"]),
                         (0, 23, 0))
        self.assertEqual(row["sourceCatalogStatusCounts"], {"repealed": 15, "omitted": 7, "transferred": 1})
        self.assertNotIn("indexedStatuteCount", row)
        self.assertFalse(row["sourceIdentityChecked"])
        self.assertFalse(row["releaseEligible"])

    def test_pins_counts_fragments_ordinals_and_status_before_success_output(self):
        def owner_swap(p, b, m):
            b[0], b[1] = b[1], b[0]

        def status_swap(p, b, m):
            b[0][2], b[-1][2] = b[-1][2], b[0][2]

        def fragment_swap(p, b, m):
            b[0][1], b[1][1] = b[1][1], b[0][1]

        for label, mutate, why in (
            ("same-count owner order", owner_swap, "exact source/catalog owner order"),
            ("same census transferred and repealed", status_swap, "wrong independently placed source member"),
            ("same-count fragment", fragment_swap, "invalid Title 27 owner fragment"),
            ("foreign inventory pin", lambda p, b, m: m.update(inventorySha256="1" * 64),
             "wrong independently placed source member"),
            ("physical archive cap", lambda p, b, m: p.update(cap=10239), "bounded USTAR projection exceeds"),
        ):
            with self.subTest(label=label):
                out = self.execute(mutate)
                self.assertEqual((out.returncode, out.stdout), (1, ""))
                self.assertIn(why, out.stderr)
        for opts, why in (({"opt_in": False}, "incompatible pinned"), ({"pin_ok": False}, "wrong independent plan digest")):
            out = self.execute(**opts)
            self.assertEqual((out.returncode, out.stdout), (1, ""))
            self.assertIn(why, out.stderr)
