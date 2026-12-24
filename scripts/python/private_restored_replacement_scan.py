"""Opt-in replacement reservation and compatibility scan.

Ordinary reserve_targets/scan remain unchanged. The caller must supply
independently reviewed exact controls and retain the lock through its lifecycle.
No source actor is launched here.
"""
from contextlib import contextmanager
import fcntl
import os
import re
import stat
import private_restored_member_registry as registry
import private_restored_documentary_recovery as documentary

RECORD="usct.private-restored-replacement-reservation/v2"
INTENT="usct.private-restored-replacement-execution-intent/v1"
APPROVAL="usct.private-restored-replacement-execution-approval/v1"
NAME=re.compile(r"replacement-([0-9a-f]{64})\.claim")
need=registry.need

def reviewed_claim(evidence,host,path,registry_id,lock_stamp):
    """Decode exact externally pinned intent/approval; never mint approval."""
    need(type(evidence) is dict and set(evidence)=={"review_raw","review_sha256","inputs","proposalSha256",
        "intent_raw","intent_sha256","approval_raw","approval_sha256"} and registry.observed_host(host))
    proposal=documentary.documentary_recovery(review_raw=evidence["review_raw"],
        review_sha256=evidence["review_sha256"],inputs=evidence["inputs"])
    need(registry.hexpin(evidence["proposalSha256"]) and registry.digest(proposal)==evidence["proposalSha256"])
    p=registry.parse(proposal)
    key=p["replacementKey"]
    need(p["state"] in ("documentary-review-only","documentary-distinct-method-review-only") and
         registry.hexpin(key) and p["historicalRawLineageAvailable"] is False and
         p["oldClaimSha256"] is None and p["oldTerminalSha256"] is None and
         p["claimIssued"] is False and p["executionAuthorized"] is False)
    if p["state"]=="documentary-distinct-method-review-only":
        need(p["priorRecipeSha256"] is None and registry.hexpin(p["distinctMethodEvidenceSha256"]))
    else:need(registry.hexpin(p["priorRecipeSha256"]) and "distinctMethodEvidenceSha256" not in p)
    def pinned(name):
        raw=evidence[name+"_raw"];pin=evidence[name+"_sha256"]
        need(type(raw) is bytes and 0<len(raw)<=registry.CAP and registry.hexpin(pin))
        need(registry.digest(raw)==pin)
        return registry.parse(raw)
    intent=pinned("intent");approval=pinned("approval")
    need(registry.wire(intent)==registry.wire(dict(schema=INTENT,proposalSha256=evidence["proposalSha256"],replacementKey=key,
         legacyMemberKey=p["legacyMemberKey"],executableRecipeSha256=p["executableRecipeSha256"],
         source=p["source"],custodySha256=p["custodySha256"],restrictionSha256=p["restrictionSha256"],
         authority=False)))
    need(type(approval) is dict and set(approval)=={"schema","intentSha256","proposalSha256",
         "registryPath","registryIdentity","lockStamp","occupiedLegacyKeys","occupiedReplacementKeys",
         "independentApprovalSha256","decision"} and approval["schema"]==APPROVAL and
         approval["intentSha256"]==evidence["intent_sha256"] and approval["proposalSha256"]==evidence["proposalSha256"] and
         approval["registryPath"]==path and registry.wire(approval["registryIdentity"])==registry.wire(registry_id) and
         registry.wire(approval["lockStamp"])==registry.wire(lock_stamp) and
         registry.hexpin(approval["independentApprovalSha256"]) and approval["decision"]=="reserve-once")
    for name in ("occupiedLegacyKeys","occupiedReplacementKeys"):
        keys=approval[name]
        need(type(keys) is list and len(keys)<=registry.FILES*2 and all(registry.hexpin(k) for k in keys)
             and keys==sorted(set(keys)))
    need(p["legacyMemberKey"] not in approval["occupiedLegacyKeys"] and key not in approval["occupiedReplacementKeys"])
    return dict(schema=RECORD,recipeConflictKey=key,proposal=p,hostNS=host,
                intentSha256=evidence["intent_sha256"],approvalSha256=evidence["approval_sha256"]),approval

def scan_compatible(*,path,reg,registry_id,lock,lock_stamp,reviews):
    """Read under existing lock. Return occupied keys, never execution authority.

    The first compatibility profile allows at most one documentary replacement per historical
    member. Further replacements require an explicitly reviewed chain policy.
    Documentary loss cannot adopt any extant old claim (exact-closed lineage
    requires a separately reviewed compatible record profile). A replacement
    whose review is unavailable or disagrees with its draft blocks the scan.
    """
    need(type(reviews) is dict and len(reviews)<=registry.FILES)
    s=os.fstat(lock)
    d=os.fstat(reg)
    need(stat.S_ISDIR(d.st_mode) and stat.S_IMODE(d.st_mode)==0o700 and d.st_uid==os.geteuid() and
         registry.identity(d)==registry_id and stat.S_ISREG(s.st_mode) and stat.S_IMODE(s.st_mode)==0o600 and
         s.st_uid==os.geteuid() and s.st_nlink==1 and s.st_size==0 and registry.stamp(s)==lock_stamp)
    fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    registry.registry_names(path,reg,registry_id,lock,lock_stamp)
    old={};occupied=set();new={};states={}
    with os.scandir(reg) as entries:
        for entry in entries:
            name=entry.name
            need(len(states)<registry.FILES)
            states[name]=registry.stamp(registry.named(reg,name))
            if name=="registry.lock":continue
            legacy=registry.LEGACY.fullmatch(name)
            if legacy:
                key=legacy[1];need(key not in occupied)
                occupied.add(key);old[key]=(name,None)
                continue
            batch=registry.BATCH.fullmatch(name)
            if batch:
                raw,_=registry.leaf(reg,name);tx=registry.parse(raw)
                need(batch[1]==registry.digest(raw) and set(tx)=={"schema","purpose","archiveSha256","intentSha256",
                    "hostNS","targets","selectionSha256"} and tx["schema"] in (registry.RESERVATION,registry.LARGE_RESERVATION)
                    and tx["purpose"]=="digest-only" and registry.observed_host(tx["hostNS"]) and
                    all(registry.hexpin(tx[k]) for k in ("archiveSha256","intentSha256","selectionSha256")))
                keys=registry.targets(tx["targets"],tx["archiveSha256"],large=tx["schema"]==registry.LARGE_RESERVATION)
                need(occupied.isdisjoint(keys));occupied.update(keys)
                for key in keys:old[key]=(name,registry.digest(raw))
                continue
            match=NAME.fullmatch(name);need(match is not None)
            raw,_=registry.leaf(reg,name);record=registry.parse(raw)
            need(set(record)=={"schema","recipeConflictKey","proposal","hostNS","intentSha256","approvalSha256"} and record["schema"]==RECORD and
                 match[1]==record["recipeConflictKey"] and registry.observed_host(record["hostNS"]) and
                 type(record["proposal"]) is dict and match[1] not in new)
            new[match[1]]=record
    need(set(new)==set(reviews))
    touched=set()
    for key,rec in new.items():
        expected,_=reviewed_claim(reviews[key],rec["hostNS"],path,registry_id,lock_stamp)
        need(registry.wire(rec)==registry.wire(expected) and key==expected["recipeConflictKey"])
        legacy=expected["proposal"]["legacyMemberKey"]
        need(legacy not in touched and legacy not in old);touched.add(legacy)
        # Ordinary writers must not reuse this historical scope.
        occupied.add(legacy)
    registry.registry_names(path,reg,registry_id,lock,lock_stamp)
    need(set(os.listdir(reg))==set(states) and all(registry.stamp(registry.named(reg,n))==s for n,s in states.items()))
    return dict(occupiedLegacyKeys=tuple(sorted(occupied)),occupiedReplacementKeys=tuple(sorted(new)),
                entries=len(states),claimAuthority=False,actualRunAuthorized=False,authority=False)

@contextmanager
def reserve_replacement(*,path,registry_id,lock_stamp,evidence,reviews,host):
    """Opt-in one-use claim; externally reviewed intent is a prerequisite.

    The caller owns the real source/process lifecycle. No actor is launched by
    this module. The same lock stays held while caller holds this context.
    The claim is never removed, including on caller exceptions.
    """
    record,approval=reviewed_claim(evidence,host,path,registry_id,lock_stamp)
    key=record["recipeConflictKey"];legacy=record["proposal"]["legacyMemberKey"]
    need(type(path) is str and path.startswith("/") and path==os.path.realpath(path))
    reg=os.open(path,os.O_RDONLY|os.O_DIRECTORY|registry.FLAGS)
    try:
        lock=os.open("registry.lock",os.O_RDWR|registry.FLAGS,dir_fd=reg)
        try:
            inventory=scan_compatible(path=path,reg=reg,registry_id=registry_id,lock=lock,
                                      lock_stamp=lock_stamp,reviews=reviews)
            need(inventory["entries"]<registry.FILES and
                 list(inventory["occupiedLegacyKeys"])==approval["occupiedLegacyKeys"] and
                 list(inventory["occupiedReplacementKeys"])==approval["occupiedReplacementKeys"] and
                 legacy not in inventory["occupiedLegacyKeys"] and key not in inventory["occupiedReplacementKeys"])
            raw=registry.wire(record);need(len(raw)<=registry.CAP)
            name="replacement-"+key+".claim"
            registry.registry_names(path,reg,registry_id,lock,lock_stamp)
            pinned=registry.write_claim(reg,name,raw)
            def live():
                registry.registry_names(path,reg,registry_id,lock,lock_stamp)
                need(registry.leaf(reg,name)==(raw,pinned))
            live()
            yield dict(registryFd=reg,lockFd=lock,claimName=name,claimStamp=pinned,
                       transaction=raw,registryCommitSha256=registry.digest(raw),requireLive=live,
                       claimAuthority=False,actualRunAuthorized=False,authority=False)
            live()
        finally:os.close(lock)
    finally:os.close(reg)
