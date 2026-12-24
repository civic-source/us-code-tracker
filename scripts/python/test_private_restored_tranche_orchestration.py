"""Invented-only subprocess waits; no actual source, actor, registry or files."""
import copy
import subprocess
import sys
import unittest
from private_restored_tranche_report import digest,pin,wire
from private_restored_tranche_orchestration import PLAN,OBS,STEP,QUARANTINE,run_invented_tranche


def hashed(label):return digest(wire(label))
def packet(obj):
    raw=wire(obj);return raw,digest(raw)


def fixture():
    members=['usc07.xml','usc08.xml','usc09.xml','usc10.xml']
    keys=[hashed(['conflict',i]) for i in range(4)]
    manifest=packet(dict(schema='usct.private-restored-tranche-report-scope/v1',members=members,conflictKeys=keys))
    descriptors=[]
    for i,(m,k) in enumerate(zip(members,keys)):
        descriptors.append(dict(member=m,conflictKey=k,**{name:hashed([i,name]) for name in
            ('outerApprovalSha256','rootIdentitySha256','stageIdentitySha256','outputIdentitySha256','intentSha256')}))
    plan=dict(schema=PLAN,manifestSha256=manifest[1],inventedOnly=True,actualRunAuthorized=False,authority=False,
        descriptors=descriptors,**{name:hashed(name) for name in
        ('outerCollectorSha256','runnerSha256','sharedCustodySha256','registryIdentitySha256')})
    return manifest,plan


class Invented:
    def __init__(self,results,*,fault=None):
        self.manifest,self.plan=fixture();self.plan_pair=packet(self.plan)
        self.results=results;self.fault=fault;self.calls=[];self.i=0
    def executor(self,raw,p):
        d=pin(raw,p);i=self.i;self.i+=1
        self.calls.append(('execute',i));kind=self.results[i]
        if kind=='exception':raise OSError('invented executor fault')
        if kind=='timeout':
            try:
                subprocess.run([sys.executable,'-ISB','-c','import time;time.sleep(0.2)'],timeout=0.02,
                               check=False,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
            except subprocess.TimeoutExpired:rc,disp=None,'deadline-held'
            else:raise ValueError('invented timeout did not occur')
        else:
            rc=subprocess.run([sys.executable,'-ISB','-c','raise SystemExit('+str(kind)+')'],
                              timeout=2,check=False,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode
            disp='returned'
        obs=dict(schema=OBS,descriptorSha256=p,outerExit=dict(returncode=rc,disposition=disp),authority=False,
                 attemptSha256=hashed([i,'attempt']),parentExitSha256=hashed([i,'parent']),
                 captureSha256=hashed([i,'capture']),namespaceJoinSha256=hashed([i,'join']) if rc==0 else None,
                 candidateSha256=hashed([i,'candidate']) if rc==0 else None)
        if self.fault=='reuse-capture' and i==1:obs['captureSha256']=hashed([0,'capture'])
        if self.fault=='alias-obs' and i==0:obs['captureSha256']=obs['attemptSha256']
        if self.fault=='held-reused-as-capture' and i==1:obs['captureSha256']=hashed([0,'hold'])
        return packet(obs)
    def reviewer(self,dr,dp,orr,op,previous,previous_pin):
        d=pin(dr,dp);obs=pin(orr,op);i=self.i-1;self.calls.append(('review',i))
        rc=obs['outerExit']['returncode'];disp=obs['outerExit']['disposition']
        if self.fault=='review-exception' and i==0:raise OSError('invented reviewer fault')
        prior=[] if previous is None else pin(previous,previous_pin)['rows']
        verdict='verified-success' if rc==0 else 'verified-member-held' if rc==31 and disp=='returned' else 'global-or-unknown-held'
        row=dict(member=d['member'],conflictKey=d['conflictKey'],outerExit=obs['outerExit'],
            attemptSha256=obs['attemptSha256'],parentExitSha256=obs['parentExitSha256'],
            namespaceJoinSha256=obs['namespaceJoinSha256'] if verdict=='verified-success' else None,
            candidateSha256=obs['candidateSha256'] if verdict=='verified-success' else None,
            memberHeldEvidenceSha256=hashed([i,'hold']) if verdict=='verified-member-held' else None,
            teardownVerified=verdict!='global-or-unknown-held',custodyVerified=verdict!='global-or-unknown-held',
            registryVerified=verdict!='global-or-unknown-held',reviewDisposition=verdict)
        if self.fault=='cross-exit' and i==0:
            row.update(outerExit=dict(returncode=0,disposition='returned'),namespaceJoinSha256=hashed([i,'fake-join']),
                candidateSha256=hashed([i,'fake-candidate']),memberHeldEvidenceSha256=None,reviewDisposition='verified-success')
        if self.fault=='unsafe-held' and i==0:row['teardownVerified']=False
        if self.fault=='hold-alias-current-capture' and i==0:row['memberHeldEvidenceSha256']=obs['captureSha256']
        if self.fault=='hold-alias-prior-capture' and i==1:row['memberHeldEvidenceSha256']=hashed([0,'capture'])
        if self.fault=='cross-observation' and i==0:op=hashed('other-observation')
        if self.fault=='prefix-change' and i==1:
            prior[0]['parentExitSha256']=hashed('reclassified-prior')
        review=dict(schema='usct.private-restored-tranche-postflight-review/v1',manifestSha256=self.manifest[1],rows=prior+[row],authority=False)
        return packet(dict(schema=STEP,planSha256=self.plan_pair[1],descriptorSha256=dp,observationSha256=op,
            sharedCustodySha256=self.plan['sharedCustodySha256'],registryIdentitySha256=self.plan['registryIdentitySha256'],
            classificationReviewSha256=digest(wire(review)),classificationReview=review,authority=False))
    def quarantine(self,dr,dp,orr,op,sr,sp):
        i=self.i-1;self.calls.append(('quarantine',i));step=pin(sr,sp)
        return packet(dict(schema=QUARANTINE,planSha256=self.plan_pair[1],descriptorSha256=dp,observationSha256=op,
            stepReviewSha256=sp,memberHeldEvidenceSha256=step['classificationReview']['rows'][-1]['memberHeldEvidenceSha256'],
            sharedCustodySha256=self.plan['sharedCustodySha256'],
            registryIdentitySha256=hashed('wrong-registry') if self.fault=='bad-quarantine' else self.plan['registryIdentitySha256'],
            quarantineVerified=True,authority=False))
    def run(self):
        return run_invented_tranche(*self.manifest,*self.plan_pair,execute=self.executor,review=self.reviewer,quarantine=self.quarantine)


class TrancheOrchestration(unittest.TestCase):
    def states(self,r):return [x['state'] for x in r['rows']]
    def exits(self,r):return [x['outerExit'] for x in r['rows']]
    def test_all_success_waited_serial_and_no_authority(self):
        x=Invented([0,0,0,0]);out=x.run()
        self.assertEqual(self.states(out),['candidate-observed']*4)
        self.assertEqual(x.calls,[(k,i) for i in range(4) for k in ('execute','review')])
        self.assertEqual(self.exits(out),[dict(returncode=0,disposition='returned')]*4)
        self.assertTrue(all(v is False for k,v in out.items() if k.endswith(('Authorized','Authority'))))
    def test_member_hold_only_quarantined_then_next(self):
        x=Invented([0,31,0,0]);out=x.run()
        self.assertEqual(self.states(out),['candidate-observed','member-held','candidate-observed','candidate-observed'])
        self.assertEqual(self.exits(out)[1],dict(returncode=31,disposition='returned'))
        self.assertEqual(x.calls,[('execute',0),('review',0),('execute',1),('review',1),('quarantine',1),('execute',2),('review',2),('execute',3),('review',3)])
        self.assertIsNotNone(out['rows'][1]['quarantineReviewSha256'])
        self.assertTrue(all(r['quarantineReviewSha256'] is None for i,r in enumerate(out['rows']) if i!=1))
    def test_global_nonzero_stops_and_later_never_started(self):
        x=Invented([0,1,0,0]);out=x.run()
        self.assertEqual(self.states(out),['candidate-observed','tranche-held','not-started','not-started'])
        self.assertEqual(self.exits(out)[1],dict(returncode=1,disposition='returned'))
        self.assertEqual(x.calls,[('execute',0),('review',0),('execute',1),('review',1)])
    def test_timeout_stops_without_inventing_returncode(self):
        x=Invented([0,'timeout',0,0]);out=x.run()
        self.assertEqual(self.states(out),['candidate-observed','tranche-held','not-started','not-started'])
        self.assertEqual(self.exits(out)[1],dict(returncode=None,disposition='deadline-held'))
        self.assertEqual(x.calls,[('execute',0),('review',0),('execute',1),('review',1)])
    def test_crossed_review_fails_but_true_wait_retained(self):
        for fault in ('cross-exit','cross-observation','review-exception','unsafe-held'):
            x=Invented([31,0,0,0],fault=fault);out=x.run()
            with self.subTest(fault=fault):
                self.assertEqual(self.states(out),['tranche-held','not-started','not-started','not-started'])
                self.assertEqual(self.exits(out)[0],dict(returncode=31,disposition='returned'))
                self.assertIsNotNone(out['rows'][0]['observationSha256'])
                self.assertEqual(x.calls,[('execute',0),('review',0)])
    def test_bad_quarantine_stops_without_relabeling_reviewed_prefix(self):
        x=Invented([31,0,0,0],fault='bad-quarantine');out=x.run()
        self.assertEqual(self.states(out),['tranche-held','not-started','not-started','not-started'])
        self.assertEqual(out['rows'][0]['reason'],'member-quarantine-held')
        self.assertEqual(out['reviewedReport']['rows'][0]['state'],'member-held')
        self.assertIsNone(out['rows'][0]['quarantineReviewSha256'])
        self.assertEqual(x.calls,[('execute',0),('review',0),('quarantine',0)])
    def test_existing_review_prefix_cannot_be_rewritten(self):
        x=Invented([0,0,0,0],fault='prefix-change');out=x.run()
        self.assertEqual(self.states(out),['candidate-observed','tranche-held','not-started','not-started'])
        self.assertEqual(out['reviewedReport']['rows'][0]['parentExitSha256'],hashed([0,'parent']))
        self.assertEqual(x.calls,[('execute',0),('review',0),('execute',1),('review',1)])
    def test_reused_or_aliased_observation_proof_stops_before_review(self):
        x=Invented([0,0,0,0],fault='reuse-capture');out=x.run()
        self.assertEqual(self.states(out),['candidate-observed','tranche-held','not-started','not-started'])
        self.assertEqual(self.exits(out)[1],dict(returncode=0,disposition='returned'))
        self.assertEqual(x.calls,[('execute',0),('review',0),('execute',1)])
        x=Invented([0,0,0,0],fault='alias-obs');out=x.run()
        self.assertEqual(self.states(out),['tranche-held','not-started','not-started','not-started'])
        self.assertEqual(self.exits(out)[0],dict(returncode=0,disposition='returned'))
        self.assertEqual(x.calls,[('execute',0)])
    def test_held_evidence_cannot_alias_current_prior_or_later_capture(self):
        x=Invented([31,0,0,0],fault='hold-alias-current-capture');out=x.run()
        self.assertEqual(self.states(out),['tranche-held','not-started','not-started','not-started'])
        self.assertEqual(x.calls,[('execute',0),('review',0)])
        x=Invented([0,31,0,0],fault='hold-alias-prior-capture');out=x.run()
        self.assertEqual(self.states(out),['candidate-observed','tranche-held','not-started','not-started'])
        self.assertEqual(x.calls,[('execute',0),('review',0),('execute',1),('review',1)])
        x=Invented([31,0,0,0],fault='held-reused-as-capture');out=x.run()
        self.assertEqual(self.states(out),['member-held','tranche-held','not-started','not-started'])
        self.assertEqual(self.exits(out)[1],dict(returncode=0,disposition='returned'))
        self.assertEqual(x.calls,[('execute',0),('review',0),('quarantine',0),('execute',1)])
    def test_executor_fault_stops_without_fabricating_wait_or_review(self):
        x=Invented(['exception',0,0,0]);out=x.run()
        self.assertEqual(self.states(out),['tranche-held','not-started','not-started','not-started'])
        self.assertIsNone(out['rows'][0]['outerExit'])
        self.assertEqual(x.calls,[('execute',0)])
    def test_bad_plan_never_executes(self):
        for mode in ('wrong-order','shared-output','same-intent','real-authority','not-invented','shared-registry'):
            x=Invented([0,0,0,0]);p=x.plan
            if mode=='wrong-order':p['descriptors'].reverse()
            elif mode=='shared-output':p['descriptors'][1]['outputIdentitySha256']=p['descriptors'][0]['outputIdentitySha256']
            elif mode=='same-intent':p['descriptors'][0]['intentSha256']=p['descriptors'][0]['outerApprovalSha256']
            elif mode=='real-authority':p['actualRunAuthorized']=True
            elif mode=='not-invented':p['inventedOnly']=False
            else:p['registryIdentitySha256']=p['sharedCustodySha256']
            x.plan_pair=packet(p)
            with self.subTest(mode=mode),self.assertRaises(ValueError):x.run()
            self.assertEqual(x.calls,[])

if __name__=='__main__':unittest.main()
