"""Invented-only harness for the private derived collector.
Portable --alias-tests-only checks invented alias and zero-dependency guards.
Full managed fixtures require external runtime/fixture closure review; this
harness must never read a retained source or archive.
"""
import argparse,copy,hashlib,importlib.util,json,os,re,stat,subprocess,sys,tempfile,unittest,shutil
from pathlib import Path
PYTHON="/usr/bin/python3.13"
NODE="/opt/codex/runtimes/codex-primary-runtime/dependencies/node/bin/node"
PY_SHA="889c603f0d17cb54060951bcf4c4f9b8c9ebd9e52b392c70209bbb9755d797d9"
NODE_SHA="564f3d4289b0ce68b048c6ec3555e7b37154ff4419409c7f1319ab211609d9cd"
HELPER_SHA="1e7fa3a6640743f4c95fe3fa4b42b764b8664bddc2779b1f1324b52d61de699e"
COLLECTOR_V24="69e844aba50b1f95feafa4b4082fcfe1968c7181313fef36792aa4fc354898da"
FIXTURE_SHA="5c83460ec994404f9778840e63d8860128f1094182149b459a225466ccef7341"
DRIVER_SHA="3e404bd42cd3e66f186a929dc676f8781748b27cee183a53bd874eb84e039af1"
FLAGS=("censusAuthority","roleAuthority","routeAuthority","searchAuthority","releaseAuthority")
CAP=65536
def need(ok):
    if not ok:raise ValueError("invented collector test held")
def H(b):return hashlib.sha256(b).hexdigest()
def wire(x):return json.dumps(x,sort_keys=True,separators=(",",":"),allow_nan=False).encode()+b"\n"
def ident(s):return [s.st_dev,s.st_ino,s.st_mode,s.st_uid,s.st_gid]
def stamp(s):return ident(s)+[s.st_nlink,s.st_size,s.st_mtime_ns,s.st_ctime_ns]
def raw(path,cap=1048576):
    path=str(path);need(path==os.path.realpath(path))
    fd=os.open(path,os.O_RDONLY|os.O_CLOEXEC|os.O_NOFOLLOW|os.O_NONBLOCK)
    try:
        st=os.fstat(fd);need(stat.S_ISREG(st.st_mode) and 0<=st.st_size<=cap)
        b=os.pread(fd,st.st_size+1,0)
        need(len(b)==st.st_size and not os.pread(fd,1,st.st_size) and stamp(st)==stamp(os.fstat(fd))==stamp(os.lstat(path)))
        return b,stamp(st)
    finally:os.close(fd)
def pin(path,cap=1048576):
    b,st=raw(path,cap);return [len(b),H(b),st]
def strict(path,sha,cap=1048576):
    b,_=raw(path,cap);need(H(b)==sha);return b
def put(path,b):
    fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW|os.O_CLOEXEC,0o400)
    try:
        need(os.write(fd,b)==len(b));os.fsync(fd)
    finally:os.close(fd)
def load(path,name,sha):
    # Verify exact reviewed bytes before executing even the test helper.
    b=strict(path,sha)
    spec=importlib.util.spec_from_file_location(name,path);need(spec is not None)
    m=importlib.util.module_from_spec(spec);sys.modules[name]=m
    exec(compile(b,str(path),"exec",dont_inherit=True),m.__dict__)
    return m
def runtime(manifest,pinsha,collector,collector_sha,helper,loader):
    b,st=raw(manifest);need(H(b)==pinsha)
    m=json.loads(b);need(wire(m)==b and m["schema"]=="usct.private-derived-runtime-manifest/v2")
    for p,h in ((PYTHON,PY_SHA),(NODE,NODE_SHA),(str(collector),collector_sha),(str(helper),HELPER_SHA)):
        need(m["files"][p][1]==h and pin(p,128*1024*1024)==m["files"][p])
    need(pin(loader,128*1024*1024)==m["files"][loader])
    # All exact approved real paths are verified by collector pre/post; root
    # independently verifies manifest discovery and loader reachability first.
    return [str(manifest),len(b),H(b),st],m
def stagepins(stage):
    files={};dirs={}
    for path,children,names in os.walk(stage,followlinks=False):
        current=Path(path);need(not current.is_symlink())
        current.chmod(0o700)
        for n in names:
            f=current/n;need(f.is_file() and not f.is_symlink());f.chmod(0o400)
        for n in children:need(not (current/n).is_symlink())
    for path,children,names in os.walk(stage,followlinks=False):
        current=Path(path);dirs[str(current.relative_to(stage))]=stamp(current.lstat())
        for n in names:
            f=current/n;files[str(f.relative_to(stage))]=pin(f,2097152)
    return files,dirs
def invocation(collector,approval,approval_sha,opt):
    # Actual true outer process status comes only from subprocess wait.
    # Timeout/nonzero/missing streams evidence is never accepted.
    p=subprocess.run([PYTHON,"-ISBO" if opt else "-ISB",str(collector),str(approval),approval_sha],
        cwd="/",env={"PATH":"/usr/bin:/bin","LC_ALL":"C.UTF-8"},stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=90,check=False)
    return p.returncode,len(p.stdout),len(p.stderr)
CAPTURE_NAMES={"attempt.json","ready.json","worker-start.json","worker-exit.json","worker-streams.json",
           "private-worker-packet.json","wrapper-exit.json","wrapper-streams.json","terminal.json"}
DISPOSITIONS={"returned","spawn-held","ownership-held","signal-held","deadline-held","readiness-held"}
PHASES={"matched","derived-worker-held"}
def capture_diagnostic(out):
    names={x.name for x in out.iterdir()};expected={}
    for name in sorted(CAPTURE_NAMES&names):
        st=(out/name).lstat()
        expected[name]={"bytes":st.st_size,"regular":stat.S_ISREG(st.st_mode)}
    result={"capture":expected,"unexpectedLeaves":len(names-CAPTURE_NAMES)}
    for name,key,allowed in (("worker-exit.json","workerExit",DISPOSITIONS),("wrapper-exit.json","wrapperExit",DISPOSITIONS)):
        if name in names:
            try:
                b,_=raw(out/name,1024);v=json.loads(b)
                if (wire(v)==b and set(v)=={"returncode","disposition"} and v["disposition"] in allowed and
                    (v["returncode"] is None or type(v["returncode"]) is int and -255<=v["returncode"]<=255)):
                    result[key]=v
                else:result[key]="invalid"
            except Exception:result[key]="invalid"
    if "terminal.json" in names:
        try:
            b,_=raw(out/"terminal.json",16384);v=json.loads(b)
            result["terminalPhase"]=v["phase"] if wire(v)==b and v["phase"] in PHASES else "invalid"
        except Exception:result["terminalPhase"]="invalid"
    return result
def diagnostic(case,root,out,result):
    print(json.dumps({"case":case,"inventedStage":str(root),"outerExit":result[0],"stdoutBytes":result[1],
          "stderrBytes":result[2],**capture_diagnostic(out)},sort_keys=True),flush=True)
def postflight(out,code,expected_count):
    term=json.loads((out/"terminal.json").read_bytes())
    need(term["phase"]==("matched" if code==0 else "derived-worker-held") and all(term[k] is False for k in FLAGS))
    names={"attempt.json","ready.json","worker-start.json","worker-exit.json","worker-streams.json",
           "private-worker-packet.json","wrapper-exit.json","wrapper-streams.json"}
    need(set(term["capturePins"])==names and {x.name for x in out.iterdir()}==names|{"terminal.json"})
    for name,expected in term["capturePins"].items():need(pin(out/name,CAP)==expected)
    ready=json.loads((out/"ready.json").read_bytes());start=json.loads((out/"worker-start.json").read_bytes())
    need(start["readySha256"]==H((out/"ready.json").read_bytes()) and ready["approvalSha256"]==term["approvalSha256"])
    need((out/"wrapper-exit.json").read_bytes()==(out/"worker-exit.json").read_bytes()==wire({"returncode":code,"disposition":"returned"}))
    packet=json.loads((out/"private-worker-packet.json").read_bytes())
    if code==0:need(len(packet["result"]["matched"])==expected_count)
    else:need(packet["phase"]=="derived-envelope-held" and "result" not in packet)
    return len((out/"private-worker-packet.json").read_bytes())

def alias_cases(collector,collector_sha):
    m=load(collector,"collector_alias_test",collector_sha)
    def refusal(fn):
        try:fn()
        except (Exception,KeyboardInterrupt):return
        need(False)
    with tempfile.TemporaryDirectory(prefix="invented-alias-") as tmp:
        root=Path(tmp).resolve();stdlib=root/"stdlib";native=root/"native";stdlib.mkdir();native.mkdir()
        regular=native/"real.so";put(regular,b"invented-regular")
        intermediate=native/"real.so.1";intermediate.symlink_to("real.so")
        first=stdlib/"a.so";first.symlink_to("../native/real.so.1")
        second=stdlib/"b.so";second.symlink_to("../native/real.so")
        files={str(regular):pin(regular)}
        aliases={str(p):[os.readlink(p),str(regular),stamp(p.lstat())] for p in (first,second,intermediate)}
        roster=sorted(map(str,(first,second)))
        expected={k:v[2] for k,v in aliases.items()}
        need(m.alias_snapshot(aliases,roster,files)==expected)
        need(m.stable_runtime_file(str(regular),files[str(regular)])==files[str(regular)][2])
        wrong=copy.deepcopy(aliases);del wrong[str(intermediate)];refusal(lambda:m.alias_snapshot(wrong,roster,files))
        wrong=copy.deepcopy(aliases);wrong[str(first)][0]="../native/real.so";refusal(lambda:m.alias_snapshot(wrong,roster,files))
        refusal(lambda:m.alias_snapshot(aliases,[str(first)],files))
        rogue=stdlib/"extra";rogue.symlink_to("../native/real.so")
        extra=copy.deepcopy(aliases);extra[str(rogue)]=[os.readlink(rogue),str(regular),stamp(rogue.lstat())]
        refusal(lambda:m.alias_snapshot(extra,roster,files))
        # Directory symlink in a literal target's parent is never traversed.
        link=root/"dir-link";link.symlink_to("native",target_is_directory=True)
        unsafe=stdlib/"unsafe";unsafe.symlink_to("../dir-link/real.so")
        bad=copy.deepcopy(aliases);bad[str(unsafe)]=[os.readlink(unsafe),str(regular),stamp(unsafe.lstat())]
        # Even a coherently pinned apparent path may not traverse a directory alias.
        false_files=dict(files);false_files[str(link/"real.so")]=files[str(regular)]
        refusal(lambda:m.alias_snapshot(bad,sorted(roster+[str(unsafe)]),false_files))
        # A symlink component erased by lexical ".." must still be rejected,
        # even when actual realpath and lexically normalized path both agree
        # with the exact approved final regular file.
        erased=stdlib/"erased";erased.symlink_to("../dir-link/../native/real.so")
        need(os.path.realpath(erased,strict=True)==str(regular) and
             os.path.normpath(os.path.join(str(stdlib),os.readlink(erased)))==str(regular))
        bad=copy.deepcopy(aliases);bad[str(erased)]=[os.readlink(erased),str(regular),stamp(erased.lstat())]
        refusal(lambda:m.alias_snapshot(bad,sorted(roster+[str(erased)]),files))
        # Coherently listed broken or looping chains still fail closed.
        broken=stdlib/"broken";broken.symlink_to("../native/missing.so")
        missing=native/"missing.so";bad=copy.deepcopy(aliases)
        bad[str(broken)]=[os.readlink(broken),str(missing),stamp(broken.lstat())]
        false_files=dict(files);false_files[str(missing)]=files[str(regular)]
        refusal(lambda:m.alias_snapshot(bad,sorted(roster+[str(broken)]),false_files))
        loop1=stdlib/"loop1";loop2=stdlib/"loop2";loop1.symlink_to("loop2");loop2.symlink_to("loop1")
        bad=copy.deepcopy(aliases)
        for p in (loop1,loop2):bad[str(p)]=[os.readlink(p),str(regular),stamp(p.lstat())]
        refusal(lambda:m.alias_snapshot(bad,sorted(roster+[str(loop1),str(loop2)]),files))
        first.unlink();first.symlink_to("../native/real.so.1")
        refusal(lambda:m.alias_snapshot(aliases,roster,files))
        regular.chmod(0o600);regular.chmod(0o400)
        refusal(lambda:m.stable_runtime_file(str(regular),files[str(regular)]))
        fresh=pin(regular);regular.chmod(0o600);regular.write_bytes(b"invented-changed");regular.chmod(0o400)
        refusal(lambda:m.stable_runtime_file(str(regular),fresh))
        print(json.dumps({"case":"approved-alias-chain","positive":1,"refused":11}))
def zero_cases(collector,collector_sha):
    m=load(collector,"collector_zero_test",collector_sha)
    def refusal(fn):
        try:fn()
        except (Exception,KeyboardInterrupt):return
        need(False)
    with tempfile.TemporaryDirectory(prefix="invented-zero-dep-") as tmp:
        root=Path(tmp).resolve()
        dep=root/m.ZERO_DEPENDENCY;dep.parent.mkdir(parents=True)
        put(dep,b"");put(root/"control.json",b"invented-nonempty")
        files,dirs=stagepins(root)
        need(files[m.ZERO_DEPENDENCY][:2]==[0,m.EMPTY_SHA])
        need(m.snapshot(str(root),files,dirs)[0][m.ZERO_DEPENDENCY]==files[m.ZERO_DEPENDENCY][2])
        wrong=copy.deepcopy(files);wrong[m.ZERO_DEPENDENCY][1]="0"*64
        refusal(lambda:m.snapshot(str(root),wrong,dirs))
        wrong=copy.deepcopy(files);wrong[m.ZERO_DEPENDENCY][2][-1]+=1
        refusal(lambda:m.snapshot(str(root),wrong,dirs))
        # Coherently approved empty control, not the dependency exception.
        control=root/"control.json";control.chmod(0o600);control.write_bytes(b"");control.chmod(0o400)
        bad,dirs_bad=stagepins(root);refusal(lambda:m.snapshot(str(root),bad,dirs_bad))
        control.chmod(0o600);control.write_bytes(b"invented-nonempty");control.chmod(0o400)
        # A zero-width file omitted from or included in the manifest must hold
        # unless its relative path is the exact independently approved leaf.
        extra=dep.parent/"extra.js";put(extra,b"")
        bad,dirs_bad=stagepins(root);refusal(lambda:m.snapshot(str(root),bad,dirs_bad))
        del bad[str(extra.relative_to(root))];refusal(lambda:m.snapshot(str(root),bad,dirs_bad))
        extra.unlink()
        files,dirs=stagepins(root)
        zero_pin=files[m.ZERO_DEPENDENCY];dep.unlink();dep.symlink_to("control.json")
        fd=os.open(dep.parent,os.O_RDONLY|os.O_DIRECTORY|os.O_CLOEXEC|os.O_NOFOLLOW)
        try:refusal(lambda:m.zero_dependency(fd,dep.name,m.ZERO_DEPENDENCY,zero_pin))
        finally:os.close(fd)
        print(json.dumps({"case":"exact-approved-zero-dependency","positive":1,"refused":6}))
def main(a):
    collector=Path(a.collector).resolve(strict=True);helper=collector.parent/"private_restored_batch_runner.py"
    strict(collector,a.collector_sha);strict(helper,HELPER_SHA)
    need(a.collector_sha==COLLECTOR_V24)
    alias_cases(collector,a.collector_sha)
    zero_cases(collector,a.collector_sha)
    if a.alias_tests_only:return
    fixture_dir=Path(a.fixture).resolve(strict=True);need(fixture_dir.is_dir())
    runtime_spec,m=runtime(Path(a.runtime_manifest),a.runtime_sha,collector,a.collector_sha,helper,a.loader)
    load(helper,"private_restored_batch_runner",HELPER_SHA)
    fixture=load(fixture_dir/"private_derived_ready_node_invented.py","invented_fixture",FIXTURE_SHA)
    strict(fixture_dir/"derived-driver.mjs",DRIVER_SHA)
    need(re.fullmatch("[a-f0-9]{64}",a.runtime_review_sha))
    for case,code,count in (("two",0,2),("six",0,6),("finite",31,2),("stage-drift",0,2),("runtime-drift",0,2)):
        with tempfile.TemporaryDirectory(prefix="invented-derived-collector-",delete=False) as tmp:
            root=Path(tmp);stage=root/"stage";out=root/"capture";stage.mkdir(mode=0o700);out.mkdir(mode=0o700)
            fixture.make_fixture(stage,code,count)
            (stage/"derived-driver.mjs").rename(stage/"private-retained-notes-derived-driver.mjs")
            files,dirs=stagepins(stage)
            approval=dict(schema="usct.private-derived-collector-approval/v2",stage=[str(stage),ident(stage.lstat())],
                capture=[str(out),ident(out.lstat())],files=files,dirs=dirs,controlSha256=files["control.json"][1],
                python=[PYTHON,PY_SHA],node=[NODE,NODE_SHA],unshare=["/usr/bin/unshare",m["files"]["/usr/bin/unshare"][1]],
                collector=[str(collector),a.collector_sha],helper=[str(helper),HELPER_SHA],loader=[a.loader,m["files"][a.loader][1]],
                driverSha256=DRIVER_SHA,runtimeManifest=runtime_spec,runtimeReviewSha256=a.runtime_review_sha)
            if case=="runtime-drift":
                # Coherently repin only an invented manifest copy with wrong
                # helper stamp. Do not mutate real runtime or shared file.
                drift=copy.deepcopy(m);drift["files"][str(helper)][2][-1]+=1
                manifest=root/"runtime-drift.json";put(manifest,wire(drift))
                approval["runtimeManifest"]=[str(manifest),*pin(manifest)]
            approval_path=root/"approval.json";b=wire(approval);need(len(b)<=CAP);put(approval_path,b)
            if case=="stage-drift":
                f=stage/"control.json";f.chmod(0o600);f.chmod(0o400)
            try:result=invocation(collector,approval_path,H(b),a.optimized)
            except subprocess.TimeoutExpired as error:
                diagnostic(case,root,out,(None,len(error.stdout or b""),len(error.stderr or b"")));need(False)
            diagnostic(case,root,out,result)
            if case in ("stage-drift","runtime-drift"):
                need(result[0]!=0 and not list(out.iterdir()))
                print(json.dumps({"case":case,"trueExit":result[0],"captureEmpty":True}));shutil.rmtree(root);continue
            need(result==(code,0,0))
            width=postflight(out,code,count)
            retry=invocation(collector,approval_path,H(b),a.optimized)
            need(retry[0]!=0 and postflight(out,code,count)==width)
            print(json.dumps({"case":case,"trueExit":result[0],"packetBytes":width,"repeatHeld":True}))
            if case=="two":
                collector_module=load(collector,"collector_pure_test",a.collector_sha)
                def j(name):return json.loads((stage/name).read_bytes())
                packet=json.loads((out/"private-worker-packet.json").read_bytes())
                def classify(x):return collector_module.classify(json.dumps(x,ensure_ascii=False,sort_keys=True,separators=(",",":"),allow_nan=False).encode(),j("control.json"),files["control.json"][1],0,
                    j("et-receipt.json"),j("expected.json"),j("scopes.json"))
                need(classify(packet)=="matched")
                def refused(fn):
                    try:fn()
                    except (Exception,KeyboardInterrupt):return
                    need(False)
                wrong=copy.deepcopy(packet);wrong["result"]["independentRows"][0]["phase"]="neutral-ast-notes-absent"
                refused(lambda:classify(wrong))
                for key in ("identifier","edition","memberSha256","frameSha256","owner","scopeSha256","ownerOrdinal","wrapperSlot"):
                    wrong=copy.deepcopy(packet);binding=wrong["result"]["matched"][0]["binding"]
                    binding[key]=True if key in ("ownerOrdinal","wrapperSlot") else "f"*64
                    refused(lambda:classify(wrong))
                print(json.dumps({"case":"coherent-classify-negatives","refused":9}))
                # Exact capture roster negative checks; no second execution.
                extra=out/"unlisted.json";put(extra,b"invented")
                refused(lambda:postflight(out,0,count));extra.unlink()
                moved=out/"worker-streams.json";quarantine=root/"invented-missing";moved.rename(quarantine)
                refused(lambda:postflight(out,0,count));quarantine.rename(moved)
                # Pure pending/latch checkpoint test; do not claim a real
                # outer late STOP from this unit check.
                collector_module.latch(15,None);need(not collector_module.running())
                print(json.dumps({"case":"capture-roster-and-stop-latch","refused":3}))
            shutil.rmtree(root)
if __name__=="__main__":
    p=argparse.ArgumentParser()
    for k in ("collector","collector-sha"):p.add_argument("--"+k,required=True)
    p.add_argument("--fixture")
    for k in ("runtime-manifest","runtime-sha","runtime-review-sha","loader"):p.add_argument("--"+k)
    p.add_argument("--optimized",action="store_true");p.add_argument("--alias-tests-only",action="store_true")
    try:main(p.parse_args())
    except (Exception,KeyboardInterrupt):
        print(json.dumps({"case":"invented-harness-held"}),flush=True);raise SystemExit(1) from None
