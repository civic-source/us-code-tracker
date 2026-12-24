"""Public CI seed for an unissued private report-only hosted audit.

No real source, credentials, artifact upload, accepted data checkout or dispatch.
The intended real scope remains refused until a separate reviewed runner/profile.
"""
import hashlib,json,os,pathlib,re,resource,shutil,signal,stat,subprocess,sys,tempfile,time,unicodedata
P=pathlib.Path
POLICY_SHA="001c9a36928635c4a2b21b4721411895c3cf20edcfd59b3cd9ae7c46808dfc62"
REPO=P(__file__).resolve().parents[2]
def need(ok):
    if not ok:raise ValueError("hosted seed held")
def sha(raw):return hashlib.sha256(raw).hexdigest()
def validate_policy(raw):
    need(len(raw)==2032 and sha(raw)==POLICY_SHA)
    p=json.loads(raw)
    need(p["schema"]=="usct.private-hosted-title-audit-policy/v1" and p["scope"]=="t7-proposed" and p["actualRunAuthorized"] is False and p["candidateOnly"] is True and p["releaseAuthority"] is False)
    need(p["member"]["title"]=="7" and p["member"]["name"]=="usc07.xml" and p["prior"]["historyReviewed"] is False)
    for k in ("reviewedCommit","reviewedRecipeSha256","reviewedNodeVersion","reviewedPythonVersion","reviewedUnicodeVersion","reviewedHostedSeedReceiptSha256","externalScopeReviewSha256"):
        need(k in p and p[k] is None)
    return p
def gate(policy,scope):
    need(policy["actualRunAuthorized"] is False and scope=="invented")
def clean_env():
    # Only ordinary source-free runtime environment. No token or checkout creds.
    return {"PATH":os.environ["PATH"],"HOME":os.environ["HOME"],"LANG":"C.UTF-8",
            "TSX_DISABLE_CACHE":"1","CI":"true","GIT_CONFIG_NOSYSTEM":"1","GIT_CONFIG_GLOBAL":"/dev/null",
            "GIT_NO_LAZY_FETCH":"1","GIT_OPTIONAL_LOCKS":"0"}
def capacity(root,policy):
    need(shutil.disk_usage(root).free>=policy["limits"]["startFreeBytes"])
    kb=int(next(x for x in P("/proc/meminfo").read_text().splitlines() if x.startswith("MemAvailable:")).split()[1])
    need(kb>=3500000)
    return {"diskAvailableBytes":shutil.disk_usage(root).free,"memAvailableKiB":kb}
def hard_file_limit(cap):
    def apply():
        resource.setrlimit(resource.RLIMIT_FSIZE,(cap,cap))
        resource.setrlimit(resource.RLIMIT_CORE,(0,0))
    return apply
def fixed_capture(argv,env,cap,timeout):
    """Trusted fixed source-free command. Bound each capture file in child,
    then require true direct0 and independently bounded final bytes. No
    successful receipt on timeout/nonzero; hosted outer job owns failure."""
    need(type(cap) is int and 0<cap<=2*1024**2)
    with tempfile.TemporaryFile() as out,tempfile.TemporaryFile() as err:
        p=subprocess.run(argv,cwd=REPO,env=env,stdin=subprocess.DEVNULL,stdout=out,stderr=err,
                         timeout=timeout,preexec_fn=hard_file_limit(cap),check=False)
        need(p.returncode==0)
        streams=[]
        for f in (out,err):
            n=os.fstat(f.fileno()).st_size;need(n<cap);f.seek(0);raw=f.read(cap+1)
            need(len(raw)==n);streams.append(raw)
        return tuple(streams)
def read_output(path,cap):
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
    try:
        s=os.fstat(fd)
        stamp=lambda x:(x.st_dev,x.st_ino,x.st_mode,x.st_uid,x.st_gid,x.st_nlink,x.st_size,x.st_mtime_ns,x.st_ctime_ns)
        need(stat.S_ISREG(s.st_mode) and s.st_nlink==1 and s.st_uid==os.geteuid() and s.st_size<cap)
        h=hashlib.sha256();n=0
        while True:
            b=os.read(fd,65536)
            if not b:break
            n+=len(b);need(n<=cap);h.update(b)
        need(n==s.st_size and stamp(s)==stamp(os.fstat(fd))==stamp(path.lstat()))
        return {"bytes":n,"sha256":h.hexdigest()}
    finally:os.close(fd)
def seed(policy):
    limits=policy["limits"];env=clean_env();root=P(tempfile.mkdtemp(prefix="invented-hosted-title-"))
    cap=capacity(root,policy);start=time.monotonic()
    node,node_err=fixed_capture(["node","--version"],env,4096,10)
    need(node.strip()==b"v24.24.0" and not node_err)
    commit,commit_err=fixed_capture(["git","rev-parse","HEAD"],env,4096,10)
    need(not commit_err and re.fullmatch(b"[a-f0-9]{40}\\n",commit) and commit.decode().strip()==os.environ["GITHUB_SHA"])
    version=".".join(map(str,sys.version_info[:3]))
    js="import {sourceAuditRecipe} from \"./scripts/lib/source-audit-recipe.ts\";const i=JSON.parse(process.argv[1]);const r=await sourceAuditRecipe(i,true,true,true,\"selected-stream-file/v1\",\"prepared-source-title/v1\",\"sharded-title-report/v2\");console.log(JSON.stringify(r));"
    recipe_raw,recipe_err=fixed_capture(["node","--import","tsx","--input-type=module","-e",js,json.dumps({"pythonRuntimeVersion":version,"normalizationUnicodeVersion":unicodedata.unidata_version})],env,65536,30)
    need(not recipe_err)
    recipe=json.loads(recipe_raw);need(re.fullmatch("[a-f0-9]{64}",recipe["sha256"]) and recipe["nodeVersion"]=="v24.24.0" and recipe["pythonVersion"]==version and recipe["unicodeVersion"]==unicodedata.unidata_version and recipe["reportProfile"]=="sharded-title-report/v2")
    # Existing real signed invented CLI exercises old/once/sharded/Git-window and
    # independent directory codec without a real source or accepted data repo.
    argv=["pnpm","exec","vitest","run","scripts/__tests__/source-audit-title-witness.test.ts","scripts/__tests__/source-audit-sharded-report.test.ts"]
    out=root/"stdout";err=root/"stderr"
    with out.open("xb") as f,err.open("xb") as e:
        p=subprocess.Popen(argv,cwd=REPO,env=env,stdin=subprocess.DEVNULL,stdout=f,stderr=e,start_new_session=True,preexec_fn=hard_file_limit(limits["stdoutBytes"]))
        reason=None;peak=0;drained=False
        try:
            while True:
                elapsed=time.monotonic()-start
                if elapsed>limits["wallSeconds"]:reason="wall-cap";break
                stats,stats_err=fixed_capture(["ps","-o","pid=,pgid=,rss=","-e"],env,2*1024**2,3)
                need(not stats_err)
                members={}
                for line in stats.decode("ascii").splitlines():
                    pid,pgid,rss=map(int,line.split())
                    if pgid==p.pid:members[pid]=rss
                need(os.getpgid(p.pid)==p.pid and os.getsid(p.pid)==p.pid and p.pid in members)
                peak=max(peak,sum(members.values()))
                if peak>limits["sampledRssKiB"]:reason="rss-cap";break
                if shutil.disk_usage(root).free<limits["reserveBytes"]:reason="disk-reserve";break
                if os.fstat(f.fileno()).st_size>limits["stdoutBytes"] or os.fstat(e.fileno()).st_size>limits["stderrBytes"]:reason="output-cap";break
                done=os.waitid(os.P_PID,p.pid,os.WEXITED|os.WNOHANG|os.WNOWAIT)
                if done is not None and done.si_pid==p.pid:
                    final,final_err=fixed_capture(["ps","-o","pid=,pgid=,rss=","-e"],env,2*1024**2,3)
                    need(not final_err)
                    final_members={pid:rss for pid,pgid,rss in (map(int,line.split()) for line in final.decode("ascii").splitlines()) if pgid==p.pid}
                    peak=max(peak,sum(final_members.values()))
                    if set(final_members)!={p.pid}:reason="residual-group";break
                    if peak>limits["sampledRssKiB"] or time.monotonic()-start>limits["wallSeconds"]:reason="final-resource-cap";break
                    if os.fstat(f.fileno()).st_size>limits["stdoutBytes"] or os.fstat(e.fileno()).st_size>limits["stderrBytes"]:reason="output-cap";break
                    drained=True;break
                time.sleep(.1)
        except Exception:reason="ownership-or-sampling-held"
        if not drained:
            # Never signal after direct wait. Fresh hosted job is outer boundary.
            try:
                if os.getpgid(p.pid)==p.pid and os.getsid(p.pid)==p.pid:os.killpg(p.pid,signal.SIGKILL)
                else:os.kill(p.pid,signal.SIGKILL)
            except OSError:pass
        rc=p.wait(timeout=5)
    # Hard per-file 2MiB RLIMIT applies to this invented child and descendants;
    # stderr 4KiB and groupRSS are sampled and final-checked, not hard limits.
    # Failed group drain has no success receipt; hosted job is outer teardown.
    need(drained and reason is None and rc==0)
    stdout=read_output(out,limits["stdoutBytes"]);stderr=read_output(err,limits["stderrBytes"])
    receipt={"schema":"usct.private-hosted-title-audit-seed/v1","inventedOnly":True,"candidateOnly":True,"releaseAuthority":False,
        "trueDirectExit":rc,"observedGroupDrained":drained,"elapsedMs":round((time.monotonic()-start)*1000),"peakSampledGroupRssKiB":peak,
        "nodeVersion":node.decode().strip(),"pythonVersion":".".join(map(str,sys.version_info[:3])),"unicodeVersion":unicodedata.unidata_version,
        "policySha256":POLICY_SHA,"commit":os.environ["GITHUB_SHA"],"capacity":cap,"recipeSha256":recipe["sha256"],"recipeRawSha256":sha(recipe_raw),"dependencyLockSha256":recipe["files"]["pnpm-lock.yaml"],"compilerDistributions":recipe["compilerDistributions"],
        "stdout":stdout,"stderr":stderr,"fileSizeHardCapBytes":limits["stdoutBytes"],"stderrSampledAndFinalCapBytes":limits["stderrBytes"]}
    print(json.dumps(receipt,separators=(",",":"),sort_keys=True))
def main():
    need(len(sys.argv)==2 and sys.argv[1] in ("--gate","--seed"))
    need(os.environ.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and os.environ.get("GITHUB_REF")=="refs/heads/main" and os.environ.get("GITHUB_RUN_ATTEMPT")=="1" and os.environ.get("GITHUB_REPOSITORY")=="civic-source/us-code-tracker")
    raw=(REPO/"scripts/python/private_hosted_title_audit_policy.json").read_bytes()
    policy=validate_policy(raw);gate(policy,os.environ.get("SELECTED_SCOPE"))
    if sys.argv[1]=="--seed":seed(policy)
if __name__=="__main__":
    try:main()
    except Exception:sys.exit("hosted private diagnostic held")
