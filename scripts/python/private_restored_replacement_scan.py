"""Opt-in compatibility scan only. Ordinary reserve_targets/scan remain unchanged.

The caller must supply independently reviewed exact replacement controls and
hold the registry lock continuously through any later operation. No claim writer.
"""
import fcntl
import os
import re
import stat
import private_restored_member_registry as registry
import private_restored_documentary_recovery as documentary

RECORD="usct.private-restored-replacement-reservation/v1"
NAME=re.compile(r"replacement-([0-9a-f]{64})\.claim")
need=registry.need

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
            need(set(record)=={"schema","recipeConflictKey","proposal","hostNS"} and record["schema"]==RECORD and
                 match[1]==record["recipeConflictKey"] and registry.observed_host(record["hostNS"]) and
                 type(record["proposal"]) is dict and match[1] not in new)
            new[match[1]]=record
    need(set(new)==set(reviews))
    touched=set()
    for key,rec in new.items():
        evidence=reviews[key]
        need(type(evidence) is dict and set(evidence)=={"review_raw","review_sha256","inputs","proposalSha256"})
        proposal=documentary.documentary_recovery(review_raw=evidence["review_raw"],
            review_sha256=evidence["review_sha256"],inputs=evidence["inputs"])
        need(registry.hexpin(evidence["proposalSha256"]) and registry.digest(proposal)==evidence["proposalSha256"] and
             registry.wire(rec["proposal"])==proposal)
        p=registry.parse(proposal)
        need(p["state"] in ("documentary-review-only","documentary-distinct-method-review-only") and
             p["replacementKey"]==key and p["historicalRawLineageAvailable"] is False and
             p["oldClaimSha256"] is None and p["oldTerminalSha256"] is None and
             p["claimIssued"] is False and p["executionAuthorized"] is False)
        if p["state"]=="documentary-distinct-method-review-only":
            need(p["priorRecipeSha256"] is None and registry.hexpin(p["distinctMethodEvidenceSha256"]))
        else:
            need(registry.hexpin(p["priorRecipeSha256"]) and "distinctMethodEvidenceSha256" not in p)
        legacy=p["legacyMemberKey"];need(legacy not in touched and legacy not in old);touched.add(legacy)
        # Ordinary writers must not reuse this historical scope.
        occupied.add(legacy)
    registry.registry_names(path,reg,registry_id,lock,lock_stamp)
    need(set(os.listdir(reg))==set(states) and all(registry.stamp(registry.named(reg,n))==s for n,s in states.items()))
    return dict(occupiedLegacyKeys=tuple(sorted(occupied)),occupiedReplacementKeys=tuple(sorted(new)),
                entries=len(states),claimAuthority=False,actualRunAuthorized=False,authority=False)
