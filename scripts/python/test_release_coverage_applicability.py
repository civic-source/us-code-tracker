"""Invented-only publisher-current applicability, no file/HTML/XML inputs."""
import copy
import unittest
from release_coverage import reduce
from release_coverage_applicability import reduce_with_applicability, FALSES
from test_release_coverage import attach_digest, digest_proof, fixture, h, packed, raw_owner, wire, witness_for, LEGACY_SHA

FALSE=dict(candidateOnly=True,**dict.fromkeys(FALSES,False))
METHOD='release-point-listing'
CURRENT='https://uscode.house.gov/download.html'
PRIOR='https://uscode.house.gov/priorreleasepoints.html'


def make(qualified=False):
    c,m,_=fixture()
    c['edition']=dict(release='120-12' if qualified else 'pl-120-12',exclusions=['120-11' if qualified else '11'])
    m.update(contractSha256=h(wire(c)),edition=copy.deepcopy(c['edition']))
    m['methods'][METHOD]=dict(state='held',captureSha256=None,identities=None)
    w=witness_for(c,m)
    e=dict(schema='usct.olrc-publisher-current-only/v1',state='publisher-current-only',edition='120-12not11',
           dateET='2027-03-12T00:00:00.000Z',currentSourceUrl=CURRENT,currentListingSha256=m['methods']['current-listing']['captureSha256'],
           priorSourceUrl=PRIOR,priorListingSha256=h('invented-prior-index'),advertisedPrior=[
            dict(edition='120-10',dateET='2027-03-08T00:00:00.000Z',url='https://uscode.house.gov/download/120-10.html'),
            dict(edition='120-8not7',dateET='2027-03-01T00:00:00.000Z',url='https://uscode.house.gov/download/120-8not7.html')],
           corpusAuthority=False,releaseAuthority=False)
    roster=h(wire(sorted(s['member'] for s in c['slots'] if s['requirement']=='required')))
    p=dict(schema='usct.release-method-applicability-policy/v1',contractSha256=h(wire(c)),generationSha256=c['generationSha256'],
           edition=copy.deepcopy(c['edition']),method=METHOD,state='publisher-current-only',evidenceSha256=h(wire(e)),
           currentCaptureSha256=m['methods']['current-listing']['captureSha256'],rosterSha256=roster,proofScope='candidate',**FALSE)
    r=dict(schema='usct.release-method-applicability-reviewed-witness/v1',policySha256=h(wire(p)),
           **{k:p[k] for k in ('contractSha256','generationSha256','evidenceSha256','currentCaptureSha256','rosterSha256')},
           currentListing=dict(sourceUrl=CURRENT,bytes=1234,sha256=e['currentListingSha256']),
           priorListing=dict(sourceUrl=PRIOR,bytes=5678,sha256=e['priorListingSha256']),**FALSE)
    return c,m,w,e,p,r


def run(x):
    return reduce_with_applicability(*packed(*x))


def repin_e(x):
    _,_,_,e,p,r=x
    p['evidenceSha256']=r['evidenceSha256']=h(wire(e))
    r['policySha256']=h(wire(p))


def repin_c(x):
    c,m,w,e,p,r=x
    pin=h(wire(c));m['contractSha256']=w['contractSha256']=p['contractSha256']=r['contractSha256']=pin
    r['policySha256']=h(wire(p))


class Applicability(unittest.TestCase):
    def test_legacy_golden_untouched_and_new_envelope_preserves_base(self):
        self.assertEqual(h(wire(reduce(*packed(*fixture())))),LEGACY_SHA)
        x=make();base=reduce(*packed(*x[:3]));report=run(x)
        self.assertEqual(report['baseReport'],base)
        self.assertEqual(report['baseReportSha256'],h(wire(base)))
        self.assertEqual(report['methodApplicability'],{METHOD:'publisher-current-only'})
        self.assertEqual(report['baseReport']['methods'][METHOD],'held')
        self.assertIs(report['baseReport']['rosterReconciled'],False)
        self.assertIs(report['applicableRosterReconciled'],True)
        self.assertIsNone(report['baseReport']['nationalOwnerDenominator'])
        self.assertIsNone(report['applicableNationalOwnerDenominator'])
        self.assertTrue(all(report[k] is False for k in FALSES))
        self.assertEqual(base['unknownRequiredSlots'],['usc:2','usc:3'])

    def test_complete_raw_census_has_distinct_applicable_denominator_only(self):
        c,m,w,e,p,r=make()
        for i in (2,3):
            member=m['members'][f'usc:{i}']
            member.update(census='verified',censusSha256=h(f'raw-{i}'),ownerCount=1,owners=[raw_owner(i+10,0)])
        w=witness_for(c,m)
        base=reduce(*packed(c,m,w));report=run((c,m,w,e,p,r))
        self.assertEqual(report['baseReport'],base)
        self.assertEqual(base['knownOwnerLowerBound'],4)
        self.assertEqual(report['applicableNationalOwnerDenominator'],4)
        self.assertIsNone(base['nationalOwnerDenominator'])

    def test_mixed_digest_and_raw_complete_count_without_owner_row_inflation(self):
        c,m,w,e,p,r=make(qualified=True)
        for i in (2,3):
            slot=f'usc:{i}'
            proof=digest_proof(c,m['members'][slot]);proof['edition']='Online@120-12not11'
            attach_digest(c,m,w,slot,proof)
        base=reduce(*packed(c,m,w));report=run((c,m,w,e,p,r))
        self.assertEqual(report['baseReport'],base)
        self.assertEqual((base['rawOwnerRowsCount'],base['digestOnlyNativeOwnerCount']), (2,4))
        self.assertEqual(report['applicableNationalOwnerDenominator'],6)
        self.assertEqual([x['ownerRows'] for x in base['members'] if x['slot'] in ('usc:2','usc:3')],[[],[]])
        self.assertIsNone(base['nationalOwnerDenominator'])

    def test_current_held_or_prior_verified_and_fake_prior_witness_refused(self):
        for mode in ('current-held','prior-verified','prior-witness','prior-unobserved'):
            x=make();c,m,w,_,_,_=x
            if mode=='current-held':
                m['methods']['current-listing']=dict(state='held',captureSha256=None,identities=None)
                w['methods'].pop('current-listing')
            elif mode=='prior-verified':
                m['methods'][METHOD]=dict(state='verified',captureSha256=h('invented-historical'),identities=c['methodIdentities'][METHOD])
                w['methods'][METHOD]=h('invented-historical')
            elif mode=='prior-witness':w['methods'][METHOD]=h('fake-prior')
            else:m['methods'][METHOD]['state']='unobserved'
            with self.subTest(mode=mode), self.assertRaises(ValueError):run(x)

    def test_aggregate_held_is_not_applicable_reconciliation_even_if_complete(self):
        c,m,w,e,p,r=make()
        for i in (2,3):
            m['members'][f'usc:{i}'].update(census='verified',censusSha256=h(f'raw-{i}'),ownerCount=1,owners=[raw_owner(i+10,0)])
        m['methods']['aggregate-inventory']=dict(state='held',captureSha256=None,identities=None)
        w=witness_for(c,m)
        report=run((c,m,w,e,p,r))
        self.assertIs(report['applicableRosterReconciled'],False)
        self.assertIsNone(report['applicableNationalOwnerDenominator'])
        self.assertEqual(report['baseReport'],reduce(*packed(c,m,w)))

    def test_coherent_incomplete_case_changed_current_roster_not_accepted(self):
        for altered in (['usc01.xml','usc02.xml','usc03.xml'],
                        ['usc01.xml','usc02.xml','usc03.xml','usc50a.xml']):
            x=make();c,m,w,_,p,r=x
            c['methodIdentities']['current-listing']=altered
            m['methods']['current-listing']['identities']=altered
            p['rosterSha256']=r['rosterSha256']=h(wire(sorted(altered)))
            repin_c(x)
            with self.subTest(altered=altered),self.assertRaises(ValueError):run(x)

    def test_coherently_repinned_policy_crosses_rejected(self):
        for field,value in (
            ('currentCaptureSha256',h('other-current')),('rosterSha256',h('other-roster')),('contractSha256',h('other-contract')),
            ('generationSha256',h('other-generation')),('edition',dict(release='120-12',exclusions=['120-11'])),
            ('method','aggregate-inventory'),('state','verified'),('proofScope','release'),('releaseAuthority',True),
        ):
            x=make();p=x[4];r=x[5]
            p[field]=value
            if field in r:r[field]=value
            r['policySha256']=h(wire(p))
            with self.subTest(field=field),self.assertRaises(ValueError):run(x)

    def test_evidence_crossed_malformed_or_advertised_current_rejected(self):
        for mode in ('edition','date','prior-current','same-base','prior-order','duplicate','wrong-url','authority','equal-capture','wrong-source'):
            x=make();e=x[3]
            if mode=='edition':e['edition']='120-12'
            elif mode=='date':e['dateET']='2027-02-30T00:00:00.000Z'
            elif mode=='prior-current':e['advertisedPrior'][0].update(edition=e['edition'],url='https://uscode.house.gov/download/120-12not11.html')
            elif mode=='same-base':e['advertisedPrior'][0].update(edition='120-12',url='https://uscode.house.gov/download/120-12.html')
            elif mode=='prior-order':e['advertisedPrior'].reverse()
            elif mode=='duplicate':e['advertisedPrior'].append(copy.deepcopy(e['advertisedPrior'][0]))
            elif mode=='wrong-url':e['advertisedPrior'][0]['url']+='?alias=1'
            elif mode=='authority':e['releaseAuthority']=True
            elif mode=='equal-capture':e['priorListingSha256']=e['currentListingSha256'];x[5]['priorListing']['sha256']=e['priorListingSha256']
            else:e['priorSourceUrl']='https://example.test/priorreleasepoints.html'
            repin_e(x)
            with self.subTest(mode=mode),self.assertRaises(ValueError):run(x)

    def test_coherently_repinned_current_raw_capture_mismatch(self):
        x=make()
        x[3]['currentListingSha256']=x[5]['currentListing']['sha256']=h('different-current-html')
        repin_e(x)
        with self.assertRaises(ValueError):run(x)
        x=make();c,m,w,e,p,r=x
        new=h('different-approved-current-capture')
        m['methods']['current-listing']['captureSha256']=w['methods']['current-listing']=p['currentCaptureSha256']=r['currentCaptureSha256']=new
        r['policySha256']=h(wire(p))
        with self.assertRaises(ValueError):run(x)

    def test_external_review_raw_citation_shape_and_crossed_hashes(self):
        for mode in ('width-bool','width-zero','width-over','prior-sha','current-sha','current-url','policy','generation','evidence','capture','roster','authority'):
            x=make();r=x[5]
            if mode=='width-bool':r['currentListing']['bytes']=True
            elif mode=='width-zero':r['priorListing']['bytes']=0
            elif mode=='width-over':r['priorListing']['bytes']=2*1024*1024+1
            elif mode=='prior-sha':r['priorListing']['sha256']=h('other-prior')
            elif mode=='current-sha':r['currentListing']['sha256']=h('other-current')
            elif mode=='current-url':r['currentListing']['sourceUrl']=PRIOR
            elif mode=='authority':r['censusAuthority']=True
            else:r[{'policy':'policySha256','generation':'generationSha256','evidence':'evidenceSha256','capture':'currentCaptureSha256','roster':'rosterSha256'}[mode]]=h('crossed')
            with self.subTest(mode=mode),self.assertRaises(ValueError):run(x)

    def test_external_exact_pin_and_canonical_bytes(self):
        args=list(packed(*make()))
        for i in (7,9,11):
            bad=list(args);bad[i]='0'*64
            with self.subTest(i=i),self.assertRaises(ValueError):reduce_with_applicability(*bad)
        bad=list(args);bad[6]+=b'\n';bad[7]=h(bad[6])
        with self.assertRaises(ValueError):reduce_with_applicability(*bad)

    def test_crossed_generation_and_canonical_edition_profiles(self):
        for edition in (dict(release='pl-120-12',exclusions=['120-11']),
                        dict(release='120-12',exclusions=['11']),
                        dict(release='pl-120-12',exclusions=['12']),
                        dict(release='pl-120-12',exclusions=['011'])):
            x=make();c,m,_,_,p,_=x
            c['edition']=m['edition']=p['edition']=edition
            repin_c(x)
            with self.subTest(edition=edition),self.assertRaises(ValueError):run(x)

if __name__=='__main__':
    unittest.main()
