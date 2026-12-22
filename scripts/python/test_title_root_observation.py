"""Invented title-root evidence and actual archive transport, no source corpus."""
import hashlib
import os
import json
import re
import io
import stat
import subprocess
import sys
from pathlib import Path
import tempfile
import unittest
import zipfile
from unittest.mock import patch
import zlib

from observe_title_root import PrivateOutput, main as run_retained_cli
from olrc_archive_member import _consume_member_stream, read_retained_member
from title_root_observation import observe_retained_title_root, observe_title_root, wire
from title_metadata_structure import diagnose_retained_title_metadata


def sha(value):
    return hashlib.sha256(value).hexdigest()


def ident(n):
    return f"id{n:08x}-0000-0000-0000-000000000000"


def source(t, e):
    return f'''<?xml version="1.0" encoding="UTF-8"?>
<?xml-stylesheet type="text/css" href="usctitle.css"?>
<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0" xmlns:dc="http://purl.org/dc/elements/1.1/" identifier="/us/usc/t{t}">
<meta><dc:title>Not title text</dc:title><docNumber>{t}</docNumber><docPublicationName>Online@{e}</docPublicationName></meta>
<main><title id="{ident(t)}" identifier="/us/usc/t{t}">
<num value="{t}">{t}</num><heading>Literal title {t}&#x2000;heading</heading>
<chapter><section><p>EXCLUDED BODY SECRET</p></section></chapter>
<note id="{ident(100+t)}" topic="enacting"><p>Before <ref href="/us/pl/120/12">Act</ref> after &#x2000;ref</p></note>
<notes id="{ident(200+t)}"><note id="{ident(300+t)}" topic="miscellaneous"><heading>Table</heading><table><tbody><tr><td>Cell 1</td><td>Cell 2</td></tr></tbody></table></note></notes>
</title></main></uscDoc>'''


class RootObservationTest(unittest.TestCase):
    def project(self, *, number=9, edition="120-12", xml=None, **patch):
        body = source(number, edition) if xml is None else xml
        raw = body.encode() if isinstance(body, str) else body
        member = f"usc{number:02d}.xml"
        with tempfile.TemporaryDirectory() as folder:
            archive = Path(folder) / "fixture.zip"
            with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as z:
                z.writestr(member, raw)
                z.writestr("usc01.xml", b"Invented control, must not be read")
            zipped = archive.read_bytes()
            pins = dict(archive_bytes=len(zipped), archive_sha256=sha(zipped), archive_entries=2,
                        member=member, member_bytes=len(raw), member_sha256=sha(raw),
                        member_crc32=zlib.crc32(raw), edition_key="pl-" + edition,
                        publication_literal="Online@" + edition, title_number=number,
                        title_id=ident(number), title_identifier=f"/us/usc/t{number}")
            pins.update(patch)
            return observe_title_root(archive, **pins)

    def test_two_invented_sources(self):
        for t, e in ((9, "120-12"), (18, "121-22not3and9")):
            with self.subTest(title=t):
                r = self.project(number=t, edition=e)
                self.assertEqual(r["phase"], "native-observed")
                p = r["privateEvidence"]
                self.assertEqual(p["holds"], [])
                self.assertEqual(p["schema"], "usct.private-title-root-neutral/v1")
                self.assertEqual([x["slot"] for x in p["rootLanes"]], [0, 1, 3, 4])
                self.assertEqual([x["name"][1] for x in p["titleSlots"]], ["num", "heading", "chapter", "note", "notes"])
                self.assertEqual(p["rootLanes"][1]["node"]["events"], [{"text": f"Literal title {t}\u2000heading"}])
                items = p["rootLanes"][2]["node"]["events"][0]["node"]["events"]
                self.assertEqual(items[0], {"text": "Before "})
                self.assertEqual(items[1]["node"]["attrs"], [["", "href", "/us/pl/120/12"]])
                self.assertEqual(items[2], {"text": " after \u2000ref"})
                self.assertNotIn(b"EXCLUDED", wire(r))
                self.assertNotIn(b"Not title text", wire(r))
                self.assertNotIn(b"rootPresentationSha256", wire(r))

    def test_repinned_metadata_and_identity_mismatch(self):
        r = self.project(xml=source(18, "120-12"))
        self.assertEqual((r["phase"], r["privateEvidence"]), ("source-envelope", None))
        for old, new, field in (("<docNumber>9", "<docNumber>8", "docNumberMatches"),
                                ("Online@120-12", "Online@120-11", "publicationMatches"),
                                ('value="9">9', 'value="8">8', "titleNumValueMatches")):
            r = self.project(xml=source(9, "120-12").replace(old, new))
            self.assertEqual((r["phase"], r["privateEvidence"]), ("source-metadata", None))
            self.assertFalse(r["nativeMetadata"][field])
        self.assertEqual(self.project(member="usc18.xml")["phase"], "scope-rejected")
        self.assertEqual(self.project(title_identifier="/us/usc/t8")["phase"], "scope-rejected")

    def test_canonical_edition_exclusions_even_with_coherent_repins(self):
        for edition in ("119-162not155and155", "119-162not155and154", "119-162not162",
                        "119-162not99999", "119-162not1and2and3and4and5and6and7and8and9",
                        "119-0162", "0119-162", "119-162not0155"):
            with self.subTest(edition=edition):
                result = self.project(edition=edition)
                self.assertEqual((result["phase"], result["privateEvidence"]), ("scope-rejected", None))
        self.assertEqual(self.project(edition="119-162not155")["phase"], "native-observed")
        self.assertEqual(self.project(edition="119-162not1and2and3and4and5and6and7and8")["phase"],
                         "native-observed")

    def test_literal_display_can_differ_from_machine_num_without_rewriting(self):
        base = source(9, "120-12")
        for display in ("9", "Title 9—", "TITLE 9.", "Title\u00a09 —", " TITLE 9\t"):
            with self.subTest(display=display):
                sample = base.replace('value="9">9</num>', f'value="9">{display}</num>')
                sample = sample.replace("<docNumber>9</docNumber>", "<docNumber> \t9\n</docNumber>")
                sample = sample.replace(">Online@120-12<", "> \tOnline@120-12\n<")
                result = self.project(xml=sample)
                self.assertEqual(result["phase"], "native-observed")
                num = result["privateEvidence"]["rootLanes"][0]["node"]
                self.assertEqual(num["attrs"], [["", "value", "9"]])
                self.assertEqual(num["events"], [{"text": display}])

    def test_disjoint_metadata_diagnostics_hold_without_private_payload(self):
        base = source(9, "120-12")
        cases = (
            ("<docNumber>9", "<docNumber>09", {"docNumberMatches"}),
            (">Online@120-12<", ">Online@120-12\u00a0<", {"publicationMatches"}),
            ('value="9">9', 'value="8">9', {"titleNumValueMatches"}),
            ('value="9">9', 'value="9">Title 8—', {"titleNumDisplayMatches"}),
            ('value="9">9', 'value="9">Chapter 9.', {"titleNumDisplayMatches"}),
            ('value="9">9', 'value="9">Title 9 amended', {"titleNumDisplayMatches"}),
            ('value="9">9', 'value="9" class="unverified">9', {"titleNumShapeMatches"}),
            ('value="9">9', 'value="9"><i>9</i>', {"titleNumShapeMatches", "titleNumDisplayMatches"}),
            ('<num value="9">9</num>', '<num value="9">9</num><num value="9">9</num>',
             {"titleNumShapeMatches", "titleNumValueMatches", "titleNumDisplayMatches"}),
        )
        for old, new, failed in cases:
            with self.subTest(new=new):
                result = self.project(xml=base.replace(old, new))
                self.assertEqual((result["phase"], result["privateEvidence"]), ("source-metadata", None))
                actual = {name for name, match in result["nativeMetadata"].items() if not match}
                self.assertEqual(actual, failed)
        # Do not disclose diagnostics from XML that cannot authenticate against caller pins.
        mismatched = base.replace('value="9">9', 'value="9">Title 8—')
        result = self.project(xml=mismatched, member_sha256="b"*64)
        self.assertEqual(result, {"phase": "archive-or-member-rejected", "privateEvidence": None})

    def test_direct_native_property_role_leaf_is_inert(self):
        base = source(9, "120-12")
        for role in ("SECRET ROLE LABEL", "", "é" * 32, "statute"):
            with self.subTest(role=role):
                raw = base.replace("</meta>", f'<property role="{role}">METADATA ONLY SECRET</property></meta>')
                observed = self.project(xml=raw)
                self.assertEqual(observed["phase"], "native-observed")
                self.assertNotIn(b"METADATA ONLY SECRET", wire(observed))
                self.assertNotIn(b"SECRET ROLE LABEL", wire(observed))
                self.assertNotIn(b'"role"', wire(observed))
        two = '<property role="one">inert</property><property role="two">inert</property>'
        self.assertEqual(self.project(xml=base.replace("</meta>", two + "</meta>"))["phase"], "native-observed")

    def test_property_role_exception_does_not_widen_identity_or_shape(self):
        base = source(9, "120-12")
        cases = ('<property role="x" id="invented"/>',
                 '<property role="x" class="extra"/>',
                 '<property xmlns:q="urn:alias" q:role="x"/>',
                 '<property xmlns:q="urn:alias" role="x" q:role="shadow"/>',
                 '<property role="x"><r>invented child</r></property>',
                 '<set><property role="x"/></set>',
                 '<other role="x"/>',
                 '<dc:title role="x"/>',
                 '<property role="' + "é" * 33 + '"/>')
        for shape in cases:
            with self.subTest(shape=shape):
                result = self.project(xml=base.replace("</meta>", shape + "</meta>"))
                self.assertEqual(result["phase"], "source-metadata-structure")
                self.assertIsNone(result["privateEvidence"])
                self.assertNotIn("nativeMetadata", result)

    def test_archive_and_eof_mismatch_never_yield_evidence(self):
        for change in (dict(archive_sha256="0"*64), dict(member_sha256="0"*64),
                       dict(member_bytes=100), dict(member_crc32=0), dict(archive_entries=3)):
            with self.subTest(change=change):
                r = self.project(**change)
                self.assertEqual((r["phase"], r["privateEvidence"]), ("archive-or-member-rejected", None))

    def test_unknown_or_unscoped_body_does_not_escape(self):
        fixture = source(9, "120-12")
        mutations = (('</chapter>', '</chapter><section><p>SECOND SECRET</p></section>'),
                     ('<td>Cell 1</td>', '<td><section><p>SECOND SECRET</p></section></td>'),
                     ('<td>Cell 1</td>', '<td><weird shape="seen">SECOND SECRET</weird></td>'),
                     ('<td>Cell 1</td>', '<td><p xmlns="urn:foreign">SECOND SECRET</p></td>'),
                     ('<note id="' + ident(109) + '" topic="enacting">',
                      '<note identifier="/us/usc/t9/s99" id="' + ident(109) + '" topic="enacting">SECOND SECRET'))
        for old, new in mutations:
            r = self.project(xml=fixture.replace(old, new))
            self.assertEqual(r["phase"], "native-shape-held")
            self.assertTrue(r["privateEvidence"]["holds"])
            self.assertNotIn(b"EXCLUDED", wire(r))
            self.assertNotIn(b"SECOND SECRET", wire(r))
        r = self.project(xml=fixture.replace('/us/pl/120/12"', '/us/pl/120/13"'))
        self.assertNotEqual(wire(r["privateEvidence"]), wire(self.project()["privateEvidence"]))

    def test_decl_and_meta_scope_refusals(self):
        fixture = source(9, "120-12")
        for mutated in (fixture.encode("utf-16-le"),
                        fixture.replace('encoding="UTF-8"', 'encoding="UTF-16"'),
                        fixture.replace("<uscDoc", "<!DOCTYPE uscDoc><uscDoc")):
            self.assertEqual(self.project(xml=mutated)["phase"], "member-or-xml-rejected")
        r = self.project(xml=fixture.replace("<dc:title>", '<dc:title id="invented">'))
        self.assertEqual(r["phase"], "source-metadata-structure")
        self.assertNotIn("nativeMetadata", r)
        self.assertIsNone(r["privateEvidence"])


class RetainedObservationTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "retained.xml"
        self.raw = source(9, "120-12").encode()
        self.path.write_bytes(self.raw)
        self.pins = dict(member="usc09.xml", member_bytes=len(self.raw), member_sha256=sha(self.raw),
                         member_crc32=zlib.crc32(self.raw), edition_key="pl-120-12",
                         publication_literal="Online@120-12", title_number=9, title_id=ident(9),
                         title_identifier="/us/usc/t9")

    def observe(self, **updates):
        return observe_retained_title_root(self.path, **{**self.pins, **updates})

    def test_exact_same_neutral_output_and_no_chapter_body(self):
        result = self.observe()
        with tempfile.TemporaryDirectory() as folder:
            archive = Path(folder) / "invented.zip"
            with zipfile.ZipFile(archive, "w") as z:
                z.writestr("usc09.xml", self.raw)
                z.writestr("usc01.xml", b"Invented unrelated control")
            data = archive.read_bytes()
            expected = observe_title_root(archive, archive_bytes=len(data), archive_sha256=sha(data),
                                          archive_entries=2, **self.pins)
        self.assertEqual(result.pop("custody"), "retained-member-bytes-verified")
        self.assertEqual(result, expected)
        self.assertEqual(result["phase"], "native-observed")
        self.assertNotIn(b"EXCLUDED BODY", wire(result))

    def test_wrong_pins_aliases_and_mismatched_title_never_yield_private_evidence(self):
        for changed in (dict(member_bytes=len(self.raw)+1), dict(member_sha256="a"*64),
                        dict(member_crc32=(self.pins["member_crc32"]+1) % (1<<32))):
            with self.subTest(changed=changed):
                result = self.observe(**changed)
                self.assertEqual(result, {"phase": "retained-member-rejected", "privateEvidence": None})
        result = self.observe(title_identifier="/us/usc/t8")
        self.assertEqual(result, {"phase": "scope-rejected", "privateEvidence": None})
        alias = self.path.with_name("symlink.xml")
        alias.symlink_to(self.path)
        result = observe_retained_title_root(alias, **self.pins)
        self.assertEqual(result, {"phase": "retained-member-rejected", "privateEvidence": None})
        alias.unlink()
        os.link(self.path, alias)
        try:
            self.assertEqual(self.observe(), {"phase": "retained-member-rejected", "privateEvidence": None})
        finally:
            alias.unlink()

    def test_replace_named_file_after_authenticated_eof_never_yields_private_evidence(self):
        replacement = self.path.with_name("same-bytes-new-inode.xml")
        replacement.write_bytes(self.raw)

        def during_read(*args, **kwargs):
            value = _consume_member_stream(*args, **kwargs)
            self.assertEqual(value["phase"], "native-observed")
            os.replace(replacement, self.path)
            return value

        with patch("olrc_archive_member._consume_member_stream", side_effect=during_read):
            self.assertEqual(self.observe(), {"phase": "retained-member-rejected", "privateEvidence": None})

    def test_direct_adapter_requires_exact_eof_before_observer_can_return(self):
        args = (self.path, len(self.raw), sha(self.raw), zlib.crc32(self.raw))
        for size in (1, len(self.raw)):
            with self.subTest(size=size), self.assertRaisesRegex(ValueError, "authenticated member EOF"):
                read_retained_member(*args, _observer=lambda read: read(size))

        def drained(read):
            self.assertEqual(read(len(self.raw)), self.raw)
            self.assertEqual(read(1), b"")
            return "invented observer result"

        self.assertEqual(read_retained_member(*args, _observer=drained), "invented observer result")

    def test_parser_failure_still_checks_source_eof_custody(self):
        malformed = self.raw + b"<unterminated"
        self.path.write_bytes(malformed)
        pins = dict(member_bytes=len(malformed), member_sha256=sha(malformed), member_crc32=zlib.crc32(malformed))
        self.assertIsNone(self.observe(**pins)["privateEvidence"])
        self.assertEqual(self.observe(**pins)["phase"], "member-or-xml-rejected")
        pins["member_sha256"] = "a" * 64
        self.assertEqual(self.observe(**pins), {"phase": "retained-member-rejected", "privateEvidence": None})


class RetainedCliTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.output = self.folder / "neutral.json"
        self.member = self.folder / "member.xml"
        self.manifest = self.folder / "manifest.json"
        self.cli = Path(__file__).with_name("observe_title_root.py")
        self.bytes = source(9, "120-12").encode()
        self.schema = {"schema": "usct.private-retained-title-root-input/v1",
                       "member": "usc09.xml", "edition": "pl-120-12", "publicationName": "Online@120-12",
                       "titleNumber": 9, "titleId": ident(9), "titleIdentifier": "/us/usc/t9"}
        self.install_fixture()

    def install_fixture(self, raw=None, **updates):
        value = self.bytes if raw is None else raw
        self.member.write_bytes(value)
        manifest = dict(self.schema, memberBytes=len(value), memberSha256=sha(value),
                        memberCrc32=f"{zlib.crc32(value):08x}", **updates)
        self.manifest.write_bytes(wire(manifest))
        self.pin = sha(self.manifest.read_bytes())

    def cli_result(self, *, expected, phase, output=None, pin=None):
        mode = "-BO" if sys.flags.optimize else "-B"
        p = subprocess.run([sys.executable, mode, str(self.cli), str(self.manifest), pin or self.pin,
                            str(self.member), str(output or self.output)],
                           capture_output=True, timeout=5)
        self.assertEqual(p.returncode, expected)
        self.assertEqual(p.stderr, b"")
        self.assertNotIn(b"EXCLUDED", p.stdout)
        self.assertNotIn(b"Literal", p.stdout)
        data = json.loads(p.stdout)
        expected_keys = {"phase", "privateBytes", "privateSha256"}
        if phase in {"native-observed", "native-shape-held", "source-metadata"}:
            expected_keys.add("nativeMetadata")
            self.assertEqual(len(data["nativeMetadata"]), 5)
            self.assertTrue(all(type(x) is bool for x in data["nativeMetadata"].values()))
        self.assertEqual(set(data), expected_keys)
        self.assertEqual(data["phase"], phase)
        return data

    def test_real_cli_no_clobber_digest_only_and_private_output(self):
        meta = self.cli_result(expected=0, phase="native-observed")
        artifact = self.output.read_bytes()
        self.assertEqual(meta["privateBytes"], len(artifact))
        self.assertEqual(meta["privateSha256"], sha(artifact))
        self.assertEqual(self.output.stat().st_mode & 0o777, 0o400)
        value = json.loads(artifact)
        self.assertIs(value["authority"], False)
        self.assertEqual(value["manifestSha256"], self.pin)
        self.assertEqual(value["result"]["custody"], "retained-member-bytes-verified")
        self.assertNotIn(b"EXCLUDED BODY", artifact)
        self.member.unlink()
        self.cli_result(expected=6, phase="private-output-rejected")
        self.assertEqual(self.output.read_bytes(), artifact)
        self.assertEqual(set(p.name for p in self.folder.iterdir()), {"manifest.json", "neutral.json"})

    def test_held_shape_evidence_private_and_status_only(self):
        self.install_fixture(self.bytes.replace(b"</chapter>", b"</chapter><section>NOT ROOT</section>"))
        meta = self.cli_result(expected=3, phase="native-shape-held")
        data = self.output.read_bytes()
        self.assertEqual(meta["privateSha256"], sha(data))
        self.assertNotIn(b"NOT ROOT", data)
        self.assertIn(b"unknown-title-child", data)
        self.assertNotIn(b"rootPresentationSha256", data)

    def test_manifest_canonical_wrong_hash_and_bad_profile_have_no_artifact(self):
        self.cli_result(expected=4, phase="manifest-rejected", pin="0"*64)
        raw = self.manifest.read_bytes()
        for mutated in (raw + b"\n", raw[:-1] + b',"titleNumber":9}',
                        raw.replace(b'"memberCrc32":"', b'"memberCrc32":"0')):
            self.manifest.write_bytes(mutated)
            self.cli_result(expected=4, phase="manifest-rejected", pin=sha(mutated))
        self.install_fixture()
        val = json.loads(self.manifest.read_bytes())
        val["edition"], val["publicationName"] = "pl-120-12not12", "Online@120-12not12"
        self.manifest.write_bytes(wire(val))
        self.cli_result(expected=7, phase="scope-rejected", pin=sha(self.manifest.read_bytes()))
        self.assertFalse(self.output.exists())

    def test_output_must_be_private_and_unsigned_source_fails_without_artifact(self):
        open_dir = self.folder / "not-private"
        open_dir.mkdir(mode=0o755)
        self.cli_result(expected=6, phase="private-output-rejected", output=open_dir / "neutral.json")
        self.member.write_bytes(b"x" * len(self.bytes))
        meta = self.cli_result(expected=5, phase="retained-member-rejected")
        self.assertEqual(meta["privateBytes"], 0)
        self.assertIsNone(meta["privateSha256"])
        self.assertFalse(self.output.exists())


    def test_authenticated_metadata_only_reports_boolean_outcomes(self):
        changed = self.bytes.replace(b'value="9">9', b'value="9">Title 8 PUBLICATION SECRET')
        self.install_fixture(changed)
        data = self.cli_result(expected=3, phase="source-metadata")
        self.assertEqual((data["privateBytes"], data["privateSha256"]), (0, None))
        self.assertEqual({k for k, v in data["nativeMetadata"].items() if not v}, {"titleNumDisplayMatches"})
        self.assertNotIn(b"PUBLICATION SECRET", wire(data))
        self.assertFalse(self.output.exists())
        self.member.write_bytes(changed.replace(b"PUBLICATION", b"SUBSTITUTED"))
        refused = self.cli_result(expected=5, phase="retained-member-rejected")
        self.assertNotIn("nativeMetadata", refused)

    def test_structural_metadata_rejection_does_not_invent_comparison_booleans(self):
        mutations = (
            (b"<docNumber>9</docNumber>", b"<docNumber>9</docNumber><docNumber>9</docNumber>"),
            (b"<docNumber>9</docNumber>", b'<docNumber role="invented">9</docNumber>'),
            (b"<dc:title>", b'<dc:title id="invented">'),
            (b"<docNumber>9</docNumber>", b"<docNumber><num>9</num></docNumber>"),
        )
        for old, new in mutations:
            with self.subTest(new=new):
                self.install_fixture(self.bytes.replace(old, new))
                data = self.cli_result(expected=3, phase="source-metadata-structure")
                self.assertEqual((data["privateBytes"], data["privateSha256"]), (0, None))
                self.assertNotIn("nativeMetadata", data)
                self.assertFalse(self.output.exists())

    def test_injected_postlink_directory_fsync_failure_leaves_no_output(self):
        original_fsync = os.fsync
        failed = []

        def fail_after_link(fd):
            if stat.S_ISDIR(os.fstat(fd).st_mode) and not failed:
                self.assertTrue(self.output.exists())
                failed.append(True)
                raise OSError("INVENTED RAW FAILURE MUST NOT LEAK")
            original_fsync(fd)

        class Capture:
            def __init__(self):
                self.buffer = io.BytesIO()

        capture = Capture()
        with patch("observe_title_root.os.fsync", side_effect=fail_after_link), patch("sys.stdout", capture):
            code = run_retained_cli([str(self.manifest), self.pin, str(self.member), str(self.output)])
        self.assertEqual(code, 6)
        self.assertEqual(json.loads(capture.buffer.getvalue()),
                         {"phase": "private-output-rejected", "privateBytes": 0, "privateSha256": None})
        self.assertEqual(failed, [True])
        self.assertFalse(self.output.exists())
        self.assertEqual(set(p.name for p in self.folder.iterdir()), {"manifest.json", "member.xml"})

    def test_owned_anonymous_link_does_not_remove_late_collision_or_replacement(self):
        original_link = os.link
        for replacing in (False, True):
            with self.subTest(replacing=replacing):
                sink = PrivateOutput(self.output)
                alternate = self.folder / "unrelated.json"
                alternate.write_bytes(b"unrelated content")

                def collide(src, dst, **kw):
                    self.assertRegex(src, r"^/proc/self/fd/[0-9]+$")
                    self.assertEqual(len(list(self.folder.iterdir())), 3)
                    if replacing:
                        original_link(src, dst, **kw)
                        os.replace(alternate, self.output)
                    else:
                        os.replace(alternate, self.output)
                        original_link(src, dst, **kw)

                try:
                    with patch("observe_title_root.os.link", side_effect=collide), self.assertRaises((OSError, ValueError)):
                        sink.install(b"owned result")
                    self.assertEqual(self.output.read_bytes(), b"unrelated content")
                finally:
                    sink.close()
                    self.output.unlink()


class MetadataStructureDiagnosticTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "retained.xml"

    def observe(self, raw, **updates):
        raw = raw.encode() if isinstance(raw, str) else raw
        self.path.write_bytes(raw)
        pins = dict(member="usc09.xml", member_bytes=len(raw), member_sha256=sha(raw),
                    member_crc32=zlib.crc32(raw), edition_key="pl-120-12", publication_literal="Online@120-12",
                    title_number=9, title_id=ident(9), title_identifier="/us/usc/t9")
        pins.update(updates)
        return diagnose_retained_title_metadata(self.path, **pins)

    def test_plain_native_metadata_no_title_heading_notes_or_values(self):
        result = self.observe(source(9, "120-12"))
        self.assertEqual(result["phase"], "metadata-structure-observed")
        receipt = result["privateDiagnostic"]
        self.assertEqual(receipt["knownLiterals"], {"docNumberMatches": True, "publicationMatches": True})
        self.assertEqual([r["name"][1] for r in receipt["direct"]], ["title", "docNumber", "docPublicationName"])
        self.assertEqual([r["slot"] for r in receipt["direct"]], [0, 1, 2])
        self.assertEqual(receipt["classes"], {})
        for hidden in ("EXCLUDED BODY SECRET", "Not title text", "Literal title", "Before", "Online@120-12"):
            self.assertNotIn(hidden.encode(), wire(result))

    def test_all_metadata_structures_reported_without_values_or_early_abort(self):
        metadata = (
            '<dc:title><nested id="DO NOT LEAK A">SECRET TITLE TEXT</nested></dc:title>'
            '<docNumber class="DO NOT LEAK B">9</docNumber>'
            '<docNumber><tag>DO NOT LEAK C</tag></docNumber>'
            '<other xmlns:x="urn:sample" x:identifier="DO NOT LEAK D">'
            '<dc:title id="DO NOT LEAK E">DO NOT LEAK F</dc:title>'
            '<docPublicationName>DO NOT LEAK G</docPublicationName></other>'
            '<docPublicationName>Online@120-12</docPublicationName>'
        )
        raw = re.sub(r"<meta>.*?</meta>", f"<meta>{metadata}</meta>", source(9, "120-12"))
        result = self.observe(raw)
        self.assertEqual(result["phase"], "metadata-structure-observed")
        receipt = result["privateDiagnostic"]
        self.assertEqual(receipt["knownLiterals"], {"publicationMatches": True})
        rows = receipt["direct"]
        self.assertEqual([(r["occurrences"], r["directChildren"], r["descendants"]) for r in rows],
                         [(1, 1, 1), (2, 0, 0), (2, 1, 1), (1, 2, 2), (1, 0, 0)])
        self.assertEqual([r["name"][1] for r in rows[:3]], ["title", "docNumber", "docNumber"])
        self.assertIsInstance(rows[3]["name"][1], dict)
        self.assertEqual(rows[-1]["name"][1], "docPublicationName")
        self.assertEqual(rows[1]["attributeNames"], [["", "class"]])
        self.assertTrue(all(isinstance(part, dict) for part in rows[3]["attributeNames"][0]))
        self.assertEqual(receipt["classes"], {
            "identity-attribute-in-metadata": 3,
            "descendant-in-known-leaf": 2,
            "attributed-known-direct-leaf": 1,
            "duplicate-known-direct-leaf": 1,
            "nested-dc-title": 1,
            "nested-native-metadata-name": 1,
        })
        self.assertTrue(all(isinstance(x["name"][1], dict) for x in receipt["nestedRelevant"][:2]))
        self.assertEqual([x["name"][1] for x in receipt["nestedRelevant"][2:]], ["title", "docPublicationName"])
        self.assertNotIn(b"urn:sample", wire(result))
        self.assertNotIn(b"DO NOT LEAK", wire(result))
        self.assertNotIn(b"SECRET TITLE TEXT", wire(result))
        self.assertNotIn(b"EXCLUDED BODY SECRET", wire(result))

    def test_boolean_independently_false_only_for_comparable_known_leaf(self):
        raw = source(9, "120-12").replace("<docNumber>9", "<docNumber> 08")
        result = self.observe(raw)["privateDiagnostic"]
        self.assertEqual(result["knownLiterals"], {"docNumberMatches": False, "publicationMatches": True})
        self.assertNotIn(b'" 08"', wire(result))

    def test_unknown_qname_components_are_never_raw_and_have_stable_shape_tokens(self):
        extra = (
            '<one:SensitiveElementSecret xmlns:one="https://example.invalid/SensitiveNsSecret"'
            ' one:SensitiveAttrSecret="HiddenAttributeValueSecret"/>'
            '<two:SensitiveElementSecret xmlns:two="https://example.invalid/SensitiveNsSecret"'
            ' two:SensitiveAttrSecret="DifferentAttributeValueSecret"/>'
            '<SensitiveElementSecret SensitiveAttrSecret="HiddenPlainAttrValueSecret"/>'
        )
        fixture = source(9, "120-12").replace("</meta>", extra + "</meta>")
        result = self.observe(fixture)
        receipt = result["privateDiagnostic"]
        self.assertEqual(receipt["schema"], "usct.private-title-metadata-structure/v2")
        first, second, native = receipt["direct"][-3:]
        self.assertEqual(first["name"], second["name"])
        self.assertEqual(first["attributeNames"], second["attributeNames"])
        self.assertEqual((first["occurrences"], second["occurrences"], native["occurrences"]), (2, 2, 1))
        self.assertIsInstance(first["name"][0], dict)
        self.assertIsInstance(first["name"][1], dict)
        self.assertIsInstance(native["name"][1], dict)
        self.assertNotEqual(first["name"][0]["sha256"], first["attributeNames"][0][0]["sha256"])
        self.assertEqual(first["name"][1]["utf8Bytes"], len("SensitiveElementSecret"))
        for text in (b"SensitiveNsSecret", b"SensitiveElementSecret", b"SensitiveAttrSecret",
                     b"HiddenAttributeValueSecret", b"DifferentAttributeValueSecret", b"HiddenPlainAttrValueSecret"):
            self.assertNotIn(text, wire(result))

    def test_property_role_diagnostic_classifies_only_leaf_as_inert(self):
        base = source(9, "120-12")
        shape = (
            '<property role="SECRET ROLE LABEL">SECRET PROPERTY TEXT</property>'
            '<property role="x"><num>SECRET NESTED TEXT</num></property>'
            '<property xmlns:q="urn:hidden" q:role="SECRET ALIAS VALUE"/>'
        )
        diag = self.observe(base.replace("</meta>", shape + "</meta>"))["privateDiagnostic"]
        good, nested, alias = diag["direct"][-3:]
        self.assertEqual(good["attributeNames"], [["", "role"]])
        self.assertEqual(good["classes"], ["inert-native-property-role-leaf"])
        self.assertEqual(good["descendants"], 0)
        self.assertEqual(set(nested["classes"]), {"identity-attribute-in-metadata", "descendant-in-known-leaf"})
        self.assertEqual(alias["classes"], ["identity-attribute-in-metadata"])
        self.assertEqual(diag["classes"], {"inert-native-property-role-leaf": 1,
                                          "identity-attribute-in-metadata": 2,
                                          "descendant-in-known-leaf": 1})
        self.assertNotIn(b"SECRET", wire(diag))
        self.assertNotIn(b"urn:hidden", wire(diag))
        self.assertEqual(diag["knownLiterals"], {"docNumberMatches": True, "publicationMatches": True})

    def test_attributed_unique_known_fields_are_structural_not_comparable(self):
        base = source(9, "120-12")
        raw = base.replace("<docNumber>", '<docNumber class="HIDDEN CLASS">')
        raw = raw.replace("<docPublicationName>", '<docPublicationName xml:lang="HIDDEN LANGUAGE">')
        diag = self.observe(raw)["privateDiagnostic"]
        self.assertEqual(diag["knownLiterals"], {})
        self.assertEqual(diag["classes"], {"attributed-known-direct-leaf": 2})
        self.assertEqual(diag["direct"][1]["attributeNames"], [["", "class"]])
        self.assertEqual(diag["direct"][2]["attributeNames"], [["http://www.w3.org/XML/1998/namespace", "lang"]])
        self.assertNotIn(b"HIDDEN", wire(diag))
        qualified = base.replace("<docNumber>", '<docNumber xmlns:q="urn:invented" q:identifier="/us/usc/t8">')
        diag = self.observe(qualified)["privateDiagnostic"]
        self.assertEqual(diag["knownLiterals"], {"publicationMatches": True})
        self.assertEqual(diag["classes"], {"attributed-known-direct-leaf": 1})
        self.assertNotIn(b"/us/usc/t8", wire(diag))
        self.assertNotIn(b"urn:invented", wire(diag))

    def test_reject_parser_custody_and_scope_without_metadata_evidence(self):
        clean = source(9, "120-12")
        cases = (
            (clean + "<unknown", {}, "member-or-xml-rejected"),
            (clean + "<unknown", {"member_sha256": "a"*64}, "retained-member-rejected"),
            (clean, {"member_crc32": 0}, "retained-member-rejected"),
            (clean.replace(ident(9), ident(8)), {}, "source-title-identity"),
            (clean, {"title_identifier": "/us/usc/t8"}, "scope-rejected"),
        )
        for raw, updates, phase in cases:
            with self.subTest(phase=phase):
                self.assertEqual(self.observe(raw, **updates), {"phase": phase, "privateDiagnostic": None})

    def test_bounded_metadata_shape_refuses_rather_than_truncates(self):
        clean = source(9, "120-12").replace("</meta>", "<unknown/>"*128 + "</meta>")
        self.assertEqual(self.observe(clean), {"phase": "source-resource", "privateDiagnostic": None})
