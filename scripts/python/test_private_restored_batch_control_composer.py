"""Invented metadata-only control composer regression."""
import hashlib
import unittest
from unittest.mock import patch

import private_restored_batch_control_composer as composer
import private_restored_batch_runner as runner
from test_private_restored_batch_runner import fixture,NAMES

class Controls(unittest.TestCase):
    def prepare(self,order):
        _,existing,_=fixture(None,'valid',order,portable=True)
        files={n:existing[n+'.json' if n!='listing' else 'listing.html']
               for n in ('inventory','listing','restriction','custody')}
        inv=runner.obj(files['inventory'])
        facts=[]
        for name in order:
            row=next(r for r in inv['members'] if r['filename']==name)
            facts.append({**{k:row[k] for k in composer.FACTS},**composer.HISTORY,'reviewEvidenceSha256':'b'*64})
        review=dict(schema='usct.private-restored-member-control-review/v1',runnerSha256='a'*64,
                    inventorySha256=runner.sha(files['inventory']),listingSha256=runner.sha(files['listing']),
                    restrictionSha256=runner.sha(files['restriction']),restoredCustodySha256=runner.sha(files['custody']),
                    targets=facts,knownTombstones=[])
        return files,review
    def call(self,files,review):
        raw=runner.wire(review)
        return composer.compose(**files,review=raw,review_sha256=runner.sha(raw))
    def test_deterministic_pair_and_single_runner_wires(self):
        for ordered in (('usc08.xml',),tuple(reversed(NAMES))):
            files,review=self.prepare(ordered)
            got=self.call(files,review)
            self.assertEqual(got,self.call(files,review))
            raw=got['controls'];intent=runner.obj(got['intentDraft'])
            runner.ordered_scope_members(raw,intent,got['intentSha256'])
            self.assertEqual(intent['members'],list(ordered))
            self.assertEqual(set(got),{'controls','controlPins','intentDraft','intentSha256','conflictKeys'})
            self.assertTrue(all('claim' not in n for n in raw))
            selection=runner.obj(raw['selection.json'])
            self.assertEqual([t['conflictKey'] for t in selection['targets']],got['conflictKeys'])
            for i,target in enumerate(selection['targets']):
                p=runner.obj(raw[f't{i}-plan.json']);policy=runner.obj(raw[f't{i}-policy.json'])
                self.assertEqual(p['archiveStamp'],runner.obj(files['inventory'])['aggregate']['stamp'])
                self.assertEqual(policy['maxMemberBytes'],target['memberBytes'])
                self.assertEqual(got['controlPins'][f't{i}-plan.json'][1],target['planSha256'])
    def test_refuses_repin_of_geometry_history_role_or_known_key(self):
        files,review=self.prepare(NAMES)
        for change in ('offset','bool','never','known-equivalent','extra-authority','duplicate','known-key','wrong-inventory'):
            bad=runner.obj(runner.wire(review));row=bad['targets'][0]
            if change=='offset':row['headerOffset']+=1
            elif change=='bool':row['headerOffset']=False
            elif change=='never':row['history']='never-issued'
            elif change=='known-equivalent':row['knownEquivalent']=True
            elif change=='extra-authority':row['releaseAuthority']=True
            elif change=='duplicate':bad['targets'][1]=row
            elif change=='known-key':bad['knownTombstones']=[self.call(files,review)['conflictKeys'][1]]
            else:bad['inventorySha256']='0'*64
            with self.subTest(change=change),self.assertRaises(ValueError):self.call(files,bad)
    def test_oversize_raw_refuses_before_any_digest(self):
        files,review=self.prepare(NAMES);r=runner.wire(review)
        cases=(('inventory',131072),('listing',1048576),('restriction',8192),('custody',8192))
        for key,cap in cases:
            with patch.object(composer.measurement,'digest',side_effect=AssertionError('hash before cap')):
                with self.assertRaises(ValueError):
                    composer.compose(**dict(files,**{key:b'x'*(cap+1)}),review=r,review_sha256='a'*64)
    def test_explicit_large_review_and_selection_only(self):
        files,review=self.prepare(('usc08.xml',))
        inv=runner.obj(files['inventory']);wide=16*1024*1024+1
        chosen=next(r for r in inv['members'] if r['filename']=='usc08.xml')
        chosen['uncompressedBytes']=wide
        files['inventory']=runner.wire(inv)
        restrict=runner.obj(files['restriction']);restrict['inventorySha256']=runner.sha(files['inventory'])
        files['restriction']=runner.wire(restrict)
        review['targets'][0]['uncompressedBytes']=wide
        review['inventorySha256']=runner.sha(files['inventory']);review['restrictionSha256']=runner.sha(files['restriction'])
        with self.assertRaises(ValueError):self.call(files,review)
        review['schema']='usct.private-restored-large-singleton-control-review/v1'
        result=self.call(files,review)
        raw=result['controls'];scope=runner.obj(raw['selection.json'])
        self.assertEqual(scope['schema'],'usct.private-restored-large-singleton-selection/v1')
        self.assertEqual(scope['targets'][0]['memberBytes'],wide)
        self.assertEqual(runner.obj(raw['t0-policy.json'])['maxMemberBytes'],wide)
        review['targets'].append(dict(review['targets'][0]))
        with self.assertRaises(ValueError):self.call(files,review)

    def test_emitted_selection_cap_is_checked_before_hash(self):
        files,review=self.prepare(NAMES)
        hashes=sorted(hashlib.sha256(f'invented-{i}'.encode()).hexdigest() for i in range(120))
        review['knownTombstones']=hashes[:103]
        review_raw=runner.wire(review)
        self.assertGreater(len(review_raw),8100);self.assertLessEqual(len(review_raw),8192)
        good=self.call(files,review);selection=runner.obj(good['controls']['selection.json'])
        # With the current schemas the exact review is larger than the
        # selection; test the coherent output boundary independently.
        small=dict(selection,knownTombstones=hashes[:107])
        large=dict(selection,knownTombstones=hashes[:108])
        self.assertLessEqual(len(runner.wire(small)),8192)
        self.assertGreater(len(runner.wire(large)),8192)
        self.assertEqual(composer.encoded(small,composer.SELECTION_CAP),runner.wire(small))
        with self.assertRaises(ValueError):composer.encoded(large,composer.SELECTION_CAP)
        width=len(good['controls']['selection.json'])
        original=composer.measurement.digest
        def digest(raw):
            if b'"schema":"usct.private-restored-member-selection/v1"' in raw:
                self.fail('selection hash ran before emitted width guard')
            return original(raw)
        # Retain the reviewed input cap; narrow only the independent output
        # cap to prove the complete composer calls it before hashing/return.
        with patch.object(composer,'SELECTION_CAP',width-1),patch.object(composer.measurement,'digest',side_effect=digest):
            with self.assertRaises(ValueError):self.call(files,review)

if __name__=='__main__':unittest.main()
