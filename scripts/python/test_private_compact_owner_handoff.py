"""Invented-only owner-handoff controls, no actual title/source/process."""
import copy,json,unittest
import private_compact_owner_handoff as m
from test_private_compact_owned_supervisor_adapter import fixture as terminal_fixture
from private_compact_t7_activation_preflight import terminal_candidate_at_old_owner_caps,dynamic_phase_preview
def raw(v):return m.wire(v)
def H(v):return m.digest(v if type(v) is bytes else raw(v))
def p(b):return dict(byteLength=len(b),sha256=H(b))
def fixture():
    paths=b'["statutes/title-18/chapter-1/section-1.md"]'
    runtime=b"invented runtime manifest";rr=b"invented independent runtime review";custody=b"invented independent custody review";archive_custody=b"invented archive custody record"
    f=dict(purpose=m.PURPOSE,edition="Online@120-1",generation="invented",archiveSha256="a"*64,inventorySha256="b"*64,listingSha256="c"*64,
      member=dict(name="usc18.xml",bytes=100,crc32="abcdefff",sha256="d"*64),accepted=dict(ref="e"*40,tree="f"*40,pathRosterSha256=H(paths)))
    fkey=H(f);recipe="1"*64;jkey=H(dict(familyKey=fkey,profile=m.PROFILE,recipeSha256=recipe))
    ctrl=dict(schema=m.CONTROL,family=f,familyKey=fkey,jobKey=jkey,recipeSha256=recipe,profile=m.PROFILE,budget=m.BUDGET)
    review=dict(sourceCustodyReviewSha256=H(custody),runtimeReviewSha256=H(rr))
    proposal=dict(familyKey=fkey,jobKey=jkey,controlSha256=H(ctrl),reviewSha256=H(review),actualRunAuthorized=False,releaseAuthority=False)
    ra=dict(reservationAuthorized=True,actualRunAuthorized=False,releaseAuthority=False,proposalSha256=H(proposal),
      stagePath="/invented/stage",stageIdentity=[1,2,16832,1000,1000],registryPath="/invented/registry",registryIdentity=[1,3,16832,1000,1000],
      genesisSha256="2"*64,lockStamp=[1,4,33152,1000,1000,1,0,0,0])
    claim=dict(schema=m.CLAIM,approval=ra,approvalSha256=H(ra),proposal=proposal,control=ctrl,review=review,restriction={},material=None,sequence=1)
    n=dict(schemaVersion="usct.retained-source-inventory/v2",title="18",releaseLabel="PL 120-1",
      archive=dict(url="https://uscode.house.gov/download/releasepoints/us/pl/120/1/xml_uscAll@120-1.zip",sha256=f["archiveSha256"],byteLength=1000),
      member=dict(name="usc18.xml",sha256=f["member"]["sha256"],byteLength=100),
      listing=dict(url="https://uscode.house.gov/download.html",sha256=f["listingSha256"],byteLength=50),
      selection=dict(archiveEntries=58,memberCrc32=f["member"]["crc32"]))
    inv=raw(n);normalized=(json.dumps(n,indent=2,ensure_ascii=False)+"\n").encode()
    a={k:ra[k] for k in ("stagePath","stageIdentity","registryPath","registryIdentity","genesisSha256","lockStamp")}
    a.update(schema=m.APPROVAL,claimSha256=H(claim),controlSha256=H(ctrl),reviewSha256=H(review),familyKey=fkey,jobKey=jkey,recipeSha256=recipe,signedCommit="3"*40,signedTree="4"*40,
      runtimePath="/invented/runtime",nodePath="/invented/node",runtimeManifest=p(runtime),runtimeReview=p(rr),sourceCustodyReview=p(custody),archiveCustody=p(archive_custody),
      rawInventory=p(inv),normalizedInventory=p(normalized),acceptedPaths=p(paths),archivePath="/invented/archive",archiveStamp=["1","5","33024","1000","1000","1","1000","0","0"],
      acceptedRepository="/invented/data",generatedAt="2026-01-01T00:00:00.000Z",
      argvPrefix=["/invented/node","--import","tsx","scripts/audit-compact-title-actual.ts","/invented/stage/owner-approval.json",H(runtime)],limits=m.LIMITS,
      soleWriterAttested=True,independentOwnerReview=True,actualReadAuthorized=True,candidateOnly=True,releaseAuthority=False)
    return a,claim,inv,runtime,rr,custody,archive_custody,paths
def join(f):
    a,c,inv,rt,rr,cu,ac,paths=f;ar=raw(a);cr=raw(c)
    return m.owner_join(approval_raw=ar,approval_sha=H(ar),claim_raw=cr,claim_sha=H(cr),inventory_raw=inv,runtime_raw=rt,runtime_review_raw=rr,custody_raw=cu,archive_custody_raw=ac,accepted_paths_raw=paths)
def completion(b):
    s,a,w,r,index=terminal_fixture()
    s.update(scopeKey=b["jobKey"],cohortSha256=b["claimSha256"],reviewSha256=b["ownerApprovalSha256"],recipeSha256=b["recipeSha256"],sourceInventorySha256=b["sourceInventorySha256"],
      sourceSha256=b["normalized"]["member"]["sha256"],memberBytes=b["normalized"]["member"]["byteLength"],title=b["normalized"]["title"],edition=b["normalized"]["releaseLabel"],
      acceptedRef=b["accepted"]["ref"],acceptedPathsSha256=b["accepted"]["pathRosterSha256"],archiveStamp=b["archiveStamp"],argv=b["argv"],cwd=b["cwd"],generatedAt=b["generatedAt"],outputRoot=b["outputDirectory"])
    for k in ("scopeKey","cohortSha256","title","argv","cwd","recipeSha256","reviewSha256"):a[k]=s[k]
    for k in ("sourceInventorySha256","sourceSha256","memberBytes","title","edition","acceptedRef","generatedAt","recipeSha256"):index["header"][k]=s[k]
    r["recipeSha256"]=s["recipeSha256"];ar=raw(a);w["attemptSha256"]=H(ar);ir=raw(index);r["indexSha256"]=H(ir)
    argv=[v for b0 in (raw(s),ar,raw(w),raw(r),b"",ir) for v in (b0,p(b0))]
    terminal=terminal_candidate_at_old_owner_caps(*argv)
    outer=raw(dict(schema="usct.private-compact-audit-outer-return/v1",cohortSha256=b["claimSha256"],scopeKey=b["jobKey"],trueSupervisorExit=0,terminalSha256=H(terminal),directWaitSha256=p(raw(w))["sha256"]))
    pf=raw(dict(schema="usct.private-compact-outer-postflight/v1",scopeKey=b["jobKey"],indexSha256=H(ir),outerSha256=H(outer),
      physicalRosterCommitmentSha256=r["physicalRosterCommitmentSha256"],canonical=r["canonical"],identityHeld=r["identityHeld"],candidateOnly=True,releaseAuthority=False))
    return dict(zip("scope_raw scope_pin attempt_raw attempt_pin wait_raw wait_pin stdout_raw stdout_pin stderr_raw stderr_pin index_raw index_pin outer_raw outer_pin postflight_raw postflight_pin".split(),argv+[outer,p(outer),pf,p(pf)]),final_available_bytes=2214592512,sole_writer_attested=True,owned_capture_closed=True)
class Test(unittest.TestCase):
    def test_invented_full_handoff_and_external_result(self):
        f=fixture();b=join(f);self.assertEqual(b["normalized"]["title"],"18")
        self.assertFalse(b["actualReadAuthorized"]);self.assertEqual(b["argv"][-1],b["ownerApprovalSha256"])
        cid=b["claimSha256"];state=dict(active={cid},claims={cid:f[1]},terminals={})
        self.assertTrue(m.active_claim(b,state,raw(f[1]))["exactActiveClaimObserved"])
        result=m.complete_handoff(b,**completion(b));self.assertEqual(result["directExit"],1);self.assertFalse(result["releaseAuthority"])
        with self.assertRaises(ValueError):m.actual_entry(b)
    def test_approval_raw_wrong_missing_or_coherent_wrong(self):
        for k,v in (("actualReadAuthorized",False),("independentOwnerReview",False),("soleWriterAttested",False),("stagePath","/invented/rebound"),("recipeSha256","f"*64),("argvPrefix",["invented"]),("runtimeReview",p(b"other")),("normalizedInventory",p(b"wrong")),("limits",{**m.LIMITS,"reserveBytes":0})):
            f=fixture();f[0][k]=v
            with self.assertRaises((ValueError,KeyError)):join(f)
        f=fixture();del f[0]["actualReadAuthorized"]
        with self.assertRaises((ValueError,KeyError)):join(f)
    def test_runtime_and_inventory_and_registry_negative(self):
        for i in range(2,8):
            f=list(fixture());f[i]+=b"x"
            with self.assertRaises((ValueError,KeyError)):join(f)
        f=fixture();b=join(f);cid=b["claimSha256"]
        for state in (dict(active=set(),claims={cid:f[1]},terminals={}),dict(active={cid,"x"},claims={cid:f[1]},terminals={}),dict(active={cid},claims={cid:f[1]},terminals={cid:{}})):
            with self.assertRaises(ValueError):m.active_claim(b,state,raw(f[1]))
    def test_lock_stamp_preserves_nanoseconds_losslessly(self):
        for times,ok in (([1798033569707154104,1798033575883075804],True),
                         ([2**63-1,0],True),([2**63,0],False),([True,0],False),([1.0,0],False)):
            f=fixture();a,c=f[:2]
            stamp=a["lockStamp"][:7]+times
            a["lockStamp"]=stamp;c["approval"]["lockStamp"]=stamp
            c["approvalSha256"]=H(c["approval"]);a["claimSha256"]=H(c)
            if ok:self.assertEqual(join(f)["lockStamp"],stamp)
            else:
                with self.assertRaises(ValueError):join(f)
    def test_member_width_exact_integer_not_alias(self):
        f=list(fixture());n=json.loads(f[2]);n["member"]["byteLength"]=100.0;f[2]=raw(n)
        f[0]["rawInventory"]=p(f[2])
        # Coherently repin the normalized float too; the native family still
        # independently declares integer100. Old Python equality aliased it.
        norm=dict(schemaVersion=n['schemaVersion'],title=n['title'],releaseLabel=n['releaseLabel'],
            archive={k:n['archive'][k] for k in ('url','sha256','byteLength')},member={k:n['member'][k] for k in ('name','sha256','byteLength')},
            listing={k:n['listing'][k] for k in ('url','sha256','byteLength')},selection={k:n['selection'][k] for k in ('archiveEntries','memberCrc32')})
        f[0]['normalizedInventory']=p((json.dumps(norm,indent=2,ensure_ascii=False)+'\n').encode())
        with self.assertRaises(ValueError):join(f)
    def test_postflight_and_reserve_negative(self):
        b=join(fixture());a=completion(b)
        pf=json.loads(a["postflight_raw"]);pf["indexSha256"]="f"*64;a["postflight_raw"]=raw(pf);a["postflight_pin"]=p(a["postflight_raw"])
        with self.assertRaises(ValueError):m.complete_handoff(b,**a)
        self.assertFalse(dynamic_phase_preview("pack-window",2214592512+100-1,100)["phaseCapacityPreviewMet"])
        for change in (dict(final_available_bytes=2214592511),dict(sole_writer_attested=False),dict(owned_capture_closed=False)):
            with self.assertRaises(ValueError):m.complete_handoff(b,**{**completion(b),**change})
if __name__=="__main__":unittest.main()
