"""Fixed actual T7 local owner supervisor. No acquisition or release.
Only independently issued real owner approval and actual V3 active claim can
reach the owned actor; no selection, retry or caller-chosen program.
"""
import os,pathlib,sys
from private_restored_batch_runner import exact_dir,exclusive,ident,leaf
from private_audit_validation_registry import held_registry
from private_hosted_title_audit_runner import owned_capture,Held
from private_hosted_title_audit_seed import REPO
from private_compact_owner_handoff import owner_join,active_claim,pinned,exact,need,digest,wire,hexpin
from private_compact_owner_child_gate import FILES,MARK,actual_runtime,actual_custody,check_capacity,stable_dir,T7_FAMILY,T7_GENESIS
from private_compact_t7_activation_preflight import dynamic_terminal_candidate,dynamic_start_preview

def pin(b):return dict(byteLength=len(b),sha256=digest(b))
def attempt_bytes(b):
    return wire(dict(schema="usct.private-compact-audit-attempt/v1",scopeKey=b["jobKey"],cohortSha256=b["claimSha256"],title=b["normalized"]["title"],
        argv=b["argv"],cwd=b["cwd"],recipeSha256=b["recipeSha256"],reviewSha256=b["ownerApprovalSha256"],candidateOnly=True,releaseAuthority=False))
def output_scope(b,output_identity):
    return wire(dict(schema="usct.private-compact-outer-scope/v1",purpose="private-compact-report-only/v1",cohortSha256=b["claimSha256"],
        scopeKey=b["jobKey"],reviewSha256=b["ownerApprovalSha256"],recipeSha256=b["recipeSha256"],sourceInventorySha256=b["sourceInventorySha256"],
        archiveStamp=b["archiveStamp"],sourceSha256=b["normalized"]["member"]["sha256"],memberBytes=b["normalized"]["member"]["byteLength"],title=b["normalized"]["title"],
        edition=b["normalized"]["releaseLabel"],acceptedRef=b["accepted"]["ref"],acceptedPathsSha256=b["accepted"]["pathRosterSha256"],generatedAt=b["generatedAt"],
        outputRoot=b["outputDirectory"],outputRootIdentity=":".join(map(str,output_identity)),argv=b["argv"],cwd=b["cwd"],candidateOnly=True,releaseAuthority=False))
def free_bytes(fd):
    fs=os.fstatvfs(fd);return fs.f_bavail*fs.f_frsize
def emit_control(stage,name,raw):
    # Parent metadata is bounded separately; never write through 2GiB if an
    # external disk event occurred. Leave the consumed attempt unresolved.
    need(type(raw) is bytes and 0<len(raw)<=65536)
    fs=os.fstatvfs(stage);block=fs.f_frsize
    rounded=((len(raw)+block-1)//block)*block
    need(fs.f_bavail*block>=2147483648+rounded+2*block)
    return exclusive(stage,name,raw)
def fixed_env(b,runtime):
    return dict(PATH=str(pathlib.Path(runtime["compactRuntime"]["executable"]).parent)+":"+str(pathlib.Path(runtime["nodePath"]).parent)+":/usr/bin:/bin",
        HOME=b["stagePath"],LANG="C.UTF-8",TSX_DISABLE_CACHE="1",CI="true",GIT_CONFIG_NOSYSTEM="1",GIT_CONFIG_GLOBAL="/dev/null",GIT_NO_LAZY_FETCH="1",GIT_OPTIONAL_LOCKS="0")
class ObservedWaitUnretained(ValueError):
    def __init__(self,rc):
        self.direct_exit=rc if type(rc) is int and -64<=rc<=255 else None
        super().__init__("direct wait unretained")
def record_observed(stage,sid,attempt,name,raw,rc):
    # Write only through the originally held directory FD. A mutable named
    # sibling, registry scan, or late directory rename cannot discard a true
    # observed direct status or redirect the receipt to another directory.
    try:
        need(ident(os.fstat(stage))==sid and leaf(stage,"attempt.json",65536)==attempt)
        return raw,emit_control(stage,name,raw)
    except Exception as error:
        raise ObservedWaitUnretained(rc) from error
def finish_collector(stage,b,a,attempt,wait,out,err,validate):
    # Exact signed V3 final index is exclusively published mode 0400.
    op=b["outputDirectory"];oid=ident(os.lstat(op));output=exact_dir(op,oid)
    try:
        index,ix=leaf(output,"audit-report-v3-index.json",1024**2,mode=0o400)
        scope=output_scope(b,oid);ar=attempt[0];w=wait[0]
        terminal=dynamic_terminal_candidate(scope,pin(scope),ar,pin(ar),w,pin(w),out,pin(out),err,pin(err),index,pin(index),
              final_available_bytes=free_bytes(stage),sole_writer_attested=a["soleWriterAttested"],owned_capture_closed=True)
        def check_index():
            stable_dir(op,output,oid)
            need(leaf(output,"audit-report-v3-index.json",1024**2,mode=0o400)==(index,ix))
        check_index();validate({})
        observed={}
        for name,raw in (("scope.json",scope),("stdout.json",out)):
            observed[name]=(raw,emit_control(stage,name,raw))
        check_index();validate(observed)
        observed["terminal.json"]=(terminal,emit_control(stage,"terminal.json",terminal))
        check_index();validate(observed)
        return 0
    finally:os.close(output)
def actual_owner(stage_path,approval_sha):
    stage_path=str(stage_path);p=pathlib.Path(stage_path)
    need(p.name=="stage" and p.parent.parent==pathlib.Path("/tmp") and p.parent.name.startswith("civic-compact-t7-owner-") and os.path.realpath(stage_path)==stage_path and hexpin(approval_sha))
    sid=ident(os.lstat(stage_path));stage=exact_dir(stage_path,sid)
    try:
        names=set(FILES)-{"attempt.json"};need(set(os.listdir(stage))==names)
        obs={n:leaf(stage,n,FILES[n]) for n in names}
        a=pinned(obs["owner-approval.json"][0],approval_sha)
        need(a["stagePath"]==stage_path and a["stageIdentity"]==sid and a["familyKey"]==T7_FAMILY and a["genesisSha256"]==T7_GENESIS)
        cid=a["claimSha256"];need(hexpin(cid))
        def action(reg,state,live):
            need(state["active"]=={cid} and cid in state["claims"] and cid not in state["terminals"])
            claim=wire(state["claims"][cid]);need(digest(claim)==cid)
            b=owner_join(approval_raw=obs["owner-approval.json"][0],approval_sha=approval_sha,claim_raw=claim,claim_sha=cid,
                inventory_raw=obs["inventory.json"][0],runtime_raw=obs["runtime-manifest.json"][0],runtime_review_raw=obs["runtime-review.json"][0],
                custody_raw=obs["source-custody-review.json"][0],archive_custody_raw=obs["archive-custody.json"][0],accepted_paths_raw=obs["accepted-paths.json"][0])
            active_claim(b,state,claim);need(b["familyKey"]==T7_FAMILY and b["cwd"]==str(REPO))
            runtime,runtime_pins=actual_runtime(a,obs["runtime-manifest.json"][0])
            custody_stamp=actual_custody(a,b,obs["archive-custody.json"][0])
            def live_before(expected):
                live(state);stable_dir(stage_path,stage,sid)
                need(set(os.listdir(stage))==expected and all(leaf(stage,n,FILES[n])==obs[n] for n in names))
            check_capacity(stage)
            fs=os.fstatvfs(stage);mem=int(next(line.split()[1] for line in pathlib.Path("/proc/meminfo").read_text().splitlines() if line.startswith("MemAvailable:")))
            need(dynamic_start_preview(fs.f_bavail*fs.f_frsize,mem,fs.f_frsize,a["soleWriterAttested"])["startCapacityAndExclusiveWriterAttestationMet"])
            live_before(names);ar=attempt_bytes(b);attempt=(ar,emit_control(stage,"attempt.json",ar))
            live_before(names|{"attempt.json"})
            try:
                rc,out,err,elapsed,peak=owned_capture(b["argv"],p,fixed_env(b,runtime),b["limits"])
            except Held as error:
                # Persist only a true wait that the owner actually observed.
                raw=wire(dict(schema="usct.private-compact-supervisor-held/v1",attemptSha256=digest(ar),
                    reason=error.reason,directExit=error.rc,cleanup=error.cleanup,stdoutBytes=error.stdout_bytes,stderrBytes=error.stderr_bytes,
                    candidateOnly=True,releaseAuthority=False))
                record_observed(stage,sid,attempt,"held.json",raw,error.rc)
                live(state);stable_dir(stage_path,stage,sid)
                return 31
            w=wire(dict(schema="usct.private-compact-audit-direct-wait/v1",attemptSha256=digest(ar),returncode=rc,
                elapsedMs=elapsed,peakSampledGroupRssKiB=peak,reason=None if rc==1 and not err else "child-result-held",
                observedGroupDrained=True,cleanup="not-required"))
            wait=record_observed(stage,sid,attempt,"wait.json",w,rc)
            if rc!=1 or err:return 31
            live(state);stable_dir(stage_path,stage,sid)
            need(set(os.listdir(stage))==names|{"attempt.json",MARK,"output","wait.json"} and
                actual_runtime(a,obs["runtime-manifest.json"][0])==(runtime,runtime_pins) and actual_custody(a,b,obs["archive-custody.json"][0])==custody_stamp and
                leaf(stage,"attempt.json",65536)==attempt)
            marker_raw,marker_stamp=leaf(stage,MARK,4096);marker=pinned(marker_raw,digest(marker_raw))
            exact(marker,"schema claimSha256 ownerApprovalSha256 attemptSha256 stageIdentity candidateOnly releaseAuthority")
            need(marker["schema"]=="usct.private-compact-actor-started/v1" and marker["claimSha256"]==cid and marker["ownerApprovalSha256"]==approval_sha and
                 marker["attemptSha256"]==digest(ar) and marker["stageIdentity"]==sid and marker["candidateOnly"] is True and marker["releaseAuthority"] is False)
            base={"attempt.json":attempt,"wait.json":wait,MARK:(marker_raw,marker_stamp)}
            def validate(extra):
                live_before(names|set(base)|{"output"}|set(extra))
                for name,pair in {**base,**extra}.items():need(leaf(stage,name,65536)==pair)
            return finish_collector(stage,b,a,attempt,wait,out,err,validate)
        return held_registry(a["registryPath"],a["registryIdentity"],a["lockStamp"],a["genesisSha256"],action)
    finally:os.close(stage)
def main():
    try:need(len(sys.argv)==3);return actual_owner(sys.argv[1],sys.argv[2])
    except ObservedWaitUnretained as error:
        print("private compact owner supervisor held; direct-exit="+str(error.direct_exit)+"; wait-unretained",file=sys.stderr);return 31
    except Exception:
        print("private compact owner supervisor held",file=sys.stderr);return 31
if __name__=="__main__":sys.exit(main())
