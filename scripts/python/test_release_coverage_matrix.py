"""Invented release report fixtures; no corpus, network or publication."""
import copy,json,unittest
from hashlib import sha256
from release_coverage import (SCHEMA,WITNESS,PHASES,PROOF_FIELDS,DIGEST_PROOF,DIGEST_DOMAIN,
                              wire,reduce,_digest_report)
from release_coverage_matrix import summarize

H=lambda b:sha256(b).hexdigest()
def pin(x):
    b=wire(x);return b,H(b)

def fixture():
    slots=[dict(slot='usc:1',family='regular',requirement='required',member='usc01.xml',interpretation='owner-bearing'),
           dict(slot='usc:2',family='regular',requirement='required',member='usc02.xml',interpretation='owner-bearing'),
           dict(slot='usc:53',family='reserved',requirement='reserved',member=None,interpretation='reserved')]
    ed=dict(release='120-1',exclusions=[]);gen='a'*64
    c=dict(schema=SCHEMA,edition=ed,generationSha256=gen,slots=slots,proofScope='candidate',
           methodIdentities={k:['usc01.xml','usc02.xml'] for k in ('current-listing','release-point-listing','aggregate-inventory')})
    cb,ch=pin(c)
    p={k:dict(state='not-run',reason='not-run',evidence=None) for k in PHASES}
    p['notes']=dict(state='held',reason='invented-shape',evidence=None)
    row=dict(owner='id-invented',ordinal=0,disposition='active',phases=p)
    def member(slot,a,c,n=None,owners=(),digest=None):
        return dict(slot=slot,acquisition=a,memberBytes=12 if digest else None,memberCrc32='12345678' if digest else None,
                    memberSha256=digest,census=c,censusSha256='c'*64 if c=='verified' else None,
                    ownerCount=n,noticeSha256=None,owners=list(owners))
    m=dict(schema=SCHEMA,contractSha256=ch,generationSha256=gen,edition=ed,evidence={},
           methods={'current-listing':dict(state='verified',captureSha256='d'*64,identities=['usc01.xml','usc02.xml']),
                    'release-point-listing':dict(state='unobserved',captureSha256=None,identities=None),
                    'aggregate-inventory':dict(state='held',captureSha256=None,identities=None)},
           members={'usc:1':member('usc:1','verified','verified',1,[row],'b'*64),
                    'usc:2':member('usc:2','held','unknown'),
                    'usc:53':member('usc:53','not-required','not-applicable')})
    w=dict(schema=WITNESS,contractSha256=ch,generationSha256=gen,approvedEvidence=[],
           methods={'current-listing':'d'*64},
           members={'usc:1':dict(member='usc01.xml',memberBytes=12,memberCrc32='12345678',memberSha256='b'*64,
                    censusSha256='c'*64,noticeSha256=None,owners=[dict(owner='id-invented',ordinal=0,disposition='active')])})
    mb,mh=pin(m);wb,wh=pin(w)
    return c,reduce(cb,ch,mb,mh,wb,wh)

def bundle(c,r,terminal_lf=False):
    cb,ch=pin(c);rb,rh=pin(r)
    t=dict(schema='usct.private-release-coverage-member-report-terminal/v1',phase='exact-report-only',
           stdoutAccepted=True,stdoutSha256=rh,stderrSha256=H(b''),exitSha256='e'*64,priorReportSha256='f'*64,
           releaseAuthority=False,nationalOwnerDenominator=r['nationalOwnerDenominator'],rosterReconciled=r['rosterReconciled'])
    tb,th=pin(t)
    if terminal_lf:tb+=b'\n';th=H(tb)
    x=dict(schema='usct.release-coverage-exception-review/v1',contractSha256=ch,generationSha256=c['generationSha256'],
           reportSha256=rh,terminalSha256=th,historyGateSha256=None)
    xb,xh=pin(x)
    return [cb,ch,rb,rh,tb,th,xb,xh]

class MatrixTests(unittest.TestCase):
    def test_exact_report_view_and_order(self):
        c,r=fixture();before=wire(r);args=bundle(c,r)
        raw=summarize(*args);self.assertEqual(wire(r),before);o=json.loads(raw)
        self.assertEqual([x['slot'] for x in o['members']],['usc:1','usc:2','usc:53'])
        self.assertEqual(o['unknownRequiredSlots'],['usc:2']);self.assertIsNone(o['nationalOwnerDenominator'])
        self.assertEqual(o['knownOwnerLowerBound'],1)
        self.assertEqual(o['members'][0]['phaseCounts']['notes']['held'],1)
        self.assertIsNone(o['members'][1]['phaseCounts']);self.assertIsNone(o['members'][1]['ownerCount'])
        self.assertEqual(o['members'][2]['phaseCoverage'],'not-applicable')
        groups={(x['gate'],x['reason']):x for x in o['exceptions']}
        self.assertEqual(groups['notes','invented-shape']['knownAffectedOwners'],1)
        self.assertEqual(groups['owner-phases','census-not-verified']['slots'],['usc:2'])
        self.assertTrue(o['reportOnly']);self.assertFalse(o['releaseAuthority'])
        self.assertEqual(o['historyReconciliation'],'not-evaluated');self.assertEqual(o['benchmark'],'not-measured')
        rr=copy.deepcopy(r);rr['members'].reverse();again=json.loads(summarize(*bundle(c,rr)))
        for k in ('members','exceptions','nationalOwnerDenominator'):self.assertEqual(o[k],again[k])
        self.assertEqual(raw,summarize(*args))
    def digest_fixture(self):
        c,r=fixture();m=r['members'][1];m['acquisition']='verified';r['acquisition']['held']-=1;r['acquisition']['verified']+=1
        # Invented digest-only report augmentation using existing reducer helper;
        # this tests consumer count handling, not independent digest proof admission.
        proof={k:'a'*64 for k in PROOF_FIELDS}
        proof.update(schema=DIGEST_PROOF,slot='usc:2',member='usc02.xml',edition='Online@120-1',ownerCount=4,
                     ownerIdentityDomain=DIGEST_DOMAIN,memberBytes=12,memberCrc32='12345678',publisherStatuses={'active':4},
                     rosterBytes=1000,maintainedCommit='a'*40,maintainedTree='b'*40,candidateOnly=True,
                     releaseAuthority=False,roleAuthority=False,routeAuthority=False,searchAuthority=False)
        return c,_digest_report(r,{'usc:2':proof})
    def test_digest_count_no_fabricated_rows(self):
        c,d=self.digest_fixture();o=json.loads(summarize(*bundle(c,d)))
        self.assertEqual(o['knownOwnerLowerBound'],5);self.assertEqual(o['rawOwnerRowsCount'],1)
        self.assertEqual(o['digestOnlyNativeOwnerCount'],4);self.assertIsNone(o['nationalOwnerDenominator'])
        self.assertEqual(o['members'][1]['phaseCoverage'],'digest-count-only');self.assertIsNone(o['members'][1]['phaseCounts'])
        self.assertEqual(o['unknownRequiredSlots'],[])
    def test_digest_contract_and_proof_scope_cannot_be_rebound(self):
        for field,value in (('interpretation','publisher-notice'),('family','appendix')):
            c,d=self.digest_fixture();c['slots'][1][field]=value
            with self.assertRaises(ValueError):summarize(*bundle(c,d))
        for field,value in (('schema','invented-other'),('ownerIdentityDomain','invented-other'),
                            ('edition','Online@120-2'),('member','usc03.xml'),('slot','usc:3'),
                            ('publisherStatuses',{'active':5}),('rosterBytes',768),('maintainedTree','a'*64)):
            c,d=self.digest_fixture();d['members'][1]['digestCensus'][field]=value
            with self.assertRaises(ValueError):summarize(*bundle(c,d))
    def test_terminal_original_lf_pin_is_valid_only_for_terminal(self):
        c,r=fixture();args=bundle(c,r,terminal_lf=True)
        out=json.loads(summarize(*args))
        self.assertEqual(out['terminalSha256'],H(args[4]))
        self.assertEqual(out['members'],json.loads(summarize(*bundle(c,r)))['members'])
        # Stripping LF without changing the original terminal pin must hold.
        wrong=args.copy();wrong[4]=wrong[4][:-1]
        with self.assertRaises(ValueError):summarize(*wrong)
        # Changing the terminal raw pin alone crosses the external context.
        wrong=args.copy();wrong[4]=wrong[4][:-1];wrong[5]=H(wrong[4])
        with self.assertRaises(ValueError):summarize(*wrong)
        for raw in (args[4]+b'\n',args[4][:-1]+b' \n',b' '+args[4]):
            wrong=args.copy();wrong[4]=raw;wrong[5]=H(raw)
            ctx=json.loads(wrong[6]);ctx['terminalSha256']=wrong[5];wrong[6],wrong[7]=pin(ctx)
            with self.assertRaises(ValueError):summarize(*wrong)
        # LF remains invalid for all other exact canonical input formats.
        for index in (0,2,6):
            wrong=args.copy();wrong[index]+=b'\n';wrong[index+1]=H(wrong[index])
            with self.assertRaises(ValueError):summarize(*wrong)
    def test_pins_terminal_context_and_counts_fail(self):
        c,r=fixture();args=bundle(c,r)
        wrong=args.copy();wrong[3]='0'*64
        with self.assertRaises(ValueError):summarize(*wrong)
        wrong=args.copy();wrong[6]+=b'\\n';wrong[7]=H(wrong[6])
        with self.assertRaises(ValueError):summarize(*wrong)
        for index,key,value in ((4,'stdoutAccepted',False),(6,'generationSha256','0'*64)):
            wrong=args.copy();v=json.loads(wrong[index]);v[key]=value;wrong[index],wrong[index+1]=pin(v)
            # Rebind the terminal pin so the negative tests its semantic field.
            if index==4:
                ctx=json.loads(wrong[6]);ctx['terminalSha256']=wrong[5];wrong[6],wrong[7]=pin(ctx)
            with self.assertRaises(ValueError):summarize(*wrong)
        for field,value in (('knownOwnerLowerBound',2),('unknownRequiredSlots',[]),('releaseAuthority',True)):
            rr=copy.deepcopy(r);rr[field]=value
            with self.assertRaises(ValueError):summarize(*bundle(c,rr))
        rr=copy.deepcopy(r);rr['members'][1]=copy.deepcopy(rr['members'][0])
        with self.assertRaises(ValueError):summarize(*bundle(c,rr))
        rr=copy.deepcopy(r);rr['phases']['notes']['held']=True
        with self.assertRaises(ValueError):summarize(*bundle(c,rr))

if __name__=='__main__':unittest.main()
