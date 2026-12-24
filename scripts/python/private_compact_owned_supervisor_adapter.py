"""Pure compact V3 child-capture adapter for the existing owned supervisor.
No subprocess, source/archive I/O, marker, registry, or actual entry.
The supervisor supplies actual observed attempt/wait bytes only after wait_owned,
and external review supplies exact scope/runtime. This module cannot produce
an accepted terminal or outer receipt from the unissued worksheet.
"""
import json
from private_compact_t7_admission import need, sha, wire, exact, pin, held, HEX, GIT, PURPOSE, PROFILE

def uint(value, cap):
    return type(value) is int and 0 <= value <= cap

def digest(value):
    return type(value) is str and HEX.fullmatch(value) is not None

def capture(raw, expected, cap, allow_empty=False):
    exact(expected, "byteLength sha256")
    need(type(raw) is bytes and uint(expected["byteLength"], cap) and (allow_empty or len(raw)>0)
         and len(raw)==expected["byteLength"] and digest(expected["sha256"]) and sha(raw)==expected["sha256"])
    return raw

def json_capture(raw, expected, cap):
    """Existing Python owned records have sorted LF; child Node records keep
    their own canonical insertion order. The independent V3 verifier checks
    full canonical re-composition, not sorted serialization of child JSON.
    """
    capture(raw, expected, cap)
    text=raw.decode("utf-8", errors="strict")
    need(not text.startswith("\ufeff"))
    def unique(pairs):
        result={}
        for key,value in pairs:
            need(key not in result)
            result[key]=value
        return result
    v=json.loads(text, object_pairs_hook=unique, parse_constant=lambda _: (_ for _ in ()).throw(ValueError("private compact held")))
    need(type(v) is dict)
    return v

def terminal_candidate(scope_raw, scope_pin, attempt_raw, attempt_pin, wait_raw, wait_pin,
                       stdout_raw, stdout_pin, stderr_raw, stderr_pin, index_raw, index_pin):
    """Read-only pure fixture seam: return *proposed terminal bytes* only.
    Runtime supervisor owns durable write and true external wait. Caller
    must bind original stamps/FDs; hashes here are not a filesystem proof.
    """
    s=held(scope_raw,scope_pin,32768)
    exact(s,"schema purpose cohortSha256 scopeKey reviewSha256 recipeSha256 sourceInventorySha256 archiveStamp sourceSha256 memberBytes title edition acceptedRef acceptedPathsSha256 generatedAt outputRoot outputRootIdentity argv cwd candidateOnly releaseAuthority")
    need(s["schema"]=="usct.private-compact-outer-scope/v1" and s["purpose"]==PURPOSE
         and s["candidateOnly"] is True and s["releaseAuthority"] is False
         and all(digest(s[x]) for x in ("cohortSha256","scopeKey","reviewSha256","recipeSha256","sourceInventorySha256","sourceSha256","acceptedPathsSha256"))
         and type(s["acceptedRef"]) is str and GIT.fullmatch(s["acceptedRef"]))
    a=held(attempt_raw,attempt_pin,65536)
    exact(a,"schema scopeKey cohortSha256 title argv cwd recipeSha256 reviewSha256 candidateOnly releaseAuthority")
    need(a["schema"]=="usct.private-compact-audit-attempt/v1" and a["candidateOnly"] is True and a["releaseAuthority"] is False
         and all(wire(a[x])==wire(s[x]) for x in ("scopeKey","cohortSha256","title","argv","cwd","recipeSha256","reviewSha256")))
    w=held(wait_raw,wait_pin,4096)
    exact(w,"schema attemptSha256 returncode elapsedMs peakSampledGroupRssKiB reason observedGroupDrained cleanup")
    need(w["schema"]=="usct.private-compact-audit-direct-wait/v1" and w["attemptSha256"]==sha(attempt_raw)
         and type(w["returncode"]) is int and w["returncode"]==1 and uint(w["elapsedMs"],1200000)
         and uint(w["peakSampledGroupRssKiB"],2621440) and w["reason"] is None
         and w["observedGroupDrained"] is True and w["cleanup"]=="not-required")
    capture(stderr_raw,stderr_pin,0,allow_empty=True)
    r=json_capture(stdout_raw,stdout_pin,65536)
    exact(r,"schema reportSchema indexSha256 logicalTransportSha256 physicalRosterCommitmentSha256 logicalBytes logicalFiles physicalBytes allocatedBytes physicalFiles directories candidateOnly releaseAuthority independentOuterWaitRequired finalReportHeld operationalFailures canonical identityHeld producerHeld witnessPass witnessHeld operationSha256 receiptSha256 recipeSha256")
    need(r["schema"]=="usct.private-compact-final-report-receipt/v1" and r["reportSchema"]=="usct.private-sharded-source-audit/v3"
         and r["recipeSha256"]==s["recipeSha256"] and r["indexSha256"]==index_pin["sha256"]
         and all(digest(r[x]) for x in ("logicalTransportSha256","physicalRosterCommitmentSha256","operationSha256","receiptSha256"))
         and all(uint(r[x],16*1024**3) for x in ("logicalBytes","physicalBytes","allocatedBytes"))
         and all(uint(r[x],200000) for x in ("logicalFiles","physicalFiles","directories","canonical","identityHeld","producerHeld","witnessPass","witnessHeld"))
         and r["canonical"]==r["producerHeld"]+r["witnessPass"]+r["witnessHeld"]
         and r["candidateOnly"] is True and r["releaseAuthority"] is False and r["independentOuterWaitRequired"] is True
         and r["finalReportHeld"] is False and r["operationalFailures"] is False)
    index=json_capture(index_raw,index_pin,1024**2)
    exact(index,"schema header shards operationalPaths counts transportLeaves transportBytes shardBytes selectedFragmentQualified operationalFailures candidateOnly publisherAcquisitionVerified dataAccepted buildCompleted deploymentVerified releaseAuthority")
    need(index["schema"]=="usct.private-sharded-source-audit/v3" and index["candidateOnly"] is True
         and all(index[x] is False for x in ("operationalFailures","publisherAcquisitionVerified","dataAccepted","buildCompleted","deploymentVerified","releaseAuthority"))
         and type(index["selectedFragmentQualified"]) is bool)
    h=index["header"]
    need(type(h) is dict and h.get("reportProfile")==PROFILE and h.get("compactProfile")=="compact-html-window/v1"
         and h.get("titleWitnessProfile")=="prepared-source-compact-title/v1"
         and h.get("sourceTransportProfile")=="selected-stream-file/v1" and h.get("acceptedGitReadProfile")=="git-object-batch/v1"
         and all(wire(h.get(x))==wire(s[x]) for x in ("recipeSha256","sourceInventorySha256","sourceSha256","memberBytes","title","edition","acceptedRef","generatedAt"))
         and type(h.get("titleWitnessOperation")) is dict and h["titleWitnessOperation"].get("sha256")==r["operationSha256"]
         and type(h.get("titleWitnessReceipt")) is dict and h["titleWitnessReceipt"].get("sha256")==r["receiptSha256"])
    counts=index["counts"]
    need(type(counts) is dict and all(wire(counts.get(x))==wire(r[x]) for x in ("canonical","identityHeld","producerHeld","witnessPass","witnessHeld")))
    # Not independently accepted: exact V3 full leaf/semantic postflight and
    # separately observed true supervisor wait are still mandatory.
    return wire(dict(schema="usct.private-compact-audit-supervisor-terminal/v1",
                     attemptSha256=sha(attempt_raw),waitSha256=sha(wait_raw),
                     manifestSha256=sha(index_raw),manifestBytes=len(index_raw),
                     stdoutSha256=sha(stdout_raw),stdoutBytes=len(stdout_raw),stderrBytes=0,
                     candidateOnly=True,independentPostflightRequired=True,releaseAuthority=False))

def issue_actual_terminal(*_args, **_kwargs):
    """Hard disabled pending signed actual root/supervisor integration."""
    raise ValueError("private compact actual supervisor not issued")
