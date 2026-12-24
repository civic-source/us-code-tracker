"""Draft exact owner admission handoff; metadata only, never executes.
Registry reservation and independently issued owner review are distinct.
Actual caller remains disabled until signed V3 policy and physical review.
"""
import json,hashlib,re,posixpath
from private_audit_validation_policy import wire,digest,need,exact,pinned

PROFILE="sharded-title-compact-html/v3"
PURPOSE="private-whole-title-fragment-audit-validation/v2"
APPROVAL="usct.private-compact-owner-execution-approval/v1"
CLAIM="usct.private-audit-validation-reservation/v1"
CONTROL="usct.private-audit-validation-job/v1"
BUDGET={"wallSeconds":240,"sampledRssKiB":1310720,"startFreeBytes":2684354560,
        "reserveBytes":2147483648,"memberBytesMax":134217728}
LIMITS={"wallSeconds":240,"sampledRssKiB":1310720,"reserveBytes":2214592512,
        "stdoutBytes":65536,"stderrBytes":4096}
H=re.compile(r"[0-9a-f]{64}")
G=re.compile(r"[0-9a-f]{40}")
def hexpin(v):return type(v) is str and H.fullmatch(v) is not None
def gitpin(v):return type(v) is str and G.fullmatch(v) is not None
def physical(v,n):return type(v) is list and len(v)==n and all(type(x) is int and 0<=x<2**53 for x in v)
def lock_stamp(v):
    # Signed registry stamp is identity + link count + size + two exact
    # Python nanosecond integers. Never round these through JS Number.
    return type(v) is list and len(v)==9 and physical(v[:7],7) and all(type(x) is int and 0<=x<=2**63-1 for x in v[7:])
def path(v):return type(v) is str and v.startswith("/") and len(v)<=1024 and posixpath.normpath(v)==v and "\x00" not in v
def blob(raw,expected,cap):
    need(type(raw) is bytes and 0<len(raw)<=cap and hexpin(expected) and digest(raw)==expected)
    return raw
def pin(v):
    exact(v,"byteLength sha256");need(type(v["byteLength"]) is int and 0<v["byteLength"]<=16*1024**2 and hexpin(v["sha256"]))
def pinned_blob(raw,p,cap):
    pin(p);need(len(raw)==p["byteLength"]);return blob(raw,p["sha256"],cap)

def descriptor(raw,raw_pin,normalized_pin,f):
    """Signed aggregateInventory construction order, followed by auditJson().
    Raw descriptor is independent from the central inventory family pin.
    """
    pinned_blob(raw,raw_pin,8192)
    r=pinned(raw,raw_pin["sha256"])
    exact(r,"schemaVersion title releaseLabel archive member listing selection")
    m=f["member"];edition=f["edition"];need(type(edition) is str and edition.startswith("Online@"))
    label=edition[7:];congress,through=label.split("-",1)
    member=m["name"];need(type(member) is str and re.fullmatch(r"usc[0-9]{2}\.xml",member))
    title=str(int(member[3:5]))
    exact(r["archive"],"url sha256 byteLength");exact(r["listing"],"url sha256 byteLength")
    exact(r["member"],"name sha256 byteLength");exact(r["selection"],"archiveEntries memberCrc32")
    need(r["schemaVersion"]=="usct.retained-source-inventory/v2" and r["title"]==title and r["releaseLabel"]=="PL "+label and
         r["archive"]["url"]=="https://uscode.house.gov/download/releasepoints/us/pl/"+congress+"/"+through+"/xml_uscAll@"+label+".zip" and
         r["archive"]["sha256"]==f["archiveSha256"] and r["listing"]["url"]=="https://uscode.house.gov/download.html" and
         r["listing"]["sha256"]==f["listingSha256"] and type(r["member"]["byteLength"]) is int and
         wire(r["member"])==wire(dict(name=member,sha256=m["sha256"],byteLength=m["bytes"])) and
         r["selection"]["memberCrc32"]==m["crc32"] and type(r["selection"]["archiveEntries"]) is int and 2<=r["selection"]["archiveEntries"]<=64 and
         all(type(r[k]["byteLength"]) is int and 0<r[k]["byteLength"]<=134217728 for k in ("archive","listing")))
    normalized=dict(schemaVersion=r["schemaVersion"],title=title,releaseLabel=r["releaseLabel"],
        archive={k:r["archive"][k] for k in ("url","sha256","byteLength")},
        member={k:r["member"][k] for k in ("name","sha256","byteLength")},
        listing={k:r["listing"][k] for k in ("url","sha256","byteLength")},
        selection={k:r["selection"][k] for k in ("archiveEntries","memberCrc32")})
    raw_norm=(json.dumps(normalized,ensure_ascii=False,indent=2,allow_nan=False)+"\n").encode("utf-8")
    pinned_blob(raw_norm,normalized_pin,8192)
    return normalized

def owner_join(*,approval_raw,approval_sha,claim_raw,claim_sha,inventory_raw,runtime_raw,runtime_review_raw,custody_raw,archive_custody_raw,accepted_paths_raw):
    """All detached pins provided by independent owner and reviewed registry
    custody. This function checks equality only, cannot authenticate issuer or
    grant actual I/O. Explicitly not a public generic launcher.
    """
    a=pinned(approval_raw,approval_sha);c=pinned(claim_raw,claim_sha)
    exact(a,"schema claimSha256 stagePath stageIdentity registryPath registryIdentity genesisSha256 lockStamp controlSha256 reviewSha256 familyKey jobKey recipeSha256 signedCommit signedTree runtimePath nodePath runtimeManifest runtimeReview sourceCustodyReview archiveCustody rawInventory normalizedInventory acceptedPaths archivePath archiveStamp acceptedRepository generatedAt argvPrefix limits soleWriterAttested independentOwnerReview actualReadAuthorized candidateOnly releaseAuthority")
    need(a["schema"]==APPROVAL and a["claimSha256"]==claim_sha and a["soleWriterAttested"] is True and a["independentOwnerReview"] is True and
         a["actualReadAuthorized"] is True and a["candidateOnly"] is True and a["releaseAuthority"] is False and wire(a["limits"])==wire(LIMITS))
    for k in ("stagePath","registryPath","runtimePath","nodePath","archivePath","acceptedRepository"):need(path(a[k]))
    for k in ("registryPath","runtimePath","archivePath","acceptedRepository"):
        need(a[k]!=a["stagePath"] and not a[k].startswith(a["stagePath"]+"/") and not a["stagePath"].startswith(a[k]+"/"))
    for k in ("controlSha256","reviewSha256","familyKey","jobKey","recipeSha256","genesisSha256"):need(hexpin(a[k]))
    need(gitpin(a["signedCommit"]) and gitpin(a["signedTree"]) and physical(a["stageIdentity"],5) and physical(a["registryIdentity"],5) and lock_stamp(a["lockStamp"]) and
         type(a["archiveStamp"]) is list and len(a["archiveStamp"])==9 and all(type(x) is str and re.fullmatch(r"(?:0|[1-9][0-9]{0,23})",x) for x in a["archiveStamp"]) and
         type(a["generatedAt"]) is str and re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z",a["generatedAt"]))
    exact(c,"schema approval approvalSha256 proposal control review restriction material sequence")
    need(c["schema"]==CLAIM and digest(wire(c["approval"]))==c["approvalSha256"])
    ra=c["approval"];p=c["proposal"];ctrl=c["control"];review=c["review"]
    need(ra["reservationAuthorized"] is True and ra["actualRunAuthorized"] is False and ra["releaseAuthority"] is False and p["actualRunAuthorized"] is False and p["releaseAuthority"] is False and
         ra["proposalSha256"]==digest(wire(p)) and ctrl["schema"]==CONTROL and ctrl["profile"]==PROFILE and
         ctrl["familyKey"]==a["familyKey"]==p["familyKey"] and ctrl["jobKey"]==a["jobKey"]==p["jobKey"] and ctrl["recipeSha256"]==a["recipeSha256"] and
         digest(wire(ctrl))==p["controlSha256"]==a["controlSha256"] and digest(wire(review))==p["reviewSha256"]==a["reviewSha256"] and
         wire(ctrl["budget"])==wire(BUDGET))
    for k in ("stagePath","stageIdentity","registryPath","registryIdentity","genesisSha256","lockStamp"):need(wire(ra[k])==wire(a[k]))
    f=ctrl["family"];need(f["purpose"]==PURPOSE and digest(wire(f))==a["familyKey"] and
       digest(wire(dict(familyKey=a["familyKey"],profile=PROFILE,recipeSha256=a["recipeSha256"])))==a["jobKey"])
    normalized=descriptor(inventory_raw,a["rawInventory"],a["normalizedInventory"],f)
    need(a["archiveStamp"][6]==str(normalized["archive"]["byteLength"]))
    pinned_blob(runtime_raw,a["runtimeManifest"],128*1024)
    pinned_blob(runtime_review_raw,a["runtimeReview"],128*1024)
    pinned_blob(custody_raw,a["sourceCustodyReview"],128*1024)
    pinned_blob(archive_custody_raw,a["archiveCustody"],8192)
    need(review["sourceCustodyReviewSha256"]==a["sourceCustodyReview"]["sha256"] and review["runtimeReviewSha256"]==a["runtimeReview"]["sha256"])
    pinned_blob(accepted_paths_raw,a["acceptedPaths"],16*1024**2)
    need(a["acceptedPaths"]["sha256"]==f["accepted"]["pathRosterSha256"])
    argv_prefix=[a["nodePath"],"--import","tsx","scripts/audit-compact-title-actual.ts",a["stagePath"]+"/owner-approval.json",a["runtimeManifest"]["sha256"]]
    need(a["argvPrefix"]==argv_prefix)
    # Actual argv suffix is independently pinning the approval itself, never
    # included in its own hash. Actual attempt receipt pins full argv.
    return dict(claimSha256=claim_sha,ownerApprovalSha256=approval_sha,recipeSha256=a["recipeSha256"],familyKey=a["familyKey"],jobKey=a["jobKey"],
        sourceInventorySha256=a["normalizedInventory"]["sha256"],rawInventorySha256=a["rawInventory"]["sha256"],
        stagePath=a["stagePath"],stageIdentity=a["stageIdentity"],outputDirectory=a["stagePath"]+"/output",
        registryPath=a["registryPath"],registryIdentity=a["registryIdentity"],genesisSha256=a["genesisSha256"],lockStamp=a["lockStamp"],
        argv=argv_prefix+[approval_sha],cwd=a["runtimePath"],limits=dict(LIMITS),normalized=normalized,
        accepted=f["accepted"],archivePath=a["archivePath"],archiveStamp=a["archiveStamp"],acceptedRepository=a["acceptedRepository"],
        generatedAt=a["generatedAt"],runtimeManifestSha256=a["runtimeManifest"]["sha256"],runtimeReviewSha256=a["runtimeReview"]["sha256"],
        sourceCustodyReviewSha256=a["sourceCustodyReview"]["sha256"],archiveCustodySha256=a["archiveCustody"]["sha256"],candidateOnly=True,actualReadAuthorized=False,releaseAuthority=False)

def active_claim(bound,state,claim_raw):
    """Called only under existing held_registry lock before and after actor.
    Actual state is externally observed, not manufactured from bound claims.
    """
    cid=bound["claimSha256"];need(state["active"]=={cid} and cid in state["claims"] and cid not in state["terminals"])
    need(wire(state["claims"][cid])==claim_raw and digest(claim_raw)==cid)
    return dict(claimSha256=cid,exactActiveClaimObserved=True,candidateOnly=True,actualReadAuthorized=False,releaseAuthority=False)

def complete_handoff(bound,*,scope_raw,scope_pin,attempt_raw,attempt_pin,wait_raw,wait_pin,
                     stdout_raw,stdout_pin,stderr_raw,stderr_pin,index_raw,index_pin,
                     outer_raw,outer_pin,postflight_raw,postflight_pin,
                     final_available_bytes,sole_writer_attested,owned_capture_closed):
    """Only after independently observed owned capture, true external wait
    and actual signed V3 reader. No terminal ledger append or authority.
    """
    from private_compact_owned_supervisor_adapter import json_capture
    from private_compact_t7_activation_preflight import dynamic_terminal_candidate
    s=pinned(scope_raw,scope_pin["sha256"])
    need(s["scopeKey"]==bound["jobKey"] and s["cohortSha256"]==bound["claimSha256"] and
         s["reviewSha256"]==bound["ownerApprovalSha256"] and s["recipeSha256"]==bound["recipeSha256"] and
         s["sourceInventorySha256"]==bound["sourceInventorySha256"] and s["sourceSha256"]==bound["normalized"]["member"]["sha256"] and
         s["memberBytes"]==bound["normalized"]["member"]["byteLength"] and s["title"]==bound["normalized"]["title"] and
         s["edition"]==bound["normalized"]["releaseLabel"] and s["acceptedRef"]==bound["accepted"]["ref"] and
         s["acceptedPathsSha256"]==bound["accepted"]["pathRosterSha256"] and s["archiveStamp"]==bound["archiveStamp"] and
         s["argv"]==bound["argv"] and s["cwd"]==bound["cwd"] and s["generatedAt"]==bound["generatedAt"] and s["outputRoot"]==bound["outputDirectory"])
    terminal=dynamic_terminal_candidate(scope_raw,scope_pin,attempt_raw,attempt_pin,wait_raw,wait_pin,
        stdout_raw,stdout_pin,stderr_raw,stderr_pin,index_raw,index_pin,
        final_available_bytes=final_available_bytes,sole_writer_attested=sole_writer_attested,owned_capture_closed=owned_capture_closed)
    outer=pinned(outer_raw,outer_pin["sha256"])
    exact(outer,"schema cohortSha256 scopeKey trueSupervisorExit terminalSha256 directWaitSha256")
    need(len(outer_raw)==outer_pin["byteLength"] and outer["schema"]=="usct.private-compact-audit-outer-return/v1" and
         outer["cohortSha256"]==bound["claimSha256"] and outer["scopeKey"]==bound["jobKey"] and type(outer["trueSupervisorExit"]) is int and
         outer["trueSupervisorExit"]==0 and outer["terminalSha256"]==digest(terminal) and outer["directWaitSha256"]==wait_pin["sha256"])
    pf=json_capture(postflight_raw,postflight_pin,4096)
    exact(pf,"schema scopeKey indexSha256 outerSha256 physicalRosterCommitmentSha256 canonical identityHeld candidateOnly releaseAuthority")
    child=json_capture(stdout_raw,stdout_pin,65536)
    need(pf["schema"]=="usct.private-compact-outer-postflight/v1" and pf["scopeKey"]==bound["jobKey"] and
         pf["indexSha256"]==index_pin["sha256"] and pf["outerSha256"]==outer_pin["sha256"] and
         pf["physicalRosterCommitmentSha256"]==child["physicalRosterCommitmentSha256"] and
         type(pf["canonical"]) is int and pf["canonical"]==child["canonical"] and
         type(pf["identityHeld"]) is int and pf["identityHeld"]==child["identityHeld"] and
         pf["candidateOnly"] is True and pf["releaseAuthority"] is False)
    return dict(terminalSha256=digest(terminal),postflightSha256=postflight_pin["sha256"],
                directExit=1,outerExit=0,candidateOnly=True,actualReadAuthorized=False,releaseAuthority=False)

def actual_entry(*_args,**_kwargs):
    # No policy PROFILE V3/terminal or signed actual issuer at this revision.
    raise ValueError("private compact owner activation unissued")
