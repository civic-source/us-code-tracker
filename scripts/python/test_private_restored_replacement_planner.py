"""Invented-only prior claims and terminal metadata, no actor or source."""
import copy,json,unittest
from private_restored_member_registry import wire,digest,member_key
from private_restored_replacement_planner import plan_replacement

H=lambda c:c*64


def fixture(reuse=False,member='usc02.xml'):
    host=['net:[1]','pid:[2]'];inner=['net:[3]','pid:[4]']
    listing=b'invented listing'
    stamp=[1,2,33188,1,1000,1000,1,2]
    section=dict(filename=member,family='regular',uncompressedBytes=100,crc32='12345678',
                 memberSha256=None,memberPayloadVerified=False,censusState='unknown',releaseAuthority=False,
                 flags=8,compressionMethod=8,compressedBytes=80,headerOffset=10)
    inv=wire(dict(schema='usct.private-fresh-generation-source-inventory-proposal/v1',
      candidateOnly=True,censusAuthority=False,releaseAuthority=False,generation='invented',
      edition='Online@120-1',aggregate={'sha256':H('a'),'bytes':1000,'centralDirectoryEntries':2,'stamp':stamp},
      publisherListing=dict(bytes=len(listing),sha256=digest(listing)),members=[section,dict(section,filename='usc03.xml')]))
    source=dict(archiveSha256=H('a'),edition='Online@120-1',member=member,memberBytes=100,
                memberCrc32='12345678',inventorySha256=digest(inv),listingSha256=digest(listing))
    key=member_key(source['archiveSha256'],member)
    plan=wire(dict(schema='usct.private-fresh-member-measurement-plan/v1',archiveBytes=1000,archiveEntries=2,
        archiveStamp=stamp,generation='invented',measurementOnly=True,**{k:v for k,v in source.items() if k!='edition'}))
    restriction=wire(dict(schema='usct.private-fresh-generation-measurement-restrictions/v1',
        generation='invented',measurementOnly=True,inventorySha256=digest(inv),listingSha256=digest(listing),
        stopMembers=['usc01.xml','usc05a.xml']))
    policy=wire(dict(schema='usct.private-fresh-member-measurement-policy/v1',inventorySha256=digest(inv),
        listingSha256=digest(listing),planSha256=digest(plan),allowedMember=member,stopMembers=json.loads(restriction)['stopMembers'],
        maxMemberBytes=100,measurementOnly=True,restrictionSha256=digest(restriction)))
    eligibility=wire(dict(schema='usct.private-controlled-measurement-eligibility/v1',conflictKey=key,member=member,
        history='prior-history-incomplete',proof='qualified-artifact-unavailable',knownEquivalent=False,
        decision='controlled-validation-approved',reviewEvidenceSha256=H('e')))
    claim=wire(dict(schema='usct.private-restored-member-reservation/v1',archiveSha256=H('a'),hostNS=host,
        purpose='digest-only',intentSha256=H('c'),selectionSha256=H('d'),targets=[
          dict(member=member,memberBytes=100,conflictKey=key,eligibilitySha256=digest(eligibility),planSha256=digest(plan),policySha256=digest(policy))]))
    attempt=wire(dict(schema='usct.private-external-batch-attempt/v1',candidateOnly=True,members=[member],
        hostNS=host,approvalSha256=H('1'),codeSha256=H('2'),deploymentSha256=H('3'),intentSha256=H('c'),
        selectionSha256=H('d'),startedAtUnixNs=1))
    terminal=wire(dict(schema='usct.private-external-parent-exit/v1',attemptSha256=digest(attempt),
        exit=dict(returncode=0 if reuse else 31,disposition='returned'),finishedAtUnixNs=2,candidateOnly=True))
    prior=wire(dict(schema='usct.private-restored-recipe-identity/v1',runnerSha256=H('2'),
                    measurementSha256=H('3'),archiveReaderSha256=H('4'),registrySha256=H('5')))
    new=wire(dict(json.loads(prior),measurementSha256=H('6')))
    old=dict(claim=claim,plan=plan,restriction=restriction,attempt=attempt,parentExit=terminal,inventory=inv,
             priorRecipe=prior,currentRestriction=restriction)
    if not reuse:old['newRecipe']=new
    if reuse:
        custody=wire(dict(schema='usct.private-restored-archive-custody/v2',path='/invented/never-open',
            libraryFileId='libfile_invented',backingFileId='file_invented',version=0,archiveSha256=H('a'),
            archiveBytes=1000,archiveEntries=2,archiveStamp=stamp,opaqueReceiptSha256=H('5')))
        receipt_claim=wire(dict(schema='usct.private-controlled-measurement-claim/v1',conflictKey=key,
                    member=member,eligibilitySha256=digest(eligibility),state='exclusive-claimed',registryCommitSha256=digest(claim)))
        batch=wire(dict(schema='usct.private-restored-member-batch/v2',inventorySha256=digest(inv),
            listingSha256=digest(listing),restrictionSha256=digest(restriction),restoredCustodySha256=digest(custody),
            targets=[dict(member=member,planSha256=digest(plan),policySha256=digest(policy),eligibilitySha256=digest(eligibility),
                claimSha256=digest(receipt_claim))],measurementOnly=True))
        worker=wire(dict(returncode=0,disposition='returned',transactionSha256=digest(claim),wrapperNS=inner))
        wrapper=wire(dict(returncode=0,disposition='returned',transactionSha256=digest(claim),hostNS=host))
        empty=dict(bytes=0,sha256=digest(b''))
        capture=wire(dict(schema='usct.private-external-capture/v1',parentExitSha256=digest(terminal),
                          output=dict(stdout=empty,stderr=empty),candidateOnly=True))
        old.update(listing=listing,custody=custody,policy=policy,eligibility=eligibility,workerExit=worker,wrapperExit=wrapper,capture=capture)
        measurement=dict(schema='usct.private-restored-member-digest-batch-receipt/v2',archiveSha256=H('a'),
            batchSha256=digest(batch),restoredCustodySha256=digest(custody),inventorySha256=digest(inv),listingSha256=digest(listing),
            restrictionSha256=digest(restriction),historicalNeverIssuedProven=False,measurementOnly=True,
            members=[dict(member=member,memberBytes=100,memberCrc32='12345678',memberSha256=H('6'),conflictKey=key,
                      eligibilitySha256=digest(eligibility),claimSha256=digest(receipt_claim),originalMemberEofVerified=True)],
            candidateAuthority=False,censusAuthority=False,roleAuthority=False,releaseAuthority=False)
        links=dict(candidateOnly=True,authority=False,hostNS=host,wrapperNS=inner,transactionSha256=digest(claim),
                   workerExitSha256=digest(worker),wrapperExitSha256=digest(wrapper))
        old['candidate']=wire(dict(schema='usct.private-restored-batch-candidate-terminal/v1',
                        intentSha256=H('c'),packetSha256=digest(wire(measurement)),measurement=measurement,**links))
        old['namespaceJoin']=wire(dict(schema='usct.private-external-batch-namespace-join/v1',
                        parentExitSha256=digest(terminal),candidateSha256=digest(old['candidate']),**links))
    r=dict(schema='usct.private-restored-replacement-review/v1',mode='reuse' if reuse else 'corrected-recipe',
           source=source,oldPins={k:digest(b) for k,b in old.items()},priorRecipeSha256=digest(prior),
           newRecipeSha256=None if reuse else digest(new),priorReviewSha256=H('7'),
           correctionEvidenceSha256=None if reuse else H('6'),priorClosed=True,noSourceMismatch=True,
           currentDisposition='verified' if reuse else 'corrected-prior-recipe-failure')
    return r,old


def go(r,old):
    raw=wire(r)
    return json.loads(plan_replacement(review_raw=raw,review_sha256=digest(raw),old=old))


class PlannerTest(unittest.TestCase):
    def test_existing_receipt_reuse(self):
        r,old=fixture(True);v=go(r,old)
        self.assertEqual(v['memberSha256'],H('6'));self.assertIsNone(v['replacementKey'])
        self.assertFalse(v['executionAuthorized']);self.assertFalse(v['claimIssued'])
    def test_corrected_recipe_held_without_maintained_failure_wire(self):
        r,old=fixture()
        with self.assertRaises(ValueError):go(r,old)
        r['priorReviewSha256']=H('0')
        with self.assertRaises(ValueError):go(r,old)

    def test_review_pin_and_missing_lineage(self):
        r,old=fixture(True)
        with self.assertRaises(ValueError):plan_replacement(review_raw=wire(r),review_sha256=H('0'),old=old)
        del old['claim']
        with self.assertRaises(ValueError):go(r,old)
    def test_bad_recipe_scope_and_status(self):
        for k,v in [('newRecipeSha256',H('9')),('priorClosed',False),('noSourceMismatch',False),
                    ('currentDisposition','unknown'),('correctionEvidenceSha256',None)]:
            r,old=fixture();r[k]=v
            with self.assertRaises(ValueError):go(r,old)
        for k,v in [('member','usc25.xml'),('edition','Online@120-2'),('archiveSha256',H('0')),
                    ('memberBytes',101),('memberCrc32','12345679')]:
            r,old=fixture(True);r['source'][k]=v
            with self.assertRaises(ValueError):go(r,old)
    def test_same_recipe_and_new_stop_rejected_even_when_coherently_repinned(self):
        r,old=fixture();old['newRecipe']=old['priorRecipe'];r['oldPins']['newRecipe']=r['newRecipeSha256']=r['priorRecipeSha256']
        with self.assertRaises(ValueError):go(r,old)
        r,old=fixture(True);c=json.loads(old['currentRestriction']);c['stopMembers'].append('usc02.xml')
        old['currentRestriction']=wire(c);r['oldPins']['currentRestriction']=digest(old['currentRestriction'])
        with self.assertRaises(ValueError):go(r,old)

    def test_coherent_terminal_repin_refuses_wrong_attempt_and_ambiguous_exit(self):
        for change in ({'attemptSha256':H('0')},{'exit':dict(returncode=None,disposition='deadline-held')},
                       {'exit':dict(returncode=31,disposition='returned')}):
            r,old=fixture(True);t=json.loads(old['parentExit']);t.update(change);old['parentExit']=wire(t)
            r['oldPins']['parentExit']=digest(old['parentExit'])
            with self.assertRaises(ValueError):go(r,old)
    def test_missing_or_coherently_wrong_exit_capture_and_custody(self):
        for name,field,value in [('workerExit','returncode',31),('wrapperExit','hostNS',['net:[9]','pid:[9]']),
                                 ('custody','archiveBytes',999),('capture','candidateOnly',False),
                                 ('currentRestriction','generation','stale')]:
            r,old=fixture(True);x=json.loads(old[name]);x[field]=value;old[name]=wire(x)
            r['oldPins'][name]=digest(old[name])
            with self.assertRaises(ValueError):go(r,old)

    def test_exact_numeric_and_boolean_wire_rejects_coherent_aliases(self):
        for leaf,field,value in [('workerExit','returncode',False),('wrapperExit','returncode',0.0),
                                 ('capture','candidateOnly',1)]:
            r,old=fixture(True);x=json.loads(old[leaf]);x[field]=value;old[leaf]=wire(x)
            r['oldPins'][leaf]=digest(old[leaf])
            if leaf in ('workerExit','wrapperExit'):
                c=json.loads(old['candidate']);j=json.loads(old['namespaceJoin'])
                c[leaf+'Sha256']=j[leaf+'Sha256']=r['oldPins'][leaf]
                old['candidate']=wire(c);j['candidateSha256']=digest(old['candidate'])
                old['namespaceJoin']=wire(j)
                for k in ('candidate','namespaceJoin'):r['oldPins'][k]=digest(old[k])
            with self.assertRaises(ValueError):go(r,old)
        r,old=fixture(True);c=json.loads(old['candidate']);j=json.loads(old['namespaceJoin'])
        c['measurement']['members'][0]['memberBytes']=100.0
        c['packetSha256']=digest(wire(c['measurement']))
        old['candidate']=wire(c);j['candidateSha256']=digest(old['candidate']);old['namespaceJoin']=wire(j)
        for k in ('candidate','namespaceJoin'):r['oldPins'][k]=digest(old[k])
        with self.assertRaises(ValueError):go(r,old)

    def test_reuse_rejects_coherently_rebound_receipt(self):
        r,old=fixture(True);c=json.loads(old['candidate']);j=json.loads(old['namespaceJoin'])
        c['measurement']['members'][0]['claimSha256']=H('0');c['packetSha256']=digest(wire(c['measurement']))
        old['candidate']=wire(c);j['candidateSha256']=digest(old['candidate']);old['namespaceJoin']=wire(j)
        for k in ('candidate','namespaceJoin'):r['oldPins'][k]=digest(old[k])
        with self.assertRaises(ValueError):go(r,old)


if __name__=='__main__':unittest.main()
