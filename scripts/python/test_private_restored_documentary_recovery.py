"""Invented-only documentary metadata, no old actor or source."""
import json,unittest
from private_restored_member_registry import wire,digest
from private_restored_documentary_recovery import documentary_recovery
H=lambda c:c*64


def fixture(known=True):
    member='usc02.xml';listing=b'invented listing';stamp=[1,2,33188,1,1000,1000,1,2]
    row=dict(filename=member,family='regular',uncompressedBytes=100,crc32='12345678',
             memberSha256=None,memberPayloadVerified=False,censusState='unknown',releaseAuthority=False,
             flags=8,compressionMethod=8,compressedBytes=80,headerOffset=10)
    inv=wire(dict(schema='usct.private-fresh-generation-source-inventory-proposal/v1',
      candidateOnly=True,censusAuthority=False,releaseAuthority=False,generation='invented',
      edition='Online@120-1',aggregate={'sha256':H('a'),'bytes':1000,'centralDirectoryEntries':2,'stamp':stamp},
      publisherListing=dict(bytes=len(listing),sha256=digest(listing)),members=[row,dict(row,filename='usc03.xml')]))
    s=dict(archiveSha256=H('a'),edition='Online@120-1',member=member,memberBytes=100,
           memberCrc32='12345678',inventorySha256=digest(inv),listingSha256=digest(listing))
    plan=wire(dict(schema='usct.private-fresh-member-measurement-plan/v1',archiveBytes=1000,archiveEntries=2,
                   archiveStamp=stamp,generation='invented',measurementOnly=True,
                   **{k:v for k,v in s.items() if k!='edition'}))
    restriction=wire(dict(schema='usct.private-fresh-generation-measurement-restrictions/v1',generation='invented',
       measurementOnly=True,inventorySha256=digest(inv),listingSha256=digest(listing),stopMembers=['usc01.xml','usc05a.xml']))
    policy=wire(dict(schema='usct.private-fresh-member-measurement-policy/v1',inventorySha256=digest(inv),
        listingSha256=digest(listing),planSha256=digest(plan),allowedMember=member,stopMembers=json.loads(restriction)['stopMembers'],
        maxMemberBytes=100,measurementOnly=True,restrictionSha256=digest(restriction)))
    custody=wire(dict(schema='usct.private-restored-archive-custody/v2',path='/invented/never-open',
        libraryFileId='libfile_invented',backingFileId='file_invented',version=0,archiveSha256=H('a'),
        archiveBytes=1000,archiveEntries=2,archiveStamp=stamp,opaqueReceiptSha256=H('5')))
    prior=wire(dict(schema='usct.private-restored-recipe-identity/v1',runnerSha256=H('2'),
                    measurementSha256=H('3'),archiveReaderSha256=H('4'),registrySha256=H('5')))
    new=wire(dict(json.loads(prior),measurementSha256=H('6')))
    document=b'Invented contemporaneous source observation'
    recoverydoc=b'Invented path/library recovery search result'
    obs=wire(dict(schema='usct.private-restored-documentary-observation/v1',source=s,documentPath='/invented/old-note.md',
        documentSha256=digest(document),observedAtUnixNs=1,recordKind='prior-member-observation',rawLineage='unavailable',
        priorRecipeState='known' if known else 'unknown',priorRecipeSha256=digest(prior) if known else None))
    recovery=wire(dict(schema='usct.private-restored-documentary-recovery/v1',source=s,observationSha256=digest(obs),
        currentCustodySha256=digest(custody),currentRestrictionSha256=digest(restriction),
        documentPath='/invented/recovery.md',documentSha256=digest(recoverydoc),checkedAtUnixNs=2,
        result='raw-lineage-unavailable-after-review',oldActorStatus='independently-reviewed-not-active',
        sourceMismatchStatus='no-known-source-mismatch',independentReviewSha256=H('7')))
    inputs=dict(inventory=inv,listing=listing,plan=plan,policy=policy,restriction=restriction,custody=custody,
         observation=obs,oldDocument=document,recovery=recovery,recoveryDocument=recoverydoc,newRecipe=new)
    if known:inputs['priorRecipe']=prior
    review=dict(schema='usct.private-restored-documentary-review/v1',source=s,pins={k:digest(v) for k,v in inputs.items()},
        priorRecipeState='known' if known else 'unknown',priorRecipeSha256=digest(prior) if known else None,
        newRecipeSha256=digest(new),independentReviewSha256=H('7'))
    return review,inputs


def go(r,inputs):
    raw=wire(r)
    return json.loads(documentary_recovery(review_raw=raw,review_sha256=digest(raw),inputs=inputs))


def repin(r,inputs,k,value):
    inputs[k]=wire(value);r['pins'][k]=digest(inputs[k])


class DocumentaryTest(unittest.TestCase):
    def test_distinct_actual_recipe_known_review_only(self):
        r,inputs=fixture();out=go(r,inputs)
        self.assertEqual(out['state'],'documentary-review-only')
        self.assertIsNotNone(out['replacementKey']);self.assertIsNone(out['oldClaimSha256'])
        self.assertIsNone(out['oldTerminalSha256'])
        self.assertFalse(out['executionAuthorized']);self.assertFalse(out['claimIssued'])
        self.assertTrue(all(x is False for k,x in out.items() if k.endswith('Authority')))
        x=json.loads(inputs['recovery']);x['independentReviewSha256']=r['independentReviewSha256']=H('0')
        repin(r,inputs,'recovery',x)
        self.assertEqual(out['replacementKey'],go(r,inputs)['replacementKey'])
    def test_replacement_key_is_executable_identity_not_registry_or_review(self):
        r,inputs=fixture();out=go(r,inputs)
        recipe=json.loads(inputs['newRecipe']);recipe['registrySha256']=H('0')
        repin(r,inputs,'newRecipe',recipe);r['newRecipeSha256']=r['pins']['newRecipe']
        after=go(r,inputs)
        self.assertEqual(out['replacementKey'],after['replacementKey'])
        self.assertNotEqual(out['newRecipeSha256'],after['newRecipeSha256'])
        q=json.loads(inputs['recovery']);q['independentReviewSha256']=r['independentReviewSha256']=H('1')
        repin(r,inputs,'recovery',q)
        self.assertEqual(out['replacementKey'],go(r,inputs)['replacementKey'])
        recipe['archiveReaderSha256']=H('1')
        repin(r,inputs,'newRecipe',recipe);r['newRecipeSha256']=r['pins']['newRecipe']
        self.assertNotEqual(out['replacementKey'],go(r,inputs)['replacementKey'])

    def test_unknown_old_recipe_explicitly_held(self):
        r,inputs=fixture(False);out=go(r,inputs)
        self.assertEqual(out['state'],'held-unknown-prior-recipe');self.assertIsNone(out['replacementKey'])
        inputs['priorRecipe']=inputs['newRecipe'];r['pins']['priorRecipe']=digest(inputs['priorRecipe'])
        with self.assertRaises(ValueError):go(r,inputs)
    def test_repeated_and_registry_only_recipe_hold(self):
        for changes in ({},{'registrySha256':H('0')}):
            r,inputs=fixture();repin(r,inputs,'newRecipe',dict(json.loads(inputs['priorRecipe']),**changes))
            r['newRecipeSha256']=r['pins']['newRecipe']
            with self.assertRaises(ValueError):go(r,inputs)
    def test_wrong_pin_missing_raw_history_or_recovery_holds(self):
        r,inputs=fixture();inputs['oldDocument']+=b'changed'
        with self.assertRaises(ValueError):go(r,inputs)
        r,inputs=fixture();del inputs['recoveryDocument']
        with self.assertRaises(ValueError):go(r,inputs)
        for field,value in [('documentPath','../escape'),('rawLineage','verified'),('observedAtUnixNs',True),
                            ('priorRecipeSha256',H('0'))]:
            r,inputs=fixture();obs=json.loads(inputs['observation']);obs[field]=value
            repin(r,inputs,'observation',obs);q=json.loads(inputs['recovery']);q['observationSha256']=r['pins']['observation']
            repin(r,inputs,'recovery',q)
            with self.assertRaises(ValueError):go(r,inputs)
    def test_no_active_actor_source_mismatch_or_unknown_recovery(self):
        for k,v in [('oldActorStatus','unknown'),('sourceMismatchStatus','known-mismatch'),
                    ('result','old-claim-absent'),('checkedAtUnixNs',1),('checkedAtUnixNs',2.0)]:
            r,inputs=fixture();q=json.loads(inputs['recovery']);q[k]=v;repin(r,inputs,'recovery',q)
            with self.assertRaises(ValueError):go(r,inputs)
    def test_coherent_custody_repin_invalid_modes_width(self):
        for k,v in [('archiveEntries',3),('version',False),('archiveStamp',[1,2,33188,1,1000,999,1,2])]:
            r,inputs=fixture();q=json.loads(inputs['custody']);q[k]=v;repin(r,inputs,'custody',q)
            z=json.loads(inputs['recovery']);z['currentCustodySha256']=r['pins']['custody'];repin(r,inputs,'recovery',z)
            with self.assertRaises(ValueError):go(r,inputs)
    def test_current_stop_and_wrong_source_identity(self):
        r,inputs=fixture();q=json.loads(inputs['restriction']);q['stopMembers'].append('usc02.xml');q['stopMembers'].sort()
        repin(r,inputs,'restriction',q);p=json.loads(inputs['policy']);p['stopMembers']=q['stopMembers']
        p['restrictionSha256']=r['pins']['restriction'];repin(r,inputs,'policy',p)
        z=json.loads(inputs['recovery']);z['currentRestrictionSha256']=r['pins']['restriction'];repin(r,inputs,'recovery',z)
        with self.assertRaises(ValueError):go(r,inputs)
        for k,v in [('edition','Online@120-2'),('memberBytes',101),('memberCrc32','12345679'),('archiveSha256',H('0'))]:
            r,inputs=fixture();r['source'][k]=v
            with self.assertRaises(ValueError):go(r,inputs)


if __name__=='__main__':unittest.main()
