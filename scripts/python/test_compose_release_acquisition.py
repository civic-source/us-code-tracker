"""Invented-only acquisition composer tests."""
import json
import unittest
from unittest.mock import patch
from release_coverage import reduce,wire
from test_release_coverage import fixture,packed,h,witness_for
import compose_release_acquisition as comp

class Composer(unittest.TestCase):
    def model(self):
        c,m,_=fixture()
        for slot in ('usc:2','usc:3'):
            m['members'][slot].update(acquisition='held',memberBytes=None,memberCrc32=None,memberSha256=None,census='held')
        return c,m,witness_for(c,m)
    def packet(self,members,source):
        return dict(schema='usct.private-restored-member-digest-batch-receipt/v2',batchSha256=h('batch'),
                    measurementOnly=True,historicalNeverIssuedProven=False,
                    members=[dict(member=f'usc{n:02}.xml',memberBytes=100+n,memberCrc32='01020304',
                         memberSha256=h(str(n)),conflictKey=comp.key(source['archiveSha256'],f'usc{n:02}.xml'),
                         eligibilitySha256=h('elig'),claimSha256=h('claim'),originalMemberEofVerified=True)
                         for n in members],**source,**{k:False for k in comp.AUTH})
    def inputs(self,groups):
        c,m,w=self.model()
        source={k:h(k) for k in comp.SOURCE_PINS}
        packets=[self.packet(g,source) for g in groups]
        raw=[wire(p)+b'\n' for p in packets]
        review=dict(schema='usct.private-release-acquisition-composition-review/v1',contractSha256=h(wire(c)),
                    generationSha256=c['generationSha256'],edition=c['edition'],
                    predecessorMetadataSha256=h(wire(m)),predecessorWitnessSha256=h(wire(w)),
                    custodyEvidenceSha256=h('custody-evidence'),stopMembers=[],**source,
                    packets=[dict(packetSha256=h(b),terminalSha256=h('term'+str(i)),postflightSha256=h('post'+str(i)),
                     members=[dict(slot=f'usc:{n}',**{k:r[k] for k in ('member',*comp.MEMBER_FIELDS)})
                             for n,r in zip(g,p['members'],strict=True)])
                             for i,(g,p,b) in enumerate(zip(groups,packets,raw,strict=True))])
        return (c,m,w,packets,review)
    def call(self,c,m,w,p,review):
        raw=[wire(x)+b'\n' for x in p]
        return comp.compose_acquisition(*packed(c,m,w),tuple((b,h(b)) for b in raw),*packed(review))
    def test_exact_inverse_and_unrelated_report_fields(self):
        for groups in (((2,),),((3,2),),((2,),(3,))):
            c,m,w,p,r=self.inputs(groups)
            before=reduce(*packed(c,m,w))
            m2,w2=self.call(c,m,w,p,r)
            outm,outw=json.loads(m2),json.loads(w2)
            self.assertEqual(wire(outm),m2);self.assertEqual(wire(outw),w2)
            after=reduce(*packed(c,outm,outw))
            slots=[f'usc:{n}' for g in groups for n in g]
            same=json.loads(wire(before))
            for row in same['members']:
                if row['slot'] in slots:row['acquisition']='verified'
            same['acquisition']['verified']+=len(slots);same['acquisition']['held']-=len(slots)
            self.assertEqual(after,same)
            for slot in slots:
                outm['members'][slot]=m['members'][slot];del outw['members'][slot]
            self.assertEqual(wire(outm),wire(m));self.assertEqual(wire(outw),wire(w))
    def test_coherent_bad_packets_and_reviews_hold(self):
        for case in ('order','partial','duplicate','wrong-slot','false-eof','authority','source','key','old-witness',
                     'stop','prior','review-generation','bool-width','no-lf'):
            with self.subTest(case=case):
                c,m,w,p,r=self.inputs(((2,3),))
                if case=='order':p[0]['members'].reverse()
                elif case=='partial':p[0]['members'].pop()
                elif case=='duplicate':p[0]['members'][1]=p[0]['members'][0];r['packets'][0]['members'][1]=r['packets'][0]['members'][0]
                elif case=='wrong-slot':r['packets'][0]['members'][0]['slot']='usc:1'
                elif case=='false-eof':p[0]['members'][1]['originalMemberEofVerified']=False
                elif case=='authority':p[0]['releaseAuthority']=True
                elif case=='source':p[0]['archiveSha256']=h('crossed')
                elif case=='key':p[0]['members'][0]['conflictKey']=h('crossed')
                elif case=='old-witness':w['members']['usc:2']=dict(w['members']['usc:1'])
                elif case=='stop':r['stopMembers']=['usc02.xml']
                elif case=='prior':m['members']['usc:2']['acquisition']='missing'
                elif case=='review-generation':r['generationSha256']=h('other')
                elif case=='bool-width':p[0]['members'][0]['memberBytes']=True;r['packets'][0]['members'][0]['memberBytes']=True
                if case=='no-lf':
                    raw=wire(p[0]);r['packets'][0]['packetSha256']=h(raw)
                    with self.assertRaises(ValueError):comp.compose_acquisition(*packed(c,m,w),((raw,h(raw)),),*packed(r))
                    continue
                r['packets'][0]['packetSha256']=h(wire(p[0])+b'\n')
                r['predecessorMetadataSha256']=h(wire(m));r['predecessorWitnessSha256']=h(wire(w))
                with self.assertRaises(ValueError):self.call(c,m,w,p,r)
    def test_second_packet_failure_and_pre_hash_cap(self):
        c,m,w,p,r=self.inputs(((2,),(3,)))
        p[1]['members'][0]['memberSha256']=h('crossed')
        with self.assertRaises(ValueError):self.call(c,m,w,p,r)
        raw=b'x'*(comp.PACKET_CAP+1)
        with patch.object(comp,'digest',side_effect=AssertionError('hash before cap')),patch.object(comp,'load',side_effect=AssertionError('parse before cap')):
            with self.assertRaises(ValueError):comp.compose_acquisition(*packed(c,m,w),((raw,h(raw)),),*packed(r))

if __name__=='__main__':unittest.main()
