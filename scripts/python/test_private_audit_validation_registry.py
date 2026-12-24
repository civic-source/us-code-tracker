"""Invented validation ledger fixtures, never a source/actor or real claim."""
import copy,fcntl,os,pathlib,tempfile,unittest
from unittest.mock import patch
import private_audit_validation_registry as reg
import private_audit_validation_policy as p
from test_private_audit_validation_policy import W,H,FAMILY,PROFILE,fixture,row,token

REJECT=(ValueError,OSError,KeyError,TypeError)
def genesis(entries=(),held=()):
    return {"schema":"usct.private-audit-validation-registry-genesis/v1","independentReviewSha256":token(300),
            "legacyFamilies":list(entries),"heldFamilies":list(held)}
def snapshot(leaves):return H([[n,reg.digest(b)] for n,b in sorted(leaves.items()) if n!="registry.lock"])
def approval(path,identity,lock,gsha,snap,stage,stageid,args):
    return {"schema":"usct.private-audit-validation-reservation-approval/v1","registryPath":path,
            "registryIdentity":identity,"lockStamp":lock,"genesisSha256":gsha,"registrySnapshotSha256":snap,
            "proposalSha256":H(p.propose_next(**args)),"stagePath":stage,"stageIdentity":stageid,
            "externalReviewSha256":token(301),"independentReview":True,"reservationAuthorized":True,"actualRunAuthorized":False,"releaseAuthority":False}
def claim_value(a,args,seq=1):
    return {"schema":"usct.private-audit-validation-reservation/v1","approval":a,"approvalSha256":H(a),
            "proposal":p.propose_next(**args),"control":reg.read_object(args["control_raw"]),"review":reg.read_object(args["review_raw"]),
            "restriction":reg.read_object(args["restriction_raw"]),"material":reg.read_object(args["material_raw"]) if args.get("material_raw") else None,
            "sequence":seq}
def terminal_approval(path,identity,lock,gsha,snap,cid,c):
    receipts={k:("invented-"+k).encode() for k in ("attemptSha256","waitSha256","outerReturnSha256","terminalSha256","postflightSha256")}
    r=row(recipe=c["control"]["recipeSha256"],seq=c["sequence"],ordinal=c["proposal"]["ordinal"],lineage="versioned")
    r.update({k:reg.digest(v) for k,v in receipts.items()})
    r.update(claimSha256=cid,transitionEvidenceSha256=c["approvalSha256"])
    return {"schema":"usct.private-audit-validation-terminal-approval/v1","registryPath":path,"registryIdentity":identity,
            "lockStamp":lock,"genesisSha256":gsha,"registrySnapshotSha256":snap,"claimSha256":cid,"row":r,
            "externalReviewSha256":token(302),"independentlyAuthenticatedReceipts":True,"independentReview":True,
            "actualRunAuthorized":False,"releaseAuthority":False},receipts

class PureScanTests(unittest.TestCase):
    def setUp(self):
        self.path="/tmp/invented/civic-private-audit-validation-registry-v1";self.identity=[1,2,16832,1000,1000]
        self.lock=[1,3,33152,1000,1000,1,0,1,1];self.g=genesis();self.leaves={"registry.lock":b"","genesis.json":W(self.g)}
    def scan(self):
        with patch.object(reg.os,"listdir",return_value=list(self.leaves)),patch.object(reg,"leaf",side_effect=lambda fd,n,cap:(self.leaves[n],[len(self.leaves[n])])):
            return reg.scan(7,self.path,self.identity,self.lock,H(self.g))
    def add(self,args,seq=1,stage="/tmp/invented/stage",stageid=None):
        a=approval(self.path,self.identity,self.lock,H(self.g),snapshot(self.leaves),stage,stageid or [1,4,16832,1000,1000],args)
        c=claim_value(a,args,seq);cid=H(c);self.leaves["claim-"+cid+".json"]=W(c);return cid,c
    def test_inert_exact_claim_replays_and_active(self):
        cid,c=self.add(fixture());state=self.scan()
        self.assertEqual(state["active"],{cid});self.assertEqual(state["claims"][cid],c)
        self.assertFalse(c["proposal"]["actualRunAuthorized"])
    def test_duplicate_unknown_and_malformed_unrelated_claim(self):
        cid,c=self.add(fixture());bad=copy.deepcopy(c);bad["sequence"]=2
        self.leaves["claim-"+H(bad)+".json"]=W(bad)
        with self.assertRaises(REJECT):self.scan()
        del self.leaves["claim-"+H(bad)+".json"]
        self.leaves["claim-"+token(90)+".json"]=b""
        with self.assertRaises(REJECT):self.scan()
    def test_history_exact_recomposed_terminal_then_successor(self):
        cid,c=self.add(fixture())
        a,_=terminal_approval(self.path,self.identity,self.lock,H(self.g),snapshot(self.leaves),cid,c)
        terminal={"schema":"usct.private-audit-validation-terminal/v1","approval":a,"approvalSha256":H(a)}
        self.leaves["terminal-"+cid+"-"+H(terminal)+".json"]=W(terminal)
        state=self.scan();self.assertFalse(state["active"]);self.assertEqual(state["histories"][H(FAMILY)],[a["row"]])
        new,c2=self.add(fixture(rows=[a["row"]],recipe=token(12),disposition="material-remediation"),seq=2,stage="/tmp/invented/next",stageid=[1,5,16832,1000,1000])
        self.assertEqual(self.scan()["active"],{new})
        c2["control"]["historySha256"]=token(77);del self.leaves["claim-"+new+".json"];self.leaves["claim-"+H(c2)+".json"]=W(c2)
        with self.assertRaises(REJECT):self.scan()
    def test_explicit_unknown_family_tombstone_not_cured(self):
        self.g=genesis(held=[{"familyKey":H(FAMILY),"evidenceSha256":token(95)}]);self.leaves["genesis.json"]=W(self.g)
        self.assertEqual(self.scan()["heldFamilies"],{H(FAMILY):token(95)})
        self.add(fixture())
        with self.assertRaises(REJECT):self.scan()
    def test_coherently_repinned_claim_snapshot_refused(self):
        cid,c=self.add(fixture())
        del self.leaves["claim-"+cid+".json"]
        c["approval"]["registrySnapshotSha256"]=token(950)
        c["approvalSha256"]=H(c["approval"])
        self.leaves["claim-"+H(c)+".json"]=W(c)
        with self.assertRaises(REJECT):self.scan()
    def test_stale_terminal_even_with_coherent_hashes(self):
        genesis_snapshot=snapshot(self.leaves);cid,c=self.add(fixture())
        a,_=terminal_approval(self.path,self.identity,self.lock,H(self.g),snapshot(self.leaves),cid,c)
        correct={"schema":"usct.private-audit-validation-terminal/v1","approval":a,"approvalSha256":H(a)}
        wrong=copy.deepcopy(correct);wrong["approval"]["registrySnapshotSha256"]=genesis_snapshot;wrong["approvalSha256"]=H(wrong["approval"])
        self.leaves["terminal-"+cid+"-"+H(wrong)+".json"]=W(wrong)
        with self.assertRaises(REJECT):self.scan()
        del self.leaves["terminal-"+cid+"-"+H(wrong)+".json"]
        self.leaves["terminal-"+cid+"-"+H(correct)+".json"]=W(correct)
        self.assertFalse(self.scan()["active"])
    def test_global_fork_across_disjoint_families(self):
        genesis_snapshot=snapshot(self.leaves);cid,c=self.add(fixture())
        a,_=terminal_approval(self.path,self.identity,self.lock,H(self.g),snapshot(self.leaves),cid,c)
        correct={"schema":"usct.private-audit-validation-terminal/v1","approval":a,"approvalSha256":H(a)}
        self.leaves["terminal-"+cid+"-"+H(correct)+".json"]=W(correct)
        self.assertFalse(self.scan()["active"])
        # A different legitimate family with its own exact initial controls
        # can still fork the old global snapshot. Per-family replay is valid.
        f=copy.deepcopy(FAMILY);f["accepted"]["ref"]="d"*40
        args=fixture(family=f);a2=approval(self.path,self.identity,self.lock,H(self.g),genesis_snapshot,
            "/tmp/invented/stage2",[1,5,16832,1000,1000],args)
        fork=claim_value(a2,args);self.leaves["claim-"+H(fork)+".json"]=W(fork)
        with self.assertRaises(REJECT):self.scan()
    def test_unknown_legacy_forever_holds(self):
        h={"schema":p.HISTORY,"familyKey":H(FAMILY),"records":[row(state="unknown")]}
        self.g=genesis([{"familyKey":H(FAMILY),"historySha256":H(h)}])
        self.leaves["genesis.json"]=W(self.g);self.leaves["legacy-"+H(FAMILY)+".json"]=W(h)
        with self.assertRaises(REJECT):self.scan()

class PhysicalRegistryTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory(prefix="invented-validation-registry-");self.addCleanup(self.tmp.cleanup)
        self.root=pathlib.Path(self.tmp.name).resolve();self.path=self.root/reg.BASE;self.path.mkdir(mode=0o700)
        self.put("registry.lock",b"",0o600);self.g=genesis();self.put("genesis.json",W(self.g))
        self.stage=self.root/"stage";self.stage.mkdir(mode=0o700)
        self.identity=reg.ident(self.path.lstat());self.lock=reg.stamp((self.path/"registry.lock").lstat())
    def put(self,n,b,mode=0o400):
        pth=self.path/n
        fd=os.open(pth,os.O_WRONLY|os.O_CREAT|os.O_EXCL,mode)
        try:
            os.write(fd,b);os.fsync(fd)
        finally:os.close(fd)
    def snapshot(self):return snapshot({p.name:p.read_bytes() for p in self.path.iterdir() if p.name!="registry.lock"})
    def kwargs(self):return dict(path=str(self.path),registry_id=self.identity,lock_stamp=self.lock,genesis_sha=H(self.g))
    def prepare(self,args=None,stage=None):
        args=fixture() if args is None else args;stage=self.stage if stage is None else stage
        a=approval(str(self.path),self.identity,self.lock,H(self.g),self.snapshot(),str(stage),reg.ident(stage.lstat()),args)
        return dict(**self.kwargs(),approval_raw=W(a),approval_sha=H(a),policy_args=args)
    def test_reserve_exact_no_replay_no_overwrite(self):
        kw=self.prepare();q=reg.reserve(**kw);n=self.path/("claim-"+q["claimSha256"]+".json");before=n.read_bytes()
        self.assertEqual(before,q["claimRaw"]);self.assertFalse(q["actualRunAuthorized"])
        with self.assertRaises(REJECT):reg.reserve(**kw)
        with self.assertRaises(REJECT):reg.reserve(**self.prepare())
        self.assertEqual(n.read_bytes(),before);self.assertEqual(n.lstat().st_nlink,1)
    def test_race_lock_refuses_without_claim(self):
        kw=self.prepare();fd=os.open(self.path/"registry.lock",os.O_RDWR)
        try:
            fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
            with self.assertRaises(BlockingIOError):reg.reserve(**kw)
            self.assertEqual(set(os.listdir(self.path)),{"genesis.json","registry.lock"})
        finally:os.close(fd)
        self.assertFalse(reg.reserve(**kw)["actualRunAuthorized"])
    def test_partial_and_unrelated_corruption_preserved(self):
        kw=self.prepare();n="claim-"+token(99)+".json";self.put(n,b"")
        with self.assertRaises(REJECT):reg.reserve(**kw)
        self.assertEqual((self.path/n).read_bytes(),b"")
    def test_wrong_pin_or_stale_snapshot_and_stop_before_write(self):
        kw=self.prepare()
        with self.assertRaises(REJECT):reg.reserve(**dict(kw,approval_sha=token(99)))
        a=reg.read_object(kw["approval_raw"]);a["registrySnapshotSha256"]=token(98)
        with self.assertRaises(REJECT):reg.reserve(**dict(kw,approval_raw=W(a),approval_sha=H(a)))
        args=fixture(stop=("usc18.xml",))
        with self.assertRaises(REJECT):reg.reserve(**dict(kw,policy_args=args))
        self.assertEqual(set(os.listdir(self.path)),{"genesis.json","registry.lock"})
    def test_terminal_exact_raw_receipts_and_material_successor(self):
        q=reg.reserve(**self.prepare());cid=q["claimSha256"];c=reg.read_object(q["claimRaw"])
        a,receipts=terminal_approval(str(self.path),self.identity,self.lock,H(self.g),self.snapshot(),cid,c)
        kw=dict(**self.kwargs(),approval_raw=W(a),approval_sha=H(a),receipt_bytes=receipts)
        with self.assertRaises(REJECT):reg.record_terminal(**dict(kw,receipt_bytes=dict(receipts,waitSha256=b"wrong")))
        self.assertEqual(list(self.path.glob("terminal-"+cid+"-*.json")),[])
        th=reg.record_terminal(**kw);terminal_path=self.path/("terminal-"+cid+"-"+th+".json");terminal=terminal_path.read_bytes()
        with self.assertRaises(REJECT):reg.record_terminal(**kw)
        stage=self.root/"next";stage.mkdir(mode=0o700);args=fixture(rows=[a["row"]],recipe=token(12),disposition="material-remediation")
        nextq=reg.reserve(**self.prepare(args,stage));self.assertNotEqual(nextq["claimSha256"],cid)
        self.assertEqual(terminal_path.read_bytes(),terminal)
    def test_same_byte_new_claim_rebind_not_adopted(self):
        kw=self.prepare();original=reg.exclusive
        def rebind(fd,n,b):
            created=original(fd,n,b)
            (self.path/n).rename(self.root/"original-created")
            original(fd,n,b)
            return created
        with patch.object(reg,"exclusive",side_effect=rebind):
            with self.assertRaises(REJECT):reg.reserve(**kw)
        names=list(self.path.glob("claim-*.json"));self.assertEqual(len(names),1)
        self.assertEqual(names[0].read_bytes(),(self.root/"original-created").read_bytes())
        self.assertNotEqual(names[0].lstat().st_ino,(self.root/"original-created").lstat().st_ino)
        with self.assertRaises(REJECT):reg.reserve(**self.prepare())
    def test_same_byte_new_terminal_rebind_not_adopted(self):
        q=reg.reserve(**self.prepare());cid=q["claimSha256"];c=reg.read_object(q["claimRaw"])
        a,receipts=terminal_approval(str(self.path),self.identity,self.lock,H(self.g),self.snapshot(),cid,c)
        kw=dict(**self.kwargs(),approval_raw=W(a),approval_sha=H(a),receipt_bytes=receipts);original=reg.exclusive
        def rebind(fd,n,b):
            created=original(fd,n,b)
            (self.path/n).rename(self.root/"original-terminal")
            original(fd,n,b)
            return created
        with patch.object(reg,"exclusive",side_effect=rebind):
            with self.assertRaises(REJECT):reg.record_terminal(**kw)
        names=list(self.path.glob("terminal-"+cid+"-*.json"));self.assertEqual(len(names),1)
        self.assertEqual(names[0].read_bytes(),(self.root/"original-terminal").read_bytes())
        self.assertNotEqual(names[0].lstat().st_ino,(self.root/"original-terminal").lstat().st_ino)
        with self.assertRaises(REJECT):reg.record_terminal(**kw)
    def test_admission_stage_rebind_and_registry_wrong_namespace(self):
        kw=self.prepare();self.stage.rename(self.root/"old");self.stage.mkdir(mode=0o700)
        with self.assertRaises(REJECT):reg.reserve(**kw)
        self.assertEqual(set(os.listdir(self.path)),{"genesis.json","registry.lock"})
        with self.assertRaises(REJECT):reg.reserve(**dict(kw,path=str(self.root)))
if __name__=="__main__":unittest.main()
