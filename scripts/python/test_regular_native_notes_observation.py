"""Invented contract fixture, not a source-to-frame implementation."""
import io
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
import zlib
from unittest.mock import patch
from regular_native_notes_observation import observe_regular_native_notes
import regular_native_notes_observation as notes_observation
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


def sample(status=None, note_text="note"):
    owner_shapes = [(A, 1), (B, 2), (C, 3)]
    def section(pid, i):
        status_attr = f' status="{status}"' if status and i == 1 else ''
        return (f'<section id="{pid}" identifier="{PREFIX}/s{i}"{status_attr}>'
                f'<num value="{i}">{i}</num><notes id="{NOTES[:-3]}9{i:02d}">{note_text}</notes>tail</section>')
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
                    ['open', N + 'notes', [['id', NOTES[:-3]+f'9{i:02d}']]], ['text', note_text],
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


class RetainedCaller(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / 'invented.xml'

    def run_retained(self, source, rows, frames, **override):
        wire = roster_wire(rows)
        opts = dict(member='usc54.xml', member_bytes=len(source), member_sha256=digest(source),
                    member_crc32=f'{zlib.crc32(source):08x}', edition=EDITION,
                    expected_roster=io.BytesIO(wire), expected_roster_bytes=len(wire),
                    expected_roster_sha256=digest(wire))
        scopes = tuple((scope, digest(scope)) for _, scope in frames)
        return notes_observation.observe_retained_regular_native_notes(self.path, selected_scopes=scopes, **(opts | override))

    def test_real_retained_exact_and_wrong_bytes(self):
        source, rows, frames = sample()
        self.path.write_bytes(source)
        report, found = self.run_retained(source, rows, frames)
        self.assertEqual((report['custody'], report['memberEofVerified'], report['roleAuthority'], len(found)),
                         ('retained-member-bytes-verified', True, False, 3))
        self.assertNotIn('originalMemberEofVerified', report)
        wrong_crc = f'{zlib.crc32(source) ^ 1:08x}'
        for override in ({'member_crc32':wrong_crc}, {'member_bytes':len(source)+1},
                         {'expected_roster_sha256':'0'*64}):
            report, found = self.run_retained(source, rows, frames, **override)
            self.assertEqual((report['custody'], report['memberEofVerified'], found), (None, False, ()))
        self.path.write_bytes(source.replace(b'>note<', b'>edit<', 1))
        report, found = self.run_retained(source, rows, frames)
        self.assertEqual((report['custody'], report['memberEofVerified'], found), (None, False, ()))

    def test_full_frames_return_exact_selected_bytes_or_nothing(self):
        source, rows, frames = sample()
        self.path.write_bytes(source)
        report, found = self.run_retained(source, rows, frames[1:], full_frames=True)
        self.assertTrue(report['memberEofVerified'])
        self.assertEqual(found, tuple((i, digest(scope), raw)
                                     for i, (raw, scope) in enumerate(frames[1:], 1)))
        self.assertFalse(report['roleAuthority'])
        self.assertFalse(report['releaseAuthority'])
        raw, scope = frames[1]
        for field, wrong in [('identifier', PREFIX + '/s1'),
                             ('physicalOrdinals', [0, 1, 0, 2, 0]),
                             ('frameSha256', 'a'*64)]:
            bad = json.loads(scope)
            bad[field] = wrong
            # A valid earlier capture must not survive a later selection failure.
            report, found = self.run_retained(source, rows, (frames[0], (raw, canon(bad))), full_frames=True)
            self.assertEqual((report['memberEofVerified'], found), (False, ()), field)
        for bad in [(frames[1], frames[0]), (frames[1], frames[1])]:
            report, found = self.run_retained(source, rows, bad, full_frames=True)
            self.assertEqual((report['memberEofVerified'], found), (False, ()))
        report, found = self.run_retained(source, rows, frames[1:], full_frames=True, member_crc32='00000000')
        self.assertEqual((report['memberEofVerified'], found), (False, ()))

    def test_late_named_replacement_releases_nothing(self):
        source, rows, frames = sample()
        self.path.write_bytes(source)
        original_path = self.path
        replacement = self.path.with_name('other.xml')
        replacement.write_bytes(source)
        class LateReplace(io.BytesIO):
            def read(self, size=-1):
                b = super().read(size)
                if not b:
                    replacement.replace(original_path)
                return b
        report, found = self.run_retained(source, rows, frames, expected_roster=LateReplace(roster_wire(rows)))
        self.assertEqual((report['custody'], report['memberEofVerified'], found), (None, False, ()))

    def test_real_retained_batch_aggregate_caps_only_aggregate(self):
        source, rows, frames = sample(note_text='x'*24_000)
        self.path.write_bytes(source)
        report, found = self.run_retained(source, rows, frames[:2])
        self.assertTrue(report['memberEofVerified'])
        self.assertEqual(len(found), 2)
        self.assertTrue(all(24_000 < len(raw) < 32*1024 for _, raw in found))
        report, found = self.run_retained(source, rows, frames)
        self.assertEqual((report['phase'], report['custody'], report['memberEofVerified'], found),
                         ('retained-member-or-source-held', None, False, ()))


class RetainedRosterWire(unittest.TestCase):
    def test_exact_bytes_and_stream_then_pre_source_rejections(self):
        source, rows, frames = sample()
        wire = roster_wire(rows)
        calls = []
        def reader(path, width, sha, crc, *, _observer):
            calls.append(path)
            return _consume_member_stream(io.BytesIO(source), width, sha, crc, _observer=_observer)
        class InvalidReader:
            read = 3
        def invoke(roster, width, pin):
            return notes_observation.observe_retained_regular_native_notes(
                'invented', selected_scopes=tuple((scope,digest(scope)) for _,scope in frames),
                member='usc54.xml', member_bytes=len(source), member_sha256=digest(source),
                member_crc32=f'{zlib.crc32(source):08x}', edition=EDITION,
                expected_roster=roster, expected_roster_bytes=width, expected_roster_sha256=pin)
        with patch.object(notes_observation, 'read_retained_member', reader):
            byte_value = invoke(wire, len(wire), digest(wire))
            stream_value = invoke(io.BytesIO(wire), len(wire), digest(wire))
            self.assertEqual(byte_value, stream_value)
            report, found = byte_value
            self.assertEqual((report['custody'], report['memberEofVerified'], len(found)),
                             ('retained-member-bytes-verified', True, 3))
            self.assertFalse(report['roleAuthority'])
            self.assertFalse(report['releaseAuthority'])
            self.assertNotIn('independentMembershipStatusChecked', report)
            self.assertEqual(calls, ['invented','invented'])
            for roster, width, pin in ((object(),len(wire),digest(wire)),
                    (InvalidReader(),len(wire),digest(wire)),
                    (wire,len(wire)-1,digest(wire)),(wire,len(wire),'0'*64),
                    (wire[:-1]+b' ',len(wire),digest(wire))):
                with self.subTest(kind=type(roster).__name__, width=width, pin=pin):
                    report, found = invoke(roster,width,pin)
                    self.assertEqual((report['phase'],report['custody'],report['memberEofVerified'],found),
                                     ('selection-held',None,False,()))
            self.assertEqual(calls, ['invented','invented'])
