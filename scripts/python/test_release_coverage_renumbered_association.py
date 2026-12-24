"""Invented source-free association controls, no census/source execution."""
import hashlib
import json
import unittest
from test_release_coverage import fixture, wire, h, packed, LEGACY_SHA, attach_digest
from release_coverage import reduce
from regular_ordered_census import wire as native_wire
from release_coverage_renumbered_association import associate_renumbered, REVIEW

def framed(prefix,rows):
    out=hashlib.sha256(prefix+b'\0')
    for row in rows:
        raw=native_wire(row)
        out.update(len(raw).to_bytes(4,'big')+raw)
    return out.hexdigest()


def controls(width=100):
    c,m,w=fixture()
    member=m['members']['usc:2'];name='usc02.xml'
    member['memberBytes']=w['members']['usc:2']['memberBytes']=width
    rows=[[2,0,'native',h('one'),h('loc-one'),'active',h('coord-one'),'unseen'],
          [2,1,'native',h('two'),h('loc-two'),'unknown',h('coord-two'),'unseen']]
    roster=b''.join(native_wire(x)+b'\n' for x in rows)
    projected=[row[:7] for row in rows];projected[1][5]='renumbered'
    legacy=framed(b'usct-identity-census-v1',[x[:6] for x in rows])
    ident=framed(b'usct-identity-census-v1',[x[:6] for x in projected])
    coord=framed(b'usct-coordinates-v1',[x[6] for x in rows])
    selected=h(native_wire([1,2,1,rows[1][3],rows[1][6]])+b'\n')
    sw=dict(schema='usct.private-renumbered-status-witness/v1',archiveBytes=1000,archiveSha256=h('archive'),
        archiveEntries=4,member=name,memberBytes=member['memberBytes'],memberSha256=member['memberSha256'],
        memberCrc32=member['memberCrc32'],edition='Online@1-1',rosterBytes=len(roster),rosterSha256=h(roster),
        legacyOrderedIdentitySha256=legacy,nativeCoordinatesSha256=coord,diagnosticReceiptSha256=h('diagnostic'),
        diagnosticBundleSha256=h('bundle'),diagnosticPlanSha256=h('plan'),diagnosticReviewSha256=h('diag-review'),
        selectedSha256=selected,ownerCount=2,selectedRows=1,classCounts={'exact-renumbered':1})
    sw_raw=native_wire(sw)
    receipt=dict(schema='usct.private-independent-native-ordered-census/v2',edition='Online@1-1',member=name,
        memberSha256=member['memberSha256'],memberBytes=member['memberBytes'],memberCrc32=member['memberCrc32'],
        archiveSha256=h('archive'),comparedRosterSha256=h(roster),originalMemberEofVerified=True,
        independentMembershipStatusChecked=True,independentPhysicalOrderChecked=True,roleAuthority=False,
        routeAuthority=False,searchAuthority=False,releaseEligible=False,nativeOwners=2,
        publisherStatuses={'active':1,'renumbered':1},orderedIdentitySha256=ident,nativeCoordinatesSha256=coord,
        statusPolicy='olrc-renumbered-held/v1',statusWitnessSha256=h(sw_raw),
        legacyOrderedIdentitySha256=legacy,renumberedWitnessRows=1,renumberedSelectionSha256=selected)
    parent=wire(dict(schema='usct.private-external-parent-exit/v1',attemptSha256=h('attempt'),
        exit=dict(disposition='returned',returncode=0),finishedAtUnixNs=123,candidateOnly=True))+b'\n'
    inputs=dict(contract=wire(c),metadata=wire(m),witness=wire(w),roster=roster,statusWitness=sw_raw,
        censusReceipt=wire(receipt),parentReturn=parent)
    review=dict(schema=REVIEW,slot='usc:2',pins={k:h(v) for k,v in inputs.items()},
        maintainedCommit='1'*40,maintainedTree='2'*40,manifestSha256=h('manifest'),attemptSha256=h('attempt'),
        diagnosticSha256=h('diagnostic'),archiveSha256=h('archive'),archiveBytes=1000,archiveEntries=4,
        candidateOnly=True,releaseAuthority=False,roleAuthority=False,routeAuthority=False,searchAuthority=False,
        actualReturnObserved=True)
    return inputs,review


def run(inputs,review):
    pins={k:h(v) for k,v in inputs.items()}
    raw=wire(review)
    return associate_renumbered(inputs=inputs,pins=pins,review_raw=raw,review_pin=h(raw))


def update(inputs,review,key,raw):
    inputs[key]=raw;review['pins'][key]=h(raw)


class Renumbered(unittest.TestCase):
    def test_v2_positive_default_unchanged_and_v1_refuses_renumbered(self):
        inputs,r=controls();out=run(inputs,r)
        self.assertEqual(out['publisherStatuses'],{'active':1,'renumbered':1})
        self.assertEqual(out['ownerCount'],2)
        self.assertEqual(out['renumberedWitnessRows'],1)
        self.assertEqual(out['statusWitnessSha256'],h(inputs['statusWitness']))
        self.assertTrue(all(v is False for k,v in out.items() if k.endswith('Authority')))
        self.assertEqual(h(wire(reduce(*packed(*fixture())))),LEGACY_SHA)
        c,m,w=fixture()
        from test_release_coverage import digest_proof
        p=digest_proof(c,m['members']['usc:2']);p['publisherStatuses']={'active':1,'renumbered':1}
        attach_digest(c,m,w,'usc:2',p)
        with self.assertRaises(ValueError):reduce(*packed(c,m,w))
    def test_coherent_census_receipt_tampering_held(self):
        for key,val in [('renumberedWitnessRows',True),('nativeOwners',2.0),('publisherStatuses',{'active':2}),
                        ('orderedIdentitySha256',h('wrong-order')),('nativeCoordinatesSha256',h('wrong-coordinate')),
                        ('originalMemberEofVerified',False),('independentPhysicalOrderChecked',False),('roleAuthority',True)]:
            i,r=controls();q=json.loads(i['censusReceipt']);q[key]=val;update(i,r,'censusReceipt',wire(q))
            with self.subTest(key=key),self.assertRaises(ValueError):run(i,r)
    def test_coherent_status_witness_selection_source_and_count_held(self):
        for key,val in [('selectedRows',True),('selectedSha256',h('wrong-selected')),('legacyOrderedIdentitySha256',h('wrong-legacy')),
                        ('archiveSha256',h('foreign-archive')),('memberCrc32','11111111'),('member','usc03.xml'),
                        ('classCounts',{'exact-renumbered':1.0}),('diagnosticReceiptSha256',h('wrong-diagnostic'))]:
            i,r=controls();q=json.loads(i['statusWitness']);q[key]=val;update(i,r,'statusWitness',native_wire(q))
            cr=json.loads(i['censusReceipt']);cr['statusWitnessSha256']=h(i['statusWitness']);update(i,r,'censusReceipt',wire(cr))
            with self.subTest(key=key),self.assertRaises(ValueError):run(i,r)
    def test_maintained_member_width_boundary_coherent_pins(self):
        from regular_ordered_census import MAX_MEMBER
        inputs,r=controls(MAX_MEMBER)
        self.assertEqual(run(inputs,r)['memberBytes'],MAX_MEMBER)
        inputs,r=controls(MAX_MEMBER+1)
        with self.assertRaisesRegex(ValueError,'renumbered-member-cap'):run(inputs,r)

    def test_actual_return_and_review_crossing_held(self):
        for key,val in [('exit',dict(returncode=False,disposition='returned')),('exit',dict(returncode=31,disposition='returned')),
                        ('attemptSha256',h('other-attempt')),('candidateOnly',1),('finishedAtUnixNs',True)]:
            i,r=controls();q=json.loads(i['parentReturn']);q[key]=val;update(i,r,'parentReturn',wire(q)+b'\n')
            with self.subTest(key=key),self.assertRaises(ValueError):run(i,r)
        i,r=controls();r['actualReturnObserved']=False
        with self.assertRaises(ValueError):run(i,r)
    def test_legacy_unknown_subset_not_partial_or_untyped(self):
        i,r=controls();rows=[json.loads(x) for x in i['roster'].splitlines()]
        rows[1][2]='identity-held';update(i,r,'roster',b''.join(native_wire(x)+b'\n' for x in rows))
        with self.assertRaises(ValueError):run(i,r)
        i,r=controls();r['slot']='usc:3'
        with self.assertRaises(ValueError):run(i,r)
    def test_external_raw_pins_and_canonical_no_alias(self):
        i,r=controls();p={k:h(v) for k,v in i.items()};rr=wire(r)
        with self.assertRaises(ValueError):associate_renumbered(inputs=i,pins=p,review_raw=rr,review_pin='0'*64)
        i,r=controls();update(i,r,'censusReceipt',i['censusReceipt']+b'\n')
        with self.assertRaises(ValueError):run(i,r)

if __name__=='__main__':unittest.main()
