"""Independent literal invented candidate rows and authenticated comparator handoff."""
import tempfile
from pathlib import Path
import unittest
import zipfile
import zlib

from regular_candidate_roster import produce_regular_candidate_roster
from regular_ordered_census import verify_regular_ordered_census
from test_regular_ordered_census import fixture, A, B, EDITION, h, j
from test_regular_streaming_census import many_rows


class Test(unittest.TestCase):
    def observe(self, raw, *, pin_edit=None, compare=False):
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/'invented.zip'
            with zipfile.ZipFile(path,'x') as archive:
                archive.writestr('usc54.xml',raw);archive.writestr('usc01.xml',b'invented')
            packed=path.read_bytes()
            scope=dict(archive_bytes=len(packed),archive_sha256=h(packed),archive_entries=2,
                       member='usc54.xml',member_bytes=len(raw),member_sha256=h(raw),
                       member_crc32=f'{zlib.crc32(raw):08x}',edition=EDITION)
            if pin_edit:scope.update(pin_edit)
            report,roster=produce_regular_candidate_roster(path,**scope)
            if compare:
                observed=verify_regular_ordered_census(path,expected_roster=roster,
                                      expected_roster_sha256=report['rosterSha256'],**scope)
                self.assertEqual(observed['nativeOwners'],2)
            return report,roster

    def test_literal_candidate_and_independent_comparison(self):
        raw,rows=fixture()
        for row in rows:row[7]='unseen'
        report,roster=self.observe(raw,compare=True)
        self.assertEqual(roster,b''.join(j(r)+b'\n' for r in rows))
        self.assertEqual(report['publisherStatuses'],{'active':1,'repealed':1})
        self.assertTrue(report['candidateOnly'])
        for flag in ('independentMembershipStatusChecked','independentPhysicalOrderChecked','roleAuthority','routeAuthority','searchAuthority','releaseEligible'):
            self.assertIs(report[flag],False)

    def test_unknown_identity_collision_held(self):
        raw,_=fixture()
        for changed,field in (
            (raw.replace(b'status="repealed"',b'status="renumbered"'),'unknownStatusRows'),
            (raw.replace(b'/s2"',b'/s2...4"'),'identityHeldRows'),
            (raw.replace(b'/s2"',b'/s1"'),'locatorCollisionRows')):
            report,_=self.observe(changed)
            self.assertGreater(report[field],0)
            self.assertFalse(report['nativeComparatorEligible'])
        with self.assertRaises(ValueError):self.observe(raw.replace(B.encode(),A.encode()))

    def test_candidate_coordinate_bounds(self):
        raw,_=fixture()
        # Existing chapter is title bucket 2. Exact boundary is allowed.
        at_limit=raw.replace(b'<chapter ',b'<heading/>'*4094+b'<chapter ',1)
        report,roster=self.observe(at_limit,compare=True)
        self.assertTrue(report['nativeComparatorEligible'])
        self.assertEqual(__import__('json').loads(roster.splitlines()[0])[0],4096)
        too_high=raw.replace(b'<chapter ',b'<heading/>'*4095+b'<chapter ',1)
        with self.assertRaises(ValueError):self.observe(too_high)
        # 4097th owner in one bucket reaches the existing total owner limit.
        many,_=many_rows(4097)
        with self.assertRaises(ValueError):self.observe(many)

    def test_fail_closed_custody_encoding_and_geometry(self):
        raw,_=fixture()
        for changed in (raw[:-1],raw.decode().encode('utf-16-le'),raw.decode().encode('utf-16-be'),
                        raw.replace(b'<meta>',b'<meta dc:id="shadow">'),
                        raw.replace(b'<chapter ',b'<foreign ').replace(b'</chapter>',b'</foreign>'),
                        raw.replace(b'<section id="',b'<section dc:id="',1),
                        raw.replace(b'<uscDoc',b'<!DOCTYPE uscDoc [<!ENTITY x "invented">]><uscDoc')):
            with self.assertRaises(ValueError):self.observe(changed)
        for key,value in (('member_sha256','0'*64),('archive_sha256','0'*64),('member_crc32','00000000')):
            with self.assertRaises(ValueError):self.observe(raw,pin_edit={key:value})

if __name__=='__main__':unittest.main()
