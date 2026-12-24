"""Invented-only grouped full occurrence comparator; no archive/source access."""
import hashlib
import io
import json
from pathlib import Path
import tempfile
import unittest
import zipfile
from unittest.mock import patch
from zlib import crc32
from regular_candidate_roster import _Candidate
from regular_ordered_census import source_rows
from regular_grouped_census import compare_grouped_occurrences, verify_grouped_ordered_census

U='http://xml.house.gov/schemas/uslm/1.0'
TITLE='/us/usc/t30';EDITION='Online@120-1'
UID=lambda n:f'id00000000-0000-0000-0000-{n:012x}'
ROOT=UID(10);TITLE_ID=UID(11);CH=UID(12);A=UID(1);B=UID(2);C=UID(3)
L=lambda n:TITLE+'/s'+str(n)
H=lambda raw:hashlib.sha256(raw).hexdigest()
W=lambda obj:json.dumps(obj,ensure_ascii=True,separators=(',',':'),allow_nan=False).encode('ascii')

def domain(tag,obj):return H(tag.encode()+b'\0'+W(obj))
def framed(prefix,entries):
    d=hashlib.sha256(prefix.encode()+b'\0')
    for x in entries:
        raw=W(x);d.update(len(raw).to_bytes(4,'big')+raw)
    return d.hexdigest()


def invented():
    raw=(f'<uscDoc xmlns="{U}" identifier="{TITLE}" id="{ROOT}"><meta>'
         f'<docNumber>30</docNumber><docPublicationName>{EDITION}</docPublicationName></meta>'
         f'<main><title id="{TITLE_ID}" identifier="{TITLE}"><num value="30">30</num>'
         f'<chapter id="{CH}" identifier="{TITLE}/ch1"><num value="1">1</num>'
         f'<section id="{A}" identifier="{L(1)}"><num value="1">1</num></section>'
         f'<section id="{B}" identifier="{L(2)} {L(3)}" status="repealed"><num value="2, 3">2, 3</num></section>'
         f'<section id="{C}" identifier="{L(4)}" status="omitted"><num value="4">4</num></section>'
         '</chapter></title></main></uscDoc>').encode()
    ancestry=[[U+' uscDoc',0,TITLE,ROOT],[U+' main',1,None,None],[U+' title',0,TITLE,TITLE_ID],
              [U+' chapter',1,TITLE+'/ch1',CH]]
    rows=[];typed=[]
    for ordinal,(pid,locator,status,kind) in enumerate(((A,L(1),'active','native'),
        (B,L(2)+' '+L(3),'repealed','identity-held'),(C,L(4),'omitted','native'))):
        co=domain('usct-large-coordinate-v1',ancestry+[[U+' section',ordinal+1,locator,pid]])
        owner=domain('usct-native-owner-id-v1',pid)
        loc=domain('usct-native-locator-v1',locator) if kind=='native' else None
        rows.append([1,ordinal,kind,owner,loc,status,co,'unseen'])
        if kind=='native':typed.append(rows[-1][:7])
        else:typed.append([1,ordinal,'grouped-list',owner,domain('usct-grouped-literal-locator-v1',locator),
                            status,co,[domain('usct-native-locator-v1',L(2)),domain('usct-native-locator-v1',L(3))]])
    return raw,b''.join(W(x)+b'\n' for x in rows),typed


def candidate(raw):
    p=_Candidate('30',EDITION);p.feed(raw,True)
    return p.result()[1]


def compare(raw,roster,**overrides):
    scope=dict(member='usc30.xml',member_bytes=len(raw),member_sha256=H(raw),
         member_crc32=f'{crc32(raw):08x}',edition=EDITION,expected_roster=roster,expected_roster_sha256=H(roster))
    scope.update(overrides)
    return compare_grouped_occurrences(raw,**scope)


class Grouped(unittest.TestCase):
    def test_full_literal_expected_and_existing_candidate_parity(self):
        raw,roster,typed=invented()
        self.assertEqual(candidate(raw),roster)
        with self.assertRaises(ValueError):source_rows(raw,'30',EDITION)
        report=compare(raw,roster)
        self.assertEqual((report['observedOwners'],report['nativeOwners'],report['groupedListOwners']),(3,2,1))
        self.assertEqual(report['publisherStatuses'],{'active':1,'omitted':1,'repealed':1})
        self.assertEqual(report['orderedOccurrenceSha256'],framed('usct-grouped-ordered-occurrences-v1',typed))
        self.assertEqual(report['nativeCoordinatesSha256'],framed('usct-grouped-ordered-coordinates-v1',[x[6] for x in typed]))
        self.assertEqual(report['groupedOccurrenceSha256'],framed('usct-grouped-list-occurrences-v1',[typed[1]]))
        self.assertTrue(report['independentMembershipStatusChecked'])
        self.assertTrue(all(v is False for k,v in report.items() if k.endswith(('Authority','Eligible'))))
        self.assertNotIn('originalMemberEofVerified',report)

    def test_candidate_held_shape_rejected_even_with_coherent_pin(self):
        raw,_,_=invented()
        for old,new in ((b'status="repealed"',b''),(b'status="repealed"',b'status="renumbered"'),
                        (b'value="2, 3"',b'value="3, 2"'),
                        (f'{L(2)} {L(3)}'.encode(),f'{L(2)} {L(2)}'.encode()),
                        (f'{L(2)} {L(3)}'.encode(),f'{L(2)}...3'.encode())):
            altered=raw.replace(old,new,1);self.assertNotEqual(altered,raw)
            with self.subTest(new=new),self.assertRaisesRegex(ValueError,'^grouped-census-held$'):
                compare(altered,candidate(altered))

    def test_native_alias_and_reversed_duplicate_groups_held(self):
        raw,_,_=invented()
        a=raw.replace(f'identifier="{L(4)}"'.encode(),f'identifier="{L(2)}"'.encode()).replace(b'value="4"',b'value="2"')
        with self.assertRaises(ValueError):compare(a,candidate(a))
        group=f'<section id="{UID(5)}" identifier="{L(3)} {L(2)}" status="repealed"><num value="3, 2">3, 2</num></section>'.encode()
        a=raw.replace(b'</chapter>',group+b'</chapter>')
        with self.assertRaises(ValueError):compare(a,candidate(a))

    def test_duplicate_global_uuid_and_shadow_alias_held(self):
        raw,roster,_=invented()
        a=raw.replace(b'</section>',f'<note id="{B.upper()}"/></section>'.encode(),1)
        # Duplicate normalized ID outside the owner list; candidate can still
        # emit the same owner roster, independent observer must refuse.
        self.assertEqual(candidate(a),roster)
        with self.assertRaises(ValueError):compare(a,roster)
        a=raw.replace(f'id="{B}"'.encode(),f'id="{B}" xmlns:q="urn:invented" q:id="{UID(99)}"'.encode(),1)
        with self.assertRaises(ValueError):compare(a,roster)

    def test_order_pin_and_partial_roster_held(self):
        raw,roster,_=invented();rows=roster.splitlines(keepends=True)
        for bad in (b''.join(rows[::2]),b''.join([rows[1],rows[0],rows[2]]),roster.replace(b'identity-held',b'native')):
            with self.assertRaises(ValueError):compare(raw,bad)
        a=raw.replace(f'{L(2)} {L(3)}'.encode(),f'{L(3)} {L(2)}'.encode()).replace(b'value="2, 3"',b'value="3, 2"')
        with self.assertRaises(ValueError):compare(a,roster)
        for field,value in (('member_sha256','0'*64),('member_crc32','00000000'),('member_bytes',len(raw)+1),
                            ('expected_roster_sha256','0'*64),('edition','Online@120-2'),('member','usc31.xml')):
            with self.subTest(field=field),self.assertRaises(ValueError):compare(raw,roster,**{field:value})

    def test_archive_adapter_exact_canonical_member_and_no_partial_after_outer_hold(self):
        raw,roster,_=invented()
        scope=dict(archive_bytes=12345,archive_sha256=H(b'invented archive'),archive_entries=58,
            member='usc30.xml',member_bytes=len(raw),member_sha256=H(raw),member_crc32=f'{crc32(raw):08x}',
            edition=EDITION,expected_roster=roster,expected_roster_sha256=H(roster))
        calls=[]
        def observer(path,width,pin,member,member_bytes,member_pin,**kw):
            calls.append((path,width,pin,member,member_bytes,member_pin))
            self.assertEqual((path,width,pin,member,member_bytes,member_pin),
                ('invented-only.zip',scope['archive_bytes'],scope['archive_sha256'],'usc30.xml',len(raw),H(raw)))
            self.assertEqual((kw['archive_entries'],kw['member_crc32'],kw['verify_only']),(58,crc32(raw),True))
            stream=io.BytesIO(raw)
            result=kw['_observer'](stream.read)
            self.assertEqual(stream.tell(),len(raw))
            self.assertNotIn('originalMemberEofVerified',result)
            return result
        with patch('regular_grouped_census.read_pinned',side_effect=observer) as mocked:
            report=verify_grouped_ordered_census('invented-only.zip',**scope)
            self.assertTrue(report['originalMemberEofVerified'])
            self.assertEqual(report['archiveSha256'],scope['archive_sha256'])
            self.assertEqual(report['observedOwners'],3)
            for key,value in (('member','usc30\\.xml'),('member','other.xml'),('member_sha256','bad'),
                              ('member_crc32','bad'),('expected_roster_sha256','0'*64)):
                with self.subTest(key=key),self.assertRaises(ValueError):
                    verify_grouped_ordered_census('invented-only.zip',**(scope|{key:value}))
            self.assertEqual(mocked.call_count,1)
        def held(*args,**kw):
            observer(*args,**kw)
            raise ValueError('invented outer postflight hold')
        with patch('regular_grouped_census.read_pinned',side_effect=held):
            with self.assertRaises(ValueError):
                verify_grouped_ordered_census('invented-only.zip',**scope)

    def test_physical_invented_archive_full_authentication(self):
        raw,roster,_=invented()
        # A disposable local archive, not a publisher payload. The peer is
        # deliberately not parsed, and is included in the pinned directory.
        with tempfile.TemporaryDirectory() as temporary:
            path=Path(temporary)/'invented.zip'
            with zipfile.ZipFile(path,'x',compression=zipfile.ZIP_DEFLATED) as archive:
                for name,content in (('usc30.xml',raw),('usc31.xml',b'invented peer, not XML')):
                    info=zipfile.ZipInfo(name,date_time=(2020,1,1,0,0,0))
                    info.compress_type=zipfile.ZIP_DEFLATED
                    archive.writestr(info,content)
            held=path.read_bytes()
            with zipfile.ZipFile(path) as archive:
                self.assertEqual(archive.namelist(),['usc30.xml','usc31.xml'])
                info=archive.getinfo('usc30.xml')
                self.assertEqual((info.orig_filename,info.file_size,info.CRC,info.flag_bits,info.compress_type),
                    ('usc30.xml',len(raw),crc32(raw),0,zipfile.ZIP_DEFLATED))
                self.assertTrue(info.compress_size>0)
            scope=dict(archive_bytes=len(held),archive_sha256=H(held),archive_entries=2,member='usc30.xml',
                member_bytes=len(raw),member_sha256=H(raw),member_crc32=f'{crc32(raw):08x}',edition=EDITION,
                expected_roster=roster,expected_roster_sha256=H(roster))
            report=verify_grouped_ordered_census(path,**scope)
            self.assertTrue(report['originalMemberEofVerified'])
            self.assertEqual(report['archiveSha256'],H(held))
            self.assertEqual((report['observedOwners'],report['nativeOwners'],report['groupedListOwners']),(3,2,1))
            for key,value in (('member_sha256','0'*64),('archive_sha256','0'*64),('archive_entries',3),
                              ('member_crc32','00000000'),('member_bytes',len(raw)+1)):
                with self.subTest(key=key),self.assertRaises(ValueError):
                    verify_grouped_ordered_census(path,**(scope|{key:value}))
            self.assertEqual(path.read_bytes(),held)

    def test_unclassified_branch_no_partial_positive(self):
        raw,_,_=invented();a=raw.replace(b'</chapter>',b'<level/><unsupported/></chapter>')
        with self.assertRaises(ValueError):compare(a,invented()[1])
        a=raw.replace(b'<uscDoc ',b'<!DOCTYPE uscDoc><uscDoc ',1)
        with self.assertRaises(ValueError):compare(a,invented()[1])

if __name__=='__main__':unittest.main()
