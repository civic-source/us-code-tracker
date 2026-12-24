"""Invented compatibility read only, no production writer or actor."""
import json,os,tempfile,unittest,fcntl
from pathlib import Path
import private_restored_member_registry as reg
import private_restored_documentary_recovery as doc
import private_restored_replacement_scan as scan
from test_private_restored_documentary_recovery import fixture,distinct_fixture

class Compatibility(unittest.TestCase):
    def put(self,name,raw,mode=0o400):
        fd=os.open(self.root/name,os.O_CREAT|os.O_EXCL|os.O_WRONLY,mode)
        with os.fdopen(fd,"wb") as f:f.write(raw)
    def setUp(self):
        d=tempfile.TemporaryDirectory();self.addCleanup(d.cleanup);self.root=Path(d.name)
        self.put("registry.lock",b"",0o600)
        self.fd=os.open(self.root,os.O_RDONLY|os.O_DIRECTORY)
        self.lock=os.open(self.root/"registry.lock",os.O_RDWR)
        self.addCleanup(os.close,self.fd);self.addCleanup(os.close,self.lock)
        fcntl.flock(self.lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        self.id=reg.identity(os.fstat(self.fd));self.stamp=reg.stamp(os.fstat(self.lock))
    def invoke(self,reviews,lock=None):
        return scan.scan_compatible(path=str(self.root),reg=self.fd,registry_id=self.id,
                                    lock=self.lock if lock is None else lock,lock_stamp=self.stamp,reviews=reviews)
    def install(self,known=True,mutate=False,distinct=False):
        p,inputs=distinct_fixture() if distinct else fixture(known)
        a=reg.wire(p);e=dict(review_raw=a,review_sha256=reg.digest(a),inputs=inputs)
        raw=doc.documentary_recovery(**e);e["proposalSha256"]=reg.digest(raw)
        proposal=json.loads(raw);key=proposal["replacementKey"] or "a"*64
        if mutate:proposal["custodySha256"]="b"*64
        self.put("replacement-"+key+".claim",reg.wire(dict(schema=scan.RECORD,recipeConflictKey=key,proposal=proposal,
                  hostNS=["net:[1]","pid:[2]"])))
        return key,e,proposal["legacyMemberKey"]
    def test_documentary_occupied_legacy_and_separate_recipe(self):
        k,e,l=self.install()
        got=self.invoke({k:e})
        self.assertEqual(got["occupiedLegacyKeys"],(l,))
        self.assertEqual(got["occupiedReplacementKeys"],(k,))
        self.assertFalse(got["claimAuthority"])
        with self.assertRaises(ValueError):reg.scan(self.fd)
        with self.assertRaises(ValueError):self.invoke({})
        # Existing legacy names remain occupied including partial records.
        other=reg.member_key("a"*64,"usc03.xml")
        self.put(other+".claim",b"")
        self.assertEqual(self.invoke({k:e})["occupiedLegacyKeys"],tuple(sorted([l,other])))
        # Documentary absence cannot co-exist with ambiguous historical bytes.
        self.put(l+".claim",b"")
        with self.assertRaises(ValueError):self.invoke({k:e})
    def test_distinct_method_requires_exact_review(self):
        k,e,l=self.install(distinct=True)
        got=self.invoke({k:e})
        self.assertEqual(got["occupiedLegacyKeys"],(l,))
        self.assertEqual(got["occupiedReplacementKeys"],(k,))
        for changed in (dict(e,proposalSha256="b"*64),dict(e,review_sha256="a"*64)):
            with self.assertRaises(ValueError):self.invoke({k:changed})
        missing=dict(e,inputs=dict(e["inputs"]))
        del missing["inputs"]["methodEvidence"]
        with self.assertRaises(ValueError):self.invoke({k:missing})
        old,inputs=fixture(True);raw=reg.wire(old)
        crossed=dict(review_raw=raw,review_sha256=reg.digest(raw),inputs=inputs,
                     proposalSha256=reg.digest(doc.documentary_recovery(review_raw=raw,
                        review_sha256=reg.digest(raw),inputs=inputs)))
        # Same executable conflict key, different reviewed proposal must hold.
        with self.assertRaises(ValueError):self.invoke({k:crossed})
        self.put(l+".claim",b"")
        with self.assertRaises(ValueError):self.invoke({k:e})
    def test_unknown_recipe_not_a_record(self):
        k,e,l=self.install(known=False)
        with self.assertRaises(ValueError):self.invoke({k:e})
    def test_repinned_record_is_not_independent_proposal(self):
        k,e,l=self.install(mutate=True)
        with self.assertRaises(ValueError):self.invoke({k:e})
    def test_contended_lock_and_unknown_record(self):
        k,e,l=self.install()
        lock=os.open(self.root/"registry.lock",os.O_RDWR)
        try:
            with self.assertRaises(BlockingIOError):self.invoke({k:e},lock)
        finally:os.close(lock)
        self.put("unknown.claim",b"bad")
        with self.assertRaises(ValueError):self.invoke({k:e})
if __name__=="__main__":unittest.main()
