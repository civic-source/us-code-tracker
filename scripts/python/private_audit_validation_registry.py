"""Separate append-only private validation reservation ledger.

Only metadata reservations; no source, actors or actual-run authority. Trusted
external review authenticates complete legacy import, exact control/proposal,
stage/runtime/source custody and actual receipt facts. File locks serialize
cooperating writers, not a hostile same-UID filesystem. A partial/unknown claim
holds globally until separately reviewed terminal evidence; never delete/adopt.
"""
import fcntl,os,re,stat
from private_restored_batch_runner import exact_dir,exclusive,ident,leaf,named,stamp
import private_audit_validation_policy as policy

GENESIS="usct.private-audit-validation-registry-genesis/v1"
APPROVAL="usct.private-audit-validation-reservation-approval/v1"
CLAIM="usct.private-audit-validation-reservation/v1"
TERMINAL_APPROVAL="usct.private-audit-validation-terminal-approval/v1"
TERMINAL="usct.private-audit-validation-terminal/v1"
BASE="civic-private-audit-validation-registry-v1"
CAP=128*1024
MAX_LEAVES=512
MAX_TOTAL=16*1024**2
wire=policy.wire
digest=policy.digest
need=policy.need
exact=policy.exact
pin=policy.hexpin

def valid_path(path):
    return type(path) is str and path.startswith("/") and len(path)<=1024 and os.path.normpath(path)==path and path==os.path.realpath(path)

def physical(v,n):
    return type(v) is list and len(v)==n and all(type(x) is int and x>=0 for x in v)

def read_object(raw):
    return policy.pinned(raw,digest(raw))

def linked_approval(a,path,registry_id,lock_stamp,genesis_sha):
    need(a["registryPath"]==path and wire(a["registryIdentity"])==wire(registry_id) and wire(a["lockStamp"])==wire(lock_stamp) and
         a["genesisSha256"]==genesis_sha and pin(a["registrySnapshotSha256"]) and pin(a["externalReviewSha256"]) and
         a["independentReview"] is True and a["actualRunAuthorized"] is a["releaseAuthority"] is False)

def approval_shape(a,path,registry_id,lock_stamp,genesis_sha):
    exact(a,"schema registryPath registryIdentity lockStamp genesisSha256 registrySnapshotSha256 proposalSha256 stagePath stageIdentity externalReviewSha256 independentReview reservationAuthorized actualRunAuthorized releaseAuthority")
    need(a["schema"]==APPROVAL and a["reservationAuthorized"] is True and pin(a["proposalSha256"]) and
         type(a["stagePath"]) is str and a["stagePath"].startswith("/") and os.path.normpath(a["stagePath"])==a["stagePath"] and
         len(a["stagePath"])<=1024 and a["stagePath"]!=path and not a["stagePath"].startswith(path+"/") and not path.startswith(a["stagePath"]+"/") and
         physical(a["stageIdentity"],5))
    linked_approval(a,path,registry_id,lock_stamp,genesis_sha)

def terminal_shape(t,claim_id,claim,path,registry_id,lock_stamp,genesis_sha):
    exact(t,"schema approval approvalSha256")
    a=t["approval"];need(t["schema"]==TERMINAL and pin(t["approvalSha256"]) and digest(wire(a))==t["approvalSha256"])
    exact(a,"schema registryPath registryIdentity lockStamp genesisSha256 registrySnapshotSha256 claimSha256 row externalReviewSha256 independentlyAuthenticatedReceipts independentReview actualRunAuthorized releaseAuthority")
    linked_approval(a,path,registry_id,lock_stamp,genesis_sha)
    need(a["schema"]==TERMINAL_APPROVAL and a["claimSha256"]==claim_id and a["independentlyAuthenticatedReceipts"] is True)
    row=a["row"];p=claim["proposal"];c=claim["control"]
    need(type(row) is dict and row["lineage"]=="versioned" and row["claimSha256"]==claim_id and
         row["transitionEvidenceSha256"]==claim["approvalSha256"] and row["sequence"]==claim["sequence"] and
         type(row["sequence"]) is int and row["jobKey"]==p["jobKey"] and row["ordinal"]==p["ordinal"] and
         type(row["ordinal"]) is int and row["recipeSha256"]==c["recipeSha256"] and row["profile"]==c["profile"])
    return row

def history_value(fkey,rows):
    return {"schema":policy.HISTORY,"familyKey":fkey,"records":rows}

def replay(claim,rows):
    """Recompute every stored proposal from exact canonical reviewed metadata."""
    c,r,s,m=[claim[k] for k in ("control","review","restriction","material")]
    h=wire(history_value(claim["proposal"]["familyKey"],rows))
    cb,rb,sb=map(wire,(c,r,s));mb=None if m is None else wire(m)
    return policy.propose_next(control_raw=cb,control_sha=digest(cb),review_raw=rb,review_sha=digest(rb),
        history_raw=h,history_sha=digest(h),restriction_raw=sb,restriction_sha=digest(sb),
        material_raw=mb,material_sha=None if mb is None else digest(mb))

def snapshot_of(observations):
    return digest(wire([[n,x[0]] for n,x in sorted(observations.items())]))

def verify_append_chain(observations,genesis_names,events):
    """Reconstruct one exact global append sequence, never infer it by mtime."""
    committed={n:observations[n] for n in genesis_names|{"genesis.json"}}
    remaining=dict(events);active=None
    # Every step consumes exactly one named event whose external approval
    # committed to the complete predecessor snapshot. Forks, stale snapshots
    # and terminal-before-claim cannot be made valid by coherent local repins.
    while remaining:
        predecessor=snapshot_of(committed)
        candidates=[n for n,e in remaining.items() if e[2]==predecessor]
        need(len(candidates)==1)
        name=candidates[0];kind,cid,_=remaining.pop(name)
        if kind=="claim":
            need(active is None);active=cid
        else:
            need(kind=="terminal" and active==cid);active=None
        committed[name]=observations[name]
    need(committed==observations)
    return set() if active is None else {active}

def scan(reg,path,registry_id,lock_stamp,genesis_sha):
    names=set(os.listdir(reg));need(2<=len(names)<=MAX_LEAVES and {"registry.lock","genesis.json"}<=names)
    observations={};total=0
    def read(n):
        nonlocal total
        raw,st=leaf(reg,n,CAP);total+=len(raw);need(total<=MAX_TOTAL)
        observations[n]=(digest(raw),st)
        return raw
    raw=read("genesis.json");g=policy.pinned(raw,genesis_sha)
    exact(g,"schema independentReviewSha256 legacyFamilies heldFamilies")
    need(g["schema"]==GENESIS and pin(g["independentReviewSha256"]) and type(g["legacyFamilies"]) is list and type(g["heldFamilies"]) is list and len(g["legacyFamilies"])+len(g["heldFamilies"])<=64)
    histories={};genesis_names=set()
    for entry in g["legacyFamilies"]:
        exact(entry,"familyKey historySha256");fkey=entry["familyKey"]
        need(pin(fkey) and pin(entry["historySha256"]) and fkey not in histories)
        n="legacy-"+fkey+".json";genesis_names.add(n);need(n in names)
        rows=policy.history_rows(read(n),entry["historySha256"],fkey)
        need(all(r["lineage"]=="legacy-import" for r in rows));histories[fkey]=rows
    need(list(histories)==sorted(histories))
    # Explicit legacy unknown/STOP history tombstones are not invented
    # terminal rows. They preserve a permanent family hold without blocking
    # unrelated known-complete families; only independent migration can
    # establish the exact comprehensive frozen genesis.
    held={}
    for entry in g["heldFamilies"]:
        exact(entry,"familyKey evidenceSha256")
        need(pin(entry["familyKey"]) and pin(entry["evidenceSha256"]) and entry["familyKey"] not in histories and entry["familyKey"] not in held)
        held[entry["familyKey"]]=entry["evidenceSha256"]
    need(list(held)==sorted(held))
    claims={};terminals={};events={}
    for n in sorted(names-{"registry.lock","genesis.json"}-genesis_names):
        c=re.fullmatch(r"claim-([a-f0-9]{64})[.]json",n)
        t=re.fullmatch(r"terminal-([a-f0-9]{64})-([a-f0-9]{64})[.]json",n)
        need(c is not None or t is not None)
        raw=read(n);value=read_object(raw)
        if c:
            need(digest(raw)==c[1]);exact(value,"schema approval approvalSha256 proposal control review restriction material sequence")
            a=value["approval"];approval_shape(a,path,registry_id,lock_stamp,genesis_sha)
            need(value["schema"]==CLAIM and digest(wire(a))==value["approvalSha256"] and
                 digest(wire(value["proposal"]))==a["proposalSha256"] and type(value["sequence"]) is int and 1<=value["sequence"]<=64)
            claims[c[1]]=value;events[n]=("claim",c[1],a["registrySnapshotSha256"])
        else:
            need(t[1] not in terminals and digest(raw)==t[2]);terminals[t[1]]=value
            need(type(value.get("approval")) is dict and pin(value["approval"].get("registrySnapshotSha256")))
            events[n]=("terminal",t[1],value["approval"]["registrySnapshotSha256"])
    need(set(terminals)<=set(claims))
    chain_active=verify_append_chain(observations,genesis_names,events)
    families={};stage_paths=set();stage_ids=set();global_attempts=set();active=set()
    for cid,c in claims.items():
        p=c["proposal"];need(type(p) is dict and pin(p.get("familyKey")) and p["familyKey"] not in held)
        a=c["approval"];stage_id=tuple(a["stageIdentity"])
        need(a["stagePath"] not in stage_paths and stage_id not in stage_ids)
        stage_paths.add(a["stagePath"]);stage_ids.add(stage_id)
        families.setdefault(p["familyKey"],[]).append((cid,c))
    for fkey,entries in families.items():
        rows=histories.setdefault(fkey,[])
        ordered=sorted(entries,key=lambda x:x[1]["sequence"])
        for cid,c in ordered:
            need(c["sequence"]==len(rows)+1 and wire(replay(c,rows))==wire(c["proposal"]))
            if cid in terminals:
                r=terminal_shape(terminals[cid],cid,c,path,registry_id,lock_stamp,genesis_sha)
                rows.append(r);h=wire(history_value(fkey,rows));policy.history_rows(h,digest(h),fkey)
            else:
                need(cid not in active and c is ordered[-1][1])
                active.add(cid)
    for rows in histories.values():
        for row in rows:
            need(row["attemptSha256"] not in global_attempts);global_attempts.add(row["attemptSha256"])
    need(len(active)<=1 and active==chain_active)
    # Snapshot includes exact raw bytes and names; stamps separately prevent a
    # same-byte rebind while the held lock/dir are live.
    snapshot=snapshot_of(observations)
    return dict(histories=histories,claims=claims,terminals=terminals,active=active,snapshotSha256=snapshot,
                observations=observations,stagePaths=stage_paths,stageIds=stage_ids,bytes=total,heldFamilies=held)

def held_registry(path,registry_id,lock_stamp,genesis_sha,action):
    need(valid_path(path) and os.path.basename(path)==BASE and physical(registry_id,5) and physical(lock_stamp,9) and pin(genesis_sha))
    reg=exact_dir(path,registry_id)
    try:
        lock=os.open("registry.lock",os.O_RDWR|os.O_CLOEXEC|os.O_NOFOLLOW|os.O_NONBLOCK,dir_fd=reg)
        try:
            st=os.fstat(lock);need(stat.S_ISREG(st.st_mode) and stat.S_IMODE(st.st_mode)==0o600 and st.st_nlink==1 and st.st_uid==os.geteuid() and st.st_size==0)
            fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
            def live(state=None):
                need(valid_path(path) and ident(os.fstat(reg))==registry_id==ident(os.lstat(path)) and
                     stamp(os.fstat(lock))==lock_stamp==stamp(named(reg,"registry.lock")))
                if state is not None:
                    need(set(os.listdir(reg))==set(state["observations"])|{"registry.lock"})
                    for n,(h,s) in state["observations"].items():
                        raw,observed=leaf(reg,n,CAP);need(digest(raw)==h and observed==s)
            live();state=scan(reg,path,registry_id,lock_stamp,genesis_sha);live(state)
            return action(reg,state,live)
        finally:os.close(lock)
    finally:os.close(reg)

def reserve(*,path,registry_id,lock_stamp,genesis_sha,approval_raw,approval_sha,policy_args):
    """Consume once after external reviewed metadata only. Never adopt a claim."""
    a=policy.pinned(approval_raw,approval_sha);approval_shape(a,path,registry_id,lock_stamp,genesis_sha)
    proposal=policy.propose_next(**policy_args)
    need(digest(wire(proposal))==a["proposalSha256"])
    def commit(reg,state,live):
        need(state["snapshotSha256"]==a["registrySnapshotSha256"] and not state["active"] and proposal["familyKey"] not in state["heldFamilies"] and
             a["stagePath"] not in state["stagePaths"] and tuple(a["stageIdentity"]) not in state["stageIds"])
        rows=state["histories"].get(proposal["familyKey"],[])
        h=wire(history_value(proposal["familyKey"],rows))
        need(h==policy_args["history_raw"] and digest(h)==proposal["historySha256"] and len(rows)<64)
        need(valid_path(a["stagePath"]))
        stage=exact_dir(a["stagePath"],a["stageIdentity"])
        try:
            c={"schema":CLAIM,"approval":a,"approvalSha256":approval_sha,"proposal":proposal,
               "control":read_object(policy_args["control_raw"]),"review":read_object(policy_args["review_raw"]),
               "restriction":read_object(policy_args["restriction_raw"]),
               "material":None if policy_args.get("material_raw") is None else read_object(policy_args["material_raw"]),
               "sequence":len(rows)+1}
            b=wire(c);need(len(b)<=CAP and len(state["observations"])+2<=MAX_LEAVES and state["bytes"]+len(b)<=MAX_TOTAL);cid=digest(b);n="claim-"+cid+".json"
            need(ident(os.fstat(stage))==a["stageIdentity"]==ident(os.lstat(a["stagePath"])))
            live(state);created=exclusive(reg,n,b)
            # A late exception never removes or makes the claim reusable.
            after=scan(reg,path,registry_id,lock_stamp,genesis_sha);live(after)
            need(after["observations"].get(n)==(digest(b),created) and after["active"]=={cid} and after["claims"][cid]==c and
                 all(after["observations"].get(k)==v for k,v in state["observations"].items()) and
                 ident(os.fstat(stage))==a["stageIdentity"]==ident(os.lstat(a["stagePath"])))
            return dict(claimSha256=cid,claimRaw=b,actualRunAuthorized=False,releaseAuthority=False)
        finally:os.close(stage)
    return held_registry(path,registry_id,lock_stamp,genesis_sha,commit)

def record_terminal(*,path,registry_id,lock_stamp,genesis_sha,approval_raw,approval_sha,receipt_bytes):
    """Append only independently authenticated exact receipt lineage.

    External review verifies actual receipt schemas, true exits/teardown and
    postflight. This function only validates byte pins and ledger transitions;
    it never infers those observations from caller-supplied bytes.
    """
    a=policy.pinned(approval_raw,approval_sha)
    def commit(reg,state,live):
        need(type(a) is dict and pin(a.get("claimSha256")))
        cid=a["claimSha256"];need(state["active"]=={cid} and cid in state["claims"] and cid not in state["terminals"])
        c=state["claims"][cid];t={"schema":TERMINAL,"approval":a,"approvalSha256":approval_sha}
        row=terminal_shape(t,cid,c,path,registry_id,lock_stamp,genesis_sha)
        need(a["registrySnapshotSha256"]==state["snapshotSha256"])
        fields=("attemptSha256","waitSha256","outerReturnSha256","terminalSha256","postflightSha256")
        expected={k for k in fields if row[k] is not None}
        need(type(receipt_bytes) is dict and set(receipt_bytes)==expected and
             all(type(receipt_bytes[k]) is bytes and 0<len(receipt_bytes[k])<=CAP and digest(receipt_bytes[k])==row[k] for k in expected))
        rows=state["histories"][c["proposal"]["familyKey"]]+[row]
        h=wire(history_value(c["proposal"]["familyKey"],rows));policy.history_rows(h,digest(h),c["proposal"]["familyKey"])
        b=wire(t);need(len(b)<=CAP and len(state["observations"])+2<=MAX_LEAVES and state["bytes"]+len(b)<=MAX_TOTAL)
        n="terminal-"+cid+"-"+digest(b)+".json";live(state);created=exclusive(reg,n,b)
        after=scan(reg,path,registry_id,lock_stamp,genesis_sha);live(after)
        need(after["observations"].get(n)==(digest(b),created) and not after["active"] and after["terminals"][cid]==t and all(after["observations"].get(k)==v for k,v in state["observations"].items()))
        return digest(b)
    return held_registry(path,registry_id,lock_stamp,genesis_sha,commit)
