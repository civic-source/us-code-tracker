import hashlib
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile
import zlib

from appendix_notice_census import _observe, read_appendix_notice_census

EDITION="Online@119-162not155"
EXPECTED_DTO="5defd8d422d341a51e5b93c19e3f43d16fbec0aff67e4cba76925e4912dd7aea"


VALID=b'''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<?xml-stylesheet type="text/css" href="usctitle.css"?>
<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"
        xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/"
        xmlns:q="urn:invented">
<meta><dc:title>Title 50 Appendix</dc:title><dc:type>USCTitleAppendix</dc:type><docNumber>50a</docNumber>
<docPublicationName>Online@119-162not155</docPublicationName><property role="is-positive-law">no</property>
<dc:publisher>OLRC</dc:publisher><dcterms:created>invented timestamp</dcterms:created><dc:creator>invented fixture</dc:creator></meta>
<appendix><num value="50a">invented label</num><heading>invented heading</heading>
<note topic="miscellaneous"><p>invented first paragraph</p></note>
<notes type="uscNote"><note topic="miscellaneous"><p>invented second paragraph</p></note></notes>
</appendix></uscDoc>'''


def pin(raw):
    return ("usc50A.xml",len(raw),f"{zlib.crc32(raw):08x}",hashlib.sha256(raw).hexdigest(),EDITION)


def candidate(raw=VALID):
    return _observe(raw,pin(raw))


class Tests(unittest.TestCase):
    def test_invented_notice_zero_and_distinct_digests(self):
        got=candidate()
        self.assertEqual((got["ownerCount"],got["owners"],got["noticeParagraphCount"]),(0,[],2))
        self.assertNotIn("invented",str(got))
        self.assertEqual(got["sourceDtoSha256"],"5defd8d422d341a51e5b93c19e3f43d16fbec0aff67e4cba76925e4912dd7aea")
        self.assertEqual(len({got[k] for k in ("sourceDtoSha256","noticeSha256","censusSha256")}),3)

    def test_missing_extra_native_foreign_hidden_owner_and_attribute(self):
        extra=b'<p>extra</p>'
        for raw in (VALID.replace(b'<p>invented first paragraph</p>',b''),
                    VALID.replace(b'</note>',extra+b'</note>',1),
                    VALID.replace(b'</appendix>',b'<section/></appendix>'),
                    VALID.replace(b'</appendix>',b'<q:section/></appendix>'),
                    VALID.replace(b'<p>invented first paragraph',b'<p><q:courtRule/>invented first paragraph'),
                    VALID.replace(b'<p>invented first paragraph',b'<p q:id="x">invented first paragraph'),
                    VALID.replace(b'<uscDoc ',b'<uscDoc id="x" '),
                    VALID.replace(b'<dcterms:created>',b'<dcterms:created><section/>')):
            with self.subTest(raw=raw[-100:]),self.assertRaises(ValueError):
                candidate(raw)

    def test_real_held_invented_zip_parity_and_detached_pins(self):
        with tempfile.TemporaryDirectory() as temp:
            archive = Path(temp) / "invented.zip"
            with zipfile.ZipFile(archive,"x",compression=zipfile.ZIP_DEFLATED) as z:
                z.writestr("usc50A.xml",VALID)
                z.writestr("usc49.xml",b"not selected")
            src = archive.read_bytes()
            _,width,crc,member_sha,_ = pin(VALID)
            inputs = dict(archive_bytes=len(src),archive_sha256=hashlib.sha256(src).hexdigest(),
                          archive_entries=2,edition=EDITION,member_bytes=width,member_crc32=crc,
                          member_sha256=member_sha,expected_source_dto_sha256=EXPECTED_DTO)
            facts=read_appendix_notice_census(archive,**inputs)
            self.assertTrue(facts["originalMemberEofVerified"])
            self.assertIs(facts["releaseEligible"],False)
            self.assertEqual(facts["ownerCount"],0)
            for replace,reason in (({"expected_source_dto_sha256":"0"*64},"notice-detached-literal-parity"),
                                   ({"archive_sha256":"0"*64},"Archive byte pin"),
                                   ({"member_sha256":"0"*64},"Member byte pin")):
                with self.subTest(replace=replace),self.assertRaisesRegex(ValueError,reason):
                    read_appendix_notice_census(archive,**dict(inputs,**replace))

            def late_hold(raw, member):
                output=_observe(raw,member)
                current=archive.stat()
                os.utime(archive, ns=(current.st_atime_ns,current.st_mtime_ns + 1))
                return output

            with patch("appendix_notice_census._observe",side_effect=late_hold):
                with self.assertRaisesRegex(ValueError,"Archive .*pin|changed"):
                    read_appendix_notice_census(archive,**inputs)

    def test_wrong_scope_bytes_and_declaration(self):
        good=pin(VALID)
        for changed in (("usc50.xml",*good[1:]),(*good[:-1],"Online@119-162"),
                        (*good[:2],"00000000",*good[3:])):
            with self.assertRaises(ValueError):
                _observe(VALID,changed)
        for raw in (VALID.replace(b'119-162not155',b'119-162'),VALID.replace(b'UTF-8',b'ISO-8859-1'),
                    VALID.replace(b' encoding',b' '+b' '*260+b'encoding'),b'<!DOCTYPE uscDoc>'+VALID,
                    VALID.replace(b'</appendix>',b'<?xml-stylesheet type="text/css" href="usctitle.css"?></appendix>')):
            with self.assertRaises(ValueError):
                candidate(raw)


if __name__=="__main__":
    unittest.main()
