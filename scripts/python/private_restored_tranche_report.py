"""Pure report-only serial tranche classifier; does not launch, retry or reserve.

The caller must independently validate exact actor receipts/namespace join,
actual outer wait, complete descendant teardown and current shared custody.
This reducer binds *that external review*, not self-declared actor authority.
"""
import json
import hashlib
import re

HEX=re.compile(r"[0-9a-f]{64}")
MEM=re.compile(r"usc(?:0[1-9]|[1-9][0-9])\.xml")
CAP=65536

def need(v):
    if not v:raise ValueError("private tranche report held")

def wire(v):
    return json.dumps(v,sort_keys=True,separators=(",",":"),allow_nan=False).encode()+b"\n"

def digest(v):return hashlib.sha256(v).hexdigest()

def pin(raw,sha):
    need(type(raw) is bytes and 0<len(raw)<=CAP and type(sha) is str and HEX.fullmatch(sha) and digest(raw)==sha)
    obj=json.loads(raw);need(type(obj) is dict and wire(obj)==raw);return obj

def hexpin(v):return type(v) is str and HEX.fullmatch(v) is not None

def classify_tranche(manifest_raw,manifest_sha256,review_raw,review_sha256):
    """Bind ordered external review to tranche. Return no permission to act."""
    m=pin(manifest_raw,manifest_sha256)
    need(set(m)=={"schema","members","conflictKeys"} and m["schema"]=="usct.private-restored-tranche-report-scope/v1")
    members,keys=m["members"],m["conflictKeys"]
    need(type(members) is list and type(keys) is list and 4<=len(members)==len(keys)<=8 and
         all(type(n) is str and MEM.fullmatch(n) for n in members) and len(set(members))==len(members) and
         all(hexpin(k) for k in keys) and len(set(keys))==len(keys))
    r=pin(review_raw,review_sha256)
    need(set(r)=={"schema","manifestSha256","rows","authority"} and
         r["schema"]=="usct.private-restored-tranche-postflight-review/v1" and
         r["manifestSha256"]==manifest_sha256 and r["authority"] is False and
         type(r["rows"]) is list and len(r["rows"])<=len(members))
    out=[];stop=False;used=set()
    for i,row in enumerate(r["rows"]):
        need(not stop and type(row) is dict and set(row)=={"member","conflictKey","outerExit","attemptSha256",
              "parentExitSha256","namespaceJoinSha256","candidateSha256","memberHeldEvidenceSha256","teardownVerified","custodyVerified",
              "registryVerified","reviewDisposition"} and row["member"]==members[i] and row["conflictKey"]==keys[i])
        for k in ("teardownVerified","custodyVerified","registryVerified"):
            need(type(row[k]) is bool)
        e=row["outerExit"];need(type(e) is dict and set(e)=={"returncode","disposition"})
        rc,disposition=e["returncode"],e["disposition"]
        need((rc is None or type(rc) is int and -255<=rc<=255) and disposition in
             ("returned","spawn-held","ownership-held","deadline-held","signal-held","readiness-held"))
        need(disposition!="returned" or type(rc) is int)
        need(disposition not in ("spawn-held","ownership-held") or rc is None)
        proof_fields=("attemptSha256","parentExitSha256","namespaceJoinSha256","candidateSha256","memberHeldEvidenceSha256")
        current=set()
        for k in proof_fields:
            need(row[k] is None or hexpin(row[k]))
            if row[k] is not None:current.add(row[k])
        need(not (current & used));used.update(current)
        d=row["reviewDisposition"]
        need(d in ("verified-success","verified-member-held","global-or-unknown-held"))
        safe=disposition=="returned" and all(row[k] for k in ("teardownVerified","custodyVerified","registryVerified"))
        # Positive requires the independently reviewed exact maintained namespace-join
        # and candidate, linked to its real attempt and parent exit. Digest-only here.
        if d=="verified-success":
            need(safe and rc==0 and all(hexpin(row[k]) for k in
                 ("attemptSha256","parentExitSha256","namespaceJoinSha256","candidateSha256")) and row["memberHeldEvidenceSha256"] is None)
            state="candidate-observed"
        elif d=="verified-member-held":
            need(safe and rc==31 and hexpin(row["attemptSha256"]) and hexpin(row["parentExitSha256"]) and
                 hexpin(row["memberHeldEvidenceSha256"]) and row["namespaceJoinSha256"] is None and
                 row["candidateSha256"] is None)
            state="member-held"
        else:
            need(row["namespaceJoinSha256"] is None and row["candidateSha256"] is None and row["memberHeldEvidenceSha256"] is None)
            state="tranche-held";stop=True
        out.append(dict(member=members[i],conflictKey=keys[i],state=state,outerExit=e,
                        attemptSha256=row["attemptSha256"],parentExitSha256=row["parentExitSha256"],
                        namespaceJoinSha256=row["namespaceJoinSha256"],candidateSha256=row["candidateSha256"],
                        memberHeldEvidenceSha256=row["memberHeldEvidenceSha256"]))
    for i in range(len(out),len(members)):
        out.append(dict(member=members[i],conflictKey=keys[i],state="not-started",outerExit=None,
                        attemptSha256=None,parentExitSha256=None,namespaceJoinSha256=None,candidateSha256=None,memberHeldEvidenceSha256=None))
    return dict(schema="usct.private-restored-tranche-report/v1",manifestSha256=manifest_sha256,
                reviewSha256=review_sha256,rows=out,retryAuthorized=False,actualRunAuthorized=False,
                claimAuthority=False,candidateAuthority=False,censusAuthority=False,roleAuthority=False,
                routeAuthority=False,searchAuthority=False,releaseAuthority=False,publicationAuthority=False)
