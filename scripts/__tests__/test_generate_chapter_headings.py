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
<main><title identifier="/us/usc/t18"><part>
  <chapter identifier="/us/usc/t18/ptI/ch47"><num value="47">CHAPTER 47—</num>
    <heading>FRAUD AND FALSE STATEMENTS</heading></chapter>
  <chapter identifier="/us/usc/t18/ptI/ch231"><num value="231">[CHAPTER 231—</num>
    <heading>REPEALED]</heading></chapter>
  <chapter identifier="/us/usc/t18/ptI/ch232"><num value="232">CHAPTER 232—</num>
    <heading>REPEALED]</heading></chapter>
  <chapter identifier="/us/usc/t18/ptI/ch233"><num value="233">[CHAPTER 233—</num>
    <heading>REPEALED</heading></chapter>
</part></title></main></uscDoc>""".encode()


class ChapterHeadingSourceTests(unittest.TestCase):
    def test_reads_split_bracket_and_withholds_unbalanced_labels(self):
        with tempfile.TemporaryDirectory() as tmp:
            archive = Path(tmp) / "test.zip"
            with zipfile.ZipFile(archive, "w") as zf:
                zf.writestr("usc18.xml", XML)
            archive_sha = hashlib.sha256(archive.read_bytes()).hexdigest()
            member_sha = hashlib.sha256(XML).hexdigest()
            self.assertEqual(GENERATOR.read_headings(archive, archive_sha, member_sha), {
                "231": {"label": "REPEALED", "bracketed": True},
                "47": "FRAUD AND FALSE STATEMENTS",
            })
            with self.assertRaisesRegex(ValueError, "XML digest"):
                GENERATOR.read_headings(archive, archive_sha, "0" * 64)


if __name__ == "__main__":
    unittest.main()
