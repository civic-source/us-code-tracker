"""Invented inputs only, exercising bounded independent streaming custody."""
import io
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile
import zlib

from regular_ordered_census import verify_regular_ordered_census
from regular_streaming_census import _observe, _Roster, verify_regular_streaming_census
from test_regular_ordered_census import A, B, C, D, EDITION, PREFIX, U, dh, fixture, h, j


def roster_wire(rows):
    return b''.join(j(row)+b'\n' for row in rows)


class ShortRead(io.BytesIO):
    def __init__(self, raw, step):
        super().__init__(raw)
        self.step=step
    def read(self, size=-1):
        if not 1<=size<=65536: raise AssertionError('unbounded-read')
        return super().read(min(size,self.step))


def public(raw, rows, *, step=13, roster=None, wrong_pin=None, compare_small=False, late_outer=False,
           member='usc54.xml', edition=EDITION, roster_width=None):
    expected=roster_wire(rows) if roster is None else roster
    with tempfile.TemporaryDirectory() as directory:
        path=Path(directory)/'invented.zip'
        with zipfile.ZipFile(path,'x',compression=zipfile.ZIP_DEFLATED) as archive:
            archive.writestr(member,raw)
            archive.writestr('usc01.xml',b'invented control')
        packed=path.read_bytes()
        base=dict(archive_bytes=len(packed),archive_sha256=h(packed),archive_entries=2,member=member,
                  member_bytes=len(raw),member_sha256=h(raw),member_crc32=f'{zlib.crc32(raw):08x}',edition=edition,
                  expected_roster_sha256=h(expected))
        if wrong_pin is not None:base[wrong_pin]='0'*(8 if wrong_pin=='member_crc32' else 64)
        class LateWrite(ShortRead):
            def read(self,size=-1):
                value=super().read(size)
                if not value:
                    with path.open('ab') as stream: stream.write(b'changed only invented archive')
                return value
        stream=(LateWrite if late_outer else ShortRead)(expected,step)
        result=verify_regular_streaming_census(path,expected_roster=stream,
                   expected_roster_bytes=len(expected) if roster_width is None else roster_width,**base)
        if compare_small:
            if result!=verify_regular_ordered_census(path,expected_roster=expected,**base):
                raise AssertionError('receipt-parity')
        return result


def many_rows(count):
    ancestor=[[U+' uscDoc',0,PREFIX,None],[U+' main',1,None,None],
              [U+' title',0,PREFIX,None],[U+' chapter',2,PREFIX+'/ch1',None]]
    parts=[f'<uscDoc xmlns="{U}"><meta><docNumber>54</docNumber><docPublicationName>{EDITION}</docPublicationName></meta>'
           f'<main><title identifier="{PREFIX}"><num value="54">54</num><heading>Invented</heading>'
           f'<chapter identifier="{PREFIX}/ch1"><num value="1">1</num>']
    parts[0]=parts[0].replace(f'<uscDoc xmlns="{U}">',f'<uscDoc xmlns="{U}" identifier="{PREFIX}">')
    rows=[]
    for i in range(count):
        pid=f'id00000000-0000-0000-0000-{i+1:012x}';locator=PREFIX+'/s'+str(i+1)
        parts.append(f'<section id="{pid}" identifier="{locator}"><num value="{i+1}">{i+1}</num></section>')
        rows.append([2,i,'native',dh(b'usct-native-owner-id-v1',pid),dh(b'usct-native-locator-v1',locator),'active',
                   dh(b'usct-large-coordinate-v1',ancestor+[[U+' section',i+1,locator,pid]]),'ordinary-flat'])
    parts.append('</chapter></title></main></uscDoc>')
    return ''.join(parts).encode(),rows


class Test(unittest.TestCase):
    def test_small_public_receipt_equivalence(self):
        raw,rows=fixture()
        for value in (raw,b'\xef\xbb\xbf'+raw,raw.replace(b'UTF-8',b'utf-8'),raw.replace(b'Invented','inventé'.encode())):
            with self.subTest(value=h(value)):
                result=public(value,rows,compare_small=True)
                self.assertEqual(result['publisherStatuses'],{'active':1,'repealed':1})
                self.assertEqual(result['nativeOwners'],2)
                self.assertFalse(result['releaseEligible'])

    def test_literal_multi_bucket_and_nested_coordinates(self):
        fourth='id00000000-0000-0000-0000-000000000004'
        root=[[U+' uscDoc',0,PREFIX,None],[U+' main',1,None,None],[U+' title',0,PREFIX,None]]
        chapter=[U+' chapter',4,PREFIX+'/ch1',None]
        subchapter=[U+' subchapter',1,PREFIX+'/ch1/subch1',None]
        raw=(f'<uscDoc xmlns="{U}" identifier="{PREFIX}"><meta><docNumber>54</docNumber>'
             f'<docPublicationName>{EDITION}</docPublicationName></meta><main><title identifier="{PREFIX}">'
             f'<num value="54">54</num><heading>Invented</heading><section id="{A}" identifier="{PREFIX}/s1"/>'
             f'<notes><section id="{A}" identifier="{PREFIX}/s99"/></notes><chapter identifier="{PREFIX}/ch1">'
             f'<num value="1">1</num><subchapter identifier="{PREFIX}/ch1/subch1"><num value="1">1</num>'
             f'<section id="{B}" identifier="{PREFIX}/s2" status="omitted"/></subchapter>'
             f'<section id="{C}" identifier="{PREFIX}/s3" status="reserved"/></chapter>'
             f'<section id="{fourth}" identifier="{PREFIX}/s4" status="transferred"/></title></main></uscDoc>').encode()
        rows=[]
        for bucket,ordinal,pid,s,status,ancestry,slot in (
                (2,0,A,1,'active',root,2),(4,0,B,2,'omitted',root+[chapter,subchapter],1),
                (4,1,C,3,'reserved',root+[chapter],2),(5,0,fourth,4,'transferred',root,5)):
            locator=PREFIX+'/s'+str(s)
            rows.append([bucket,ordinal,'native',dh(b'usct-native-owner-id-v1',pid),
                         dh(b'usct-native-locator-v1',locator),status,
                         dh(b'usct-large-coordinate-v1',ancestry+[[U+' section',slot,locator,pid]]),'ordinary-flat'])
        self.assertEqual(public(raw,rows,compare_small=True)['nativeOwners'],4)

    def test_parser_and_roster_chunk_boundaries(self):
        raw,rows=fixture();expected=roster_wire(rows)
        for step in (1,2,3,7,31,256):
            with self.subTest(step=step):
                result=_observe(ShortRead(raw,step).read,'54',EDITION,_Roster(ShortRead(expected,step),len(expected),h(expected)))
                self.assertEqual(result['nativeOwners'],2)
        # Legacy guard rejects a declaration-like literal even in a comment;
        # split whitespace and keyword across each feed without retaining it.
        for body in (raw.replace(b'Invented',b'<!-- <!'+b' '*200+b'DOCTYPE x> -->'),
                     raw.replace(b'Invented',b'<!-- <!ENTITY x> -->'),
                     raw.replace(b'Invented',b'<!-- <!DOCTYPEX -->')):
            if b'DOCTYPEX' in body:
                self.assertEqual(_observe(ShortRead(body,1).read,'54',EDITION,_Roster(ShortRead(expected,1),len(expected),h(expected)))['nativeOwners'],2)
            else:
                with self.assertRaises(ValueError):_observe(ShortRead(body,1).read,'54',EDITION,_Roster(ShortRead(expected,1),len(expected),h(expected)))

    def test_source_and_prior_pins_and_eof(self):
        raw,rows=fixture();expected=roster_wire(rows)
        for pin in ('archive_sha256','member_sha256','member_crc32','expected_roster_sha256'):
            with self.subTest(pin=pin),self.assertRaises(ValueError):public(raw,rows,wrong_pin=pin)
        for prior in (expected[:-1],expected+b'\n',roster_wire(rows[:1]),roster_wire(list(reversed(rows)))):
            with self.subTest(prior=h(prior)),self.assertRaises(ValueError):public(raw,rows,roster=prior)
        with self.assertRaises(ValueError):public(raw,rows,roster_width=len(expected)+1)
        with self.assertRaises(ValueError):public(raw,rows,roster_width=len(expected)-1)
        with self.assertRaisesRegex(ValueError,'Archive changed during read'):public(raw,rows,late_outer=True)
        with self.assertRaises(ValueError):public(raw[:-1],rows)

    def test_metadata_identity_status_and_coordinates(self):
        raw,rows=fixture()
        for changed in (raw.replace(b'119-162not155',b'119-162'),raw.replace(b'<docNumber>54',b'<docNumber>53'),
                        raw.replace(b'<meta>',b'<meta dc:id="shadow">'),raw.replace(b'<meta>',b'<meta><title/>'),
                        raw.replace(b'<meta>',b'<meta><meta>').replace(b'</meta>',b'</meta></meta>'),
                        raw.replace(b'<main>',b'<main><title/>'),raw.replace(b'<chapter ',b'<chapter dc:id="shadow" '),
                        raw.replace(B.encode(),A.encode()),raw.replace(A.encode(),C.encode()),
                        raw.replace(b'status="repealed"',b'status="unknown"'),raw.replace(b'status="repealed"',b'status="active"'),
                        raw.replace(b'status="repealed"',b'status="omitted"'),
                        raw.replace(b'/us/usc/t54/s2',b'/us/usc/t54/s3'),
                        raw.replace(b'<num value="1">1</num>\n   <section',b'<heading>slot</heading><num value="1">1</num>\n   <section'),
                        raw.replace(b'<chapter ',b'<foreign ').replace(b'</chapter>',b'</foreign>')):
            with self.subTest(changed=h(changed)),self.assertRaises(ValueError):public(changed,rows)
        with self.assertRaises(ValueError):public(raw,rows,member='usc54A.xml')

    def test_reject_grouped_range_even_with_coherently_repinned_roster(self):
        from test_regular_ordered_census import run
        raw,rows=fixture()
        ancestry=[[U+' uscDoc',0,PREFIX,None],[U+' main',1,None,None],
                  [U+' title',0,PREFIX,None],[U+' chapter',2,PREFIX+'/ch1',None]]
        for suffix in ('2.4','2...4'):
            locator=PREFIX+'/s'+suffix
            changed=raw.replace((PREFIX+'/s2').encode(),locator.encode())
            prior=[row.copy() for row in rows]
            prior[1][4]=dh(b'usct-native-locator-v1',locator)
            prior[1][6]=dh(b'usct-large-coordinate-v1',ancestry+[[U+' section',2,locator,B]])
            if suffix=='2.4':
                self.assertEqual(public(changed,prior,compare_small=True)['nativeOwners'],2)
            else:
                for verify in (run,public):
                    with self.subTest(verify=verify.__name__),self.assertRaises(ValueError):verify(changed,prior)

    def test_encoding_declarations_and_resource_caps(self):
        raw,rows=fixture()
        for changed in (raw.replace(b'UTF-8',b'ISO-8859-1'),raw.replace(b'UTF-8',b'UTF-16'),
                        raw.decode().encode('utf-16-le'),raw.decode().encode('utf-16-be'),
                        raw.decode().replace('UTF-8','UTF-16LE').encode('utf-16-le'),
                        raw.decode().replace(' encoding="UTF-8"','').encode('utf-16-be'),
                        raw.decode().encode('utf-32-le'),raw.decode().encode('utf-32-be'),
                        raw.replace(b'Invented',b'In\x00vented'),raw.replace(b'Invented',b'In\xffvented'),
                        raw.replace(b'<uscDoc',b'<!DOCTYPE uscDoc [<!ENTITY x "invented">]><uscDoc'),
                        raw.replace(b'Invented',b'<?wrong instruction?>'),
                        raw.replace(b'Invented</p>',b'<p>'*41+b'x'+b'</p>'*41+b'</p>'),
                        raw.replace(b'<p>',b'<p '+b' '.join(f'x{i}="v"'.encode() for i in range(25))+b'>'),
                        raw.replace(b'<p>',b'<p a="'+b'x'*4097+b'">')):
            with self.subTest(changed=h(changed)),self.assertRaises(ValueError):public(changed,rows)
        with patch('regular_streaming_census.MAX_STREAM_EVENTS',10),self.assertRaisesRegex(ValueError,'census-source-resource'):
            public(raw,rows)
        with patch('regular_streaming_census.MAX_STREAM_ROWS',2),self.assertRaises(ValueError):
            public(*many_rows(3))

    def test_large_member_and_large_ordered_roster(self):
        raw,rows=fixture();raw=raw.replace(b'Invented</p>',b'x'*(9*1024**2)+b'</p>')
        self.assertEqual(public(raw,rows)['nativeOwners'],2)
        raw,rows=many_rows(4609)
        self.assertGreater(len(roster_wire(rows)),1024**2)
        self.assertEqual(public(raw,rows,step=4096)['nativeOwners'],4609)

if __name__=='__main__':unittest.main()
