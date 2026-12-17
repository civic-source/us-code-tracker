"""Public prepared-source and batch controls; literals are synthetic test inputs."""
import argparse
from contextlib import redirect_stdout
from dataclasses import replace
from io import StringIO
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import xml.etree.ElementTree as ET

from uslm_fidelity import prepare_source, verify
import uslm_fidelity_batch as batch
from test_uslm_fidelity import XML, HTML


class PreparedSourceControls(unittest.TestCase):
    def test_batch_cli_preserves_positive_and_negative_standalone_reports(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            xml = root / "source.xml"
            xml.write_text(XML)
            digest = hashlib.sha256(xml.read_bytes()).hexdigest()
            checks = []
            expected = []
            for number, value in enumerate([HTML, HTML.replace("Note.", "")]):
                html = root / f"{number}.html"
                html.write_text(value)
                checks.append({"id": str(number), "section": "/test/section", "html": html.name, "fragment": True})
                expected.append(verify(argparse.Namespace(xml=xml, html=html, section="/test/section",
                                                          expected_source_sha256=digest, fragment=True)))
            manifest = root / "checks.json"
            manifest.write_text(json.dumps({"schemaVersion": "usct.fidelity-batch/v1", "checks": checks}))
            result = subprocess.run([sys.executable, "-B", str(Path(__file__).with_name("uslm_fidelity_batch.py")),
                                     "--xml", str(xml), "--expected-source-sha256", digest, "--manifest", str(manifest)],
                                    capture_output=True, text=True, timeout=10)
            self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
            value = json.loads(result.stdout)
            self.assertEqual([item["result"] for item in value["checks"]], expected)
            self.assertEqual([item["exitCode"] for item in value["checks"]], [0, 1])

    def test_batch_cli_looks_up_pinned_sections_without_rescanning_document(self):
        class NoDocumentRescan:
            def iter(self):
                raise AssertionError("prepared source must not rescan the title")

        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            xml = root / "source.xml"
            section = XML.removeprefix("<uscDoc>").removesuffix("</uscDoc>")
            repeat = section.replace("/test/section", "/test/duplicate")
            xml.write_text(f"<uscDoc>{section}{repeat}<quotedContent>{repeat}</quotedContent></uscDoc>",
                           encoding="utf-8")
            digest = hashlib.sha256(xml.read_bytes()).hexdigest()
            page = root / "section.html"
            page.write_text(HTML, encoding="utf-8")
            keys = ["/test/duplicate", "/test/section", "/test/missing", "/test/section"]
            manifest = root / "checks.json"
            manifest.write_text(json.dumps({"schemaVersion": "usct.fidelity-batch/v1", "checks": [
                {"id": str(i), "section": key, "html": page.name, "fragment": True}
                for i, key in enumerate(keys)
            ]}), encoding="utf-8")
            args = ["uslm_fidelity_batch.py", "--xml", str(xml), "--expected-source-sha256",
                    digest, "--manifest", str(manifest)]
            baseline = subprocess.run([sys.executable, "-B", str(Path(__file__).with_name(args[0])), *args[1:]],
                                      capture_output=True, text=True, timeout=10, check=False)
            self.assertEqual(baseline.returncode, 2, baseline.stderr)
            rows = json.loads(baseline.stdout)["checks"]
            self.assertEqual([row["id"] for row in rows], ["0", "1", "2", "3"])
            self.assertEqual([row["exitCode"] for row in rows], [2, 0, 2, 0])
            for i in (0, 2):
                self.assertEqual(rows[i]["result"]["error"], "Source section identity is missing or nonunique")

            def prepare_once(path, expected):
                real = prepare_source(path, expected)
                return replace(real, document=NoDocumentRescan())

            output = StringIO()
            with (patch.object(sys, "argv", args), patch.object(batch, "prepare_source", side_effect=prepare_once) as load,
                  redirect_stdout(output)):
                self.assertEqual(batch.main(), 2)
            load.assert_called_once_with(xml, digest)
            self.assertEqual(output.getvalue(), baseline.stdout)

    def test_optional_publisher_id_requires_unique_exact_section_not_cross_owner(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            xml = root / "source.xml"
            section = XML.removeprefix("<uscDoc>").removesuffix("</uscDoc>")
            shared = section.replace('identifier="/test/section"', 'identifier="/test/a" id="id-a"')
            other = section.replace('identifier="/test/section"', 'identifier="/test/b" id="id-b"')
            nested = section.replace('identifier="/test/section"', 'identifier="/quoted/section" id="id-b"')
            xml.write_text(f"<uscDoc>{shared}{other}<quotedContent>{nested}</quotedContent></uscDoc>",
                           encoding="utf-8")
            prepared = prepare_source(xml, hashlib.sha256(xml.read_bytes()).hexdigest())
            self.assertIsInstance(prepared.section("/test/a", publisher_id="id-a"), ET.Element)
            self.assertEqual(prepared.section("/test/b").get("id"), "id-b")
            for identifier, owner in [("/test/a", "id-b"), ("/test/b", "id-b"),
                                      ("/test/b", "id-a"), ("/test/a", "id-unseen")]:
                with self.subTest(identifier=identifier, owner=owner):
                    with self.assertRaisesRegex(ValueError, "publisher ID is missing, nonunique, or mismatched"):
                        prepared.section(identifier, publisher_id=owner)

    def test_inventory_exposes_grouped_identities_and_excludes_nested_quote_sections(self):
        xml_text = '<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"><meta><docPublicationName>Online@119-142</docPublicationName></meta><main><title identifier="/us/usc/t18"><chapter identifier="/us/usc/t18/ch1"><section identifier="/us/usc/t18/s1"><num>1.</num><quotedContent><section identifier="/quoted/section"><num>99.</num></section></quotedContent></section><section identifier="/us/usc/t18/s2...3"><num>2–3.</num></section></chapter></title></main></uscDoc>'
        with tempfile.TemporaryDirectory() as temporary:
            xml = Path(temporary) / "source.xml"
            xml.write_text(xml_text)
            digest = hashlib.sha256(xml.read_bytes()).hexdigest()
            result = subprocess.run([sys.executable, "-B", str(Path(__file__).with_name("uslm_fidelity_batch.py")),
                                     "--xml", str(xml), "--expected-source-sha256", digest, "--inventory",
                                     "--title", "18", "--release", "PL 119-142"], capture_output=True, text=True, timeout=10)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            report = json.loads(result.stdout)
            self.assertEqual(report["topLevelSourceRecords"], 2)
            self.assertEqual(report["excludedNestedSections"], 1)
            self.assertEqual([item["identityState"] for item in report["records"]],
                             ["canonical_single", "noncanonical_group_or_range"])
            self.assertEqual(report["records"][0]["path"], "statutes/title-18/chapter-1/section-1.md")
            self.assertIsNone(report["records"][1]["path"])

    def test_batch_manifest_cannot_read_html_outside_its_transport_directory(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            xml = root / "source.xml"
            xml.write_text(XML)
            secret = root / "outside.html"
            secret.write_text("<p>PRIVATE_BOUNDARY_SENTINEL</p>")
            work = root / "transport"
            work.mkdir()
            manifest = work / "checks.json"
            (work / "nested").symlink_to(root, target_is_directory=True)
            for unsafe in ["../outside.html", str(secret), "nested/outside.html"]:
                with self.subTest(path=unsafe):
                    manifest.write_text(json.dumps({"schemaVersion": "usct.fidelity-batch/v1", "checks": [
                        {"id": "outside", "section": "/test/section", "html": unsafe, "fragment": True}]}))
                    result = subprocess.run([sys.executable, "-B", str(Path(__file__).with_name("uslm_fidelity_batch.py")),
                                             "--xml", str(xml), "--expected-source-sha256", hashlib.sha256(xml.read_bytes()).hexdigest(),
                                             "--manifest", str(manifest)], capture_output=True, text=True, timeout=10)
                    self.assertEqual(result.returncode, 2, result.stdout + result.stderr)
                    self.assertNotIn("PRIVATE_BOUNDARY_SENTINEL", result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main()
