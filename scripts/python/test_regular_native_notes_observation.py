"""Invented contract fixture, not a source-to-frame implementation."""
import io
import json
import unittest
import zlib
from unittest.mock import patch
from regular_native_notes_observation import observe_regular_native_notes
import regular_streaming_census

from current_owner_frame_fold import canon, digest, validate_frame
from current_owner_notes_observation import observe_owner_notes
from olrc_archive_member import _consume_member_stream
from regular_streaming_census import _observe, _Roster
from test_regular_ordered_census import A, B, C, EDITION, PREFIX, U, dh
from test_regular_streaming_census import roster_wire

N = '{' + U + '}'
NOTES = 'id00000000-0000-0000-0000-000000000999'
CHAPTER = PREFIX + '/ch1'
SUBCHAPTER = CHAPTER + '/subch1'


def sample(status=None):
    owner_shapes = [(A, 1), (B, 2), (C, 3)]
    def section(pid, i):
        status_attr = f' status="{status}"' if status and i == 1 else ''
        return (f'<section id="{pid}" identifier="{PREFIX}/s{i}"{status_attr}>'
                f'<num value="{i}">{i}</num><notes id="{NOTES[:-3]}9{i:02d}">note</notes>tail</section>')
    a, b, c = (section(pid, i) for pid, i in owner_shapes)
    xml = (f'<uscDoc xmlns="{U}" identifier="{PREFIX}"><meta><docNumber>54</docNumber>'
           f'<docPublicationName>{EDITION}</docPublicationName></meta><main><title identifier="{PREFIX}">'
           f'<num value="54">54</num>{a}<chapter identifier="{CHAPTER}"><num value="1">1</num>{b}'
           f'<subchapter identifier="{SUBCHAPTER}"><num value="1">1</num>{c}'
           '</subchapter></chapter></title></main></uscDoc>').encode()
    root = [[U + ' uscDoc', 0, PREFIX, None], [U + ' main', 1, None, None], [U + ' title', 0, PREFIX, None]]
    ch = [U + ' chapter', 2, CHAPTER, None]
    sch = [U + ' subchapter', 2, SUBCHAPTER, None]
    rows, frames = [], []
    for (pid, i), (bucket, ordinal, parents) in zip(owner_shapes,
            [(1, 0, root), (2, 0, root + [ch]), (2, 1, root + [ch, sch])]):
        loc = f'{PREFIX}/s{i}'
        coords = [*parents, [U + ' section', 1, loc, pid]]
        rows.append([bucket, ordinal, 'native', dh(b'usct-native-owner-id-v1', pid),
                     dh(b'usct-native-locator-v1', loc), 'active',
                     dh(b'usct-large-coordinate-v1', coords), 'ordinary-flat'])
        attrs = [['id', pid], ['identifier', loc]]
        declared = status if i == 1 else None
        if declared: attrs.append(['status', declared])
        frame = canon(dict(context=[[N + q.split(' ')[-1], ident, uid] for q, _, ident, uid in parents[2:]],
            events=[['open', N + 'section', attrs], ['open', N + 'num', [['value', str(i)]]],
                    ['text', str(i)], ['close', N + 'num'],
                    ['open', N + 'notes', [['id', NOTES[:-3]+f'9{i:02d}']]], ['text', 'note'],
                    ['close', N + 'notes'], ['tail', 'tail'], ['close', N + 'section']],
            outcome='ordinary', ownerOrdinal=i-1))
        scope = canon(dict(schema='usct.private-owner-notes-frame-scope/v1', member='usc54.xml',
            edition='Online@119-162not155', memberSha256=digest(xml), frameSha256=digest(frame),
            owner=pid, identifier=loc, ownerOrdinal=i-1, physicalOrdinals=[v[1] for v in coords],
            ownerQName=N + 'section', publisherStatus=declared))
        frames.append((frame, scope))
    return xml, rows, frames


def census(xml, rows, transport=None):
    wire = roster_wire(rows)
    return _consume_member_stream(io.BytesIO(xml if transport is None else transport),
        len(xml), digest(xml), zlib.crc32(xml),
        _observer=lambda read: _observe(read, '54', EDITION, _Roster(io.BytesIO(wire), len(wire), digest(wire))))


def neutral(frame, scope):
    validate_frame(frame)
    return observe_owner_notes(frame, frame_sha256=digest(frame), scope=scope, scope_sha256=digest(scope))


class Contract(unittest.TestCase):
    def test_census_and_frame_abi_individually_accept_all_three(self):
        xml, rows, frames = sample()
        self.assertEqual(census(xml, rows)['nativeOwners'], 3)
        for length, (frame, scope) in enumerate(frames, 4):
            self.assertEqual(len(json.loads(scope)['physicalOrdinals']), length)
            report, body = neutral(frame, scope)
            self.assertEqual((report['state'], report['physicalOrdinalsRecomputed']), ('present-observed', False))
            self.assertEqual(json.loads(body)['wrapperTail'], 'tail')

    def test_census_holds_moved_section_and_late_transport(self):
        xml, rows, _ = sample()
        moved = xml.replace(b'<chapter ', b'<heading>shift</heading><chapter ', 1)
        for raw, transport in ((moved, None), (xml, xml[:-1]), (xml, xml+b' ')):
            with self.assertRaises((ValueError, EOFError)):
                census(raw, rows, transport)

    def test_status_and_exact_frame_content(self):
        for status in ('active', 'invented'):
            xml, rows, frames = sample(status)
            with self.assertRaises(ValueError):
                census(xml, rows)
            report, body = neutral(*frames[0])
            self.assertEqual((report['state'], body), ('held', None))
        xml, rows, frames = sample()
        for old, new in ((b'>note<', b'>EDIT<'), (b'>tail<', b'>EDIT<')):
            changed = xml.replace(old, new, 1)
            self.assertEqual(census(changed, rows)['nativeOwners'], 3)
            frame, scope = frames[0]
            with self.assertRaises(ValueError):
                neutral(frame.replace(old[1:-1], new[1:-1], 1), scope)

    def test_census_same_id_shadow_does_not_prove_frame_or_selection(self):
        xml, rows, frames = sample()
        shadow = f'<section id="{A}" identifier="{PREFIX}/s99"/>'.encode()
        changed = xml.replace(b'note</notes>', b'note'+shadow+b'</notes>', 1)
        self.assertEqual(census(changed, rows)['nativeOwners'], 3)
        frame, scope = map(json.loads, frames[0])
        frame['events'][6:6] = [['open', N+'section', [['id', A], ['identifier', PREFIX+'/s99']]],
                                ['close', N+'section']]
        raw = canon(frame)
        scope['frameSha256'] = digest(raw)
        report, body = neutral(raw, canon(scope))
        self.assertEqual((report['state'], report['phase'], body), ('held', 'nested-owner', None))


def observe(xml, rows, frames, *, wire_source=None, late=False, step=13):
    roster = roster_wire(rows)
    scope = []
    for _, old in frames:
        row = json.loads(old)
        row['edition'] = EDITION
        row['memberSha256'] = digest(xml)
        raw = canon(row)
        scope.append((raw, digest(raw)))
    class Chunked(io.BytesIO):
        def read(self, size=-1):
            if not 0 < size <= 65536:
                raise AssertionError("unbounded read")
            return super().read(min(size, step))
    def reader(path, ab, ah, name, width, sha, *, archive_entries, member_crc32, verify_only, _observer):
        if (path, name, verify_only, archive_entries) != ('invented', 'usc54.xml', True, 2):
            raise AssertionError('wrong signed reader scope')
        result = _consume_member_stream(Chunked(xml if wire_source is None else wire_source),
                                        width, sha, member_crc32, _observer=_observer)
        if late:
            raise EOFError('invented custody failure after successful callback')
        return result
    with patch.object(regular_streaming_census, 'read_pinned', reader):
        return observe_regular_native_notes('invented', selected_scopes=tuple(scope), archive_bytes=450,
            archive_sha256='a'*64, archive_entries=2, member='usc54.xml', member_bytes=len(xml),
            member_sha256=digest(xml), member_crc32=f'{zlib.crc32(xml):08x}', edition=EDITION,
            expected_roster=io.BytesIO(roster), expected_roster_bytes=len(roster), expected_roster_sha256=digest(roster))


class Caller(unittest.TestCase):
    def test_same_read_selected_three_shapes(self):
        xml, rows, frames = sample()
        report, found = observe(xml, rows, frames)
        self.assertTrue(report['memberEofVerified'])
        self.assertFalse(report['roleAuthority'])
        self.assertEqual([(r['ownerOrdinal'], r['state'], json.loads(p)['wrapperTail']) for r,p in found],
                         [(0,'present-observed','tail'), (1,'present-observed','tail'), (2,'present-observed','tail')])

    def test_negative_changes_and_late_custody(self):
        xml, rows, frames = sample()
        for patched in (xml.replace(b'<chapter ', b'<heading>shift</heading><chapter ', 1),
                        xml.replace(b'>note<',b'>edit<',1), xml.replace(b'>tail<',b'>edit<',1),
                        xml.replace(b'</title>', f'<notes><p id="{A}"/></notes></title>'.encode(),1),
                        xml.replace(b'</title>', f'<notes xmlns:q="urn:shadow"><p q:id="{A.upper()}"/></notes></title>'.encode(),1)):
            with self.subTest(pin=digest(patched)):
                report, found = observe(patched, rows, frames)
                self.assertEqual((report['phase'],report['memberEofVerified'],found),('member-or-source-held',False,()))
        for raw in ('active','invented'):
            changed, _, _ = sample(raw)
            report, found = observe(changed, rows, frames)
            self.assertFalse(report['memberEofVerified']);self.assertEqual(found,())
        for extra in ({'wire_source':xml[:-1]}, {'wire_source':xml+b' '}, {'late':True}):
            report, found = observe(xml, rows, frames, **extra)
            self.assertFalse(report['memberEofVerified']);self.assertEqual(found,())

    def test_repin_census_after_move_does_not_repin_owner_scope(self):
        xml, rows, frames = sample()
        moved = xml.replace(b'<chapter ', b'<heading>shift</heading><chapter ', 1)
        for i, parents in enumerate((
                [[U+' chapter',3,CHAPTER,None]],
                [[U+' chapter',3,CHAPTER,None],[U+' subchapter',2,SUBCHAPTER,None]]), 1):
            row = rows[i]
            row[0] = 3
            where = [[U+' uscDoc',0,PREFIX,None],[U+' main',1,None,None],[U+' title',0,PREFIX,None]]
            where += parents + [[U+' section',1,PREFIX+f'/s{i+1}',(A,B,C)[i]]]
            row[6] = dh(b'usct-large-coordinate-v1', where)
        self.assertEqual(census(moved, rows)['nativeOwners'], 3)
        report, found = observe(moved, rows, frames)
        self.assertEqual((report['phase'],report['memberEofVerified'],found),('member-or-source-held',False,()))

    def test_custom_target_cannot_issue_census_claim(self):
        from regular_streaming_census import _verify_regular_streaming
        xml, rows, _ = sample()
        expected = roster_wire(rows)
        class UncheckedTarget:
            def start(self, tag, attrs): pass
            def end(self, tag): pass
            def data(self, text): pass
            def close(self): return {'inventedProof': True}
        def reader(path, ab, ah, name, width, sha, *, archive_entries, member_crc32, verify_only, _observer):
            return _consume_member_stream(io.BytesIO(xml), width, sha, member_crc32, _observer=_observer)
        with patch.object(regular_streaming_census, 'read_pinned', reader):
            report = _verify_regular_streaming('invented', archive_bytes=450, archive_sha256='a'*64,
                archive_entries=2, member='usc54.xml', member_bytes=len(xml), member_sha256=digest(xml),
                member_crc32=f'{zlib.crc32(xml):08x}', edition=EDITION, expected_roster=io.BytesIO(expected),
                expected_roster_bytes=len(expected), expected_roster_sha256=digest(expected),
                _target_factory=lambda *_: UncheckedTarget())
        self.assertEqual(report, dict(originalMemberEofVerified=True, independentMembershipStatusChecked=False,
            independentPhysicalOrderChecked=False, roleAuthority=False, routeAuthority=False,
            searchAuthority=False, releaseEligible=False))
