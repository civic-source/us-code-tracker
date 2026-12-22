"""Invented metadata only; no corpus, archive, receipt or source reads."""
import copy
import hashlib
import json
import os
import sys
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from release_coverage import reduce


# Python audit hooks cannot be removed; scope this test-only hook to this module.
_PAYLOAD_GUARD_ACTIVE = False


def forbid_payload(event, args):
    if _PAYLOAD_GUARD_ACTIVE and event == 'open' and isinstance(args[0], (str, bytes)):
        if os.fsdecode(args[0]).lower().endswith(('.xml', '.zip', '.tar', '.html', '.bin')):
            raise AssertionError('payload-open-refused')


sys.addaudithook(forbid_payload)


def setUpModule():
    global _PAYLOAD_GUARD_ACTIVE
    _PAYLOAD_GUARD_ACTIVE = True


def tearDownModule():
    global _PAYLOAD_GUARD_ACTIVE
    _PAYLOAD_GUARD_ACTIVE = False


PHASES = ('identity', 'operative', 'credit', 'notes', 'route', 'dom', 'search', 'archive', 'live')
METHODS = ('current-listing', 'release-point-listing', 'aggregate-inventory')
V2, W2 = 'usct.release-coverage/v2', 'usct.release-coverage-reviewed-witness/v1'
V3, W3 = 'usct.release-coverage/v3', 'usct.release-coverage-reviewed-witness/v2'
LEGACY_SHA = 'ac3424667db0001f3434478a6888f231e7424929491ee9372e2144a245e1024d'


def wire(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, allow_nan=False,
                      separators=(',', ':')).encode('utf-8')


def h(value):
    return hashlib.sha256(value.encode() if isinstance(value, str) else value).hexdigest()


def packed(*objects):
    result = []
    for obj in objects:
        data = wire(obj)
        result.extend((data, h(data)))
    return tuple(result)


def raw_owner(number, ordinal, disposition='active'):
    return dict(owner=f'id00000000-0000-0000-0000-{number:012x}', ordinal=ordinal,
                disposition=disposition, phases={p: dict(state='not-run', reason='not-run', evidence=None)
                                                for p in PHASES})


def phase(model, owner_index, phase_name, kind='phase-proof', state='verified', **overrides):
    member = model['members']['usc:1']
    owner = member['owners'][owner_index]
    dependencies = {
        'identity': (), 'operative': ('identity',), 'credit': ('identity',), 'notes': ('identity',),
        'route': ('identity',), 'dom': ('identity', 'operative', 'credit', 'notes', 'route'),
        'search': ('dom',), 'archive': ('dom', 'search') if kind == 'archive-native-complete' else ('dom',),
        'live': ('archive',),
    }[phase_name]
    format_name = {'dom': 'html-route', 'search': 'native-index',
                   'archive': 'tar-with-native-index' if kind == 'archive-native-complete' else 'tar-html-only'}.get(phase_name)
    artifact = dict(format=format_name, scope='candidate', sha256=h('invented-' + phase_name)) if format_name else None
    evidence = dict(generationSha256=model['generationSha256'], memberSha256=member['memberSha256'],
                    censusSha256=member['censusSha256'], slot='usc:1', owner=owner['owner'],
                    ordinal=owner['ordinal'], phase=phase_name, kind=kind,
                    receiptSha256=h(f'invented:{owner_index}:{phase_name}'),
                    dependsOn=[owner['phases'][p]['evidence'] for p in dependencies], artifact=artifact)
    evidence.update(overrides)
    digest = h(wire(evidence))
    old = owner['phases'][phase_name]['evidence']
    if old is not None:
        model['evidence'].pop(old)
    model['evidence'][digest] = evidence
    owner['phases'][phase_name] = dict(state=state, reason='reviewed', evidence=digest)


def witness_for(contract, model):
    slots = {s['slot']: s for s in contract['slots']}
    members = {}
    for key, value in model['members'].items():
        if value['acquisition'] != 'verified':
            continue
        members[key] = dict(member=slots[key]['member'], **{n: value[n] for n in (
            'memberBytes', 'memberCrc32', 'memberSha256', 'censusSha256', 'noticeSha256')},
            owners=[{name: row[name] for name in ('owner', 'ordinal', 'disposition')}
                    for row in sorted(value['owners'], key=lambda x: x['ordinal'])]
            if value['census'] == 'verified' else None)
    return dict(schema=W2, contractSha256=h(wire(contract)), generationSha256=contract['generationSha256'],
                methods={k: v['captureSha256'] for k, v in model['methods'].items() if v['state'] == 'verified'},
                members=members, approvedEvidence=sorted(model['evidence']))


def fixture():
    slots = [dict(slot=f'usc:{n}', family='regular', requirement='required', member=f'usc{n:02}.xml',
                  interpretation='owner-bearing') for n in (1, 2, 3)]
    slots += [dict(slot='usc:50A', family='appendix', requirement='required', member='usc50A.xml',
                   interpretation='publisher-notice'),
              dict(slot='usc:53', family='reserved', requirement='reserved', member=None,
                   interpretation='reserved')]
    names = [s['member'] for s in slots if s['member']]
    expected_methods = {'current-listing': ['usc01.xml', 'usc02.xml', 'usc03.xml', 'usc50A.xml'],
                        'release-point-listing': ['usc01.xml', 'usc02.xml', 'usc03.xml'],
                        'aggregate-inventory': names}
    contract = dict(schema=V2, edition=dict(release='1-1', exclusions=[]), generationSha256=h('invented-gen'),
                    proofScope='candidate', slots=slots, methodIdentities=expected_methods)
    members = {s['slot']: dict(slot=s['slot'], acquisition='verified' if s['member'] else 'not-required',
                   memberBytes=100 if s['member'] else None, memberCrc32='01020304' if s['member'] else None,
                   memberSha256=h(s['slot']) if s['member'] else None,
                   census='unknown' if s['member'] else 'not-applicable', censusSha256=None,
                   ownerCount=None, noticeSha256=None, owners=[]) for s in slots}
    members['usc:1'].update(census='verified', censusSha256=h('invented-raw-census'), ownerCount=2,
                            owners=[raw_owner(1, 0), raw_owner(2, 1, 'publisher-held')])
    members['usc:50A'].update(census='verified', censusSha256=h('invented-notice-census'), ownerCount=0,
                              noticeSha256=h('invented-notice'))
    model = dict(schema=V2, contractSha256=h(wire(contract)), generationSha256=contract['generationSha256'],
                 edition=contract['edition'], methods={k: dict(state='verified', captureSha256=h(k),
                    identities=list(expected_methods[k])) for k in METHODS}, members=members, evidence={})
    for name in ('identity', 'operative', 'credit', 'notes', 'route', 'dom', 'search', 'archive'):
        kind, state = {'notes': ('source-proven-absent', 'not-applicable'),
                       'search': ('native-indexed', 'verified'),
                       'archive': ('archive-native-complete', 'verified')}.get(name, ('phase-proof', 'verified'))
        phase(model, 0, name, kind, state)
    phase(model, 1, 'identity')
    return contract, model, witness_for(contract, model)


def digest_proof(contract, member, count=2):
    slot = member['slot']
    return dict(schema='usct.private-digest-census-association/v1', slot=slot, edition='Online@1-1',
                archiveSha256=h('invented-archive'), member=f'usc{int(slot.split(":")[1]):02}.xml',
                memberBytes=member['memberBytes'], memberCrc32=member['memberCrc32'],
                memberSha256=member['memberSha256'], ownerIdentityDomain='usct-native-owner-id-v1',
                orderedIdentitySha256=h(slot+'identity'), nativeCoordinatesSha256=h(slot+'coordinates'),
                ownerCount=count, publisherStatuses={'active': count - 1, 'repealed': 1},
                rosterBytes=count*245, rosterSha256=h(slot+'roster'), manifestSha256=h(slot+'manifest'),
                attemptSha256=h(slot+'attempt'), diagnosticSha256=h(slot+'diagnostic'),
                expectedReceiptSha256=h(slot+'expected'), reviewSha256=h(slot+'review'),
                maintainedCommit='1'*40, maintainedTree='2'*40, candidateOnly=True,
                releaseAuthority=False, roleAuthority=False, routeAuthority=False, searchAuthority=False)


def attach_digest(contract, model, witness, slot, proof=None):
    member = model['members'][slot]
    proof = digest_proof(contract, member) if proof is None else proof
    digest = h(wire(proof))
    model['schema'], witness['schema'] = V3, W3
    member.update(census='verified-digest-only', censusSha256=digest, ownerCount=proof['ownerCount'])
    witness['members'][slot].update(censusSha256=digest, digestCensus=proof)


class LegacyCoverage(unittest.TestCase):
    def test_payload_audit_guard_is_active_during_coverage_tests(self):
        # Emitting an invented audit event does not open or inspect any file.
        for suffix in ('.XML', '.zip', '.tar', '.html', '.bin'):
            for path in ('invented'+suffix, ('invented'+suffix).encode()):
                with self.subTest(path=path),self.assertRaisesRegex(AssertionError,'payload-open-refused'):
                    sys.audit('open',path,'r',0)
        sys.audit('open','invented.json','r',0)

    def test_v2_golden_and_phase_parity(self):
        c, m, w = fixture()
        report = reduce(*packed(c, m, w))
        self.assertEqual(h(wire(report)), LEGACY_SHA)
        self.assertEqual(report['schema'], 'usct.release-coverage-report/v1')
        self.assertEqual((report['displayedSlots'], report['requiredMembers'], report['reservedSlots']), (5, 4, 1))
        self.assertEqual((report['knownOwnerLowerBound'], report['unknownRequiredSlots']), (2, ['usc:2', 'usc:3']))
        self.assertIsNone(report['nationalOwnerDenominator'])
        self.assertEqual(report['phases']['identity']['verified'], 2)
        self.assertEqual(report['phases']['notes']['not-applicable'], 1)
        self.assertEqual(report['artifactDispositions']['archive-native-complete'], 1)
        self.assertFalse(report['nonOwnerCoverageProven'])
        self.assertFalse(report['releaseAuthority'])
        m['members']['usc:1']['owners'].reverse()
        self.assertEqual(reduce(*packed(c, m, w)), report)

    def test_legacy_raw_locator_remains_accepted(self):
        c,m,w = fixture()
        owner=m['members']['usc:1']['owners'][1]
        owner['owner']='/invented/legacy-occurrence'
        ref=owner['phases']['identity']['evidence']
        evidence=m['evidence'].pop(ref)
        evidence['owner']=owner['owner']; ref=h(wire(evidence))
        m['evidence'][ref]=evidence;owner['phases']['identity']['evidence']=ref
        self.assertEqual(reduce(*packed(c,m,witness_for(c,m)))['knownOwnerLowerBound'],2)

    def test_v2_bad_pins_roster_and_missing_coverage(self):
        c,m,w=fixture()
        cb,cp,mb,mp,wb,wp=packed(c,m,w)
        for args in ((cb,'0'*64,mb,mp,wb,wp),(cb,cp,mb,'0'*64,wb,wp),(cb,cp,mb,mp,wb,'0'*64)):
            with self.subTest(args=args[1::2]),self.assertRaises(ValueError):reduce(*args)
        for label in ('slot','listing','census','owner','member','generation','edition','location','partial'):
            c,m,w=fixture()
            member=m['members']['usc:1']
            if label=='slot':m['members'].pop('usc:3')
            elif label=='listing':m['methods']['current-listing']['identities'][-1]='usc53.xml'
            elif label=='census':member['ownerCount']=3
            elif label=='owner':member['owners'][1]['owner']=member['owners'][0]['owner']
            elif label=='member':member['memberSha256']=h('different-member')
            elif label=='generation':m['generationSha256']=h('different-generation')
            elif label=='edition':m['edition']={'release':'1-2','exclusions':[]}
            elif label=='location':member['slot']='usc:3'
            else:m['members']['usc:2']['ownerCount']=0
            with self.subTest(label=label),self.assertRaises(ValueError):reduce(*packed(c,m,w))

    def test_v2_evidence_binding_and_dependency(self):
        for label in ('crossed-owner','crossed-source','crossed-ordinal','missing-evidence','unused-evidence','wrong-artifact','live','held-owner','wrong-dependency','unknown-witness','notice'):
            c,m,w=fixture()
            if label=='crossed-owner':phase(m,0,'identity',owner='different')
            elif label=='crossed-source':phase(m,0,'search',kind='native-indexed',memberSha256=h('different'))
            elif label=='crossed-ordinal':phase(m,1,'identity',ordinal=0)
            elif label=='missing-evidence':m['members']['usc:1']['owners'][0]['phases']['notes']['evidence']=None
            elif label=='unused-evidence':m['evidence'][h('unused')]={}
            elif label=='wrong-artifact':phase(m,0,'archive',kind='archive-native-complete',
                    artifact=dict(format='tar-html-only',scope='candidate',sha256=h('wrong-format')))
            elif label=='live':phase(m,0,'live',kind='live-receipt')
            elif label=='held-owner':phase(m,1,'operative')
            elif label=='wrong-dependency':phase(m,0,'archive',kind='archive-native-complete',dependsOn=[h('wrong')])
            elif label=='unknown-witness':w['members'].pop('usc:1')
            else:m['members']['usc:50A']['noticeSha256']=None
            if label not in ('unknown-witness','notice'):w=witness_for(c,m)
            with self.subTest(label=label),self.assertRaises(ValueError):reduce(*packed(c,m,w))


class DigestCoverage(unittest.TestCase):
    def test_digest_positive_counts_but_grants_no_rows_or_phase(self):
        c,m,w=fixture();old=reduce(*packed(c,m,w))
        attach_digest(c,m,w,'usc:2')
        report=reduce(*packed(c,m,w))
        self.assertEqual(report['schema'],'usct.release-coverage-report/v2')
        self.assertEqual((report['rawOwnerRowsCount'],report['digestOnlyNativeOwnerCount'],
                          report['verifiedDigestOnlyMemberCount'],report['knownOwnerLowerBound']),(2,2,1,4))
        self.assertIsNone(report['nationalOwnerDenominator'])
        self.assertEqual(report['unknownRequiredSlots'],['usc:3'])
        for key in ('phases','ownerDispositions','artifactDispositions','acquisition','methods'):
            self.assertEqual(report[key],old[key])
        row=next(r for r in report['members'] if r['slot']=='usc:2')
        self.assertEqual((row['census'],row['ownerCount'],row['ownerRows']),('verified-digest-only',2,[]))
        self.assertEqual(row['ownerIdentityDomain'],'usct-native-owner-id-v1')
        self.assertFalse(report['nonOwnerCoverageProven'])
        self.assertFalse(report['releaseAuthority'])

    def test_two_distinct_members_and_all_methods_gate(self):
        c,m,w=fixture();attach_digest(c,m,w,'usc:2');attach_digest(c,m,w,'usc:3',digest_proof(c,m['members']['usc:3'],3))
        report=reduce(*packed(c,m,w))
        self.assertEqual((report['knownOwnerLowerBound'],report['rawOwnerRowsCount'],
                          report['digestOnlyNativeOwnerCount'],report['verifiedDigestOnlyMemberCount']),(7,2,5,2))
        self.assertEqual(report['nationalOwnerDenominator'],7)
        self.assertEqual(report['unknownRequiredSlots'],[])
        self.assertFalse(report['releaseAuthority'])
        m['methods']['current-listing']=dict(state='unobserved', captureSha256=None, identities=None)
        self.assertIsNone(reduce(*packed(c,m,w))['nationalOwnerDenominator'])

    def test_reject_digest_proof_mutations_even_coherently_repinned(self):
        mutations={
            'schema':'wrong','slot':'usc:3','edition':'Online@1-2','member':'usc03.xml',
            'memberSha256':h('wrong-source'),'memberBytes':True,'memberCrc32':'bad',
            'ownerIdentityDomain':'raw-uuid','ownerCount':True,'publisherStatuses':{'active':2,'unknown':1},
            'rosterBytes':True,'rosterSha256':'wrong','archiveSha256':'wrong',
            'orderedIdentitySha256':'wrong','nativeCoordinatesSha256':'wrong','manifestSha256':'wrong',
            'attemptSha256':'wrong','diagnosticSha256':'wrong','expectedReceiptSha256':'wrong',
            'reviewSha256':'wrong','maintainedCommit':'wrong','maintainedTree':'wrong',
            'candidateOnly':False,'releaseAuthority':True,'roleAuthority':True,
            'routeAuthority':True,'searchAuthority':True}
        for key,value in mutations.items():
            c,m,w=fixture();p=digest_proof(c,m['members']['usc:2']);p[key]=value
            attach_digest(c,m,w,'usc:2',p)
            with self.subTest(key=key),self.assertRaises(ValueError):reduce(*packed(c,m,w))

    def test_digest_bounds_and_count_consistency(self):
        for key, value in (('ownerCount',0),('ownerCount',4097),('ownerCount',2.0),
                           ('rosterBytes',0),('rosterBytes',1024**2+1),('memberBytes',0),
                           ('memberBytes',8*1024**2+1),('publisherStatuses',{'active':True,'repealed':1}),
                           ('publisherStatuses',{'active':2,'repealed':1}),('publisherStatuses',{'active':0,'repealed':2})):
            c,m,w=fixture();p=digest_proof(c,m['members']['usc:2']);p[key]=value
            if key=='memberBytes':
                m['members']['usc:2'][key]=w['members']['usc:2'][key]=value
            attach_digest(c,m,w,'usc:2',p)
            with self.subTest(key=key,value=value),self.assertRaises(ValueError):reduce(*packed(c,m,w))
        c,m,w=fixture();p=digest_proof(c,m['members']['usc:2'],4096)
        p['memberBytes']=8*1024**2;p['rosterBytes']=1024**2
        m['members']['usc:2']['memberBytes']=w['members']['usc:2']['memberBytes']=p['memberBytes']
        attach_digest(c,m,w,'usc:2',p)
        self.assertEqual(reduce(*packed(c,m,w))['digestOnlyNativeOwnerCount'],4096)

    def test_reject_crossed_or_reused_proof(self):
        for key in ('manifestSha256','attemptSha256','diagnosticSha256','expectedReceiptSha256','reviewSha256','rosterSha256'):
            c,m,w=fixture();p=digest_proof(c,m['members']['usc:2']);q=digest_proof(c,m['members']['usc:3'])
            q[key]=p[key]
            attach_digest(c,m,w,'usc:2',p);attach_digest(c,m,w,'usc:3',q)
            with self.subTest(key=key),self.assertRaisesRegex(ValueError,'digest-proof-reused'):reduce(*packed(c,m,w))

    def test_digest_roster_width_must_be_compatible_with_count(self):
        for count,width in ((2,1),(2,384),(2,769),(2,1024**2),(4096,1),(4096,4096*192)):
            c,m,w=fixture();p=digest_proof(c,m['members']['usc:2'],count)
            p['rosterBytes']=width
            attach_digest(c,m,w,'usc:2',p)
            with self.subTest(count=count,width=width),self.assertRaisesRegex(ValueError,'digest-proof-shape'):
                reduce(*packed(c,m,w))
        # Conservative bounds: three 64-hex digests alone need 192 bytes
        # per row, and the maintained issuer allows at most 384 bytes per line.
        for count,width in ((2,385),(2,768),(4096,1024**2)):
            c,m,w=fixture();p=digest_proof(c,m['members']['usc:2'],count)
            p['rosterBytes']=width
            attach_digest(c,m,w,'usc:2',p)
            self.assertEqual(reduce(*packed(c,m,w))['digestOnlyNativeOwnerCount'],count)

    def test_distinct_digest_members_cannot_reuse_source_identity_or_coordinates(self):
        for field in ('memberSha256','orderedIdentitySha256','nativeCoordinatesSha256'):
            c,m,w=fixture()
            first=digest_proof(c,m['members']['usc:2'])
            second=digest_proof(c,m['members']['usc:3'])
            second[field]=first[field]
            if field=='memberSha256':
                m['members']['usc:3'][field]=w['members']['usc:3'][field]=second[field]
            attach_digest(c,m,w,'usc:2',first);attach_digest(c,m,w,'usc:3',second)
            with self.subTest(field=field),self.assertRaisesRegex(ValueError,'digest-proof-reused'):
                reduce(*packed(c,m,w))

    def test_digest_member_name_must_match_canonical_regular_slot(self):
        for name in ('usc02A.xml','usc09.xml','usc2.xml'):
            c,m,w=fixture()
            next(slot for slot in c['slots'] if slot['slot']=='usc:2')['member']=name
            for method in METHODS:
                c['methodIdentities'][method]=[name if x=='usc02.xml' else x for x in c['methodIdentities'][method]]
                m['methods'][method]['identities']=list(c['methodIdentities'][method])
            m['contractSha256']=w['contractSha256']=h(wire(c))
            w['members']['usc:2']['member']=name
            p=digest_proof(c,m['members']['usc:2']);p['member']=name
            attach_digest(c,m,w,'usc:2',p)
            with self.subTest(member=name),self.assertRaisesRegex(ValueError,'digest-slot-member'):
                reduce(*packed(c,m,w))

    def test_reject_raw_alias_rows_witness_mismatch_and_versions(self):
        for label in ('hash-as-raw','owner-rows','witness-rows','witness-missing','no-external-pin','raw-count','crossed-source','extra-field','missing-field','mixed-version','no-digest'):
            c,m,w=fixture()
            if label=='no-digest':m['schema'],w['schema']=V3,W3
            else:attach_digest(c,m,w,'usc:2')
            member=m['members']['usc:2']; witness=w['members']['usc:2']
            if label=='hash-as-raw':m['members']['usc:1']['owners'][0]['owner']=h('not raw')
            elif label=='owner-rows':member['owners']=[raw_owner(7,0)]
            elif label=='witness-rows':witness['owners']=[]
            elif label=='witness-missing':w['members'].pop('usc:2')
            elif label=='raw-count':member['ownerCount']=3
            elif label=='crossed-source':member['memberSha256']=h('foreign')
            elif label=='mixed-version':w['schema']=W2
            elif label in ('extra-field','missing-field'):
                p=witness['digestCensus']
                if label=='extra-field':p['extra']=True
                else:p.pop('publisherStatuses')
                member['censusSha256']=witness['censusSha256']=h(wire(p))
            args=packed(c,m,w)
            if label=='no-external-pin':args=(*args[:-1],h('unreviewed-witness'))
            with self.subTest(label=label),self.assertRaises(ValueError):reduce(*args)


class TestReleaseCoverageCommand(unittest.TestCase):
    def test_exact_mixed_report_is_atomic_on_wrong_or_crossed_input(self):
        args = packed(*fixture())
        expected = wire(reduce(*args))
        with TemporaryDirectory() as tmp:
            paths = [Path(tmp) / name for name in ('contract.json', 'metadata.json', 'witness.json')]
            for path, raw in zip(paths, args[::2]):
                path.write_bytes(raw)
            command = [sys.executable, '-ISBO', str(Path(__file__).with_name('release_coverage.py'))]
            inputs = [item for path, pin in zip(paths, args[1::2]) for item in (str(path), pin)]

            def invoke(argv):
                return subprocess.run(command + argv, capture_output=True, check=False, timeout=10)

            ok = invoke(inputs)
            self.assertEqual((ok.returncode, ok.stdout, ok.stderr), (0, expected, b''))
            report = json.loads(ok.stdout)
            self.assertIsNone(report['nationalOwnerDenominator'])
            self.assertEqual(report['unknownRequiredSlots'], ['usc:2', 'usc:3'])

            wrong_pin = [*inputs[:-1], h('not-the-reviewed-witness')]
            crossed = [*inputs[:2], *inputs[4:], *inputs[2:4]]
            for bad in (wrong_pin, crossed):
                held = invoke(bad)
                self.assertEqual((held.returncode, held.stdout, held.stderr),
                                 (1, b'', b'release-coverage-held\n'))


if __name__ == '__main__':
    unittest.main()
