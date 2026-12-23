"""Private bounded V2 Notes launch seam. No default caller or issued rollout.

External review must authenticate the deployment, scope approval, history,
runtime/stdlib and source custody. The sealed packet is a transport, not
authorization. Only the same parent which gets a new reserve() result may
launch. No namespace fallback, no cross-stage adoption, no release authority.
"""
from contextlib import ExitStack
import os
import stat
import fcntl
import sys

# Isolated Python excludes the script directory. The parent pins this exact
# source-only closure before spawning; a direct CLI cannot issue an approval.
if __name__ == "__main__":
    sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))

from private_neutral_notes_batch import (
    CAP, FILES, INVENTORY_CAP, FLAGS, canonical, path_binding, dir_stable,
    read_inputs, selection, reviewed_expected, source_stable, run_batch, ordered_scopes,
)
from private_restored_batch_runner import (
    exact_dir, exclusive, leaf, stamp, sha, wire, obj, memfd, fromseal,
    process, runtime_pin, limits, ns, separated, isolated,
)
from private_retained_notes_registry import approval, claim, reserve, with_registry, pin
from regular_ordered_census import MAX_ROSTER, read_roster, domain
from current_owner_frame_fold import canon
from private_retained_frame_pins import prepare, approval_owners, scope_file, run_frame_pins

# Exact local Python closure: no arbitrary package/import directory.
CODE = frozenset(n + ".py" for n in (
    "private_retained_notes_launch", "private_neutral_notes_batch", "private_retained_notes_registry",
    "private_retained_frame_pins",
    "private_restored_batch_runner", "current_owner_frame_fold", "current_owner_notes_observation",
    "neutral_notes_ast_oracle", "olrc_archive_member", "regular_chapter_frame_pin_oracle",
    "regular_native_notes_observation", "regular_ordered_census", "regular_ordinary_notes_oracle",
    "regular_streaming_census", "regular_status_diagnostic", "title_root_observation", "uslm_stream_xml",
))
PACKET_CAP = 64 * 1024
STREAM_CAP = 64 * 1024


def need(ok):
    if not ok:
        raise ValueError("private-retained-notes-launch-held")


FRAME_SCHEMA="usct.private-retained-frame-pins-control/v1"
FRAME_CAPS={"selection.json":8192,"roster.ndjson":MAX_ROSTER,"census.json":4096,
            "coordinate-witness.json":2*1024*1024}
FRAME_RECEIPT="usct.private-retained-frame-pins-receipt/v1"
FRAME_HOLD_PHASES=frozenset(("pre-source","source-custody","oracle-plan-or-roster","reader-custody",
    "source-read","tree-or-roster","selected-frame","reader-final-custody","reader-returned","source-final-custody",
    "scope-bridge","prewrite","output-write"))

def frame_hold(control_sha,attempt,phase):
    need(phase in FRAME_HOLD_PHASES)
    return wire(dict(schema="usct.private-retained-frame-pins-held/v1",mode="frame-pins",
        controlSha256=control_sha,attemptSha256=sha(attempt),phase=phase,candidateOnly=True,**FLAGS))


def frame_inputs(fd,c,a):
    snapshots=read_inputs(fd,c["files"],FRAME_CAPS)
    raws={n:v[0] for n,v in snapshots.items()}
    kw=dict(selection_raw=raws["selection.json"],selection_sha256=sha(raws["selection.json"]),
            roster_raw=raws["roster.ndjson"],census_raw=raws["census.json"],census_sha256=sha(raws["census.json"]),
            witness_raw=raws["coordinate-witness.json"],witness_sha256=sha(raws["coordinate-witness.json"]))
    p,rows=prepare(**kw)
    need((a["member"],a["edition"],a["memberSha256"],a["rosterSha256"],a["coordinateWitnessSha256"])==
         (p["member"],p["edition"],p["memberSha256"],p["rosterSha256"],kw["witness_sha256"]) and
         wire(a["owners"])==wire(approval_owners(rows)))
    source_stable(c["source"],p["memberBytes"])
    return snapshots,kw,p,rows


def frame_output(raw,p,rows,kw):
    b=canonical(raw,lf=True)
    need(set(b)=={"report","scopes"} and type(b["scopes"]) is list and
         all(type(x) is list and len(x)==2 for x in b["scopes"]))
    pairs=tuple((canon(x[0]),x[1]) for x in b["scopes"])
    need(scope_file(p,rows,b["report"],pairs)==raw)
    _,_,scopes=selection(kw["selection_raw"],raw,kw["roster_raw"])
    return b["report"],ordered_scopes(scopes)


def frame_attempt(control_sha):
    return wire(dict(schema="usct.private-neutral-notes-batch-attempt/v1",controlSha256=control_sha,
                     mode="frame-pins",candidateOnly=True))


def frame_receipt(control_sha,p,attempt,raw,report,ordered):
    return dict(schema=FRAME_RECEIPT,mode="frame-pins",controlSha256=control_sha,
                attemptSha256=sha(attempt),memberSha256=p["memberSha256"],edition=p["edition"],
                report=report,orderedScopes=ordered,outputs={"scopes.json":[len(raw),sha(raw)]},
                candidateOnly=True,**FLAGS)


def frame_worker(c,a,control_sha):
    with ExitStack() as stack:
        stage=exact_dir(*c["inputs"]);stack.callback(os.close,stage)
        out=exact_dir(*c["output"]);stack.callback(os.close,out)
        need(not os.listdir(out))
        snapshots,kw,p,rows=frame_inputs(stage,c,a)
        attempt=frame_attempt(control_sha)
        state={"attempt.json":(attempt,exclusive(out,"attempt.json",attempt))}
        phase="pre-source"
        def progress(value):
            nonlocal phase
            need(value in FRAME_HOLD_PHASES)
            phase=value
        try:
            raw=run_frame_pins(source=c["source"],approved_owners=a["owners"],**kw,_progress=progress)
            progress("scope-bridge")
            report,ordered=frame_output(raw,p,rows,kw)
            receipt=wire(frame_receipt(control_sha,p,attempt,raw,report,ordered))
            need(len(receipt)<=CAP)
            def check():
                dir_stable(stage,c["inputs"]);dir_stable(out,c["output"])
                source_stable(c["source"],p["memberBytes"])
                need(read_inputs(stage,c["files"],FRAME_CAPS)==snapshots and set(os.listdir(out))==set(state)
                     and all(leaf(out,n,len(v[0]))==v for n,v in state.items()))
            progress("prewrite")
            check()
            progress("output-write")
            state["scopes.json"]=(raw,exclusive(out,"scopes.json",raw))
            check()
            state["receipt.json"]=(receipt,exclusive(out,"receipt.json",receipt))
            check()
        except Exception:
            # Diagnostic only when positively owned attempt remains sole leaf.
            # A late/foreign/partial output is still an unqualified hold.
            try:
                dir_stable(out,c["output"])
                need(set(os.listdir(out))=={"attempt.json"} and
                     leaf(out,"attempt.json",len(attempt))==state["attempt.json"])
                held=frame_hold(control_sha,attempt,phase)
                need(len(held)<=CAP)
                ss=exclusive(out,"held.json",held)
                need(leaf(out,"held.json",len(held))==(held,ss))
            except Exception:
                pass
            raise



def scope_join(control_raw, control_sha, approval_raw, approval_sha):
    """Metadata-only join; never open the retained source."""
    need(type(control_raw) is bytes and 0 < len(control_raw) <= CAP and sha(control_raw) == control_sha and
         type(approval_raw) is bytes and 0 < len(approval_raw) <= CAP and sha(approval_raw) == approval_sha)
    c, a = canonical(control_raw, lf=True), obj(approval_raw)
    need(wire(c)==control_raw)  # sealed packet uses the same compact ASCII wire
    approval(a)
    candidate = c.get("mode") == "candidate-frame"
    frame = c.get("mode") == "frame-pins"
    need(c.get("schema") == (FRAME_SCHEMA if frame else "usct.private-neutral-notes-batch-control/v2") and
         c.get("mode") in ("independent-et", "candidate-frame", "frame-pins") and
         set(c) == {"schema","mode","source","inputs","output","files"} |
                   ({"reviewedEtReceiptSha256"} if candidate else set()) and
         a["mode"] == c["mode"] and a["stageControlSha256"] == control_sha)
    stage, output, source = path_binding(c["inputs"],5), path_binding(c["output"],5),path_binding(c["source"],9)
    for x,y in ((stage,output),(stage,source),(output,source)):
        need(os.path.commonpath([x[0],y[0]]) not in (x[0],y[0]))
    if frame:
        fd=exact_dir(*stage)
        try:
            snapshots,kw,p,rows=frame_inputs(fd,c,a)
            dir_stable(fd,stage)
            need(read_inputs(fd,c["files"],FRAME_CAPS)==snapshots)
        finally:
            os.close(fd)
        return c,a,p,kw,rows
    caps = FILES | {"inventory.json": INVENTORY_CAP}
    if candidate:
        caps |= {"expected.json": CAP, "et-receipt.json": CAP}
    fd = exact_dir(*stage)
    try:
        snapshots = read_inputs(fd,c["files"],caps)
        raws = {n:v[0] for n,v in snapshots.items()}
        p,pairs,scopes=selection(raws["selection.json"],raws["scopes.json"],raws["roster.ndjson"])
        need((a["member"],a["edition"],a["memberSha256"],a["rosterSha256"]) ==
             (p["member"],p["edition"],p["memberSha256"],p["rosterSha256"]))
        if candidate:
            _,_,selected=reviewed_expected(raws,c["reviewedEtReceiptSha256"],p,scopes,pairs)
            need(a["dependency"]["reviewedEtReceiptSha256"] == c["reviewedEtReceiptSha256"] and
                 a["dependency"]["expectedResultSha256"] == sha(raws["expected.json"]))
        else:
            selected=scopes
        roster=read_roster(raws["roster.ndjson"],p["rosterSha256"])
        owners=[]
        for s in selected:
            ordinal=s["ownerOrdinal"]
            need(ordinal < len(roster))
            row=roster[ordinal]
            need(row[3] == domain(b"usct-native-owner-id-v1",s["owner"]) and
                 row[4] == domain(b"usct-native-locator-v1",s["identifier"]))
            owners.append(dict(ownerOrdinal=ordinal,owner=s["owner"],coordinateSha256=row[6]))
        need(wire(a["owners"]) == wire(owners))
        source_stable(source,p["memberBytes"]) # named stat only
        dir_stable(fd,stage)
        need(read_inputs(fd,c["files"],caps)==snapshots)
    finally:
        os.close(fd)
    return c,a,p,scopes,selected


def registry_kwargs(r):
    need(type(r) is dict and set(r)=={"path","registry_id","lock_stamp","history_sha"} and
         pin(r["history_sha"]))
    path_binding([r["path"],r["registry_id"]],5)
    path_binding([os.path.join(r["path"],"lock"),r["lock_stamp"]],9)
    return r


def check_claim(registry, cid, body):
    """Read back one immutable claim under the existing checked registry lock."""
    need(type(body) is bytes and 0 < len(body) <= PACKET_CAP and pin(cid) and sha(body)==cid)
    original,_=claim(body)
    def checked(reg,state):
        _,_,claims,terminals=state
        need(cid in claims and cid not in terminals and wire(claims[cid])==wire(original["approval"]))
        actual=leaf(reg,"claim-"+cid+".json",PACKET_CAP)
        need(actual[0]==body)
        return actual
    return with_registry(**registry_kwargs(registry),fn=checked)


def reserve_once(control_raw, control_sha, approval_raw, approval_sha, registry):
    scope_join(control_raw,control_sha,approval_raw,approval_sha)
    cid,body=reserve(**registry_kwargs(registry),approval_raw=approval_raw,approval_sha=approval_sha)
    check_claim(registry,cid,body)
    return cid,body


def stream_pin(fd):
    stat_before=os.fstat(fd)
    need(0 <= stat_before.st_size <= STREAM_CAP)
    b=os.pread(fd,STREAM_CAP+1,0)
    need(len(b)==stat_before.st_size and stamp(os.fstat(fd))==stamp(stat_before))
    return dict(bytes=len(b),sha256=sha(b))


def capture_exit(out, name, argv, inherited, budget):
    """Used only with fixed approved argv. Save true exit before bounded stream metadata."""
    need(name in ("wrapper","worker"))
    with ExitStack() as stack:
        a,b=memfd("notes-stdout"),memfd("notes-stderr")
        stack.callback(os.close,a);stack.callback(os.close,b)
        actual=process(argv,inherited,a,b,budget)
        exclusive(out,name+"-exit.json",wire(actual))
        streams=dict(stdout=stream_pin(a),stderr=stream_pin(b))
        exclusive(out,name+"-streams.json",wire(streams))
        return dict(exit=actual,streams=streams,success=actual=={"returncode":0,"disposition":"returned"}
                    and all(v["bytes"]==0 for v in streams.values()))


def code_snapshot(d):
    need(type(d) is dict and set(d)=={"directory","files"})
    binding=path_binding(d["directory"],5)
    fd=exact_dir(*binding)
    try:
        need(set(d["files"])==CODE==set(os.listdir(fd)))
        snapshots=read_inputs(fd,d["files"],dict.fromkeys(CODE,65536))
        dir_stable(fd,binding)
        return {n:v[1] for n,v in snapshots.items()}
    finally:
        os.close(fd)


def deployment(raw, expected):
    need(type(raw) is bytes and 0 < len(raw) <= CAP and sha(raw)==expected)
    p=obj(raw)
    need(set(p)=={"schema","controlSha256","approvalSha256","registry","code","capture","python",
                 "pythonSha256","unshare","unshareSha256","runtimeReviewSha256"} and
         p["schema"]=="usct.private-retained-notes-launch/v1" and all(pin(p[k]) for k in
         ("controlSha256","approvalSha256","pythonSha256","unshareSha256","runtimeReviewSha256")))
    path_binding(p["capture"],5)
    registry_kwargs(p["registry"])
    return p


def runtime(p):
    need(sys.flags.isolated and sys.flags.no_site and sys.flags.dont_write_bytecode and sys.flags.optimize and
         p["python"]==sys.executable)
    return [runtime_pin(p["python"],p["pythonSha256"]),runtime_pin(p["unshare"],p["unshareSha256"])]


def unpack(fd):
    bundle=obj(fromseal(fd,PACKET_CAP))
    need(set(bundle)=={"deployment","deploymentSha256","control","approval","claim","claimSha256",
                      "hostNS","parentAttemptSha256","continuations"} and
         type(bundle["continuations"]) is dict and set(bundle["continuations"])=={"wrapper","worker"} and
         all(pin(v) for v in bundle["continuations"].values()) and
         bundle["continuations"]["wrapper"]!=bundle["continuations"]["worker"] and
         pin(bundle["parentAttemptSha256"]))
    p=deployment(wire(bundle["deployment"]),bundle["deploymentSha256"])
    control,apr=wire(bundle["control"]),wire(bundle["approval"])
    need(sha(control)==p["controlSha256"] and sha(apr)==p["approvalSha256"])
    body=wire(bundle["claim"]);cid=bundle["claimSha256"]
    need(claim(body)[0]["approvalSha256"]==p["approvalSha256"])
    c,a,_,_,_=scope_join(control,p["controlSha256"],apr,p["approvalSha256"])
    check_claim(p["registry"],cid,body)
    # No existing claim alone is sufficient. The winning parent's durable
    # attempt binds both independent anonymous continuation commitments.
    capture=exact_dir(*p["capture"])
    try:
        need("attempt.json" in os.listdir(capture))
        attempt,_=leaf(capture,"attempt.json",4096)
        need(sha(attempt)==bundle["parentAttemptSha256"] and attempt==wire(parent_attempt(
             bundle["deploymentSha256"],cid,bundle["hostNS"],
             {k:sha(bytes.fromhex(v)) for k,v in bundle["continuations"].items()})))
    finally:
        os.close(capture)
    return bundle,p,c,control,body,cid


def parent_attempt(deployment_sha,cid,host,commitments):
    return dict(schema="usct.private-retained-notes-launch-attempt/v2",deploymentSha256=deployment_sha,
                claimSha256=cid,hostNS=host,continuationSha256=commitments,candidateOnly=True)


def consume_live(fd,nonce):
    # The token is consumed once. EAGAIN after exactly one token proves that
    # the original cooperative parent's writer is still open. No secret is
    # retained outside inherited anonymous descriptors. This is not protection
    # against a hostile same-UID process with access to live descriptors.
    need(type(fd) is int and fd>=3 and type(nonce) is bytes and len(nonce)==32)
    try:
        need(stat.S_ISFIFO(os.fstat(fd).st_mode) and
             (fcntl.fcntl(fd,fcntl.F_GETFL)&os.O_ACCMODE)==os.O_RDONLY)
        os.set_blocking(fd,False)
        need(os.read(fd,33)==nonce)
        try:
            os.read(fd,1)
        except BlockingIOError:
            return
        need(False)
    finally:
        os.close(fd)


def child(role, fd, live_fd, worker_live_fd=None):
    need(role in ("wrapper","worker") and type(fd) is int and fd>=3 and
         type(live_fd) is int and live_fd>=3 and fd!=live_fd and
         (type(worker_live_fd) is int and worker_live_fd>=3 and worker_live_fd not in (fd,live_fd)
          if role=="wrapper" else worker_live_fd is None))
    bundle,p,c,control,body,cid=unpack(fd)
    # Named code closure was checked before launch; recheck in worker too.
    code_before=code_snapshot(p["code"]);runtime_before=runtime(p)
    script=os.path.join(p["code"]["directory"][0],"private_retained_notes_launch.py")
    need(os.path.realpath(__file__)==script)
    capture=exact_dir(*p["capture"])
    payload=exact_dir(*c["output"])
    try:
        need(not os.listdir(payload) and set(os.listdir(capture))==
             ({"attempt.json","namespace.json"} if role=="worker" else {"attempt.json"}))
        if role=="worker":
            raw,_=leaf(capture,"namespace.json",4096)
            need(raw==wire(dict(hostNS=bundle["hostNS"],innerNS=ns(),claimSha256=cid)))
    finally:
        os.close(capture);os.close(payload)
    if role=="worker":
        need(os.getpid()!=1 and ns()==ns("1") and separated(ns(),bundle["hostNS"]))
        consume_live(live_fd,bytes.fromhex(bundle["continuations"]["worker"]))
        os.close(fd)
        if c["mode"]=="frame-pins":
            frame_worker(c,bundle["approval"],p["controlSha256"])
        else:
            run_batch(control,p["controlSha256"])
    elif role=="wrapper":
        inner=isolated(bundle["hostNS"])
        consume_live(live_fd,bytes.fromhex(bundle["continuations"]["wrapper"]))
        limits()
        out=exact_dir(*p["capture"])
        try:
            exclusive(out,"namespace.json",wire(dict(hostNS=bundle["hostNS"],innerNS=inner,claimSha256=cid)))
            result=capture_exit(out,"worker",[p["python"],"-ISBO",script,"worker",str(fd),str(worker_live_fd)],
                                (fd,worker_live_fd),18)
            need(result["success"])
        finally:
            os.close(out)
    else:
        need(False)
    check_claim(p["registry"],cid,body)
    need(code_snapshot(p["code"])==code_before and runtime(p)==runtime_before)


def launch(deployment_raw,deployment_sha,control_raw,approval_raw):
    """Fixed parent; caller supplies separately independently reviewed deployment pin.

    Returns only candidate-only transport evidence. Terminal association remains
    an externally reviewed operation. No actual rollout is issued here.
    """
    p=deployment(deployment_raw,deployment_sha)
    c,a,selection_plan,scopes,selected=scope_join(control_raw,p["controlSha256"],approval_raw,p["approvalSha256"])
    code_before=code_snapshot(p["code"]);runtime_before=runtime(p)
    script=os.path.join(p["code"]["directory"][0],"private_retained_notes_launch.py")
    need(os.path.realpath(__file__)==script and
         len(deployment_raw)+len(control_raw)+2*len(approval_raw)+4096 <= PACKET_CAP)
    host=ns()
    paths=[p["code"]["directory"][0],p["capture"][0],p["registry"]["path"],c["source"][0],
           c["inputs"][0],c["output"][0]]
    need(all(os.path.commonpath([x,y]) not in (x,y) for i,x in enumerate(paths) for y in paths[i+1:]))
    with ExitStack() as stack:
        out=exact_dir(*p["capture"]);stack.callback(os.close,out)
        payload=exact_dir(*c["output"]);stack.callback(os.close,payload)
        need(not os.listdir(out) and not os.listdir(payload))
        cid,body=reserve_once(control_raw,p["controlSha256"],approval_raw,p["approvalSha256"],p["registry"])
        readback=check_claim(p["registry"],cid,body)
        tokens={k:os.urandom(32) for k in ("wrapper","worker")}
        need(tokens["wrapper"]!=tokens["worker"])
        attempt_raw=wire(parent_attempt(deployment_sha,cid,host,{k:sha(v) for k,v in tokens.items()}))
        parent_attempt_stamp=exclusive(out,"attempt.json",attempt_raw)
        packet=wire(dict(deployment=p,deploymentSha256=deployment_sha,control=canonical(control_raw,lf=True),
                         approval=obj(approval_raw),claim=obj(body),claimSha256=cid,hostNS=host,
                         parentAttemptSha256=sha(attempt_raw),continuations={k:v.hex() for k,v in tokens.items()}))
        need(len(packet)<=PACKET_CAP)
        fd=memfd("notes-launch",packet);stack.callback(os.close,fd)
        readers=[]
        # Only the winning reserve + O_EXCL attempt can create this
        # continuation. Parent, not child, retains both writer endpoints.
        for k in ("wrapper","worker"):
            reader,writer=os.pipe2(os.O_CLOEXEC)
            stack.callback(os.close,reader);stack.callback(os.close,writer)
            need(os.write(writer,tokens[k])==32)
            readers.append(reader)
        result=capture_exit(out,"wrapper",[p["unshare"],"--map-current-user","--net","--pid","--fork",
             "--kill-child=SIGKILL","--mount-proc",p["python"],"-ISBO",script,"wrapper",str(fd),*map(str,readers)],
             (fd,*readers),25)
        need(result["success"])
        worker,ws=leaf(out,"worker-exit.json",4096);streams,ss=leaf(out,"worker-streams.json",4096)
        wrapper,wrs=leaf(out,"wrapper-exit.json",4096);wrapper_streams,wss=leaf(out,"wrapper-streams.json",4096)
        need(wire(result["exit"])==wrapper and wire(result["streams"])==wrapper_streams)
        namespace,ns_stamp=leaf(out,"namespace.json",4096)
        empty=dict(bytes=0,sha256=sha(b""))
        need(obj(worker)=={"returncode":0,"disposition":"returned"} and
             obj(streams)==dict(stdout=empty,stderr=empty))
        n=obj(namespace)
        need(set(n)=={"hostNS","innerNS","claimSha256"} and n["hostNS"]==host and n["claimSha256"]==cid
             and separated(n["innerNS"],host))
        # V2 itself checks full private payload output custody. Recheck exact
        # receipt/payload map and bounded private bytes here, not raw streams.
        receipt,rs=leaf(payload,"receipt.json",CAP);r=canonical(receipt,lf=True)
        attempt,ats=leaf(payload,"attempt.json",CAP)
        if c["mode"]=="frame-pins":
            b,bs=leaf(payload,"scopes.json",STREAM_CAP)
            report,ordered=frame_output(b,selection_plan,selected,scopes)
            need(attempt==frame_attempt(p["controlSha256"]) and
                 receipt==wire(frame_receipt(p["controlSha256"],selection_plan,attempt,b,report,ordered)))
            names={"attempt.json","receipt.json","scopes.json"}
            need(set(os.listdir(payload))==names)
            captured={"scopes.json":(b,bs)}
        else:
            candidate=c["mode"]=="candidate-frame"
            need(set(r)=={"schema","mode","controlSha256","attemptSha256","memberSha256","edition","report",
                         "orderedScopes","outputs","candidateOnly",*FLAGS} |
                 ({"reviewedEtReceiptSha256","expectedSha256","independentReport","observedScopes"} if candidate else set()) and
                 r["schema"]=="usct.private-neutral-notes-batch-receipt/v2" and r["mode"]==c["mode"] and
                 r["controlSha256"]==p["controlSha256"] and r["attemptSha256"]==sha(attempt) and
                 r["candidateOnly"] is True and all(r[k] is False for k in FLAGS) and
                 r["memberSha256"]==selection_plan["memberSha256"] and r["edition"]==selection_plan["edition"] and
                 wire(r["orderedScopes"])==wire(ordered_scopes(scopes)) and type(r["outputs"]) is dict)
            if candidate:
                need(r["reviewedEtReceiptSha256"]==c["reviewedEtReceiptSha256"] and
                     r["expectedSha256"]==a["dependency"]["expectedResultSha256"] and
                     wire(r["observedScopes"])==wire(ordered_scopes(selected)) and
                     set(r["outputs"])=={f"frame-{i:04d}.json" for i in range(len(selected))})
            names={"receipt.json","attempt.json"} | set(r["outputs"])
            need(set(os.listdir(payload))==names and len(names)<=10 and all(
                 n=="expected.json" if c["mode"]=="independent-et" else n.startswith("frame-") and
                 len(n)==15 and n[6:10].isdigit() and n.endswith(".json") for n in r["outputs"]))
            captured={}
            for n,pin_value in r["outputs"].items():
                b,s=leaf(payload,n,STREAM_CAP);need(wire(pin_value)==wire([len(b),sha(b)]))
                if candidate:
                    need(sha(b)==selected[int(n[6:10])]["frameSha256"])
                captured[n]=(b,s)
        captures={"attempt.json":(attempt_raw,parent_attempt_stamp),"worker-exit.json":(worker,ws),
                  "worker-streams.json":(streams,ss),"wrapper-exit.json":(wrapper,wrs),
                  "wrapper-streams.json":(wrapper_streams,wss),"namespace.json":(namespace,ns_stamp)}
        def postcheck():
            dir_stable(out,p["capture"]);dir_stable(payload,c["output"])
            scope_join(control_raw,p["controlSha256"],approval_raw,p["approvalSha256"])
            need(set(os.listdir(payload))==names and set(os.listdir(out))==set(captures) and
                 all(leaf(out,n,4096)==v for n,v in captures.items()))
            need(check_claim(p["registry"],cid,body)==readback and code_snapshot(p["code"])==code_before and
             runtime(p)==runtime_before and ns()==host and leaf(payload,"receipt.json",CAP)==(receipt,rs) and
             leaf(payload,"attempt.json",CAP)==(attempt,ats) and
             all(leaf(payload,n,STREAM_CAP)==v for n,v in captured.items()) and
             leaf(out,"worker-exit.json",4096)==(worker,ws) and leaf(out,"worker-streams.json",4096)==(streams,ss) and
             leaf(out,"namespace.json",4096)==(namespace,ns_stamp))
        postcheck()
        terminal=dict(schema="usct.private-retained-notes-launch-candidate/v1",claimSha256=cid,
                      deploymentSha256=deployment_sha,parentAttemptSha256=sha(attempt_raw),receiptSha256=sha(receipt),workerExitSha256=sha(worker),
                      namespaceSha256=sha(namespace),wrapperExitSha256=sha(wrapper),candidateOnly=True,**FLAGS)
        raw_terminal=wire(terminal)
        captures["candidate.json"]=(raw_terminal,exclusive(out,"candidate.json",raw_terminal))
        postcheck()
        return terminal


if __name__=="__main__":
    try:
        need(len(sys.argv) in (4,5) and ((sys.argv[1]=="worker" and len(sys.argv)==4) or
             (sys.argv[1]=="wrapper" and len(sys.argv)==5)) and
             all(v.isascii() and v.isdigit() for v in sys.argv[2:]))
        child(sys.argv[1],*map(int,sys.argv[2:]))
    except (Exception,KeyboardInterrupt):
        raise SystemExit(31) from None
