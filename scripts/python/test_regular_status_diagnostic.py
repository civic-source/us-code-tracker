"""Invented archives: status diagnosis never confers census/role/route authority."""
from pathlib import Path
import tempfile
import unittest
import zipfile
import zlib

from regular_streaming_census import diagnose_regular_streaming_status, verify_regular_streaming_census
from test_regular_ordered_census import A, B, C, EDITION, PREFIX, U, dh, h, j
from test_regular_streaming_census import ShortRead, roster_wire
from test_regular_status_policy import framed, digest_selection


def fixture(*,duplicate_locator=True, token='vacant'):
    locs=[PREFIX+'/s1',PREFIX+('/s1' if duplicate_locator else '/s2'),PREFIX+'/s3']
    raw=(f'<uscDoc xmlns="{U}" xmlns:dc="urn:invented" identifier="{PREFIX}"><meta><docNumber>54</docNumber>'
         f'<docPublicationName>{EDITION}</docPublicationName></meta><main><title identifier="{PREFIX}">'
         f'<num value="54">54</num><heading>Invented</heading><chapter identifier="{PREFIX}/ch1">'
         f'<num value="1">1</num><section id="{A}" identifier="{locs[0]}"/>'
         f'<section id="{B}" identifier="{locs[1]}"/>'
         f'<section id="{C}" identifier="{locs[2]}" status="{token}"/></chapter></title></main></uscDoc>').encode()
    ancestor=[[U+' uscDoc',0,PREFIX,None],[U+' main',1,None,None],[U+' title',0,PREFIX,None],
              [U+' chapter',2,PREFIX+'/ch1',None]]
    rows=[]
    for i,pid in enumerate((A,B,C)):
        rows.append([2,i,'native',dh(b'usct-native-owner-id-v1',pid),dh(b'usct-native-locator-v1',locs[i]),
                     'unknown' if i==2 else 'active',dh(b'usct-large-coordinate-v1',ancestor+
                     [[U+' section',i+1,locs[i],pid]]),'unsupported'])
    return raw,rows


def collision_sha(rows,positions):
    return h(b''.join(j([i,*rows[i][:7]])+b'\n' for i in positions)) if positions else None


def run(raw,rows,*,edit=None,scope_edit=None,wrong_pin=False,late_outer=False,roster_edit=None,default=False):
    roster=roster_wire(rows)
    with tempfile.TemporaryDirectory() as folder:
        path=Path(folder)/'invented.zip'
        with zipfile.ZipFile(path,'x',compression=zipfile.ZIP_DEFLATED) as arc:
            arc.writestr('usc54.xml',raw);arc.writestr('usc01.xml',b'invented control')
        payload=path.read_bytes()
        scope=dict(archive_bytes=len(payload),archive_sha256=h(payload),archive_entries=2,
                   member='usc54.xml',member_bytes=len(raw),member_sha256=h(raw),member_crc32=f'{zlib.crc32(raw):08x}',
                   edition=EDITION,expected_roster_sha256=h(roster),expected_roster_bytes=len(roster))
        positions=[i for i,r in enumerate(rows) if sum(x[4]==r[4] for x in rows)>1]
        witness=dict(schema='usct.private-unknown-status-diagnostic-witness/v1',
                     archiveBytes=len(payload),archiveSha256=h(payload),archiveEntries=2,
                     member='usc54.xml',memberBytes=len(raw),memberSha256=h(raw),memberCrc32=f'{zlib.crc32(raw):08x}',
                     edition=EDITION,rosterSha256=h(roster),rosterBytes=len(roster),ownerCount=len(rows),
                     legacyOrderedIdentitySha256=framed(b'usct-identity-census-v1',[r[:6] for r in rows]),
                     nativeCoordinatesSha256=framed(b'usct-coordinates-v1',[r[6] for r in rows]),
                     selectedRows=sum(r[5]=='unknown' for r in rows),selectedSha256=digest_selection(rows),
                     distinctLocatorCount=len({r[4] for r in rows}),collisionPositions=positions,
                     collisionGroupSha256=collision_sha(rows,positions),
                     priorReceiptSha256=h(b'receipt'),priorBundleSha256=h(b'bundle'),
                     priorPlanSha256=h(b'plan'),priorReviewSha256=h(b'review'))
        if edit:edit(witness)
        if scope_edit:scope_edit(scope)
        if roster_edit:roster=roster_edit(roster)
        class LateWrite(ShortRead):
            def read(self,size=-1):
                value=super().read(size)
                if not value:
                    with path.open('ab') as stream:stream.write(b'invented late change')
                return value
        scope['expected_roster']=(LateWrite if late_outer else ShortRead)(roster,3)
        if default:return verify_regular_streaming_census(path,**scope)
        w=j(witness)
        return diagnose_regular_streaming_status(path,diagnostic_witness=w,
                          diagnostic_witness_sha256='0'*64 if wrong_pin else h(w),**scope)


class Test(unittest.TestCase):
    def test_exact_token_and_repeated_locator_preserved(self):
        raw,rows=fixture();out=run(raw,rows)
        self.assertEqual(out['schema'],'usct.private-independent-unknown-status-diagnostic/v1')
        self.assertEqual(out['selectedSha256'],digest_selection(rows))
        self.assertEqual(out['selectedRows'],1)
        self.assertEqual(out['selectedStatuses'],[dict(globalIndex=2,bucket=2,ordinal=2,
                            ownerSha256=rows[2][3],coordinateSha256=rows[2][6],status=dict(kind='ascii-token',value='vacant'))])
        self.assertEqual(out['locatorCollisionRows'],2)
        self.assertEqual(out['distinctLocatorCount'],2)
        self.assertEqual(out['collisionPositions'],[0,1])
        self.assertEqual(out['collisionGroupSha256'],collision_sha(rows,[0,1]))
        self.assertEqual(out['observedNativeRows'],3)
        for flag in ('censusAuthority','roleAuthority','routeAuthority','searchAuthority','releaseEligible',
                     'independentMembershipStatusChecked','independentPhysicalOrderChecked','statusRecognitionChanged'):
            self.assertIs(out[flag],False)
        self.assertNotIn('nativeOwners',out);self.assertNotIn('publisherStatuses',out)
        with self.assertRaises(ValueError):run(raw,rows,default=True)
        raw,rows=fixture(duplicate_locator=False)
        out=run(raw,rows);self.assertEqual(out['locatorCollisionRows'],0)
        self.assertIsNone(out['collisionGroupSha256'])

    def test_exact_parsed_token_not_trimmed_or_normalized(self):
        for token,expected in (
                ('Vacant',dict(kind='ascii-token',value='Vacant')),
                ('renumbered',dict(kind='ascii-token',value='renumbered')),
                ('active',dict(kind='ascii-token',value='active')),
                (' vacant ',dict(kind='opaque',utf8Bytes=8,sha256=h(b' vacant '))),
                ('',dict(kind='opaque',utf8Bytes=0,sha256=h(b''))),
                ('x'*33,dict(kind='opaque',utf8Bytes=33,sha256=h(b'x'*33))),
                ('é',dict(kind='opaque',utf8Bytes=2,sha256=h('é'.encode())))):
            with self.subTest(token=token):
                raw,rows=fixture(token=token)
                self.assertEqual(run(raw,rows)['selectedStatuses'][0]['status'],expected)

    def test_status_membership_and_collision_negatives(self):
        raw,rows=fixture()
        for changed in (raw.replace(b' status="vacant"',b''),
                        raw.replace(b'status="vacant"',b'dc:status="vacant"'),
                        raw.replace(b'status="vacant"',b'status="vacant" dc:status="vacant"'),
                        raw.replace(b'status="vacant"',b'status="repealed"'),
                        raw.replace(b'<section id="'+A.encode(),b'<section status="vacant" id="'+A.encode()),
                        raw.replace(b'status="vacant"',b'').replace(b'<section id="'+A.encode(),b'<section status="vacant" id="'+A.encode()),
                        raw.replace(B.encode(),A.encode()),raw.replace(b'/s3',b'/s1'),
                        raw.replace(b'<section id="'+B.encode()+b'" identifier="'+(PREFIX+'/s1').encode(),
                                    b'<section id="'+B.encode()+b'" identifier="'+(PREFIX+'/s2').encode())):
            with self.subTest(changed=h(changed)),self.assertRaises(ValueError):run(changed,rows)
        for k,v in (('selectedRows',2),('selectedSha256','0'*64),('collisionPositions',[0]),
                    ('collisionPositions',[1,0]),('collisionPositions',[1,2]),('collisionGroupSha256','0'*64),
                    ('distinctLocatorCount',3),('ownerCount',True),('selectedRows',True),('collisionPositions',[False,1]),
                    ('priorReviewSha256','bad'),('schema','wrong'),('member','usc53.xml'),('archiveEntries',True),
                    ('legacyOrderedIdentitySha256','0'*64),('nativeCoordinatesSha256','0'*64)):
            with self.subTest(key=k),self.assertRaises(ValueError):run(raw,rows,edit=lambda w:w.update({k:v}))
        with self.assertRaises(ValueError):run(raw,rows,edit=lambda w:w.update(
            collisionPositions=[],collisionGroupSha256=None,distinctLocatorCount=3))
        with self.assertRaises(ValueError):run(raw,rows,edit=lambda w:w.update(priorReviewSha256=w['priorPlanSha256']))
        # A fully repinned comparator cannot bless duplicate native owners or
        # a selected unknown in a repeated-locator group.
        ancestor=[[U+' uscDoc',0,PREFIX,None],[U+' main',1,None,None],[U+' title',0,PREFIX,None],
                  [U+' chapter',2,PREFIX+'/ch1',None]]
        duplicate=[r.copy() for r in rows];duplicate[1][3]=rows[0][3]
        duplicate[1][6]=dh(b'usct-large-coordinate-v1',ancestor+[[U+' section',2,PREFIX+'/s1',A]])
        with self.assertRaisesRegex(ValueError,'census-native-owner'):
            run(raw.replace(B.encode(),A.encode()),duplicate)
        overlap=[r.copy() for r in rows];overlap[2][4]=rows[0][4]
        overlap[2][6]=dh(b'usct-large-coordinate-v1',ancestor+[[U+' section',3,PREFIX+'/s1',C]])
        with self.assertRaisesRegex(ValueError,'diagnostic-selected-scope'):
            run(raw.replace(b'/s3',b'/s1'),overlap)

    def test_custody_prior_and_encoding(self):
        raw,rows=fixture()
        for key in ('archive_sha256','member_sha256','expected_roster_sha256'):
            with self.assertRaises(ValueError):run(raw,rows,scope_edit=lambda s:s.update({key:'0'*64}))
        with self.assertRaises(ValueError):run(raw,rows,wrong_pin=True)
        with self.assertRaisesRegex(ValueError,'diagnostic-scope'):
            run(raw,rows,scope_edit=lambda s:s.update(member_bytes=8*1024**2+1))
        with self.assertRaisesRegex(ValueError,'diagnostic-scope'):
            run(raw,rows,scope_edit=lambda s:s.update(expected_roster_bytes=1024**2+1))
        with self.assertRaises(ValueError):run(raw,rows,roster_edit=lambda r:r[:-1])
        with self.assertRaisesRegex(ValueError,'Archive changed during read'):run(raw,rows,late_outer=True)
        for changed in (raw[:-1],raw.decode().encode('utf-16-le'),raw.decode().encode('utf-16-be'),
                        raw.replace(b'vacant',b'vac\xffant'),raw.replace(b'vacant',b'vac\0ant')):
            with self.assertRaises(ValueError):run(changed,rows)


if __name__=='__main__':unittest.main()
