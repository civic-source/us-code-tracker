"""Invented source and independently authored native rows/neutral frames only."""
import io
import json
import unittest
from unittest.mock import patch
import zlib

from current_owner_frame_fold import canon, digest
from olrc_archive_member import _consume_member_stream
import regular_chapter_frame_pin_oracle as oracle
from test_regular_native_notes_observation import sample, observe, N
from test_regular_ordered_census import A, B, C, EDITION, PREFIX, U, dh
from test_regular_streaming_census import roster_wire

D = 'id00000000-0000-0000-0000-000000000004'
TITLE = 'id00000000-0000-0000-0000-000000000711'
CHAPTER = 'id00000000-0000-0000-0000-000000000722'
NEW_NOTE = 'id00000000-0000-0000-0000-000000000799'


def fixture():
    xml, _, frames = sample()
    xml = xml.replace(f'<title identifier="{PREFIX}">'.encode(), f'<title id="{TITLE}" identifier="{PREFIX}">'.encode())
    xml = xml.replace(f'<chapter identifier="{PREFIX}/ch1">'.encode(), f'<chapter id="{CHAPTER}" identifier="{PREFIX}/ch1">'.encode())
    xml = xml.replace(b'</subchapter></chapter>',
          (f'</subchapter><section id="{D}" identifier="{PREFIX}/s4"><num value="4">4</num>'
           f'<notes id="{NEW_NOTE}">note</notes>tail</section></chapter>').encode())
    root = [[U+' uscDoc',0,PREFIX,None],[U+' main',1,None,None],[U+' title',0,PREFIX,TITLE]]
    ch = [U+' chapter',2,PREFIX+'/ch1',CHAPTER]
    sch = [U+' subchapter',2,PREFIX+'/ch1/subch1',None]
    rows = []
    for i, (uid,b,k,anc,slot) in enumerate(((A,1,0,root,1),(B,2,0,root+[ch],1),
                 (C,2,1,root+[ch,sch],1),(D,2,2,root+[ch],3)), 1):
        loc = PREFIX+f'/s{i}'
        rows.append([b,k,'native',dh(b'usct-native-owner-id-v1',uid),dh(b'usct-native-locator-v1',loc),'active',
                     dh(b'usct-large-coordinate-v1',anc+[[U+' section',slot,loc,uid]]),'ordinary-flat'])
    b_frame, b_scope = map(json.loads, frames[1])
    b_frame['context'] = [[N+'title',PREFIX,TITLE],[N+'chapter',PREFIX+'/ch1',CHAPTER]]
    b_scope['frameSha256'] = digest(canon(b_frame))
    b_scope['memberSha256'] = digest(xml)
    d_frame = canon(dict(context=b_frame['context'], outcome='ordinary', ownerOrdinal=3, events=[
        ['open',N+'section',[['id',D],['identifier',PREFIX+'/s4']]],['open',N+'num',[['value','4']]],
        ['text','4'],['close',N+'num'],['open',N+'notes',[['id',NEW_NOTE]]],['text','note'],
        ['close',N+'notes'],['tail','tail'],['close',N+'section']]))
    d_scope = dict(b_scope, owner=D, identifier=PREFIX+'/s4', ownerOrdinal=3,
                   frameSha256=digest(d_frame), physicalOrdinals=[0,1,0,2,3])
    return xml, rows, ((canon(b_frame),canon(b_scope)),(d_frame,canon(d_scope)))


def run(source, rows, *, override=None, late=False):
    roster = roster_wire(rows)
    outer = dict(schema='usct.private-regular-chapter-frame-selection/v1', member='usc54.xml',
                 memberBytes=len(source), memberSha256=digest(source), memberCrc32=f'{zlib.crc32(source):08x}',
                 edition=EDITION, rosterSha256=digest(roster), titleId=TITLE, chapterId=CHAPTER,
                 chapterIdentifier=PREFIX+'/ch1', start=0, count=2)
    raw = canon(outer | (override or {}))
    def reader(path, width, sha, crc, *, _observer):
        result = _consume_member_stream(io.BytesIO(source), width, sha, crc, _observer=_observer)
        if late:
            raise EOFError('invented late named check')
        return result
    with patch.object(oracle, 'read_retained_member', reader):
        return oracle.issue_retained_regular_chapter_frame_pins('invented', plan_raw=raw,
                    plan_sha256=digest(raw), roster_raw=roster)


class OracleTest(unittest.TestCase):
    def test_exact_scopes_and_streaming_target_same_source(self):
        source, rows, literals = fixture()
        report, scopes = run(source, rows)
        self.assertEqual(report['custody'], 'retained-member-bytes-verified')
        self.assertFalse(report['censusAuthority'])
        self.assertEqual(scopes, tuple((scope, digest(scope)) for _, scope in literals))
        report, captured = observe(source, rows, [(None, scope) for scope, _ in scopes])
        self.assertTrue(report['memberEofVerified'])
        self.assertEqual([r['ownerOrdinal'] for r,_ in captured], [1,3])
        _, second = run(source, rows, override={'start':1,'count':1})
        self.assertEqual(second, scopes[1:])

    def test_alias_nested_status_census_and_late_hold(self):
        source, rows, _ = fixture()
        fixtures = (
            (source.replace(b'</title>',f'<notes><p xmlns:q="urn:foreign" q:id="{B.upper()}"/></notes></title>'.encode()), rows, {}, False),
            (source.replace(b'>note</notes>',f'>note<section id="{A}"/></notes>'.encode(),2), rows, {}, False),
            (source.replace(f'<section id="{B}"'.encode(),f'<section status="active" id="{B}"'.encode()), rows, {}, False),
            (source.replace(f'<section id="{B}"'.encode(),f'<section status="invented" id="{B}"'.encode()), rows, {}, False),
            (source, rows[:-1], {}, False),
            (source.replace(b"<chapter ",b"<heading>move</heading><chapter ",1), rows, {}, False),
            (source, rows, {'chapterId':TITLE}, False),
            (source.replace(b'>note</notes>', b'>'+b'x'*65_536+b'</notes>', 2), rows, {}, False),
            (source, rows, {'count':9}, False),
            (source, rows, {'start':2}, False),
            (source, rows, {}, True),
        )
        for raw, roster, override, late in fixtures:
            with self.subTest(member=digest(raw), override=override, late=late):
                report, scopes = run(raw, roster, override=override, late=late)
                self.assertEqual((report['custody'],report['censusAuthority'],scopes),(None,False,()))

    def test_unselected_and_selected_tail_changes_have_distinct_effects(self):
        source, rows, _ = fixture()
        report, base = run(source, rows)
        self.assertEqual(report['custody'], 'retained-member-bytes-verified')
        changed = source.replace(b'</notes>tail</section></subchapter>',b'</notes>TAIL</section></subchapter>')
        report, unselected = run(changed, rows)
        self.assertEqual(report['custody'], 'retained-member-bytes-verified')
        self.assertEqual([json.loads(r)['frameSha256'] for r,_ in unselected],
                         [json.loads(r)['frameSha256'] for r,_ in base])
        changed = source.replace(b'</notes>tail</section></chapter>',b'</notes>TAIL</section></chapter>')
        report, selected = run(changed, rows)
        self.assertEqual(report['custody'], 'retained-member-bytes-verified')
        self.assertNotEqual(json.loads(selected[1][0])['frameSha256'], json.loads(base[1][0])['frameSha256'])
        stale = [(None, canon(dict(json.loads(s), memberSha256=digest(changed)))) for s,_ in base]
        compared, rows_out = observe(changed, rows, stale)
        self.assertEqual((compared['memberEofVerified'], rows_out), (False, ()))


class CoordinatePreimageTest(unittest.TestCase):
    def receipt(self, raw, rows):
        from collections import Counter
        from hashlib import sha256
        from regular_ordered_census import append
        roster=roster_wire(rows);ih=sha256(b"usct-identity-census-v1\0");gh=sha256(b"usct-coordinates-v1\0")
        for row in rows:
            append(ih,row[:6]);append(gh,row[6])
        return roster, canon(dict(schema="usct.private-independent-native-ordered-census/v1",
            edition=EDITION, member="usc54.xml", memberSha256=digest(raw), memberBytes=len(raw),
            memberCrc32=f"{zlib.crc32(raw):08x}", archiveSha256="b"*64, comparedRosterSha256=digest(roster),
            originalMemberEofVerified=True, independentMembershipStatusChecked=True,
            independentPhysicalOrderChecked=True, nativeOwners=len(rows),
            publisherStatuses=dict(Counter(row[5] for row in rows)), orderedIdentitySha256=ih.hexdigest(),
            nativeCoordinatesSha256=gh.hexdigest(), roleAuthority=False, routeAuthority=False,
            searchAuthority=False, releaseEligible=False))

    def issue(self, source, rows, *, late=False, pin=None):
        roster,receipt=self.receipt(source,rows)
        def fd_reader(path,width,sha,crc,*,_observer):
            result=_consume_member_stream(io.BytesIO(source),width,sha,crc,_observer=_observer)
            if late: raise EOFError("invented named readback failed")
            return result
        with patch.object(oracle,"read_retained_member",fd_reader):
            return oracle.issue_retained_regular_coordinate_preimages("invented",census_raw=receipt,
                census_sha256=pin if pin is not None else digest(receipt),roster_raw=roster)

    def test_whole_native_scope_has_exact_order_and_preimages(self):
        source, stock, _=fixture()
        rows=[list(r) for r in stock]; rows[3][5]="repealed"
        source=source.replace(f'<section id="{D}"'.encode(),f'<section id="{D}" status="repealed"'.encode())
        report,raw=self.issue(source,rows)
        self.assertEqual(report["custody"],"retained-member-bytes-verified")
        self.assertEqual((report["witnessBytes"],report["witnessSha256"]),(len(raw),digest(raw)))
        data=json.loads(raw); out=data["rows"]
        root=[[U+" uscDoc",0,PREFIX,None],[U+" main",1,None,None],[U+" title",0,PREFIX,TITLE]]
        ch=[U+" chapter",2,PREFIX+"/ch1",CHAPTER]
        sub=[U+" subchapter",2,PREFIX+"/ch1/subch1",None]
        for j,(u,where,slot) in enumerate(((A,root,1),(B,root+[ch],1),(C,root+[ch,sub],1),(D,root+[ch],3))):
            chain=where+[[U+" section",slot,PREFIX+f"/s{j+1}",u]]
            self.assertEqual(out[j],dict(ordinal=j,owner=u,identifier=PREFIX+f"/s{j+1}",publisherStatus=rows[j][5],
                physical=rows[j][:2],coordinates=chain,coordinateSha256=dh(b"usct-large-coordinate-v1",chain)))
        self.assertEqual(raw,canon(data))
        self.assertFalse(any(data[k] for k in ("censusAuthority","roleAuthority","routeAuthority","searchAuthority","releaseAuthority")))

    def test_partial_reorder_wrong_status_alias_and_late_named_refuse(self):
        source,rows,_=fixture()
        stale=[list(r) for r in rows];stale[0][6]="1"*64
        unknown=[list(r) for r in rows];unknown[0][5]="unknown"
        moved=source.replace(b"<chapter ",b"<heading>inserted invented sibling</heading><chapter ",1)
        alias=source.replace(f'<section id="{B}"'.encode(),f'<section ID="{A}" id="{B}"'.encode())
        duplicate=source.replace(b'</title>',f'<notes><p id="{B}"/></notes></title>'.encode())
        for src,rs,kwargs in (
            (source,rows[:-1],{}),(source,[rows[1],rows[0],*rows[2:]],{}),(source,stale,{}),
            (source,unknown,{}),(moved,rows,{}),(alias,rows,{}),(duplicate,rows,{}),
            (source,rows,{"late":True}),(source,rows,{"pin":"0"*64})):
            report,raw=self.issue(src,rs,**kwargs)
            self.assertIsNone(report["custody"])
            self.assertIsNone(raw)

    def test_explicit_root_main_ids_are_globally_distinct(self):
        source, stock, _ = fixture()
        root = "id00000000-0000-0000-0000-000000000801"
        distinct = "id00000000-0000-0000-0000-000000000802"
        envelope = [[U+" uscDoc",0,PREFIX,root], [U+" main",1,None,distinct], [U+" title",0,PREFIX,TITLE]]
        chapter = [U+" chapter",2,PREFIX+"/ch1",CHAPTER]
        subchapter = [U+" subchapter",2,PREFIX+"/ch1/subch1",None]
        for main, accepted in ((distinct,True),(root,False)):
            with self.subTest(distinct=accepted):
                xml = source.replace(b"<uscDoc ", f'<uscDoc id="{root}" '.encode(), 1)
                xml = xml.replace(b"<main>", f'<main id="{main}">'.encode(), 1)
                envelope[1][3] = main
                rows = [list(row) for row in stock]
                for i,(uid,ancestors,slot) in enumerate(((A,[],1),(B,[chapter],1),
                        (C,[chapter,subchapter],1),(D,[chapter],3))):
                    chain = envelope+ancestors+[[U+" section",slot,PREFIX+f"/s{i+1}",uid]]
                    rows[i][6] = dh(b"usct-large-coordinate-v1",chain)
                report, raw = self.issue(xml,rows)
                if accepted:
                    self.assertEqual(report["custody"],"retained-member-bytes-verified")
                    self.assertTrue(all(row["coordinates"][:2] == envelope[:2] for row in json.loads(raw)["rows"]))
                else:
                    self.assertEqual(report["phase"],"coordinate-retained-source-held")
                    self.assertIsNone(raw)
