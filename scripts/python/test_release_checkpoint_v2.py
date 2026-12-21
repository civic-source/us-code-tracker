"""Invented full-scope metadata only. No actual source or remote operations."""
import unittest
from release_checkpoint import build_generation_v2, genesis, generation
from test_release_checkpoint import raw, pin, digest, material, apply, fixture as v1_fixture


def fixture():
    edition={'release':'pl-119-1','exclusions':[]}
    regular=[dict(slot=f'usc:{i}',family='regular',requirement='required',member=f'usc{i:02}.xml',
                  interpretation='owner-bearing') for i in range(1,55) if i!=53]
    appendix=[dict(slot=f'usc:{i}A',family='appendix',requirement='required',member=f'usc{i:02}{letter}.xml',
                   interpretation='publisher-notice' if i==50 else 'owner-bearing')
              for i,letter in [(5,'A'),(11,'a'),(18,'a'),(28,'a'),(50,'A')]]
    reserved=dict(slot='usc:53',family='reserved',requirement='reserved',member=None,interpretation='reserved')
    all_required=regular+appendix
    c=dict(schema='usct.release-coverage/v2',edition=edition,generationSha256='1'*64,
           slots=all_required+[reserved],methodIdentities={'current-listing':[r['slot'] for r in all_required],
              'release-point-listing':[r['slot'] for r in all_required],'aggregate-inventory':[r['member'] for r in all_required]},
           proofScope='candidate')
    central=[dict(slot=r['slot'],member=r['member'],memberBytes=500,memberCrc32='12345678') for r in all_required]
    inventory=dict(schema='usct.checkpoint-central-inventory/v1',sourceInventorySha256='3'*64,edition=edition,
                   archiveBytes=3000,archiveSha256='2'*64,archiveEntries=58,members=central)
    m=dict(schema='usct.checkpoint-member-measurement/v1',edition=edition,archiveSha256='2'*64,
           archiveBytes=3000,archiveEntries=58,centralInventorySha256=pin(inventory),**central[1],
           memberSha256='4'*64,memberEofVerified=True,outerCustodyVerified=True,releaseAuthority=False)
    members=[dict(row,acquisitionState='member-digest-verified' if row['slot']=='usc:2' else 'central-metadata-only',
                  memberSha256=m['memberSha256'] if row['slot']=='usc:2' else None,
                  measurementSha256=pin(m) if row['slot']=='usc:2' else None) for row in central[:53]]
    excluded=[dict(row,acquisitionState='central-metadata-only',memberSha256=None,measurementSha256=None,
                   exclusionReason='regular-profile-exclusion') for row in central[53:]]
    source=dict(schema='usct.checkpoint-source/v2',edition=edition,archiveBytes=3000,archiveSha256='2'*64,
                archiveEntries=58,centralInventorySha256=pin(inventory),members=members,appendixExclusions=excluded)
    policy=dict(schema='usct.checkpoint-stop-policy/v1',edition=edition,centralInventorySha256=pin(inventory),
                stopSlots=['usc:1','usc:25','usc:51','usc:52'])
    _,_,recipe=v1_fixture()
    plan=['usc:2'];holds={r['slot']:('operational-stop' if r['slot'] in policy['stopSlots'] else 'deferred')
                           for r in members if r['slot'] not in plan}
    return c,source,recipe,inventory,policy,[m],plan,holds


def build(f,*,policy_pin=None):
    c,s,r,i,p,measurements,plan,holds=f
    return build_generation_v2(raw(c),pin(c),raw(s),pin(s),raw(r),pin(r),
        raw(i),pin(i),raw(p),policy_pin or pin(p),[(raw(m),pin(m)) for m in measurements],plan,holds)


class Test(unittest.TestCase):
    def test_full_scope_null_holds_and_external_plan(self):
        f=fixture();g=build(f);obj,rows=generation(g,__import__('hashlib').sha256(g).hexdigest())
        self.assertEqual(len(rows),53);self.assertEqual(len(obj['appendixExclusions']),5)
        self.assertEqual(obj['plan'],['usc:2']);self.assertEqual(len(obj['holds']),52)
        self.assertIsNone(rows['usc:51']['memberSha256'])
        self.assertEqual(obj['holdReasons']['usc:25'],'operational-stop')
        self.assertEqual(__import__('json').loads(genesis(g,__import__('hashlib').sha256(g).hexdigest()))['entries'],[])

    def test_coherent_source_scope_and_measurement_mutations(self):
        def mutations():
            yield lambda f:f[1]['members'].pop()
            yield lambda f:f[1]['members'].reverse()
            yield lambda f:f[1]['appendixExclusions'].pop()
            yield lambda f:f[1]['appendixExclusions'][0].update(member='usc05a.xml')
            yield lambda f:f[1]['members'][0].update(memberSha256='0'*64)
            yield lambda f:f[1]['members'][1].update(memberSha256=None)
            yield lambda f:f[1]['members'][1].update(measurementSha256='0'*64)
            yield lambda f:f[1]['members'][1].update(memberCrc32='87654321')
            yield lambda f:f[1].update(centralInventorySha256='0'*64)
            yield lambda f:f[1]['members'][0].update(acquisitionState='member-digest-verified',memberSha256='4'*64,
                    measurementSha256=f[1]['members'][1]['measurementSha256'])
            yield lambda f:f[5][0].update(outerCustodyVerified=False)
            yield lambda f:f[0]['slots'].pop()
            yield lambda f:f[0]['methodIdentities']['aggregate-inventory'].pop()
        for n,mutate in enumerate(mutations()):
            f=fixture();mutate(f)
            with self.subTest(n=n),self.assertRaises(ValueError):build(f)

    def test_planned_checkpoint_and_no_grants(self):
        g=build(fixture());prior=genesis(g,digest(g))
        result=__import__('json').loads(apply(g,prior,material(g,prior)))
        self.assertEqual(result['sequence'],1)
        self.assertEqual(result['entries'][0]['slot'],'usc:2')
        self.assertIs(result['releaseAuthority'],False)
        with self.assertRaises(ValueError):apply(g,prior,material(g,prior,'usc:51'))
        with self.assertRaises(ValueError):apply(g,prior,material(g,prior),readback_pin='0'*64)
        with self.assertRaises(ValueError):apply(g,prior,material(g,prior),review_pin='0'*64)

    def test_stop_and_held_partition(self):
        f=fixture();trusted=pin(f[4]);f[4]['stopSlots'].remove('usc:51')
        with self.assertRaises(ValueError):build(f,policy_pin=trusted)
        # Coherently measured STOP remains forbidden under the same policy.
        f=fixture();row=next(r for r in f[1]['members'] if r['slot']=='usc:51')
        measured=dict(f[5][0],slot=row['slot'],member=row['member'],memberBytes=row['memberBytes'],
                      memberCrc32=row['memberCrc32'],memberSha256='5'*64)
        f[5].append(measured);row.update(acquisitionState='member-digest-verified',
                                        memberSha256='5'*64,measurementSha256=pin(measured))
        f[6].append('usc:51');del f[7]['usc:51']
        with self.assertRaises(ValueError):build(f)
        f=fixture();f[6].append('usc:51');del f[7]['usc:51']
        with self.assertRaises(ValueError):build(f)
        f=fixture();del f[7]['usc:25']
        with self.assertRaises(ValueError):build(f)
        f=fixture();f[7]['usc:51']='deferred'
        with self.assertRaises(ValueError):build(f)
        f=fixture();f[6].append('usc:53')
        with self.assertRaises(ValueError):build(f)

if __name__=='__main__':unittest.main()
