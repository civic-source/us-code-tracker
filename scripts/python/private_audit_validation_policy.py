"""Pure admission proposal for versioned private deterministic title validation.

No I/O, reservation, execution, source access, or release authority. The caller
must independently authenticate the complete family history and receipt facts,
and atomically reserve the proposed attempt using the current durable ledger.
Specific acquisition/Notes claims and their STOP restrictions are unchanged.
"""
import re,json
from private_restored_member_registry import wire,digest,hexpin,need,MEMBER,STOP,LARGE_MAX

PURPOSE="private-whole-title-fragment-audit-validation/v2"
PROFILE="sharded-title-report/v2"
COMPACT_PROFILE="sharded-title-compact-html/v3"
PROFILES=(PROFILE,COMPACT_PROFILE)
COMPACT_REPORT="usct.private-audit-compact-report-evidence/v1"
SCHEMA="usct.private-audit-validation-job/v1"
REVIEW="usct.private-audit-validation-review/v1"
HISTORY="usct.private-audit-validation-history/v1"
MATERIAL="usct.private-audit-validation-material-evidence/v1"
COMPACT_MATERIAL="usct.private-audit-validation-material-evidence/v2"
RESTRICTION="usct.private-fresh-generation-measurement-restrictions/v1"
CAP=128*1024
BUDGET={"wallSeconds":240,"sampledRssKiB":1280*1024,"startFreeBytes":2560*1024**2,
        "reserveBytes":2048*1024**2,"memberBytesMax":LARGE_MAX}
FAILURES=frozenset(("native-structure","identity","operative-text","notes","credit","table","footnote","renderer",
                    "parser-resource"))
TRANSIENT=frozenset(("disk-reserve","host-capacity"))
STATES=frozenset(("complete-positive","complete-negative","operational-held","unknown","in-flight"))
AUTHORITY={"candidateOnly":True,"acquisitionAuthority":False,"censusAuthority":False,"dataAccepted":False,
           "buildCompleted":False,"deploymentVerified":False,"releaseAuthority":False}

def exact(value,keys):
    need(type(value) is dict and set(value)==set(keys.split()))

def integer(v,lo,hi):
    return type(v) is int and lo<=v<=hi

def match(v,pattern):
    return type(v) is str and re.fullmatch(pattern,v) is not None

def pinned(raw,pin):
    need(type(raw) is bytes and 0<len(raw)<=CAP and hexpin(pin) and digest(raw)==pin)
    try:
        result=json.loads(raw);need(type(result) is dict and wire(result)==raw)
    except (ValueError,TypeError,RecursionError,UnicodeError):need(False)
    return result

def enum(v,allowed):
    return type(v) is str and v in allowed

def pins(v,keys):
    need(all(hexpin(v[k]) for k in keys.split()))

def family_key(f):
    exact(f,"purpose edition generation archiveSha256 inventorySha256 listingSha256 member accepted")
    need(f["purpose"]==PURPOSE and match(f["generation"],r"[A-Za-z0-9-]{1,80}") and
         match(f["edition"],r"Online@[1-9][0-9]{0,2}-[1-9][0-9]{0,4}(?:not[1-9][0-9]{0,4})*"))
    edition=f["edition"].split("@",1)[1].split("-",1)[1].split("not")
    excluded=list(map(int,edition[1:]));need(excluded==sorted(set(excluded)) and all(x<int(edition[0]) for x in excluded))
    pins(f,"archiveSha256 inventorySha256 listingSha256")
    m=f["member"];exact(m,"name bytes crc32 sha256")
    need(type(m["name"]) is str and MEMBER.fullmatch(m["name"]) and m["name"] not in STOP and
         integer(m["bytes"],1,LARGE_MAX) and match(m["crc32"],r"[a-f0-9]{8}") and hexpin(m["sha256"]))
    a=f["accepted"];exact(a,"ref tree pathRosterSha256")
    need(match(a["ref"],r"[a-f0-9]{40}") and match(a["tree"],r"[a-f0-9]{40}") and hexpin(a["pathRosterSha256"]))
    return digest(wire(f))

def job_key(family,recipe,profile):
    need(hexpin(family) and hexpin(recipe) and enum(profile,PROFILES))
    return digest(wire({"familyKey":family,"profile":profile,"recipeSha256":recipe}))

def checked_restriction(raw,pin,f):
    r=pinned(raw,pin)
    exact(r,"schema generation inventorySha256 listingSha256 stopMembers measurementOnly")
    need(r["schema"]==RESTRICTION and r["generation"]==f["generation"] and r["inventorySha256"]==f["inventorySha256"] and
         r["listingSha256"]==f["listingSha256"] and r["measurementOnly"] is True)
    stops=r["stopMembers"]
    # Frozen restrictions use lowercase appendix keys (e.g. usc05a.xml).
    # The only additional literal native spellings are usc05A/usc50A;
    # arbitrary appendix title/case aliases and folded duplicates are held.
    appendix={"usc05a.xml","usc05A.xml","usc11a.xml","usc18a.xml","usc28a.xml","usc50a.xml","usc50A.xml"}
    need(type(stops) is list and len(stops)<=64 and all(type(x) is str and (MEMBER.fullmatch(x) or x in appendix) for x in stops)
         and stops==sorted(set(stops)) and len({x.lower() for x in stops})==len(stops) and f["member"]["name"].lower() not in {x.lower() for x in stops})

def successor_profile(old,new):
    # Opt-in compact progression only; never downgrade or reinterpret V2.
    return old==new or (old==PROFILE and new==COMPACT_PROFILE)

def compact_report(r,seen):
    q=r["compactReport"]
    exact(q,"schema reportSchema profile indexBytes indexSha256 resultBytes resultSha256 outerReturnSha256 postflightSha256 relationshipReviewSha256 counts extraAcceptedPaths selectedFragmentQualified finalReportHeld operationalFailures candidateOnly publisherAcquisitionVerified dataAccepted buildCompleted deploymentVerified releaseAuthority")
    need(q["schema"]==COMPACT_REPORT and q["reportSchema"]=="usct.private-sharded-source-audit/v3" and q["profile"]==COMPACT_PROFILE and
         integer(q["indexBytes"],1,1024**2) and integer(q["resultBytes"],1,2*1024**2) and
         q["outerReturnSha256"]==r["outerReturnSha256"] and q["postflightSha256"]==r["postflightSha256"] and
         type(q["selectedFragmentQualified"]) is bool and q["selectedFragmentQualified"]==(r["status"]=="complete-positive") and
         q["candidateOnly"] is True and all(q[k] is False for k in ("finalReportHeld","operationalFailures","publisherAcquisitionVerified","dataAccepted","buildCompleted","deploymentVerified","releaseAuthority")))
    counts=q["counts"];exact(counts,"canonical identityHeld producerHeld witnessPass witnessHeld qualified qualificationHeld")
    need(all(integer(v,0,25600) for v in counts.values()) and integer(q["extraAcceptedPaths"],0,25600) and
         0<counts["canonical"]+counts["identityHeld"]<=25600 and counts["canonical"]==counts["producerHeld"]+counts["witnessPass"]+counts["witnessHeld"] and
         counts["witnessPass"]==counts["qualified"]+counts["qualificationHeld"] and
         q["selectedFragmentQualified"]==(counts["qualified"]==counts["canonical"]+counts["identityHeld"] and q["extraAcceptedPaths"]==0))
    for k in ("indexSha256","resultSha256","relationshipReviewSha256"):
        need(hexpin(q[k]) and q[k] not in seen);seen.add(q[k])
    # External independent reviewer must verify actual exact V3 index,
    # stdout receipt, true outer/postflight and this semantic relation.
    # These pins and flags never authenticate the underlying bytes by themselves.

def history_rows(raw,pin,fkey):
    h=pinned(raw,pin);exact(h,"schema familyKey records")
    need(h["schema"]==HISTORY and h["familyKey"]==fkey and type(h["records"]) is list and len(h["records"])<=64)
    seen=set();ordinals={};recipe_profiles={};result=[];versioned_seen=False;compact_seen=False
    for seq,r in enumerate(h["records"],1):
        need(type(r) is dict and enum(r.get("profile"),PROFILES))
        need(not compact_seen or r["profile"]==COMPACT_PROFILE)
        if r["profile"]==COMPACT_PROFILE:compact_seen=True
        exact(r,"sequence jobKey recipeSha256 profile ordinal lineage transitionEvidenceSha256 claimSha256 attemptSha256 waitSha256 terminalSha256 outerReturnSha256 postflightSha256 status directExit outerExit postflightExit drained reason failureClass"+(" compactReport" if r["profile"]==COMPACT_PROFILE else ""))
        need(integer(r["sequence"],seq,seq) and hexpin(r["recipeSha256"]) and r["jobKey"]==job_key(fkey,r["recipeSha256"],r["profile"]))
        need(recipe_profiles.get(r["recipeSha256"],r["profile"])==r["profile"])
        recipe_profiles[r["recipeSha256"]]=r["profile"]
        expected=ordinals.get(r["jobKey"],0)+1
        need(integer(r["ordinal"],expected,expected) and expected<=2 and enum(r["status"],STATES))
        ordinals[r["jobKey"]]=expected
        # A legacy attempt may have no global claim. Its original immutable
        # attempt/wait/terminal/outer/postflight digests, externally validated
        # before migration, remain its lineage; never invent a legacy claim.
        for key in ("transitionEvidenceSha256","claimSha256","attemptSha256","waitSha256","terminalSha256","outerReturnSha256","postflightSha256"):
            p=r[key]
            if p is not None:
                need(hexpin(p) and p not in seen);seen.add(p)
        need(hexpin(r["attemptSha256"]) and enum(r["lineage"],("legacy-import","versioned")) and
             (r["claimSha256"] is r["transitionEvidenceSha256"] is None if r["lineage"]=="legacy-import" else
              hexpin(r["claimSha256"]) and hexpin(r["transitionEvidenceSha256"])))
        if r["lineage"]=="legacy-import":
            need(not versioned_seen)
        else:
            versioned_seen=True
        if r["status"] in ("unknown","in-flight"):
            # Neither status is eligible, even as a predecessor of some
            # later record. Don't infer that a later event resolved it.
            need(False)
        need(hexpin(r["waitSha256"]) and hexpin(r["outerReturnSha256"]) and
             integer(r["directExit"],-255,255) and integer(r["outerExit"],0,255) and r["drained"] is True)
        if r["status"].startswith("complete-"):
            positive=r["status"]=="complete-positive"
            compact=r["profile"]==COMPACT_PROFILE
            expected_exit=1 if compact or not positive else 0
            need(r["directExit"]==expected_exit and r["outerExit"]==0 and integer(r["postflightExit"],0,0) and
                 hexpin(r["terminalSha256"]) and hexpin(r["postflightSha256"]) and r["reason"] is None and
                 (r["failureClass"] is None if positive else (enum(r["failureClass"],FAILURES) or compact and r["failureClass"] is None)))
            if compact:compact_report(r,seen)
        else:
            need(r["profile"]!=COMPACT_PROFILE or r["compactReport"] is None)
            need(r["outerExit"]!=0 and r["postflightExit"] is r["terminalSha256"] is r["postflightSha256"] is None and
                 ((enum(r["reason"],TRANSIENT) and r["failureClass"] is None) or
                  (r["reason"]=="documented-deterministic-hold" and enum(r["failureClass"],FAILURES))))
        # Old history is an immutable imported prefix; don't retroactively
        # infer new policy approval. Every versioned transition is checked.
        if r["lineage"]=="versioned" and expected==1 and result:
            prev=result[-1]
            need(prev["jobKey"]!=r["jobKey"] and successor_profile(prev["profile"],r["profile"]) and
                 prev["status"] in ("complete-negative","operational-held") and enum(prev["failureClass"],FAILURES))
        # Validate every prior retry, not merely the requested successor.
        if expected==2:
            need(bool(result) and result[-1]["jobKey"]==r["jobKey"] and result[-1]["status"]=="operational-held" and
                 enum(result[-1]["reason"],TRANSIENT))
        result.append(r)
    return result

def material_evidence(raw,pin,review,previous,fkey,current_recipe,current_profile):
    m=pinned(raw,pin)
    compact=current_profile==COMPACT_PROFILE
    exact(m,"schema familyKey priorJobKey priorAttemptSha256 priorWaitSha256 priorOuterReturnSha256 priorTerminalSha256 priorPostflightSha256 affectedPriorScopeSha256 oldRecipeSha256 newRecipeSha256 oldExecutableClosureSha256 newExecutableClosureSha256 changedCodeSha256 regressionReceiptSha256 failureClass independentlyReviewed candidateOnly releaseAuthority"+(" oldProfile newProfile priorCompactReportSha256" if compact else ""))
    if compact:
        expected=previous.get("compactReport")
        need(m["oldProfile"]==previous["profile"] and m["newProfile"]==current_profile and
             m["priorCompactReportSha256"]==(None if expected is None else digest(wire(expected))))
    need(m["schema"]==(COMPACT_MATERIAL if compact else MATERIAL) and m["familyKey"]==fkey and m["priorJobKey"]==previous["jobKey"] and
         m["priorAttemptSha256"]==previous["attemptSha256"] and m["priorWaitSha256"]==previous["waitSha256"] and
         m["priorOuterReturnSha256"]==previous["outerReturnSha256"] and m["priorTerminalSha256"]==previous["terminalSha256"] and
         m["priorPostflightSha256"]==previous["postflightSha256"] and
         m["oldRecipeSha256"]==previous["recipeSha256"] and m["newRecipeSha256"]==current_recipe and
         m["affectedPriorScopeSha256"]==review["affectedPriorScopeSha256"] and
         m["oldExecutableClosureSha256"]==review["oldExecutableClosureSha256"] and m["newExecutableClosureSha256"]==review["newExecutableClosureSha256"] and
         m["failureClass"]==review["failureClass"] and m["changedCodeSha256"]==review["changedCodeSha256"] and
         m["regressionReceiptSha256"]==review["regressionReceiptSha256"] and m["independentlyReviewed"] is True and
         m["candidateOnly"] is True and m["releaseAuthority"] is False)
    pins(m,"affectedPriorScopeSha256 oldExecutableClosureSha256 newExecutableClosureSha256")
    need(m["oldExecutableClosureSha256"]!=m["newExecutableClosureSha256"])
    # The external reviewer authenticates the affected owner/scope evidence
    # and actual executable closures/recipe digests; these are exact bindings,
    # not a claim that this pure module has read or verified those bytes.

def propose_next(*,control_raw,control_sha,review_raw,review_sha,history_raw,history_sha,restriction_raw,restriction_sha,
                 material_raw=None,material_sha=None):
    """Return an inert claim preimage, never an issued claim or execution approval.

    All *_sha parameters must be supplied independently by the trusted caller;
    the pure function does not authenticate reviewer identity or history facts.
    """
    c=pinned(control_raw,control_sha);r=pinned(review_raw,review_sha)
    exact(c,"schema family familyKey jobKey recipeSha256 profile ordinal disposition previousAttemptSha256 historySha256 restrictionSha256 budget reviewSha256")
    fkey=family_key(c["family"]);jkey=job_key(fkey,c["recipeSha256"],c["profile"])
    need(c["schema"]==SCHEMA and c["familyKey"]==fkey and c["jobKey"]==jkey and
         c["historySha256"]==history_sha and c["restrictionSha256"]==restriction_sha and c["reviewSha256"]==review_sha and
         wire(c["budget"])==wire(BUDGET))
    exact(r,"schema familyKey jobKey historySha256 restrictionSha256 disposition previousAttemptSha256 oldRecipeSha256 newRecipeSha256 failureClass changedCodeSha256 regressionReceiptSha256 transientEvidenceSha256 materialEvidenceSha256 affectedPriorScopeSha256 oldExecutableClosureSha256 newExecutableClosureSha256 sourceCustodyReviewSha256 runtimeReviewSha256 independentReview historyCompleteReviewed")
    need(r["schema"]==REVIEW and r["familyKey"]==fkey and r["jobKey"]==jkey and r["historySha256"]==history_sha and
         r["restrictionSha256"]==restriction_sha and r["disposition"]==c["disposition"] and
         r["previousAttemptSha256"]==c["previousAttemptSha256"] and r["newRecipeSha256"]==c["recipeSha256"] and
         r["independentReview"] is True and r["historyCompleteReviewed"] is True)
    pins(r,"sourceCustodyReviewSha256 runtimeReviewSha256")
    checked_restriction(restriction_raw,restriction_sha,c["family"])
    history=history_rows(history_raw,history_sha,fkey)
    previous=history[-1] if history else None
    disposition=c["disposition"]
    ordinal=1
    if disposition=="initial":
        need(previous is None and c["previousAttemptSha256"] is None and r["oldRecipeSha256"] is r["failureClass"] is
             r["changedCodeSha256"] is r["regressionReceiptSha256"] is r["transientEvidenceSha256"] is r["materialEvidenceSha256"] is r["affectedPriorScopeSha256"] is
             r["oldExecutableClosureSha256"] is r["newExecutableClosureSha256"] is material_raw is material_sha is None)
    else:
        need(previous is not None and c["previousAttemptSha256"]==previous["attemptSha256"] and
             r["oldRecipeSha256"]==previous["recipeSha256"])
        if disposition=="material-remediation":
            need(jkey!=previous["jobKey"] and all(row["jobKey"]!=jkey for row in history) and
                 successor_profile(previous["profile"],c["profile"]) and all(row["recipeSha256"]!=c["recipeSha256"] for row in history) and previous["status"] in ("complete-negative","operational-held") and
                 enum(previous["failureClass"],FAILURES) and r["failureClass"]==previous["failureClass"] and
                 hexpin(r["changedCodeSha256"]) and hexpin(r["regressionReceiptSha256"]) and
                 r["changedCodeSha256"]!=r["regressionReceiptSha256"] and r["transientEvidenceSha256"] is None and
                 r["materialEvidenceSha256"]==material_sha and hexpin(material_sha))
            material_evidence(material_raw,material_sha,r,previous,fkey,c["recipeSha256"],c["profile"])
        elif disposition=="reviewed-operational-retry":
            need(jkey==previous["jobKey"] and previous["ordinal"]==1 and previous["status"]=="operational-held" and
                 enum(previous["reason"],TRANSIENT) and r["failureClass"] is r["changedCodeSha256"] is r["regressionReceiptSha256"] is None and
                 hexpin(r["transientEvidenceSha256"]) and r["materialEvidenceSha256"] is r["affectedPriorScopeSha256"] is r["oldExecutableClosureSha256"] is
                 r["newExecutableClosureSha256"] is material_raw is material_sha is None)
            ordinal=2
        else:need(False)
    need(integer(c["ordinal"],ordinal,ordinal))
    return {"schema":"usct.private-audit-validation-attempt-proposal/v1","familyKey":fkey,"jobKey":jkey,"ordinal":ordinal,
            "disposition":disposition,"controlSha256":control_sha,"reviewSha256":review_sha,"historySha256":history_sha,
            "restrictionSha256":restriction_sha,"materialEvidenceSha256":material_sha,"previousAttemptSha256":c["previousAttemptSha256"],"budget":dict(BUDGET),
            **AUTHORITY,"claimIssued":False,"actualRunAuthorized":False}
