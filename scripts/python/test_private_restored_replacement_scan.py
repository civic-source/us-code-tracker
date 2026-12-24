"""Invented temporary registry only; no source or actual actor."""
import json,os,tempfile,unittest,fcntl
from unittest.mock import patch
from pathlib import Path
import private_restored_member_registry as reg
import private_restored_documentary_recovery as doc
import private_restored_replacement_scan as scan
from test_private_restored_documentary_recovery import fixture,distinct_fixture

HOST=["net:[1]","pid:[2]"]

class Reservation(unittest.TestCase):
    def setUp(self):
        d=tempfile.TemporaryDirectory();self.addCleanup(d.cleanup);self.root=Path(d.name)
        self.put("registry.lock",b"",0o600)
        self.fd=os.open(self.root,os.O_RDONLY|os.O_DIRECTORY)
        self.lock=os.open(self.root/"registry.lock",os.O_RDWR)
        self.addCleanup(os.close,self.fd);self.addCleanup(os.close,self.lock)
        self.id=reg.identity(os.fstat(self.fd));self.stamp=reg.stamp(os.fstat(self.lock))
    def put(self,name,raw,mode=0o400):
        fd=os.open(self.root/name,os.O_CREAT|os.O_EXCL|os.O_WRONLY,mode)
        with os.fdopen(fd,"wb") as f:f.write(raw)
    def controls(self,distinct=False,known=True):
        p,inputs=distinct_fixture() if distinct else fixture(known)
        a=reg.wire(p);e=dict(review_raw=a,review_sha256=reg.digest(a),inputs=inputs)
        raw=doc.documentary_recovery(**e);e["proposalSha256"]=reg.digest(raw)
        proposal=json.loads(raw);key=proposal["replacementKey"]
        intent=dict(schema=scan.INTENT,proposalSha256=e["proposalSha256"],replacementKey=key,
            legacyMemberKey=proposal["legacyMemberKey"],executableRecipeSha256=proposal["executableRecipeSha256"],
            source=proposal["source"],custodySha256=proposal["custodySha256"],restrictionSha256=proposal["restrictionSha256"],authority=False)
        e["intent_raw"]=reg.wire(intent);e["intent_sha256"]=reg.digest(e["intent_raw"])
        approval=dict(schema=scan.APPROVAL,intentSha256=e["intent_sha256"],proposalSha256=e["proposalSha256"],
             registryPath=str(self.root),registryIdentity=self.id,lockStamp=self.stamp,occupiedLegacyKeys=[],
             occupiedReplacementKeys=[],independentApprovalSha256="a"*64,decision="reserve-once")
        e["approval_raw"]=reg.wire(approval);e["approval_sha256"]=reg.digest(e["approval_raw"])
        return key,proposal,e
    def reserve(self,e,reviews=None):
        return scan.reserve_replacement(path=str(self.root),registry_id=self.id,lock_stamp=self.stamp,
                evidence=e,reviews={} if reviews is None else reviews,host=HOST)
    def inspect(self,reviews):
        # Separate caller holds lock for readback, not inside writer context.
        return scan.scan_compatible(path=str(self.root),reg=self.fd,registry_id=self.id,lock=self.lock,
                lock_stamp=self.stamp,reviews=reviews)
    def test_exact_record_lock_and_one_use(self):
        k,p,e=self.controls(distinct=True)
        with self.assertRaises(RuntimeError):
            with self.reserve(e) as claim:
                self.assertEqual(claim["claimName"],"replacement-"+k+".claim")
                expected=reg.wire(dict(schema=scan.RECORD,recipeConflictKey=k,proposal=p,hostNS=HOST,
                    intentSha256=e["intent_sha256"],approvalSha256=e["approval_sha256"]))
                self.assertEqual(claim["transaction"],expected)
                self.assertEqual((self.root/claim["claimName"]).read_bytes(),expected)
                claim["requireLive"]()
                self.assertFalse(claim["actualRunAuthorized"])
                with self.assertRaises(BlockingIOError):fcntl.flock(self.lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
                raise RuntimeError("invented caller failure")
        with self.assertRaises(ValueError):reg.scan(self.fd)
        out=self.inspect({k:e})
        self.assertEqual(out["occupiedLegacyKeys"],(p["legacyMemberKey"],))
        self.assertEqual(out["occupiedReplacementKeys"],(k,))
        fcntl.flock(self.lock,fcntl.LOCK_UN)
        with self.assertRaises(ValueError):
            with self.reserve(e,{k:e}):pass
        # Re-reviewed same executable under another documentary profile stays occupied.
        other,_,f=self.controls(False);self.assertEqual(other,k)
        with self.assertRaises(ValueError):
            with self.reserve(f,{k:e}):pass
    def test_missing_crossed_or_unapproved_intent(self):
        _,p,e=self.controls()
        for bad in (dict(e,approval_sha256="b"*64),dict(e,intent_sha256="c"*64)):
            with self.assertRaises(ValueError):
                with self.reserve(bad):pass
        bad=dict(e);del bad["approval_raw"]
        with self.assertRaises(ValueError):
            with self.reserve(bad):pass
        bad=dict(e);x=json.loads(bad["approval_raw"]);x["intentSha256"]="d"*64
        bad["approval_raw"]=reg.wire(x);bad["approval_sha256"]=reg.digest(bad["approval_raw"])
        with self.assertRaises(ValueError):
            with self.reserve(bad):pass
        self.assertEqual(os.listdir(self.root),["registry.lock"])
    def test_unknown_record_and_stale_or_missing_review_hold(self):
        k,p,e=self.controls()
        with self.reserve(e):pass
        with self.assertRaises(ValueError):self.inspect({})
        bad=dict(e,proposalSha256="a"*64)
        with self.assertRaises(ValueError):self.inspect({k:bad})
        self.assertEqual(self.inspect({k:e})["occupiedReplacementKeys"],(k,))
        self.put("unknown.claim",b"bad")
        with self.assertRaises(ValueError):self.inspect({k:e})
    def test_intent_and_approval_cap_before_hash(self):
        _,_,e=self.controls()
        original=reg.digest
        for name in ("intent","approval"):
            for raw in (b"",b"x"*(reg.CAP+1),bytearray(b"x")):
                bad=dict(e);bad[name+"_raw"]=raw
                def digest(value):
                    self.assertIsNot(value,raw,"unbounded or invalid raw evidence hashed")
                    return original(value)
                with patch.object(reg,"digest",side_effect=digest):
                    with self.assertRaises(ValueError):
                        with self.reserve(bad):pass
        self.assertEqual(os.listdir(self.root),["registry.lock"])
    def test_unrelated_legacy_stays_occupied(self):
        k,p,e=self.controls()
        with self.reserve(e):pass
        other=reg.member_key("a"*64,"usc03.xml")
        self.put(other+".claim",b"")
        self.assertEqual(self.inspect({k:e})["occupiedLegacyKeys"],
                         tuple(sorted([other,p["legacyMemberKey"]])))
        self.put(p["legacyMemberKey"]+".claim",b"")
        with self.assertRaises(ValueError):self.inspect({k:e})
    def test_old_envelope_is_not_migrated(self):
        k,p,e=self.controls()
        self.put("replacement-"+k+".claim",reg.wire(dict(
            schema="usct.private-restored-replacement-reservation/v1",
            recipeConflictKey=k,proposal=p,hostNS=HOST)))
        with self.assertRaises(ValueError):self.inspect({k:e})
        with self.assertRaises(ValueError):reg.scan(self.fd)
    def test_unknown_recipe_cannot_reserve(self):
        k,p,e=self.controls(known=False)
        self.assertIsNone(k)
        with self.assertRaises(ValueError):
            with self.reserve(e):pass
        self.assertEqual(os.listdir(self.root),["registry.lock"])
    def test_distinct_review_and_exact_record_binding(self):
        k,p,e=self.controls(distinct=True)
        with self.reserve(e):pass
        other,_,crossed=self.controls()
        self.assertEqual(other,k)
        missing=dict(e,inputs=dict(e["inputs"]))
        del missing["inputs"]["methodEvidence"]
        for bad in (missing,crossed,dict(e,review_sha256="a"*64)):
            with self.assertRaises(ValueError):self.inspect({k:bad})
        self.assertEqual(self.inspect({k:e})["occupiedReplacementKeys"],(k,))
        name="replacement-"+k+".claim"
        os.unlink(self.root/name)
        p["custodySha256"]="b"*64
        self.put(name,reg.wire(dict(schema=scan.RECORD,recipeConflictKey=k,proposal=p,
            hostNS=HOST,intentSha256=e["intent_sha256"],approvalSha256=e["approval_sha256"])))
        with self.assertRaises(ValueError):self.inspect({k:e})
    def test_partial_legacy_and_contended_lock_hold(self):
        k,p,e=self.controls()
        fcntl.flock(self.lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        with self.assertRaises(BlockingIOError):
            with self.reserve(e):pass
        fcntl.flock(self.lock,fcntl.LOCK_UN)
        self.put(p["legacyMemberKey"]+".claim",b"")
        with self.assertRaises(ValueError):
            with self.reserve(e):pass
        self.assertFalse((self.root/("replacement-"+k+".claim")).exists())

if __name__=="__main__":unittest.main()
