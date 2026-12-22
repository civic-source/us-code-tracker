"""Invented metadata only; no archive/actual source or transport."""
import hashlib
import json
import unittest

from release_checkpoint import build_generation, genesis, verify_member_checkpoint


def raw(x):
    return json.dumps(x,sort_keys=True,separators=(',',':')).encode()


def digest(x):
    return hashlib.sha256(x).hexdigest()


def pin(x):
    return digest(raw(x))


def fixture():
    edition={'release':'pl-119-1','exclusions':[]}
    slots=[dict(slot=f'usc:{i}',family='regular',requirement='required',member=f'usc{i:02}.xml',
                interpretation='owner-bearing') for i in (2,3,4)]
    c=dict(schema='usct.release-coverage/v2',edition=edition,generationSha256='1'*64,slots=slots,
           methodIdentities={'current-listing':['2','3','4'],'release-point-listing':['2','3','4'],
                             'aggregate-inventory':[r['member'] for r in slots]},proofScope='candidate')
    s=dict(schema='usct.checkpoint-source/v1',edition=edition,archiveBytes=3000,archiveSha256='2'*64,
           archiveEntries=3,members=[dict(slot=r['slot'],member=r['member'],memberBytes=500,
               memberSha256=str(i)*64,memberCrc32='12345678') for i,r in enumerate(slots,3)])
    r=dict(schema='usct.checkpoint-recipe/v1',commit='a'*40,tree='b'*40,producerSha256='6'*64,
           verifierSha256='7'*64,runnerSha256='8'*64)
    return c,s,r


def make_gen():
    c,s,r=fixture()
    return build_generation(raw(c),pin(c),raw(s),pin(s),raw(r),pin(r),['usc:2','usc:4'],['usc:3'])


def material(g,prior,slot='usc:2'):
    gd=digest(g);p=digest(prior);m=next(x for x in json.loads(g)['members'] if x['slot']==slot)
    row=[0,0,'native',('a' if slot=='usc:2' else 'd')*64,'b'*64,'active','c'*64,'ordinary-flat']
    roster=json.dumps(row,separators=(',',':')).encode()+b'\n'
    def framed(prefix,items):
        h=hashlib.sha256(prefix+b'\0')
        for item in items:
            b=json.dumps(item,separators=(',',':')).encode();h.update(len(b).to_bytes(4,'big'));h.update(b)
        return h.hexdigest()
    cand=dict(schema='usct.checkpoint-candidate/v1',generationSha256=gd,slot=slot,
              memberSha256=m['memberSha256'],rosterSha256=digest(roster),rosterBytes=len(roster),
              candidateOnly=True,releaseAuthority=False)
    ind=dict(schema='usct.private-independent-native-ordered-census/v1',edition='Online@119-1',
             member=m['member'],memberSha256=m['memberSha256'],memberBytes=m['memberBytes'],
             memberCrc32=m['memberCrc32'],archiveSha256='2'*64,comparedRosterSha256=digest(roster),
             originalMemberEofVerified=True,independentMembershipStatusChecked=True,
             independentPhysicalOrderChecked=True,roleAuthority=False,routeAuthority=False,
             searchAuthority=False,releaseEligible=False,nativeOwners=1,publisherStatuses={'active':1},
             orderedIdentitySha256=framed(b'usct-identity-census-v1',[row[:6]]),
             nativeCoordinatesSha256=framed(b'usct-coordinates-v1',[row[6]]))
    b=dict(schema='usct.checkpoint-bundle/v1',generationSha256=gd,priorSha256=p,slot=slot,
           candidateSha256=pin(cand),rosterSha256=digest(roster),independentSha256=pin(ind))
    rev=dict(schema='usct.checkpoint-review/v1',generationSha256=gd,priorSha256=p,bundleSha256=pin(b),
             candidateSha256=pin(cand),independentSha256=pin(ind),decision='verified-metadata-only')
    return b,cand,roster,ind,rev


def apply(g,p,parts,*,review_pin=None,readback_pin=None,prior_pin=None):
    b,c,ro,i,w=parts
    return verify_member_checkpoint(g,digest(g),p,prior_pin or digest(p),raw(b),pin(b),
        raw(c),ro,raw(i),raw(w),review_pin or pin(w),dict(bundleSha256=pin(b),candidateSha256=pin(c),
        rosterSha256=readback_pin or digest(ro),independentSha256=pin(i),reviewSha256=pin(w)))


class Test(unittest.TestCase):
    def test_two_distinct_members_and_no_grants(self):
        g=make_gen();p=genesis(g,digest(g))
        a=apply(g,p,material(g,p));z=apply(g,a,material(g,a,'usc:4'))
        o=json.loads(z);self.assertEqual(o['sequence'],2);self.assertEqual(o['previousSha256'],digest(a))
        self.assertEqual([x['slot'] for x in o['entries']],['usc:2','usc:4'])
        self.assertIs(o['releaseAuthority'],False)
        with self.assertRaises(ValueError):apply(g,z,material(g,z,'usc:4'))

    def test_holds_order_stale_and_missing(self):
        g=make_gen();p=genesis(g,digest(g));a=apply(g,p,material(g,p))
        for slot in ('usc:3','usc:4'):
            with self.assertRaises(ValueError):apply(g,p,material(g,p,slot))
        with self.assertRaises(ValueError):apply(g,a,material(g,p,'usc:4'))
        with self.assertRaises(ValueError):apply(g,p,material(g,p),prior_pin='0'*64)
        with self.assertRaises(ValueError):apply(g,b'',material(g,p))

    def test_readback_and_external_review(self):
        g=make_gen();p=genesis(g,digest(g));parts=material(g,p)
        for kw in ({'readback_pin':'0'*64},{'review_pin':'0'*64}):
            with self.assertRaises(ValueError):apply(g,p,parts,**kw)
        b,c,ro,i,w=parts
        with self.assertRaises(ValueError):apply(g,p,(b,c,ro+b' ',i,w))

    def test_coherent_repin_mutants(self):
        g=make_gen();p=genesis(g,digest(g))
        for key,val in [('releaseEligible',True),('nativeOwners',2),('member','usc04.xml'),
                        ('publisherStatuses',{'unknown':1}),('edition','Online@119-2'),
                        ('orderedIdentitySha256','0'*64),('rawText','<xml/>')]:
            b,c,ro,i,w=material(g,p);i[key]=val
            b['independentSha256']=pin(i);w['independentSha256']=pin(i);w['bundleSha256']=pin(b)
            with self.subTest(key=key),self.assertRaises(ValueError):apply(g,p,(b,c,ro,i,w))
        b,c,ro,i,w=material(g,p);w['decision']='approved'
        with self.assertRaises(ValueError):apply(g,p,(b,c,ro,i,w))

    def test_generation_exact(self):
        c,s,r=fixture()
        for plan,holds in [(['usc:2','usc:2'],['usc:3']),(['usc:3'],['usc:3']),(['usc:9'],[])]:
            with self.assertRaises(ValueError):build_generation(raw(c),pin(c),raw(s),pin(s),raw(r),pin(r),plan,holds)
        s['edition']={'release':'pl-119-2','exclusions':[]}
        with self.assertRaises(ValueError):build_generation(raw(c),pin(c),raw(s),pin(s),raw(r),pin(r),['usc:2'],[])

    def test_cross_generation_and_fork(self):
        c,s,r=fixture();g=make_gen();p=genesis(g,digest(g))
        r['runnerSha256']='9'*64
        other=build_generation(raw(c),pin(c),raw(s),pin(s),raw(r),pin(r),['usc:2','usc:4'],['usc:3'])
        with self.assertRaises(ValueError):apply(other,p,material(g,p))
        a=apply(g,p,material(g,p))
        # A stale previous head cannot be accepted under the current external CAS pin.
        with self.assertRaises(ValueError):apply(g,p,material(g,p),prior_pin=digest(a))
        v=json.loads(a);v['entries'][0]['slot']='usc:4'
        bad=raw(v)
        with self.assertRaises(ValueError):apply(g,bad,material(g,bad,'usc:4'))

    def test_wrong_candidate_and_unknown_roster(self):
        g=make_gen();p=genesis(g,digest(g));b,c,ro,i,w=material(g,p)
        c['memberSha256']='0'*64
        b['candidateSha256']=pin(c);w['candidateSha256']=pin(c);w['bundleSha256']=pin(b)
        with self.assertRaises(ValueError):apply(g,p,(b,c,ro,i,w))
        b,c,ro,i,w=material(g,p);row=json.loads(ro);row[5]='unknown'
        ro=json.dumps(row,separators=(',',':')).encode()+b'\n'
        c['rosterSha256']=b['rosterSha256']=i['comparedRosterSha256']=digest(ro)
        c['rosterBytes']=len(ro);i['publisherStatuses']={'unknown':1}
        b['candidateSha256']=w['candidateSha256']=pin(c)
        b['independentSha256']=w['independentSha256']=pin(i);w['bundleSha256']=pin(b)
        with self.assertRaises(ValueError):apply(g,p,(b,c,ro,i,w))

    def test_full_scope_and_method_identities(self):
        c,s,r=fixture()
        for holds in ([],['usc:3']):
            with self.subTest(holds=holds),self.assertRaises(ValueError):
                build_generation(raw(c),pin(c),raw(s),pin(s),raw(r),pin(r),['usc:2'],holds)
        for method,value in [('current-listing',None),('release-point-listing',[]),
                             ('current-listing',['2','2']),('aggregate-inventory',['usc02.xml','usc03.xml']),
                             ('release-point-listing',[True])]:
            c,s,r=fixture();c['methodIdentities'][method]=value
            with self.subTest(method=method,value=value),self.assertRaises(ValueError):
                build_generation(raw(c),pin(c),raw(s),pin(s),raw(r),pin(r),['usc:2','usc:4'],['usc:3'])
        c,s,r=fixture();s['members'].pop()
        with self.assertRaises(ValueError):
            build_generation(raw(c),pin(c),raw(s),pin(s),raw(r),pin(r),['usc:2'],['usc:3'])

    def test_clean_profile_two_rows(self):
        g=make_gen();p=genesis(g,digest(g))
        for case in ('distinct','locator','coordinate'):
            b,c,ro,i,w=material(g,p)
            first=json.loads(ro)
            second=[0,1,'native','d'*64,'e'*64,'active','f'*64,'ordinary-flat']
            if case=='locator':second[4]=first[4]
            if case=='coordinate':second[6]=first[6]
            roster=b''.join(json.dumps(row,separators=(',',':')).encode()+b'\n' for row in (first,second))
            def framed(prefix,items):
                h=hashlib.sha256(prefix+b'\0')
                for item in items:
                    data=json.dumps(item,separators=(',',':')).encode()
                    h.update(len(data).to_bytes(4,'big'));h.update(data)
                return h.hexdigest()
            c['rosterBytes']=len(roster);c['rosterSha256']=b['rosterSha256']=i['comparedRosterSha256']=digest(roster)
            i.update(nativeOwners=2,publisherStatuses={'active':2},
                     orderedIdentitySha256=framed(b'usct-identity-census-v1',[first[:6],second[:6]]),
                     nativeCoordinatesSha256=framed(b'usct-coordinates-v1',[first[6],second[6]]))
            b['candidateSha256']=w['candidateSha256']=pin(c)
            b['independentSha256']=w['independentSha256']=pin(i);w['bundleSha256']=pin(b)
            with self.subTest(case=case):
                if case=='distinct':self.assertEqual(json.loads(apply(g,p,(b,c,roster,i,w)))['sequence'],1)
                else:
                    with self.assertRaises(ValueError):apply(g,p,(b,c,roster,i,w))
