"""UNISSUED private derived collector draft. Source-free review required.
No default caller; only previously independently reviewed derived frame inputs.
Outer parent true returncode remains a mandatory external acceptance condition.
"""
import os,sys,select,time,json,signal,resource,stat,re
from pathlib import Path
# Isolated -ISB/-ISBO intentionally excludes the script directory. Bind the
# single reviewed sibling as exact bytes, not a broad sys.path prepend or
# ambient module lookup. The external launcher must independently pin this
# collector and helper before starting Python; this check repeats inside PID1.
import hashlib,types
def _load_reviewed_helper():
    if not (sys.flags.isolated and sys.flags.no_site and sys.flags.dont_write_bytecode):
        raise SystemExit(31)
    path=os.path.join(os.path.dirname(os.path.realpath(__file__)),"private_restored_batch_runner.py")
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC|os.O_NONBLOCK)
    try:
        s=os.fstat(fd)
        def key(v):return (v.st_dev,v.st_ino,v.st_mode,v.st_uid,v.st_gid,v.st_nlink,v.st_size,v.st_mtime_ns,v.st_ctime_ns)
        if not (stat.S_ISREG(s.st_mode) and s.st_nlink==1 and 0<s.st_size<=32768 and
                stat.S_IMODE(s.st_mode) in (0o400,0o644)):
            raise SystemExit(31)
        b=os.pread(fd,s.st_size+1,0)
        if not (len(b)==s.st_size and not os.pread(fd,1,s.st_size) and
                hashlib.sha256(b).hexdigest()=="1e7fa3a6640743f4c95fe3fa4b42b764b8664bddc2779b1f1324b52d61de699e" and
                key(s)==key(os.fstat(fd))==key(os.lstat(path))):
            raise SystemExit(31)
    finally:os.close(fd)
    m=types.ModuleType("private_restored_batch_runner");m.__file__=path
    sys.modules[m.__name__]=m
    exec(compile(b,path,"exec",dont_inherit=True),m.__dict__)
try:_load_reviewed_helper()
except (Exception,KeyboardInterrupt):raise SystemExit(31) from None
from private_restored_batch_runner import (process,isolated,ns,separated,wire,sha,obj,memfd,fromseal,
    exclusive,exact_dir,ident,stamp,leaf,runtime_pin)
CAP=4096
STOP=[]
STOP_SIGNALS={signal.SIGINT,signal.SIGTERM}
def latch(sig,_frame):STOP.append(sig)
def running():return not STOP and not (signal.sigpending()&STOP_SIGNALS)
NODE_AS=1536*1024*1024
SCRIPT=os.path.realpath(__file__)
FLAGS=("censusAuthority","roleAuthority","routeAuthority","searchAuthority","releaseAuthority")
HEX=re.compile(r"[a-f0-9]{64}")
PHASES={"derived-control-held","derived-stage-leaf-held","derived-runtime-start-held","derived-join-held",
 "derived-result-envelope-held","derived-packet-held","derived-input-held","derived-envelope-held",
 "derived-frame-held","derived-ast-preimage-held","derived-survey-held","derived-dto-held"}
def need(v):
    if not v:raise ValueError("private-derived-held")
def bounded(fd,until):
    data=bytearray()
    while time.monotonic()<until:
        rem=until-time.monotonic()
        if not select.select([fd],[],[],max(0,rem))[0]:break
        x=os.read(fd,CAP+1-len(data))
        if not x:return bytes(data)
        data.extend(x);need(len(data)<=CAP)
    raise ValueError("private-derived-timeout")
def starttime(pid):
    raw=Path(f"/proc/{pid}/stat").read_text()
    return raw.rsplit(")",1)[1].split()[19]
def status_of(pid):
    status={}
    for line in Path(f"/proc/{pid}/status").read_text().splitlines():
        k,sep,v=line.partition(":")
        if sep and k in ("PPid","NSpid"):status[k]=v.split()
    return status
def direct_children(leader):
    # This kernel does not expose task/<pid>/children. The independent,
    # bounded proc status enumeration checks only parent PID metadata.
    pids=[n for n in os.listdir("/proc") if n.isascii() and n.isdigit()]
    need(len(pids)<=256)
    children=[]
    for n in pids:
        try:status=status_of(n)
        except FileNotFoundError:continue
        if status.get("PPid")==[str(leader)]:children.append(int(n))
    return sorted(children)
def observation(leader,inner,host):
    children=direct_children(leader);need(len(children)==1)
    kid=children[0];first=starttime(kid);status=status_of(kid)
    need(status["PPid"]==[str(leader)] and status["NSpid"][-1]=="1" and len(status["NSpid"])>=2)
    need(ns(str(kid))==inner and separated(inner,host))
    need(direct_children(leader)==[kid] and starttime(kid)==first and ns(str(kid))==inner)
    return dict(hostPid=kid,starttime=first,hostParentPid=leader,innerNS=inner)

def digest(x):return type(x) is str and HEX.fullmatch(x) is not None
def canonical(raw):
    value=json.loads(raw)
    need(type(value) is dict and json.dumps(value,ensure_ascii=False,sort_keys=True,separators=(",",":"),allow_nan=False).encode()==raw)
    return value
ZERO_DEPENDENCY="node_modules/fast-xml-parser/src/v6/Report.js"
EMPTY_SHA="e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
def zero_dependency(d,n,path,pin):
    # Only this independently approved dependency leaf may be empty.
    # Input controls, private frames and all other nonempty caps unchanged.
    need(path==ZERO_DEPENDENCY and type(pin) is list and len(pin)==3 and
         type(pin[0]) is int and pin[0]==0 and pin[1]==EMPTY_SHA)
    fd=os.open(n,os.O_RDONLY|os.O_CLOEXEC|os.O_NOFOLLOW|os.O_NONBLOCK,dir_fd=d)
    try:
        s=os.fstat(fd);before=stamp(s)
        need(stat.S_ISREG(s.st_mode) and stat.S_IMODE(s.st_mode)==0o400 and s.st_uid==os.geteuid() and
             s.st_nlink==1 and s.st_size==0 and wire(before)==wire(pin[2]) and not os.pread(fd,1,0) and
             before==stamp(os.fstat(fd))==stamp(os.stat(n,dir_fd=d,follow_symlinks=False)))
        return b"",before
    finally:os.close(fd)

def snapshot(stage,pins,approved_dirs):
    # Externally pinned exact regular leaves and directory paths; no symlinks.
    need(type(pins) is dict and 1<=len(pins)<=256)
    out={};dirs=set();directory_stamps={};total=0;files=0
    def walk_error(error):raise error
    for current,children,names,d in os.fwalk(stage,follow_symlinks=False,onerror=walk_error):
        st=os.fstat(d)
        need(stat.S_IMODE(st.st_mode)==0o700 and st.st_uid==os.geteuid())
        rel=os.path.relpath(current,stage)
        directory_stamps[rel]=stamp(st)
        if rel!=".":dirs.add(rel)
        need(len(dirs)<=64)
        for n in children:
            q=os.stat(n,dir_fd=d,follow_symlinks=False)
            need(stat.S_ISDIR(q.st_mode))
        for n in names:
            path=n if rel=="." else rel+"/"+n
            need(path in pins and path not in out)
            if type(pins[path]) is list and len(pins[path])==3 and type(pins[path][0]) is int and pins[path][0]==0:
                raw,st=zero_dependency(d,n,path,pins[path])
            else:raw,st=leaf(d,n,2097152)
            total+=len(raw);files+=1
            need(total<=8*1024*1024 and files<=256 and wire(pins[path])==wire([len(raw),sha(raw),st]))
            out[path]=st
    need(set(out)==set(pins))
    # The exact closure may have no extra empty directory.
    need(dirs=={str(p) for name in pins for p in Path(name).parents if str(p)!="."})
    need(wire(directory_stamps)==wire(approved_dirs))
    return out,directory_stamps
def stable_runtime_file(path,pin):
    need(type(path) is str and path.startswith("/") and path==os.path.realpath(path))
    need(type(pin) is list and len(pin)==3 and type(pin[0]) is int and 0<=pin[0]<=128*1024*1024 and digest(pin[1]))
    if pin[0]:
        st=runtime_pin(path,pin[1]);need(wire(st)==wire(pin[2]) and os.lstat(path).st_size==pin[0])
        return st
    fd=os.open(path,os.O_RDONLY|os.O_CLOEXEC|os.O_NOFOLLOW|os.O_NONBLOCK)
    try:
        st=os.fstat(fd);need(stat.S_ISREG(st.st_mode) and st.st_size==0 and sha(b"")==pin[1] and
             not os.read(fd,1) and wire(stamp(st))==wire(pin[2]) and stamp(st)==stamp(os.fstat(fd))==stamp(os.lstat(path)))
        return stamp(st)
    finally:os.close(fd)
def manifest_read(spec):
    path,width,pin,approved_stamp=spec
    need(type(width) is int and 0<width<=1048576 and digest(pin) and path==os.path.realpath(path))
    fd=os.open(os.path.dirname(path),os.O_RDONLY|os.O_DIRECTORY|os.O_CLOEXEC|os.O_NOFOLLOW)
    try:raw,st=leaf(fd,os.path.basename(path),1048576)
    finally:os.close(fd)
    need(len(raw)==width and sha(raw)==pin and wire(st)==wire(approved_stamp))
    return obj(raw),st
def alias_snapshot(aliases,stdlib_aliases,files):
    # Only explicitly approved alias leaves and approved final regular paths.
    # Walk the literal chain one hop at a time, never a directory alias.
    need(type(aliases) is dict and len(aliases)<=16 and type(stdlib_aliases) is list and
         len(stdlib_aliases)<=16 and stdlib_aliases==sorted(set(stdlib_aliases)))
    checked={}
    def literal_target(parent,literal):
        # Never collapse "."/".." across an unchecked directory component.
        # Follow no directory links, including a link later erased by "..".
        need(type(literal) is str and literal and not literal.endswith("/"))
        parts=literal.split("/")
        current="/" if literal.startswith("/") else parent
        for part in parts[:-1]:
            if part in ("","."):candidate=current
            elif part=="..":candidate=os.path.dirname(current)
            else:candidate=os.path.join(current,part)
            need(stat.S_ISDIR(os.lstat(candidate).st_mode) and os.path.realpath(candidate,strict=True)==candidate)
            current=candidate
        last=parts[-1];need(last not in ("",".",".."))
        return os.path.join(current,last)
    def resolve(path,chain):
        need(type(path) is str and path.startswith("/") and os.path.normpath(path)==path and
             os.path.realpath(os.path.dirname(path),strict=True)==os.path.dirname(path) and len(chain)<=8 and path not in chain)
        if path not in aliases:
            need(path in files and stat.S_ISREG(os.lstat(path).st_mode))
            return path
        approved=aliases[path]
        need(type(approved) is list and len(approved)==3 and type(approved[0]) is str and
             0<len(approved[0])<=4096 and type(approved[1]) is str and approved[1] in files)
        before=os.lstat(path)
        need(stat.S_ISLNK(before.st_mode) and wire(stamp(before))==wire(approved[2]))
        literal=os.readlink(path);need(literal==approved[0])
        target=literal_target(os.path.dirname(path),literal)
        need(target in aliases or target in files)
        final=resolve(target,chain+(path,))
        need(final==approved[1] and os.path.realpath(path,strict=True)==final and
             os.readlink(path)==literal and stamp(os.lstat(path))==stamp(before))
        checked[path]=stamp(before)
        return final
    for path in stdlib_aliases:need(path in aliases);resolve(path,())
    need(set(checked)==set(aliases))
    return checked

def snapshot_runtime(p):
    need(sys.executable==p["python"][0] and SCRIPT==p["collector"][0])
    need(os.path.realpath(__import__("private_restored_batch_runner").__file__)==p["helper"][0])
    m,manifest_stamp=manifest_read(p["runtimeManifest"])
    need(set(m)=={"schema","files","stdlibRoot","stdlibFiles","stdlibAliases","aliases","absentPaths"} and
         m["schema"]=="usct.private-derived-runtime-manifest/v2" and type(m["files"]) is dict and 1<=len(m["files"])<=4096)
    for k in ("python","node","unshare","collector","helper","loader"):
        path,pin=p[k];need(path in m["files"] and m["files"][path][1]==pin)
    # External reviewer binds complete dynamic-loader dependencies; also
    # enumerate actual isolated stdlib tree to detect new/importable leaves.
    root=m["stdlibRoot"];need(root==os.path.realpath(root) and root==os.path.realpath(os.path.dirname(os.__file__)))
    observed=[];alias_leaves=[];dirs={}
    def walk_error(error):raise error
    for current,children,names,fd in os.fwalk(root,follow_symlinks=False,onerror=walk_error):
        dirs[current]=stamp(os.fstat(fd));need(len(dirs)<=4096)
        for n in children:
            need(stat.S_ISDIR(os.stat(n,dir_fd=fd,follow_symlinks=False).st_mode))
        for n in names:
            st=os.stat(n,dir_fd=fd,follow_symlinks=False);path=os.path.join(current,n)
            if stat.S_ISLNK(st.st_mode):
                alias_leaves.append(path);need(len(alias_leaves)<=16 and path in m["aliases"])
            else:
                need(stat.S_ISREG(st.st_mode));observed.append(path);need(len(observed)<=4096)
    need(sorted(observed)==m["stdlibFiles"] and all(path in m["files"] for path in observed) and sorted(alias_leaves)==m["stdlibAliases"])
    aliases=alias_snapshot(m["aliases"],m["stdlibAliases"],m["files"])
    need(type(m["absentPaths"]) is list and len(m["absentPaths"])<=16 and
         all(type(path) is str and path.startswith("/") and not os.path.lexists(path) for path in m["absentPaths"]))
    values={path:stable_runtime_file(path,pin) for path,pin in sorted(m["files"].items())}
    need(running())
    need(alias_snapshot(m["aliases"],m["stdlibAliases"],m["files"])==aliases)
    return manifest_stamp,dirs,values,aliases
def wrapper(fd,write_ready,read_ack):
    p=obj(fromseal(fd,4096));os.close(fd)
    need(set(p)=={'hostNS','nonce','controlSha256','approvalSha256','capture','stage','node'})
    inner=isolated(p["hostNS"])
    for k,maxv in ((resource.RLIMIT_AS,NODE_AS),(resource.RLIMIT_CPU,10),(resource.RLIMIT_NOFILE,48),
                   (resource.RLIMIT_FSIZE,65536),(resource.RLIMIT_CORE,0)):
        old=resource.getrlimit(k)[1]
        if old>=0:maxv=min(maxv,old)
        resource.setrlimit(k,(maxv,maxv))
    ready=dict(schema="usct.private-derived-ready/v1",nonce=p["nonce"],controlSha256=p["controlSha256"],innerNS=inner)
    raw=wire(ready);need(os.write(write_ready,raw)==len(raw));os.close(write_ready)
    ack=obj(bounded(read_ack,time.monotonic()+2));os.close(read_ack)
    need(set(ack)=={"nonce","readySha256"} and ack["nonce"]==p["nonce"])
    out=exact_dir(*p["capture"])
    try:
        receipt,_=leaf(out,"ready.json",CAP);need(sha(receipt)==ack["readySha256"])
        observed=obj(receipt)
        need(observed["nonceSha256"]==sha(bytes.fromhex(p["nonce"])) and observed["innerNS"]==inner and observed["controlSha256"]==p["controlSha256"] and observed["approvalSha256"]==p["approvalSha256"] and observed["hostNS"]==p["hostNS"])
        exclusive(out,"worker-start.json",wire(dict(readySha256=sha(receipt),approvalSha256=p["approvalSha256"],candidateOnly=True)))
        so,se=memfd("derived-worker-out"),memfd("derived-worker-err")
        try:
            stage=p["stage"][0]
            result=process([p["node"][0],"--max-old-space-size=64","--max-semi-space-size=4","--permission",
                            "--allow-fs-read="+stage,os.path.join(stage,"private-retained-notes-derived-driver.mjs"),p["controlSha256"]],(),so,se,5)
            # Record observed return before inspecting stream or classifying.
            exclusive(out,"worker-exit.json",wire(result))
            size=os.fstat(so).st_size;err=os.fstat(se).st_size
            need(0<size<=65536 and err==0)
            data=os.pread(so,size+1,0);need(len(data)==size)
            exclusive(out,"worker-streams.json",wire(dict(stdoutBytes=size,stdoutSha256=sha(data),stderrBytes=err)))
            exclusive(out,"private-worker-packet.json",data)
            need(result["disposition"]=="returned" and result["returncode"] in (0,31))
        finally:os.close(so);os.close(se)
    finally:os.close(out)
    raise SystemExit(result["returncode"])
def run(p,out):
    host=ns();nonce=os.urandom(32).hex();control=p['controlSha256']
    p=dict(p,hostNS=host,nonce=nonce)
    child={k:p[k] for k in ('hostNS','nonce','controlSha256','approvalSha256','capture','stage','node')}
    fd=memfd('derived-ready-control',wire(child));ready_rd,ready_wr=os.pipe2(os.O_CLOEXEC);ack_rd,ack_wr=os.pipe2(os.O_CLOEXEC)
    so,se=memfd("derived-wrapper-out"),memfd("derived-wrapper-err")
    os.set_blocking(ready_rd,False);os.set_blocking(ack_wr,False)
    opened={fd,ready_rd,ready_wr,ack_rd,ack_wr,so,se};buf=bytearray();acknowledged=False;started=False
    def close(x):
        if x in opened:os.close(x);opened.remove(x)
    def poll(leader,until,stopped):
        nonlocal acknowledged,started
        if acknowledged:return
        if not started:
            close(ready_wr);close(ack_rd);started=True
        try:x=os.read(ready_rd,CAP+1-len(buf))
        except BlockingIOError:return
        if x:
            buf.extend(x);need(len(buf)<=CAP)
            if b"\n" not in buf:return
            need(buf.endswith(b"\n") and buf.count(b"\n")==1)
            # unshare --fork keeps its inherited ready descriptor alive.
            # Require one canonical LF record, no queued extra bytes, then
            # independently observe the trusted waiting PID1 before ACK.
            try:need(os.read(ready_rd,1)==b"")
            except BlockingIOError:pass
        else:need(bool(buf) and buf.endswith(b"\n"))
        ready=obj(bytes(buf));need(set(ready)=={"schema","nonce","controlSha256","innerNS"} and ready["schema"]=="usct.private-derived-ready/v1" and ready["nonce"]==nonce and ready["controlSha256"]==control)
        evidence=observation(leader,ready["innerNS"],host)
        need(time.monotonic()<until and not stopped() and running())
        receipt=wire(dict(schema="usct.private-derived-ready-observed/v1",controlSha256=control,nonceSha256=sha(bytes.fromhex(nonce)),approvalSha256=p["approvalSha256"],hostNS=host,**evidence))
        exclusive(out,"ready.json",receipt)
        # Revalidate live independently immediately before releasing ACK.
        stop_signals={signal.SIGINT,signal.SIGTERM}
        oldmask=signal.pthread_sigmask(signal.SIG_BLOCK,stop_signals)
        try:
            need(observation(leader,ready["innerNS"],host)==evidence and time.monotonic()<until and not stopped() and running())
            ack=wire(dict(nonce=nonce,readySha256=sha(receipt)))
            need(os.write(ack_wr,ack)==len(ack));close(ack_wr);acknowledged=True
        finally:signal.pthread_sigmask(signal.SIG_SETMASK,oldmask)
    try:
        exclusive(out,"attempt.json",wire(dict(controlSha256=control,approvalSha256=p['approvalSha256'],nonceSha256=sha(bytes.fromhex(nonce)),hostNS=host,candidateOnly=True)))
        need(running())
        result=process([p['unshare'][0],"--map-current-user","--net","--pid","--fork","--kill-child=SIGKILL","--mount-proc",
             p['python'][0],"-ISBO",SCRIPT,"wrapper",str(fd),str(ready_wr),str(ack_rd)],(fd,ready_wr,ack_rd),so,se,8,_ready_poll=poll)
        exclusive(out,"wrapper-exit.json",wire(result))
        streams=[os.fstat(v).st_size for v in (so,se)];exclusive(out,"wrapper-streams.json",wire(streams))
        return result,acknowledged,streams,host,sha(bytes.fromhex(nonce))
    finally:
        for v in list(opened):close(v)


def classify(data,control,pin,rc,et,expected,scope_bundle):
    x=canonical(data)
    common={"schema","controlSha256","candidateOnly",*FLAGS}
    need(x["controlSha256"]==pin and x["candidateOnly"] is True and all(x[k] is False for k in FLAGS))
    if rc==31:
        need(set(x)==common|{"phase"} and x["schema"]=="usct.private-derived-batch-held/v1" and x["phase"] in PHASES)
        return "derived-worker-held"
    need(rc==0 and set(x)==common|{"result"} and x["schema"]=="usct.private-derived-batch-result/v1")
    r=x["result"]
    need(set(r)=={"schema","independentRows","survey","matched","candidateOnly",*FLAGS} and
         r["schema"]=="usct.private-retained-notes-batch-join/v1" and r["candidateOnly"] is True and all(r[k] is False for k in FLAGS))
    owners=control["expectedOwners"];want={v["ownerOrdinal"] for v in owners}
    need(wire(owners)==wire(expected["owners"]) and wire(r["independentRows"])==wire(et["report"]["rows"]))
    scopes={pair[0]["ownerOrdinal"]:pair for pair in scope_bundle["scopes"]}
    need(len(scopes)==len(scope_bundle["scopes"]))
    need([v["ownerOrdinal"] for v in owners]==[v["ownerOrdinal"] for v in et["report"]["rows"] if v["phase"]=="neutral-ast-plan-row"])
    need(1<=len(owners)<=8 and len(r["matched"])==len(owners))
    for m,v in zip(r["matched"],owners,strict=True):
        need(set(m)=={"binding","modelRaw","content"} and
             len(m["modelRaw"].encode())==v["modelBytes"] and sha(m["modelRaw"].encode())==v["modelSha256"] and type(m["content"]) is list)
        scope,scope_pin=scopes[v["ownerOrdinal"]]
        keys=("member","edition","memberSha256","owner","identifier","ownerOrdinal","frameSha256")
        need(scope_pin==v["scopeSha256"] and scope["owner"]==v["owner"] and expected["memberSha256"]==scope["memberSha256"] and expected["edition"]==scope["edition"])
        model=canonical(m["modelRaw"].encode());need(type(model["wrapperSlot"]) is int and model["wrapperSlot"]>=0)
        binding={k:scope[k] for k in keys}|v|{"wrapperSlot":model["wrapperSlot"]}
        need(wire(m["binding"])==wire(binding) and all(wire({"v":model[k]})==wire({"v":binding[k]}) for k in (*keys,"scopeSha256","wrapperSlot")))
    survey=r["survey"];need(survey["stageEligible"] is False and survey["releaseEligible"] is False and all(survey[k] is False for k in FLAGS[:-1]))
    need(len(survey["rows"])==control["nativeOwners"])
    for i,v in enumerate(survey["rows"]):
        need(type(v["ordinal"]) is int and v["ordinal"]==i and v["lanes"]["notes"]==("matched" if i in want else "not-examined") and
             all(v["lanes"][k]=="not-examined" for k in ("operative","credit","label")))
    return "matched"
CAPTURE_CAPS={"attempt.json":4096,"ready.json":4096,"worker-start.json":1024,"worker-exit.json":1024,
              "worker-streams.json":1024,"private-worker-packet.json":65536,"wrapper-exit.json":1024,"wrapper-streams.json":1024}
def capture(out,terminal=False):
    expected=dict(CAPTURE_CAPS)
    if terminal:expected["terminal.json"]=16384
    need(set(os.listdir(out))==set(expected))
    raw={};pins={}
    for name,cap in expected.items():
        b,st=leaf(out,name,cap);raw[name]=b;pins[name]=[len(b),sha(b),st]
    need(set(os.listdir(out))==set(expected))
    return raw,pins

def evidence(out,pin,control,host,nonce,result):
    raw,pins=capture(out)
    attempt=obj(raw["attempt.json"]);ready=obj(raw["ready.json"])
    need(wire(attempt)==wire(dict(controlSha256=control,approvalSha256=pin,nonceSha256=nonce,hostNS=host,candidateOnly=True)))
    need(set(ready)=={"schema","controlSha256","approvalSha256","nonceSha256","hostNS","hostPid","hostParentPid","starttime","innerNS"} and
        ready["schema"]=="usct.private-derived-ready-observed/v1" and ready["controlSha256"]==control and ready["approvalSha256"]==pin and
        ready["nonceSha256"]==nonce and ready["hostNS"]==host and separated(ready["innerNS"],host) and
        type(ready["hostPid"]) is int and ready["hostPid"]>0 and type(ready["hostParentPid"]) is int and ready["hostParentPid"]>0 and
        type(ready["starttime"]) is str and ready["starttime"].isdigit())
    start=obj(raw["worker-start.json"])
    need(wire(start)==wire(dict(readySha256=sha(raw["ready.json"]),approvalSha256=pin,candidateOnly=True)))
    worker=obj(raw["worker-exit.json"]);wrapper=obj(raw["wrapper-exit.json"])
    need(type(result["returncode"]) is int and result["returncode"] in (0,31) and result["disposition"]=="returned" and
         wire(worker)==wire(result)==wire(wrapper) and raw["wrapper-streams.json"]==wire([0,0]))
    data=raw["private-worker-packet.json"]
    need(raw["worker-streams.json"]==wire(dict(stdoutBytes=len(data),stdoutSha256=sha(data),stderrBytes=0)))
    return data,pins

def main(approval_path,pin):
    # Approval digest supplied independently, not computed from candidate output.
    need(running() and not(signal.pthread_sigmask(signal.SIG_BLOCK,set())&STOP_SIGNALS) and digest(pin) and approval_path==os.path.realpath(approval_path))
    holder=os.open(os.path.dirname(approval_path),os.O_RDONLY|os.O_DIRECTORY|os.O_CLOEXEC|os.O_NOFOLLOW)
    try:raw,_=leaf(holder,os.path.basename(approval_path),65536)
    finally:os.close(holder)
    need(sha(raw)==pin)
    p=obj(raw)
    need(set(p)=={"schema","stage","capture","files","dirs","controlSha256","python","node","unshare","collector","helper","loader","driverSha256","runtimeManifest","runtimeReviewSha256"} and
         p.pop("schema")=="usct.private-derived-collector-approval/v2" and digest(p["runtimeReviewSha256"]) and digest(p["controlSha256"]) and digest(p["driverSha256"]))
    need(p["stage"][0]!=p["capture"][0] and not p["capture"][0].startswith(p["stage"][0]+"/") and not p["stage"][0].startswith(p["capture"][0]+"/"))
    need(p["files"]["private-retained-notes-derived-driver.mjs"][1]==p["driverSha256"])
    p["approvalSha256"]=pin
    stage=exact_dir(*p["stage"]);out=exact_dir(*p["capture"])
    try:
        need(not os.listdir(out))
        runtime=snapshot_runtime(p);before=snapshot(p["stage"][0],p["files"],p["dirs"])
        c,_=leaf(stage,"control.json",16384);need(sha(c)==p["controlSha256"]);control=canonical(c)
        def reviewed(name,key,lf=False):
            b,st=leaf(stage,name,65536);v=control["inputs"][key]
            need(wire([len(b),sha(b),st])==wire(p["files"][name]) and len(b)==v["bytes"] and sha(b)==v["sha256"])
            if lf:need(b.endswith(b"\n"));b=b[:-1]
            return canonical(b)
        et=reviewed("et-receipt.json","etReceipt",True)
        expected=reviewed("expected.json","expected")
        scopes=reviewed("scopes.json","scopes",True)
        need(running())
        result,ready,streams,host,nonce=run(p,out)
        # True wrapper exit already durable before any classification here.
        need(running() and ready and streams==[0,0])
        data,capture_pins=evidence(out,pin,p["controlSha256"],host,nonce,result)
        need(snapshot_runtime(p)==runtime and snapshot(p["stage"][0],p["files"],p["dirs"])==before and ident(os.lstat(p["stage"][0]))==p["stage"][1] and ident(os.lstat(p["capture"][0]))==p["capture"][1])
        phase=classify(data,control,p["controlSha256"],result["returncode"],et,expected,scopes)
        terminal=wire(dict(schema="usct.private-derived-collector-terminal/v2",approvalSha256=pin,controlSha256=p["controlSha256"],
            capturePins=capture_pins,phase=phase,candidateOnly=True,**dict.fromkeys(FLAGS,False)))
        need(len(terminal)<=16384 and running())
        exclusive(out,"terminal.json",terminal)
        final,final_pins=capture(out,True)
        need(final["terminal.json"]==terminal and {k:v for k,v in final_pins.items() if k!="terminal.json"}==capture_pins and running())
        return 0 if phase=="matched" else 31
    finally:os.close(stage);os.close(out)
if __name__=="__main__":
    try:
        if len(sys.argv)==5 and sys.argv[1]=="wrapper":wrapper(*map(int,sys.argv[2:]))
        else:
            for sig in STOP_SIGNALS:signal.signal(sig,latch)
            need(len(sys.argv)==3)
            rc=main(*sys.argv[1:])
            # Keep latch across preflight/process/postflight/terminal; after
            # return classification restore default signals while masked, then
            # unblock before exit. A late pending signal must not yield zero.
            mask=signal.pthread_sigmask(signal.SIG_BLOCK,STOP_SIGNALS)
            if not running():rc=31
            for sig in STOP_SIGNALS:signal.signal(sig,signal.SIG_DFL)
            signal.pthread_sigmask(signal.SIG_SETMASK,mask-STOP_SIGNALS)
            raise SystemExit(rc)
    except (Exception,KeyboardInterrupt):raise SystemExit(31) from None
