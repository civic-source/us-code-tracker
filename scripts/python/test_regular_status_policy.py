"""Invented public-archive witnesses; no publisher source or diagnostic files."""
from itertools import combinations
from pathlib import Path
import tempfile
import unittest
import zipfile
import zlib

from regular_ordered_census import verify_regular_ordered_census
from regular_streaming_census import verify_regular_streaming_census
from test_regular_ordered_census import A, B, C, EDITION, PREFIX, U, dh, fixture, h, j
from test_regular_streaming_census import roster_wire, ShortRead


def framed(prefix, values):
    chunks = [j(value) for value in values]
    return h(prefix+b'\0'+b''.join(len(chunk).to_bytes(4,'big')+chunk for chunk in chunks))


def digest_selection(rows):
    return h(b''.join(j([i,row[0],row[1],row[3],row[6]])+b'\n'
                      for i,row in enumerate(rows) if row[5]=='unknown'))


def invented():
    raw,rows=fixture()
    rows[1][5]='unknown'
    return raw.replace(b'status="repealed"',b'status="renumbered"'),rows


def verify(raw,rows,*,streaming=False,witness_edit=None,wrong_pin=False,default=False,
           base_edit=None,late_outer=False,prior_edit=None,witness_wire_edit=None,repin_wire=False):
    roster=roster_wire(rows)
    with tempfile.TemporaryDirectory() as directory:
        path=Path(directory)/'invented.zip'
        with zipfile.ZipFile(path,'x',compression=zipfile.ZIP_DEFLATED) as arc:
            arc.writestr('usc54.xml',raw)
            arc.writestr('usc01.xml',b'invented control')
        packed=path.read_bytes()
        base=dict(archive_bytes=len(packed),archive_sha256=h(packed),archive_entries=2,member='usc54.xml',
                  member_bytes=len(raw),member_sha256=h(raw),member_crc32=f'{zlib.crc32(raw):08x}',
                  edition=EDITION,expected_roster_sha256=h(roster))
        selected=sum(row[5]=='unknown' for row in rows)
        witness=dict(schema='usct.private-renumbered-status-witness/v1',edition=EDITION,
                     archiveSha256=h(packed),archiveBytes=len(packed),archiveEntries=2,member='usc54.xml',
                     memberBytes=len(raw),memberSha256=h(raw),memberCrc32=f'{zlib.crc32(raw):08x}',
                     rosterBytes=len(roster),rosterSha256=h(roster),ownerCount=len(rows),
                     legacyOrderedIdentitySha256=framed(b'usct-identity-census-v1',[r[:6] for r in rows]),
                     nativeCoordinatesSha256=framed(b'usct-coordinates-v1',[r[6] for r in rows]),
                     diagnosticReceiptSha256=h(b'invented diagnostic receipt'),
                     diagnosticBundleSha256=h(b'invented diagnostic bundle'),
                     diagnosticPlanSha256=h(b'invented diagnostic plan'),
                     diagnosticReviewSha256=h(b'invented diagnostic review'),
                     selectedRows=selected,selectedSha256=digest_selection(rows),
                     classCounts={'exact-renumbered':selected})
        if witness_edit:witness_edit(witness)
        if base_edit:base_edit(base)
        w=j(witness)
        if not default:base.update(status_witness=w,status_witness_sha256='0'*64 if wrong_pin else h(w))
        if witness_wire_edit:
            base['status_witness']=witness_wire_edit(w)
            if repin_wire:base['status_witness_sha256']=h(base['status_witness'])
        if prior_edit:roster=prior_edit(roster)
        class LateWrite(ShortRead):
            def read(self,size=-1):
                value=super().read(size)
                if not value:
                    with path.open('ab') as handle:handle.write(b'invented late change')
                return value
        if streaming:
            return verify_regular_streaming_census(path,expected_roster=(LateWrite if late_outer else ShortRead)(roster,3),
                     expected_roster_bytes=len(roster),**base)
        return verify_regular_ordered_census(path,expected_roster=roster,**base)


class Test(unittest.TestCase):
    def test_exact_new_receipt_and_legacy_rejection(self):
        raw,rows=invented()
        a=verify(raw,rows); b=verify(raw,rows,streaming=True)
        # ZIP timestamps may vary; no other receipt field can differ.
        self.assertEqual({k:v for k,v in a.items() if k not in ('archiveSha256','statusWitnessSha256')},
                         {k:v for k,v in b.items() if k not in ('archiveSha256','statusWitnessSha256')})
        self.assertEqual(a['schema'],'usct.private-independent-native-ordered-census/v2')
        self.assertEqual(a['statusPolicy'],'olrc-renumbered-held/v1')
        self.assertEqual(a['publisherStatuses'],{'active':1,'renumbered':1})
        self.assertEqual(a['renumberedWitnessRows'],1)
        self.assertEqual(a['renumberedSelectionSha256'],digest_selection(rows))
        self.assertEqual(a['legacyOrderedIdentitySha256'],framed(b'usct-identity-census-v1',[r[:6] for r in rows]))
        self.assertEqual(a['nativeCoordinatesSha256'],framed(b'usct-coordinates-v1',[r[6] for r in rows]))
        canonical=[r[:6] for r in rows];canonical[1][5]='renumbered'
        self.assertEqual(a['orderedIdentitySha256'],framed(b'usct-identity-census-v1',canonical))
        self.assertNotEqual(a['orderedIdentitySha256'],a['legacyOrderedIdentitySha256'])
        for flag in ('roleAuthority','routeAuthority','searchAuthority','releaseEligible'):
            self.assertIs(a[flag],False)
        for streaming in (False,True):
            with self.assertRaises(ValueError):verify(raw,rows,streaming=streaming,default=True)
            ordinary,old=fixture()
            v1=verify(ordinary,old,streaming=streaming,default=True)
            self.assertEqual(v1['schema'],'usct.private-independent-native-ordered-census/v1')
            self.assertEqual(set(a)-set(v1),{'statusPolicy','statusWitnessSha256','renumberedWitnessRows',
                                             'renumberedSelectionSha256','legacyOrderedIdentitySha256'})
            self.assertEqual(v1['orderedIdentitySha256'],framed(b'usct-identity-census-v1',[r[:6] for r in old]))
            self.assertEqual(v1['publisherStatuses'],{'active':1,'repealed':1})

    def test_multiple_selected_positions(self):
        raw,rows=invented()
        raw=raw.replace(b'<section id="'+A.encode(),b'<section status="renumbered" id="'+A.encode())
        rows[0][5]='unknown'
        for streaming in (False,True):
            result=verify(raw,rows,streaming=streaming)
            self.assertEqual(result['publisherStatuses'],{'renumbered':2})
            self.assertEqual(result['renumberedWitnessRows'],2)
            self.assertEqual(result['renumberedSelectionSha256'],digest_selection(rows))
            canonical=[r[:6] for r in rows]
            for row in canonical:row[5]='renumbered'
            self.assertEqual(result['orderedIdentitySha256'],framed(b'usct-identity-census-v1',canonical))

    def test_sparse_selected_positions_across_buckets(self):
        d='id00000000-0000-0000-0000-000000000004'
        e='id00000000-0000-0000-0000-000000000005'
        raw=(f'<uscDoc xmlns="{U}" identifier="{PREFIX}"><meta><docNumber>54</docNumber>'
             f'<docPublicationName>{EDITION}</docPublicationName></meta><main><title identifier="{PREFIX}">'
             f'<num value="54">54</num><heading>Invented sparse</heading>'
             f'<section id="{A}" identifier="{PREFIX}/s1" status="renumbered"/>'
             f'<chapter identifier="{PREFIX}/ch1"><num value="1">1</num>'
             f'<section id="{B}" identifier="{PREFIX}/s2"/>'
             f'<section id="{C}" identifier="{PREFIX}/s3" status="renumbered"/>'
             f'<section id="{d}" identifier="{PREFIX}/s4" status="repealed"/></chapter>'
             f'<section id="{e}" identifier="{PREFIX}/s5" status="renumbered"/></title></main></uscDoc>').encode()
        ancestor=[[U+' uscDoc',0,PREFIX,None],[U+' main',1,None,None],[U+' title',0,PREFIX,None]]
        chapter=ancestor+[[U+' chapter',3,PREFIX+'/ch1',None]]
        rows=[]
        for bucket,ordinal,pid,sec,status,parent,slot in (
                (2,0,A,1,'unknown',ancestor,2),(3,0,B,2,'active',chapter,1),
                (3,1,C,3,'unknown',chapter,2),(3,2,d,4,'repealed',chapter,3),
                (4,0,e,5,'unknown',ancestor,4)):
            loc=f'{PREFIX}/s{sec}'
            rows.append([bucket,ordinal,'native',dh(b'usct-native-owner-id-v1',pid),
                         dh(b'usct-native-locator-v1',loc),status,
                         dh(b'usct-large-coordinate-v1',parent+[[U+' section',slot,loc,pid]]),'unsupported'])
        # The global indices (0,2,4), bucket/ordinal positions and coordinates are
        # set from the invented structure, not calculated by the tested parser.
        selected=[[0,2,0,rows[0][3],rows[0][6]],[2,3,1,rows[2][3],rows[2][6]],
                  [4,4,0,rows[4][3],rows[4][6]]]
        selection=lambda values:h(b''.join(j(value)+b'\n' for value in values))
        wrong_index=[v.copy() for v in selected];wrong_index[1][0]=1
        wrong_coordinate=[v.copy() for v in selected];wrong_coordinate[1][4]=rows[1][6]
        canonical=[row[:6] for row in rows]
        for i in (0,2,4):canonical[i][5]='renumbered'
        for streaming in (False,True):
            receipt=verify(raw,rows,streaming=streaming)
            self.assertEqual(receipt['publisherStatuses'],{'active':1,'renumbered':3,'repealed':1})
            self.assertEqual(receipt['renumberedWitnessRows'],3)
            self.assertEqual(receipt['renumberedSelectionSha256'],selection(selected))
            self.assertEqual(receipt['orderedIdentitySha256'],framed(b'usct-identity-census-v1',canonical))
            self.assertEqual(receipt['legacyOrderedIdentitySha256'],framed(b'usct-identity-census-v1',[r[:6] for r in rows]))
            self.assertEqual(receipt['nativeCoordinatesSha256'],framed(b'usct-coordinates-v1',[r[6] for r in rows]))
            for mutated in (wrong_index,wrong_coordinate,selected[:1]+selected[2:],
                            [selected[2],selected[1],selected[0]]):
                with self.subTest(streaming=streaming,selected=mutated),self.assertRaises(ValueError):
                    verify(raw,rows,streaming=streaming,
                           witness_edit=lambda w:w.update(selectedSha256=selection(mutated)))
            with self.assertRaises(ValueError):
                verify(raw,rows,streaming=streaming,witness_edit=lambda w:w.update(
                    selectedRows=2,classCounts={'exact-renumbered':2},selectedSha256=selection(selected[:2])))
            with self.assertRaises(ValueError):
                verify(raw.replace(b'status="renumbered"',b'status="repealed"',1),rows,streaming=streaming)

    def test_exact_status_only(self):
        raw,rows=invented()
        for spelling in (b'Renumbered',b' renumbered',b'renumbered ',b'renumbered\t',b'unknown',b'active',b'',b'vacant',b'repealed'):
            for streaming in (False,True):
                with self.subTest(spelling=spelling,streaming=streaming),self.assertRaises(ValueError):
                    verify(raw.replace(b'status="renumbered"',b'status="'+spelling+b'"'),rows,streaming=streaming)
        for changed in (raw.replace(b'status="renumbered"',b'dc:status="renumbered"'),
                        raw.replace(b'status="renumbered"',b'status="renumbered" dc:status="renumbered"'),
                        raw.replace(b'status="renumbered"',b''),raw.replace(A.encode(),C.encode()),
                        raw.replace(b'/us/usc/t54/s2',b'/us/usc/t54/s3'),
                        raw.replace(b'<num value="1">1</num>\n   <section',b'<heading>new slot</heading><num value="1">1</num>\n   <section'),
                        raw.replace(b'<section id="'+A.encode(),b'<section status="renumbered" id="'+A.encode())):
            for streaming in (False,True):
                with self.subTest(changed=h(changed),streaming=streaming),self.assertRaises(ValueError):
                    verify(changed,rows,streaming=streaming)

    def test_witness_strict_binding(self):
        raw,rows=invented()
        for key,value in (('schema','other'),('edition','Online@119-162'),('archiveSha256','0'*64),
                          ('archiveBytes',True),('archiveEntries',1),('member','usc53.xml'),
                          ('memberBytes',1),('memberSha256','0'*64),('memberCrc32','00000000'),
                          ('rosterBytes',1),('rosterSha256','0'*64),('ownerCount',True),
                          ('legacyOrderedIdentitySha256','0'*64),('nativeCoordinatesSha256','0'*64),
                          ('diagnosticReceiptSha256','invalid'),('diagnosticBundleSha256',None),
                          ('diagnosticPlanSha256','f'*63),('diagnosticReviewSha256',False),
                          ('selectedRows',2),('selectedRows',True),('selectedSha256','0'*64),
                          ('classCounts',{'exact-renumbered':True}),('classCounts',{'other-short-token':1}),
                          ('roleAuthority',True)):
            for streaming in (False,True):
                with self.subTest(key=key,streaming=streaming),self.assertRaises(ValueError):
                    verify(raw,rows,streaming=streaming,witness_edit=lambda w:w.update({key:value}))
        for streaming in (False,True):
            with self.assertRaises(ValueError):verify(raw,rows,streaming=streaming,wrong_pin=True)
            with self.assertRaises(ValueError):verify(raw,rows,streaming=streaming,
                witness_wire_edit=lambda w:w.replace(h(b'invented diagnostic review').encode(),b'0'*64))
            for alter in (lambda w:w+b'\n', lambda w:b'{"schema":"duplicate",'+w[1:],
                          lambda w:b'\xff', lambda w:b'[]'):
                with self.assertRaises(ValueError):verify(raw,rows,streaming=streaming,
                    witness_wire_edit=alter,repin_wire=True)
            with self.assertRaises(ValueError):verify(raw,rows,streaming=streaming,prior_edit=lambda p:p+b'\n')
            with self.assertRaises(ValueError):verify(raw,rows,streaming=streaming,base_edit=lambda b:b.update(member_sha256='0'*64))
        with self.assertRaisesRegex(ValueError,'Archive changed during read'):
            verify(raw,rows,streaming=True,late_outer=True)

    def test_distinct_diagnostic_artifact_commitments(self):
        raw,rows=invented()
        fields=('diagnosticReceiptSha256','diagnosticBundleSha256',
                'diagnosticPlanSha256','diagnosticReviewSha256')
        for streaming in (False,True):
            self.assertEqual(verify(raw,rows,streaming=streaming)['renumberedWitnessRows'],1)
            for left,right in combinations(fields,2):
                with self.subTest(left=left,right=right,streaming=streaming),self.assertRaises(ValueError):
                    verify(raw,rows,streaming=streaming,witness_edit=lambda w:w.update({right:w[left]}))
            with self.subTest(all_alias=True,streaming=streaming),self.assertRaises(ValueError):
                verify(raw,rows,streaming=streaming,witness_edit=lambda w:w.update(
                    {key:w[fields[0]] for key in fields}))

    def test_selected_position_and_comparator(self):
        raw,rows=invented()
        # Coherent repins cannot pass an independently mismatched observed row.
        for changed in (list(reversed(rows)),rows[:1], [rows[0],rows[0]], [rows[0],rows[1][:5]+['renumbered']+rows[1][6:]]):
            for streaming in (False,True):
                with self.assertRaises(ValueError):verify(raw,changed,streaming=streaming)
        for index in (0,3,4,6):
            changed=[r.copy() for r in rows]
            changed[1][index]=0 if index==0 else '0'*64
            for streaming in (False,True):
                with self.assertRaises(ValueError):verify(raw,changed,streaming=streaming)


if __name__=='__main__':unittest.main()
