"""Pin the XML split-bracket case separately from rendered navigation tests."""
import hashlib
import importlib.util
from pathlib import Path
import tempfile
import unittest
import zipfile

SPEC = importlib.util.spec_from_file_location(
    "generate_chapter_headings", Path(__file__).resolve().parents[1] / "generate-chapter-headings.py"
)
assert SPEC is not None and SPEC.loader is not None
GENERATOR = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(GENERATOR)

XML = """<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0">
<main><title identifier="/us/usc/t18"><part identifier="/us/usc/t18/ptI">
  <chapter identifier="/us/usc/t18/ptI/ch47"><num value="47">CHAPTER 47—</num>
    <heading>FRAUD AND FALSE STATEMENTS</heading>
    <section><note><quotedContent><chapter><num value="47">CHAPTER 47</num>
      <heading>QUOTED DECOY</heading></chapter></quotedContent></note></section>
  </chapter>
  <chapter identifier="/us/usc/t18/ptI/ch231"><num value="231">[CHAPTER 231—</num>
    <heading>REPEALED]</heading></chapter>
  <chapter identifier="/us/usc/t18/ptI/ch232"><num value="232">CHAPTER 232—</num>
    <heading>REPEALED]</heading></chapter>
  <chapter identifier="/us/usc/t18/ptI/ch233"><num value="233">[CHAPTER 233—</num>
    <heading>REPEALED</heading></chapter>
  <chapter identifier="/us/usc/t18/ptI/ch234"><num value="234">CHAPTER 234—</num>
    <heading>FIRST OWNER</heading></chapter>
</part><part identifier="/us/usc/t18/ptII">
  <chapter identifier="/us/usc/t18/ptII/ch234"><num value="234">CHAPTER 234—</num>
    <heading>SECOND OWNER</heading></chapter>
  <chapter identifier="/us/usc/t18/ptII/ch235"><num value="236">CHAPTER 236—</num>
    <heading>WRONG OWNER</heading></chapter>
  <chapter><num>CHAPTERS 240 THROUGH 249—</num><heading>RESERVED</heading></chapter>
</part></title></main></uscDoc>""".encode()


class ChapterHeadingSourceTests(unittest.TestCase):
    def test_reads_only_unique_direct_chapter_owners(self):
        headings, holds = GENERATOR.read_title(XML, "18")
        self.assertEqual(headings, {
            "231": {"label": "REPEALED", "bracketed": True},
            "47": "FRAUD AND FALSE STATEMENTS",
        })
        self.assertEqual({h["number"]: h["reason"] for h in holds}, {
            "232": "no-safe-heading", "233": "no-safe-heading", "234": "ambiguous-owner",
            "236": "no-safe-heading", "": "not-a-single-collected-chapter-key",
        })
        with self.assertRaisesRegex(ValueError, "Title 19 root"):
            GENERATOR.read_title(XML, "19")

    def test_rejects_unpinned_or_incomplete_archive(self):
        with tempfile.TemporaryDirectory() as tmp:
            archive = Path(tmp) / "test.zip"
            with zipfile.ZipFile(archive, "w") as zf:
                zf.writestr("usc18.xml", XML)
            with self.assertRaisesRegex(ValueError, "archive digest"):
                GENERATOR.read_headings(archive, "0" * 64)
            with self.assertRaisesRegex(ValueError, "archive inventory"):
                GENERATOR.read_headings(archive, hashlib.sha256(archive.read_bytes()).hexdigest())


if __name__ == "__main__":
    unittest.main()
