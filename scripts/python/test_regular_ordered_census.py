"""Literal independent expectations for pinned regular-title census; no real corpus."""
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
import zipfile
import zlib

from regular_ordered_census import verify_regular_ordered_census

U = 'http://xml.house.gov/schemas/uslm/1.0'
D = 'http://purl.org/dc/elements/1.1/'
PREFIX = '/us/usc/t54'
EDITION = 'Online@119-162not155'
A = 'id00000000-0000-0000-0000-000000000001'
B = 'id00000000-0000-0000-0000-000000000002'
C = 'id00000000-0000-0000-0000-000000000003'


def h(raw):
    return hashlib.sha256(raw).hexdigest()


def j(value):
    return json.dumps(value, ensure_ascii=True, separators=(',', ':')).encode('ascii')


def dh(domain, value):
    return h(domain + b'\0' + j(value))


def fixture():
    text = f'''<?xml version="1.0" encoding="UTF-8"?>
<?xml-stylesheet type="text/css" href="usctitle.css"?>
<uscDoc xmlns="{U}" xmlns:dc="{D}" identifier="{PREFIX}">
 <meta><docNumber>54</docNumber><docPublicationName>{EDITION}</docPublicationName></meta>
 <main><title identifier="{PREFIX}"><num value="54">54</num><heading>Invented</heading>
  <chapter identifier="{PREFIX}/ch1"><num value="1">1</num>
   <section id="{A}" identifier="{PREFIX}/s1"><num value="1">1</num><content><p>Invented</p></content><notes><section id="{C}" identifier="{PREFIX}/s99"/></notes></section>
   <section id="{B}" identifier="{PREFIX}/s2" status="repealed"><num value="2">2</num></section>
  </chapter>
 </title></main>
</uscDoc>'''.encode()
    ancestor = [[U+' uscDoc',0,PREFIX,None], [U+' main',1,None,None],
                [U+' title',0,PREFIX,None], [U+' chapter',2,PREFIX+'/ch1',None]]
    rows=[]
    for slot,pid,s,status,role in ((1,A,'1','active','ordinary-flat'),(2,B,'2','repealed','unsupported')):
        locator=PREFIX+'/s'+s
        rows.append([2,slot-1,'native',dh(b'usct-native-owner-id-v1',pid),
                     dh(b'usct-native-locator-v1',locator),status,
                     dh(b'usct-large-coordinate-v1',ancestor+[[U+' section',slot,locator,pid]]),role])
    return text,rows


def run(raw, rows, *, member='usc54.xml', edition=EDITION, wrong_prior=False, wrong_member=False, wrong_archive=False, wrong_crc=False):
    roster=b''.join(j(row)+b'\n' for row in rows)
    with tempfile.TemporaryDirectory() as directory:
        path=Path(directory)/'invented.zip'
        with zipfile.ZipFile(path,'x',compression=zipfile.ZIP_DEFLATED) as stream:
            stream.writestr(member,raw)
            stream.writestr('usc01.xml',b'invented control')
        archive=path.read_bytes()
        return verify_regular_ordered_census(path, archive_bytes=len(archive), archive_sha256="0"*64 if wrong_archive else h(archive),
            archive_entries=2, member=member, member_bytes=len(raw), member_sha256='0'*64 if wrong_member else h(raw),
            member_crc32='00000000' if wrong_crc else f'{zlib.crc32(raw):08x}',edition=edition, expected_roster=roster,
            expected_roster_sha256='0'*64 if wrong_prior else h(roster))


class Test(unittest.TestCase):
    def test_exact_roster_and_coordinates(self):
        raw,rows=fixture();out=run(raw,rows)
        self.assertEqual(out['nativeOwners'],2)
        self.assertEqual(out['publisherStatuses'],{'active':1,'repealed':1})
        for name,domain_prefix,values in (('orderedIdentitySha256',b'usct-identity-census-v1', [r[:6] for r in rows]),
                                           ('nativeCoordinatesSha256',b'usct-coordinates-v1',[r[6] for r in rows])):
            data=[j(item) for item in values]
            self.assertEqual(out[name],h(domain_prefix+b'\0'+b''.join(len(item).to_bytes(4,'big')+item for item in data)))
        for flag in ('originalMemberEofVerified','independentMembershipStatusChecked','independentPhysicalOrderChecked'):
            self.assertIs(out[flag],True)
        for flag in ('roleAuthority','routeAuthority','searchAuthority','releaseEligible'):
            self.assertIs(out[flag],False)
        self.assertNotIn(A,json.dumps(out));self.assertNotIn('Invented',json.dumps(out))

    def test_repinning_changed_source_or_roster_does_not_authorize_wrong_membership(self):
        raw,rows=fixture()
        for changed in (raw.replace(A.encode(),C.encode()),raw.replace(b'status="repealed"',b'status="omitted"'),
                        raw.replace(b'<num value="1">1</num>\n   <section',b'<heading>new slot</heading><num value="1">1</num>\n   <section'),
                        raw.replace(b'identifier="/us/usc/t54/s2"',b'identifier="/us/usc/t54/s3"')):
            with self.subTest(changed=h(changed)), self.assertRaises(ValueError):run(changed,rows)
        with self.assertRaises(ValueError):run(raw,list(reversed(rows)))
        with self.assertRaises(ValueError):run(raw,rows[:1])
        changed=[r.copy() for r in rows];changed[1][6]='0'*64
        with self.assertRaises(ValueError):run(raw,changed)

    def test_envelope_and_source_custody(self):
        raw,rows=fixture()
        for changed in (raw.replace(b'119-162not155',b'119-162'),raw.replace(b'<docNumber>54',b'<docNumber>53'),
                        raw.replace(b'<main>',b'<main><title/>'),raw.replace(b'<chapter ',b'<foreign ').replace(b'</chapter>',b'</foreign>'),
                        raw.replace(b'/us/usc/t54/ch1',b'/us/usc/t53/ch1'), raw[:-1] + b'!'):
            with self.subTest(changed=h(changed)),self.assertRaises(ValueError):run(changed,rows)
        with self.assertRaises(ValueError):run(raw,rows,wrong_member=True)
        with self.assertRaises(ValueError):run(raw,rows,wrong_prior=True)
        with self.assertRaises(ValueError):run(raw,rows,wrong_archive=True)
        with self.assertRaises(ValueError):run(raw,rows,wrong_crc=True)
        with self.assertRaises(ValueError):run(raw,rows,member='usc54A.xml')

    def test_metadata_alias_or_nested_envelope_rejected_even_with_same_roster(self):
        raw,rows=fixture()
        for changed in (raw.replace(b'<meta>',b'<meta dc:id="shadow">'),
                        raw.replace(b'<docNumber>',b'<docNumber dc:status="repealed">'),
                        raw.replace(b'<meta>',b'<meta><title identifier="/us/usc/t1"/>'),
                        raw.replace(b'<meta>',b'<meta><main/>')):
            with self.subTest(changed=h(changed)),self.assertRaises(ValueError):run(changed,rows)

    def test_declared_encoding_must_match_utf8_bytes(self):
        raw,rows=fixture()
        for declared in (b'UTF-16',b'not-an-encoding',b'ISO-8859-1'):
            changed=raw.replace(b'encoding="UTF-8"',b'encoding="'+declared+b'"')
            with self.subTest(declared=declared),self.assertRaises(ValueError):run(changed,rows)

    def test_bomless_utf16_must_not_reach_xml_autodetection(self):
        raw,rows=fixture()
        text=raw.decode('utf-8')
        for endian in ('le','be'):
            encoding='utf-16'+endian
            for declared in (True,False):
                xml=text.replace('UTF-8',encoding.upper()) if declared else text.replace(' encoding="UTF-8"','')
                changed=xml.encode(encoding)
                with self.subTest(encoding=encoding,declared=declared),self.assertRaisesRegex(ValueError,'^census-xml-encoding$'):
                    run(changed,rows)

    def test_utf8_spelling_and_bom_preserve_exact_census(self):
        raw,rows=fixture()
        original=run(raw,rows)
        for changed in (raw.replace(b'UTF-8',b'utf-8'),b'\xef\xbb\xbf'+raw):
            with self.subTest(changed=h(changed)):
                observed=run(changed,rows)
                for name in ('nativeOwners','publisherStatuses','orderedIdentitySha256','nativeCoordinatesSha256'):
                    self.assertEqual(observed[name],original[name])
                self.assertTrue(observed['independentMembershipStatusChecked'])
                self.assertTrue(observed['independentPhysicalOrderChecked'])
                self.assertFalse(observed['releaseEligible'])

    def test_unsafe_or_ambiguous_owner_geometry(self):
        raw,rows=fixture()
        for changed in (raw.replace(B.encode(),A.encode()),raw.replace(b'id="'+A.encode()+b'"',b'dc:id="'+A.encode()+b'"'),
                        raw.replace(b'<chapter ',b'<chapter dc:id="shadow" '),
                        raw.replace(b'<section id="'+A.encode(),b'<section status="unknown" id="'+A.encode()),
                        raw.replace(b'<uscDoc',b'<!DOCTYPE uscDoc [<!ENTITY x "invented">]><uscDoc')):
            with self.subTest(changed=h(changed)),self.assertRaises(ValueError):run(changed,rows)

if __name__=='__main__':unittest.main()
