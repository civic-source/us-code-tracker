"""Invented full metadata scope, no XML/archive IO."""
import copy,json,unittest
from measurement_normalization import normalize_measurement
from fresh_member_measurement import wire as J,digest as H
from release_coverage import wire as C
from test_release_checkpoint_v2 import fixture as base,build

def fixture():
    f=base();central=copy.deepcopy(f[3]);archive={k:central[k] for k in ('edition','archiveBytes','archiveSha256','archiveEntries')}
    listing=b'invented listing'
    acq=dict(schema='usct.private-new-aggregate-acquisition/v1',candidateOnly=True,releaseAuthority=False,sourceMembersOpened=False,oldCustodyReused=False,publisherEdition='PL119-1',
      bytesWritten=archive['archiveBytes'],sha256=archive['archiveSha256'],listingSha256=H(listing))
    stamp=[1,2,33152,1,1000,archive['archiveBytes'],3,3]
    inventory=dict(schema='usct.private-fresh-generation-source-inventory-proposal/v1',generation='invented-only',edition='Online@119-1',
      publisherListing=dict(bytes=len(listing),sha256=H(listing)),candidateOnly=True,censusAuthority=False,releaseAuthority=False,
      aggregate=dict(bytes=archive['archiveBytes'],sha256=archive['archiveSha256'],centralDirectoryEntries=58,stamp=stamp,acquisitionMetadataSha256=H(J(acq))),
      members=[dict(slot=r['slot'],filename=r['member'],uncompressedBytes=r['memberBytes'],crc32=r['memberCrc32'],
        memberSha256=None,memberPayloadVerified=False,censusState='unknown',releaseAuthority=False,flags=0,compressionMethod=8,compressedBytes=100,headerOffset=n*10)
        for n,r in enumerate(central['members'])])
    central['sourceInventorySha256']=H(J(inventory))
    selected=central['members'][1];stops=['usc01.xml','usc25.xml','usc51.xml','usc52.xml']
    stop=dict(f[4],centralInventorySha256=H(C(central)))
    restriction=dict(schema='usct.private-fresh-generation-measurement-restrictions/v1',generation='invented-only',inventorySha256=H(J(inventory)),listingSha256=H(listing),stopMembers=stops,measurementOnly=True)
    plan=dict(schema='usct.private-fresh-member-measurement-plan/v1',generation='invented-only',inventorySha256=H(J(inventory)),listingSha256=H(listing),member=selected['member'],archiveSha256=archive['archiveSha256'],archiveBytes=archive['archiveBytes'],archiveEntries=58,archiveStamp=stamp,memberBytes=selected['memberBytes'],memberCrc32=selected['memberCrc32'],measurementOnly=True)
    policy=dict(schema='usct.private-fresh-member-measurement-policy/v1',inventorySha256=H(J(inventory)),listingSha256=H(listing),planSha256=H(J(plan)),allowedMember=selected['member'],stopMembers=stops,maxMemberBytes=1000,measurementOnly=True,restrictionSha256=H(J(restriction)))
    raw=dict(schema='usct.private-fresh-member-digest-measurement/v1',generation='invented-only',archiveSha256=archive['archiveSha256'],inventorySha256=H(J(inventory)),listingSha256=H(listing),planSha256=H(J(plan)),policySha256=H(J(policy)),restrictionSha256=H(J(restriction)),member=selected['member'],memberBytes=selected['memberBytes'],memberCrc32=selected['memberCrc32'],memberSha256='4'*64,originalMemberEofVerified=True,measurementOnly=True,candidateAuthority=False,censusAuthority=False,roleAuthority=False,releaseAuthority=False)
    review=dict(schema='usct.private-fresh-member-normalization-review/v1',rawSha256=H(J(raw)),rawBytes=len(J(raw)),inventorySha256=H(J(inventory)),listingSha256=H(listing),planSha256=H(J(plan)),policySha256=H(J(policy)),restrictionSha256=H(J(restriction)),acquisitionSha256=H(J(acq)),centralInventorySha256=H(C(central)),heldStopPolicySha256=H(C(stop)),archive=archive,selected=selected,memberSha256=raw['memberSha256'],originalMemberEofVerified=True,outerCustodyVerified=True,readback=dict(libraryFileId='libfile-invented',backingFileId='file_invented',version=0,bytes=len(J(raw)),sha256=H(J(raw)),verified=True),reviewedOutcome='verified-digest-measurement',measurementOnly=True,releaseAuthority=False)
    return dict(raw=raw,review=review,inventory=inventory,listing=listing,plan=plan,policy=policy,restriction=restriction,acquisition=acq,central=central,stop=stop)
def call(x,repin=False,readback=None,review_pin=None,**options):
    raw=J(x['raw']);r=copy.deepcopy(x['review'])
    if repin:
        r.update(rawSha256=H(raw),rawBytes=len(raw));r['readback'].update(bytes=len(raw),sha256=H(raw))
    kw={k:(C(x[k]) if k in ('central','stop') else J(x[k])) for k in ('inventory','plan','policy','restriction','acquisition','central','stop')}
    kw['listing']=x['listing']
    kw.update({k+'_pin':H(kw[k]) for k in ('policy','restriction','acquisition','central','stop')})
    return normalize_measurement(raw,H(raw),raw if readback is None else readback,J(r),review_pin or H(J(r)),**kw,**options)
# Invented appendix STOP observations use the existing normalization boundary;
# each restriction mutation re-pins the raw measurement and independent review.
def mixed_stop(measured=('usc05a.xml',), approved=('usc:5A',), *, remove_regular=None):
    x=fixture()
    names=sorted([n for n in x['restriction']['stopMembers'] if n!=remove_regular]+list(measured))
    x['restriction']['stopMembers']=names
    x['policy'].update(stopMembers=names,restrictionSha256=H(J(x['restriction'])))
    for k in ('raw','review'):
        x[k].update(policySha256=H(J(x['policy'])),restrictionSha256=H(J(x['restriction'])))
    ap=dict(schema='usct.checkpoint-appendix-measurement-stop-policy/v1',edition=x['central']['edition'],
        centralInventorySha256=H(C(x['central'])),restrictionSha256=H(J(x['restriction'])),stopSlots=list(approved))
    return x,ap


def authorize(x,policy,*,explicit_pin=None):
    raw=C(policy)
    x['review'].update(schema='usct.private-fresh-member-normalization-review/v2',
                       appendixStopPolicySha256=H(raw))
    return call(x,repin=True,appendix_stop=raw,appendix_stop_pin=H(raw) if explicit_pin is None else explicit_pin)


class AppendixStopTest(unittest.TestCase):
    def test_separate_policy_is_required_and_success_does_not_change_v1_output(self):
        x,p=mixed_stop()
        with self.assertRaisesRegex(ValueError,'^normalization-held$'):
            call(x,repin=True)
        clean=call(fixture())
        self.assertEqual(authorize(x,p),clean)
        self.assertEqual(authorize(*mixed_stop(('usc05a.xml','usc18a.xml'),('usc:18A','usc:5A'))),clean)

    def test_exact_policy_intersection_is_not_a_soft_subset(self):
        for measured,approved,removed in (
            ((),('usc:5A',),None),                        # missing appendix STOP in actual digest restriction
            (('usc05a.xml','usc18a.xml'),('usc:5A',),None), # extra known but not independently authorized
            (('usc05a.xml',),('usc:5A','usc:18A'),None),     # approved additional appendix not enforced by actual digest
            (('usc05a.xml',),('usc:5A',),'usc51.xml'),       # missing regular STOP
            (('usc05a.xml','usc07.xml'),('usc:5A',),None),   # unapproved extra regular STOP
        ):
            with self.subTest(measured=measured,approved=approved,removed=removed), \
                 self.assertRaisesRegex(ValueError,'^normalization-held$'):
                authorize(*mixed_stop(measured,approved,remove_regular=removed))

    def test_canonical_exact_appendix_slots_and_namespace_disjointness(self):
        for measured,approved in (
            (('usc05A.xml',),('usc:5A',)),                  # alias in restriction, even coherently re-pinned
            (('usc05a.xml',),('usc:5a',)),                  # alias policy slot
            (('usc05a.xml',),('usc:5A','usc:5A')),           # duplicate
            (('usc05a.xml',),('usc:5A','usc:25')),           # regular overlap
            (('usc05a.xml',),('usc:7A',)),                  # unregistered appendix
            ((),()),                                     # no change masquerading as extended policy
            (('usc05a.xml','usc18a.xml'),('usc:5A','usc:18A')), # unsorted appendix slot grammar
        ):
            with self.subTest(measured=measured,approved=approved), \
                 self.assertRaisesRegex(ValueError,'^normalization-held$'):
                authorize(*mixed_stop(measured,approved))

    def test_policy_cannot_attest_or_change_edition_or_other_independent_bindings(self):
        for patch in (
            {'edition':{'release':'pl-119-2','exclusions':[]}},
            {'centralInventorySha256':'0'*64},
            {'restrictionSha256':'0'*64},
            {'releaseAuthority':True},
            {'owner':'usc:5A'},
            {'schema':'usct.checkpoint-stop-policy/v1'},
            {'stopSlots':'usc:5A'},
            {'stopSlots':[True]},
        ):
            x,p=mixed_stop();p.update(patch)
            # Both the independently supplied pin and new review binding are
            # coherently re-computed to exercise content checks, not hash alone.
            with self.subTest(patch=patch),self.assertRaisesRegex(ValueError,'^normalization-held$'):
                authorize(x,p)

    def test_requires_independent_pin_and_versioned_review_binding(self):
        x,p=mixed_stop();raw=C(p);ap=H(raw)
        with self.assertRaisesRegex(ValueError,'^normalization-held$'):
            call(x,repin=True,appendix_stop=raw,appendix_stop_pin=ap)  # v1 review may not accept v2 policy
        x['review'].update(schema='usct.private-fresh-member-normalization-review/v2',
                           appendixStopPolicySha256='0'*64)
        with self.assertRaisesRegex(ValueError,'^normalization-held$'):
            call(x,repin=True,appendix_stop=raw,appendix_stop_pin=ap)
        x['review']['appendixStopPolicySha256']=ap
        for kwargs in ({'appendix_stop':raw},{'appendix_stop_pin':ap},
                       {'appendix_stop':raw+b'\n','appendix_stop_pin':H(raw+b'\n')},
                       {'appendix_stop':raw,'appendix_stop_pin':'0'*64}):
            with self.subTest(present=sorted(kwargs)),self.assertRaisesRegex(ValueError,'^normalization-held$'):
                call(x,repin=True,**kwargs)
        with self.assertRaisesRegex(ValueError,'^normalization-held$'):
            call(x,repin=True)  # policy review alone does not replace actual independent bytes

class Test(unittest.TestCase):
    def test_exact_held_output(self):
        x=fixture();out=json.loads(call(x));f=base()
        f[3].update(x['central']);f[4].update(x['stop']);f[1]['centralInventorySha256']=H(C(x['central']))
        f[5][:]=[out];f[1]['members'][1]['measurementSha256']=H(C(out))
        self.assertEqual(out['schema'],'usct.checkpoint-member-measurement/v1')
        self.assertEqual(out['slot'],'usc:2');self.assertFalse(out['releaseAuthority'])
        self.assertTrue(build(f))
    def test_coherent_raw_repins(self):
        for k,v in [('archiveSha256','0'*64),('member','usc51.xml'),('memberBytes',True),('memberBytes',501),
            ('memberCrc32','abcdef01'),('memberSha256','5'*64),('generation','foreign'),('originalMemberEofVerified',False),
            ('candidateAuthority',True),('censusAuthority',True),('roleAuthority',True),('releaseAuthority',True),
            ('policySha256','0'*64),('restrictionSha256','0'*64),('extra','invented prose')]:
            x=fixture();x['raw'][k]=v
            with self.subTest(field=k),self.assertRaisesRegex(ValueError,'^normalization-held$'):call(x,repin=True)
    def test_review_and_readback(self):
        for k,v in [('rawBytes',True),('rawSha256','0'*64),('memberSha256','0'*64),
            ('outerCustodyVerified',False),('originalMemberEofVerified',1),('releaseAuthority',True),
            ('reviewedOutcome','candidate-only'),('centralInventorySha256','0'*64),('acquisitionSha256','0'*64)]:
            x=fixture();x['review'][k]=v
            with self.subTest(field=k),self.assertRaises(ValueError):call(x)
        for k,v in [('verified',False),('bytes',1),('version',True),('libraryFileId','unverified'),('backingFileId','bad')]:
            x=fixture();x['review']['readback'][k]=v
            with self.assertRaises(ValueError):call(x)
        for options in (dict(readback=b'wrong'),dict(review_pin='0'*64)):
            with self.assertRaises(ValueError):call(fixture(),**options)
    def test_coherent_acquisition_edition(self):
        x=fixture();x['acquisition']['publisherEdition']='PL119-2'
        x['inventory']['aggregate']['acquisitionMetadataSha256']=H(J(x['acquisition']))
        invsha=H(J(x['inventory']))
        x['central']['sourceInventorySha256']=invsha
        x['stop']['centralInventorySha256']=H(C(x['central']))
        for k in ('restriction','plan','policy','raw','review'):x[k]['inventorySha256']=invsha
        x['policy']['restrictionSha256']=H(J(x['restriction']))
        x['policy']['planSha256']=H(J(x['plan']))
        for k in ('raw','review'):
            x[k].update(planSha256=H(J(x['plan'])),policySha256=H(J(x['policy'])),restrictionSha256=H(J(x['restriction'])))
        x['review'].update(acquisitionSha256=H(J(x['acquisition'])),centralInventorySha256=H(C(x['central'])),heldStopPolicySha256=H(C(x['stop'])))
        with self.assertRaises(ValueError):call(x,repin=True)
    def test_scope_context(self):
        edits=[lambda x:x['central']['members'][1].update(member='usc03.xml'),
          lambda x:x['central']['edition'].update(release='pl-119-2'),lambda x:x['central'].update(archiveBytes=True),
          lambda x:x['stop']['stopSlots'].remove('usc:51'),lambda x:x['review']['selected'].update(slot='usc:51'),
          lambda x:x['review']['selected'].update(memberBytes=True),lambda x:x['review']['archive'].update(archiveEntries=True),
          lambda x:x['policy'].update(stopMembers=[]),lambda x:x['restriction'].update(stopMembers=[]),
          lambda x:x['inventory']['members'][1].update(memberSha256='0'*64),lambda x:x['acquisition'].update(sourceMembersOpened=True)]
        for edit in edits:
            x=fixture();edit(x)
            with self.assertRaises(ValueError):call(x)
if __name__=='__main__':unittest.main()
