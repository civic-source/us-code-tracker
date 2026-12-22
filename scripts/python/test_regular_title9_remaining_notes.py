"""Invented whole-roster four-chapter tests. No publisher bytes or caller grant."""
from hashlib import sha256
from io import BytesIO
import unittest
from unittest.mock import patch
from zlib import crc32

from current_owner_frame_fold import canon, digest
from olrc_archive_member import _consume_member_stream
from regular_ordered_census import NS, append, domain, wire
import regular_title9_remaining_notes as batch


def uid(i):
    return f'id00000000-0000-0000-0000-{i:012d}'


def fixture():
    prefix = '/us/usc/t9'
    edition = 'Online@119-162not155'
    root = [[NS+' uscDoc',0,prefix,None],[NS+' main',1,None,None],[NS+' title',0,prefix,uid(70)]]
    sections, rows, coords = [], [], []
    for j, width in enumerate((16, 8, 7, 2), 1):
        chapter = [NS+' chapter', j, f'{prefix}/ch{j}', uid(80+j)]
        sections.append(f'<chapter id="{chapter[3]}" identifier="{chapter[2]}"><num value="{j}">{j}</num>')
        for i in range(width):
            n = len(rows)+1
            owner, loc = uid(n), f'{prefix}/s{n}'
            where = root + [chapter, [NS+' section', i+1, loc, owner]]
            ch = domain(b'usct-large-coordinate-v1', where)
            rows.append([j, i, 'native', domain(b'usct-native-owner-id-v1',owner),
                         domain(b'usct-native-locator-v1',loc), 'active', ch, 'ordinary-flat'])
            coords.append(dict(ordinal=n-1, owner=owner, identifier=loc, publisherStatus='active',
                               physical=[j,i], coordinateSha256=ch, coordinates=where))
            sections.append(f'<section id="{owner}" identifier="{loc}"><num value="{n}">{n}</num>'
                            f'<notes id="{uid(250+n)}">sample-{n}</notes>tail</section>')
        sections.append('</chapter>')
    raw = (f'<uscDoc xmlns="{NS}" identifier="{prefix}"><meta><docNumber>9</docNumber>'
           f'<docPublicationName>{edition}</docPublicationName></meta><main><title id="{uid(70)}" '
           f'identifier="{prefix}"><num value="9">9</num>' + ''.join(sections) +
           '</title></main></uscDoc>').encode()
    return raw, rows, coords, edition


def run(*, change=lambda x:x, change_coords=lambda x:x, late=False):
    raw, rows, coords, edition = fixture()
    raw = change(raw)
    roster = b''.join(wire(row)+b'\n' for row in rows)
    identities, coordinates = sha256(b'usct-identity-census-v1\0'), sha256(b'usct-coordinates-v1\0')
    for row in rows:
        append(identities,row[:6])
        append(coordinates,row[6])
    r = dict(schema='usct.private-independent-native-ordered-census/v1', edition=edition,
             member='usc09.xml', memberSha256=digest(raw), memberBytes=len(raw), memberCrc32=f'{crc32(raw):08x}',
             archiveSha256='a'*64, comparedRosterSha256=digest(roster), originalMemberEofVerified=True,
             independentMembershipStatusChecked=True, independentPhysicalOrderChecked=True, nativeOwners=33,
             publisherStatuses={'active':33}, orderedIdentitySha256=identities.hexdigest(),
             nativeCoordinatesSha256=coordinates.hexdigest(), roleAuthority=False, routeAuthority=False,
             searchAuthority=False, releaseEligible=False)
    rb = canon(r)
    cb = canon(dict(schema='usct.private-regular-coordinate-preimages/v1', censusSha256=digest(rb),
                    rosterSha256=digest(roster), member=r['member'], memberSha256=r['memberSha256'],
                    edition=edition, rows=change_coords(coords), **batch.FLAGS))
    calls = []
    def read_retained(_path, width, sha, crc, *, _observer):
        calls.append(1)
        got = _consume_member_stream(BytesIO(raw), width, sha, crc, _observer=_observer)
        if late:
            raise EOFError('invented late name check')
        return got
    with patch.object(batch,'read_retained_member',read_retained):
        result = batch.observe_retained_title9_remaining_notes('invented', census_raw=rb, census_sha256=digest(rb),
                                          roster_raw=roster, coordinate_raw=cb, coordinate_sha256=digest(cb))
    return result,calls


class RemainderTest(unittest.TestCase):
    def test_exact_data_from_separate_passes_and_no_old_frames(self):
        with patch.object(batch,'_frame', wraps=batch._frame) as frames:
            (r, observations), calls = run()
        self.assertEqual(calls,[1])
        self.assertEqual(r['custody'],'retained-member-bytes-verified')
        self.assertEqual([x[0] for x in observations],list(range(8,33)))
        self.assertEqual([call.args[2] for call in frames.call_args_list],list(range(8,33)))
        for ordinal,state,scope,(report, raw) in observations:
            self.assertEqual((state,report['scopeSha256'],report['ownerOrdinal']),
                             ('neutral-observation-returned',scope[1],ordinal))
            self.assertIn(f'sample-{ordinal+1}'.encode(),raw)
            self.assertFalse(report['typedAdmission'])
        self.assertTrue(all(value is False for k,value in r.items() if k in batch.FLAGS))

    def test_detached_coordinate_order_and_group(self):
        def wrong_group(rows):
            rows[16]['coordinates'][3] = rows[8]['coordinates'][3]
            return rows
        for change in (wrong_group,lambda x:x[:8]+[x[9],x[8]]+x[10:], lambda x:x[:-1]):
            with self.subTest(change=change):
                self.assertEqual(run(change_coords=change)[0][1],())

    def test_folded_duplicate_and_boundary(self):
        def dup(raw):
            return raw.replace(b'</title>',f'<notes><p xmlns:q="urn:other" q:ID=" {uid(10).upper()} "/></notes></title>'.encode())
        for change in (dup,lambda raw:raw.replace(b'<chapter ',b'<heading>move</heading><chapter ',1)):
            with self.subTest(change=change):
                (r, rows), calls = run(change=change)
                self.assertEqual((r['custody'],rows,calls),(None,(),[1]))

    def test_valid_shape_wrong_independent_frame_hash_rejects(self):
        real = batch._frame
        def wrong(node, where, ordinal):
            return '0' * 64 if ordinal == 16 else real(node, where, ordinal)
        with patch.object(batch, '_frame', wrong):
            (r, rows), calls = run()
        self.assertEqual((r['custody'], rows, calls), (None, (), [1]))

    def test_late_custody_suppresses_all_rows(self):
        (r, rows), calls = run(late=True)
        self.assertEqual((r['custody'],rows,calls),(None,(),[1]))

    def test_frame_overcap_explicit_hold_group_overcap_all_or_nothing(self):
        def long(raw, ordinals, width):
            for n in ordinals:
                raw = raw.replace(f'>sample-{n}<'.encode(),b'>'+b'x'*width+b'<')
            return raw
        (r, rows), _ = run(change=lambda raw:long(raw,[9],65536))
        self.assertEqual(r['custody'],'retained-member-bytes-verified')
        self.assertEqual(rows[0],(8,'independent-frame-held',None,None))
        self.assertEqual(len(rows),25)
        (r, rows), _ = run(change=lambda raw:long(raw,[9,10,11,12],19000))
        self.assertEqual((r['custody'],rows),(None,()))


if __name__ == '__main__':
    unittest.main()
