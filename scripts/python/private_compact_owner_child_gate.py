"""Physical compact owner child gate, fixed T7 or invented marker only.

Actual entry requires separate external issuance. The trusted parent holds the existing
registry lock during capture and separately verifies the exact active state.
This gate proves named immutable metadata and creates exactly one stage-local
marker before any materialization. No source content or arbitrary command.
"""
import fcntl,hashlib,os,pathlib,stat,sys,unicodedata
from private_restored_batch_runner import exact_dir,exclusive,ident,leaf,named,stamp
from private_compact_owner_handoff import owner_join,active_claim,pinned,digest,wire,need,exact,hexpin,pin,LIMITS
from private_compact_t7_activation_preflight import dynamic_start_preview

FILES={"owner-approval.json":32768,"inventory.json":8192,"runtime-manifest.json":128*1024,
 "runtime-review.json":128*1024,"source-custody-review.json":128*1024,"archive-custody.json":8192,"accepted-paths.json":16*1024**2,"attempt.json":65536}
MARK="actor-started.json"
REGISTRY="civic-private-audit-validation-registry-v1"
def stable_dir(path,fd,pin):
    need(os.path.realpath(path)==path and ident(os.fstat(fd))==pin==ident(os.lstat(path)))
def lock_held_by_cooperating_parent(fd):
    """Busy lock is only a cooperation check; external parent/owner identity
    and sole active state are independently authenticated by held_registry.
    """
    try:fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
    except BlockingIOError:return
    else:
        fcntl.flock(fd,fcntl.LOCK_UN);need(False)
def check_capacity(fd):
    fs=os.fstatvfs(fd)
    need(fs.f_bavail*fs.f_frsize>=2684354560)
    mem=pathlib.Path("/proc/meminfo").read_text()
    vals=[line.split()[1] for line in mem.splitlines() if line.startswith("MemAvailable:")]
    need(len(vals)==1 and vals[0].isdigit() and int(vals[0])>=3500000)

T7_FAMILY="3888f3214adbceacf4f90559bac291d849e8353d0e1ceb3adeb0ade8f33239ab"
T7_GENESIS="a12fe493947b7f841020759170a451b2511d47314f0becf0bc9b51b465d7d1bb"
T7_CUSTODY="9bbf2bdaf63673b0aecfef30c9028aafc7e4635e4620d7896ba356d1c1a0bd5b"
T7_RAW_INVENTORY="177445bfbb8c8ff5f3d429c54fada4a58a1c20c643600f1a89cfe6e1cccc1184"
T7_NORMALIZED="ccc43e2eeb968179bad91115a3540546b01bccdb403dd3624b7dd925c4a51fb4"
PYTHON_FILES=frozenset(("private_audit_title_witness.py","private_audit_compact_title_windows.py","private_audit_compact_witness_window.py",
 "private_audit_compact_window_reader.py","private_audit_compact_evidence.py","uslm_fidelity.py","uslm_fidelity_batch.py","uslm_fidelity_inventory.py",
 "uslm_fidelity_notes_tables.py","uslm_fidelity_deep_items.py","uslm_fidelity_operative_blanks.py","uslm_fidelity_footnotes.py"))
def executable_or_module_pin(path,p):
    exact(p,"byteLength sha256")
    need(type(p["byteLength"]) is int and 0<p["byteLength"]<=128*1024**2 and hexpin(p["sha256"]) and os.path.realpath(path)==path)
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
    try:
        s=os.fstat(fd);need(stat.S_ISREG(s.st_mode) and s.st_nlink==1 and not s.st_mode&0o022 and s.st_size==p["byteLength"])
        h=hashlib.sha256();n=0
        while n<s.st_size:
            chunk=os.read(fd,min(65536,s.st_size-n));need(bool(chunk));h.update(chunk);n+=len(chunk)
        need(not os.read(fd,1) and h.hexdigest()==p["sha256"] and stamp(s)==stamp(os.fstat(fd))==stamp(os.lstat(path)))
        return stamp(s)
    finally:os.close(fd)
def actual_python_leaf(runtime_path,path,pin,expected_stamp):
    # Fixed owner-compatible interpreter under independently reviewed runtime.
    # This is a metadata-only check, not an interpreter launcher or grant.
    runtime=pathlib.Path(runtime_path)
    need(runtime.is_absolute() and os.path.realpath(runtime_path)==runtime_path and
         path==str(runtime/"python/bin/python3") and os.path.realpath(path)==path and type(expected_stamp) is str)
    observed=executable_or_module_pin(path,pin)
    need(observed[3] in (0,os.geteuid()) and observed[2]&0o111 and expected_stamp==":".join(map(str,observed)))
    return observed
def actual_runtime(a,raw):
    r=pinned(raw,a["runtimeManifest"]["sha256"])
    exact(r,"schema signedCommit signedTree runtimePath nodePath nodePin compactRuntime pythonExecutableStamp pythonRuntimeVersion normalizationUnicodeVersion recipeSha256 recipeRawPin recipeOutputPin")
    need(r["schema"]=="usct.private-compact-owner-runtime/v1" and all(r[k]==a[k] for k in ("signedCommit","signedTree","runtimePath","nodePath","recipeSha256")) and
         pathlib.Path(__file__).resolve().parent==pathlib.Path(a["runtimePath"])/"scripts/python" and
         r["pythonRuntimeVersion"]==".".join(map(str,sys.version_info[:3])) and r["normalizationUnicodeVersion"]==unicodedata.unidata_version)
    pin(r["recipeRawPin"]);pin(r["recipeOutputPin"])
    py=r["compactRuntime"];exact(py,"executable executablePin pythonFiles")
    need(py["executable"]==os.path.realpath(sys.executable) and set(py["pythonFiles"])==PYTHON_FILES)
    pins=[executable_or_module_pin(r["nodePath"],r["nodePin"]),actual_python_leaf(r["runtimePath"],py["executable"],py["executablePin"],r["pythonExecutableStamp"])]
    for n in sorted(PYTHON_FILES):pins.append(executable_or_module_pin(str(pathlib.Path(__file__).resolve().parent/n),py["pythonFiles"][n]))
    return r,pins
def actual_custody(a,b,raw):
    need(digest(raw)==T7_CUSTODY==b["archiveCustodySha256"] and b["familyKey"]==T7_FAMILY and a["genesisSha256"]==T7_GENESIS and
         b["rawInventorySha256"]==T7_RAW_INVENTORY and b["sourceInventorySha256"]==T7_NORMALIZED)
    c=pinned(raw,T7_CUSTODY);exact(c,"schema archiveBytes archiveEntries archiveSha256 archiveStamp backingFileId libraryFileId opaqueReceiptSha256 path version")
    need(c["schema"]=="usct.private-restored-archive-custody/v2" and c["version"]==0 and c["path"]==a["archivePath"] and os.path.realpath(c["path"])==c["path"] and
         c["archiveBytes"]==108778152 and c["archiveEntries"]==58 and c["archiveSha256"]==b["normalized"]["archive"]["sha256"])
    s=os.lstat(c["path"])
    legacy=[s.st_dev,s.st_ino,s.st_mode,s.st_nlink,s.st_uid,s.st_size,s.st_mtime_ns,s.st_ctime_ns]
    need(stat.S_ISREG(s.st_mode) and s.st_nlink==1 and s.st_uid==os.geteuid() and legacy==c["archiveStamp"] and
         [str(x) for x in stamp(s)]==a["archiveStamp"] and
         os.getxattr(c["path"],"user.library-file-id",follow_symlinks=False)==c["libraryFileId"].encode() and
         os.getxattr(c["path"],"user.library-file-version",follow_symlinks=False)==b"0")
    return stamp(s)

def _child_gate(stage_path,approval_sha,actual,runtime_sha=None):
    """Fixed actual T7 profile or explicit invented fixture, disjoint roots.
    Actual mode scans the independently issued registry under the parent lock;
    invented fixture never substitutes for genuine state or source authority.
    """
    need(type(stage_path) is str and os.path.realpath(stage_path)==stage_path and hexpin(approval_sha))
    path=pathlib.Path(stage_path);parent=path.parent
    need(type(actual) is bool and path.name=="stage" and parent.parent==pathlib.Path("/tmp") and parent.name.startswith("civic-compact-t7-owner-" if actual else "invented-compact-owner-"))
    first=ident(os.lstat(stage_path));stage=exact_dir(stage_path,first)
    reg=lock=None
    try:
        need(set(os.listdir(stage))==set(FILES))
        obs={name:leaf(stage,name,cap) for name,cap in FILES.items()}
        a=pinned(obs["owner-approval.json"][0],approval_sha)
        need(a["stagePath"]==stage_path and a["stageIdentity"]==first and
             pathlib.Path(a["registryPath"]).name==REGISTRY and (actual or a["registryPath"]==str(parent/REGISTRY)))
        reg=exact_dir(a["registryPath"],a["registryIdentity"])
        lock=os.open("registry.lock",os.O_RDWR|os.O_CLOEXEC|os.O_NOFOLLOW|os.O_NONBLOCK,dir_fd=reg)
        st=os.fstat(lock)
        need(stat.S_ISREG(st.st_mode) and stat.S_IMODE(st.st_mode)==0o600 and st.st_nlink==1 and st.st_uid==os.geteuid() and st.st_size==0 and
             stamp(st)==a["lockStamp"]==stamp(named(reg,"registry.lock")))
        lock_held_by_cooperating_parent(lock)
        cid=a["claimSha256"];need(hexpin(cid))
        cn="claim-"+cid+".json";claim,cs=leaf(reg,cn,128*1024)
        genesis=leaf(reg,"genesis.json",128*1024)
        need(digest(genesis[0])==a["genesisSha256"] and digest(claim)==cid)
        # Invented test fixture has exactly one fabricated metadata claim; do
        # not pretend this is a real registry reserve/scan or actual authority.
        registry_names=set(os.listdir(reg)) if actual else {"registry.lock","genesis.json",cn}
        need(set(os.listdir(reg))==registry_names and len(registry_names)<=512)
        if actual:
            from private_audit_validation_registry import scan
            state=scan(reg,a["registryPath"],a["registryIdentity"],a["lockStamp"],a["genesisSha256"])
        b=owner_join(approval_raw=obs["owner-approval.json"][0],approval_sha=approval_sha,claim_raw=claim,claim_sha=cid,
           inventory_raw=obs["inventory.json"][0],runtime_raw=obs["runtime-manifest.json"][0],runtime_review_raw=obs["runtime-review.json"][0],
           custody_raw=obs["source-custody-review.json"][0],archive_custody_raw=obs["archive-custody.json"][0],accepted_paths_raw=obs["accepted-paths.json"][0])
        # No actual release/title can enter even this marker-only test branch.
        if actual:
            need(runtime_sha==a["runtimeManifest"]["sha256"] and b["normalized"]["releaseLabel"]=="PL 119-162not155" and b["normalized"]["title"]=="7")
            active_claim(b,state,claim)
            runtime,runtime_pins=actual_runtime(a,obs["runtime-manifest.json"][0])
            custody_stamp=actual_custody(a,b,obs["archive-custody.json"][0])
        else:need(b["normalized"]["releaseLabel"]=="PL 120-1" and b["normalized"]["title"]=="18" and b["actualReadAuthorized"] is False and
             b["archivePath"]==str(parent/"never-read-invented-archive") and b["cwd"]==str(parent/"invented-runtime") and
             b["argv"][0]==str(parent/"invented-node"))
        attempt_raw=obs["attempt.json"][0];attempt=pinned(attempt_raw,digest(attempt_raw))
        exact(attempt,"schema scopeKey cohortSha256 title argv cwd recipeSha256 reviewSha256 candidateOnly releaseAuthority")
        need(attempt["schema"]=="usct.private-compact-audit-attempt/v1" and attempt["scopeKey"]==b["jobKey"] and attempt["cohortSha256"]==cid and
             attempt["title"]==b["normalized"]["title"] and attempt["argv"]==b["argv"] and attempt["cwd"]==b["cwd"] and
             attempt["recipeSha256"]==b["recipeSha256"] and attempt["reviewSha256"]==approval_sha and attempt["candidateOnly"] is True and attempt["releaseAuthority"] is False)
        def recheck(expected):
            stable_dir(stage_path,stage,first);stable_dir(a["registryPath"],reg,a["registryIdentity"])
            need(stamp(os.fstat(lock))==a["lockStamp"]==stamp(named(reg,"registry.lock")))
            lock_held_by_cooperating_parent(lock)
            need(set(os.listdir(reg))==registry_names and leaf(reg,cn,128*1024)==(claim,cs) and leaf(reg,"genesis.json",128*1024)==genesis)
            need(set(os.listdir(stage))==expected and all(leaf(stage,n,cap)==obs[n] for n,cap in FILES.items()))
        check_capacity(stage);recheck(set(FILES))
        if actual:
            fs=os.fstatvfs(stage)
            mem=int(next(line.split()[1] for line in pathlib.Path("/proc/meminfo").read_text().splitlines() if line.startswith("MemAvailable:")))
            need(dynamic_start_preview(fs.f_bavail*fs.f_frsize,mem,fs.f_frsize,a["soleWriterAttested"])["startCapacityAndExclusiveWriterAttestationMet"])
            current=scan(reg,a["registryPath"],a["registryIdentity"],a["lockStamp"],a["genesisSha256"])
            active_claim(b,current,claim);need(current["snapshotSha256"]==state["snapshotSha256"])
        marker=wire(dict(schema="usct.private-compact-actor-started/v1",claimSha256=cid,ownerApprovalSha256=approval_sha,
                         attemptSha256=digest(attempt_raw),stageIdentity=first,candidateOnly=True,releaseAuthority=False))
        ms=exclusive(stage,MARK,marker) 
        recheck(set(FILES)|{MARK})
        need(leaf(stage,MARK,4096)==(marker,ms))
        if actual:
            current=scan(reg,a["registryPath"],a["registryIdentity"],a["lockStamp"],a["genesisSha256"])
            active_claim(b,current,claim);need(current["snapshotSha256"]==state["snapshotSha256"])
            need(actual_runtime(a,obs["runtime-manifest.json"][0])==(runtime,runtime_pins) and actual_custody(a,b,obs["archive-custody.json"][0])==custody_stamp)
            return dict(schema="usct.private-compact-actual-child-gate/v1",claimSha256=cid,markerSha256=digest(marker),ownerApprovalSha256=approval_sha,
              stagePath=stage_path,stageIdentity=first,outputDirectory=b["outputDirectory"],recipeSha256=b["recipeSha256"],sourceInventorySha256=b["sourceInventorySha256"],
              rawInventorySha256=b["rawInventorySha256"],acceptedPathsSha256=b["accepted"]["pathRosterSha256"],acceptedRef=b["accepted"]["ref"],acceptedTree=b["accepted"]["tree"],acceptedRepository=b["acceptedRepository"],
              archivePath=b["archivePath"],archiveStamp=b["archiveStamp"],generatedAt=b["generatedAt"],runtimeManifestSha256=runtime_sha,
              actualReadAuthorized=False,candidateOnly=True,releaseAuthority=False)
        return dict(schema="usct.private-compact-invented-child-gate/v1",claimSha256=cid,markerSha256=digest(marker),
           ownerApprovalSha256=approval_sha,actualReadAuthorized=False,candidateOnly=True,releaseAuthority=False)
    finally:
        for fd in (lock,reg,stage):
            if fd is not None:os.close(fd)

def invented_child_gate(stage_path,approval_sha):
    return _child_gate(stage_path,approval_sha,False)
def actual_child_gate(stage_path,approval_sha,runtime_sha):
    need(hexpin(runtime_sha));return _child_gate(stage_path,approval_sha,True,runtime_sha)

def main():
    try:
        if len(sys.argv)==4 and sys.argv[1]=="--invented":result=invented_child_gate(sys.argv[2],sys.argv[3])
        elif len(sys.argv)==5 and sys.argv[1]=="--actual":result=actual_child_gate(sys.argv[2],sys.argv[3],sys.argv[4])
        else:need(False)
        sys.stdout.buffer.write(wire(result))
        return 0
    except Exception:
        print("private compact child held",file=sys.stderr);return 31
if __name__=="__main__":sys.exit(main())
