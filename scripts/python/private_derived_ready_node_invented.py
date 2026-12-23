"""Invented-only readiness handshake using owned process and isolated PID1 proof.
No production deployment, no source/model/data, no generic arbitrary command.
"""
import os,sys,select,time,json,tempfile,unittest,signal,resource,subprocess
from pathlib import Path
sys.path.insert(0,os.path.dirname(os.path.realpath(__file__)))
from private_restored_batch_runner import process,isolated,limits,ns,separated,wire,sha,obj,memfd,fromseal,exclusive,exact_dir,ident
CAP=4096
PYTHON="/usr/bin/python3.13"
NODE="/opt/codex/runtimes/codex-primary-runtime/dependencies/node/bin/node"
NODE_AS=1536*1024*1024
UNSHARE="/usr/bin/unshare"
SCRIPT=os.path.realpath(__file__)
def need(v):
    if not v:raise ValueError("invented-ready-held")
def bounded(fd,until):
    data=bytearray()
    while time.monotonic()<until:
        rem=until-time.monotonic()
        if not select.select([fd],[],[],max(0,rem))[0]:break
        x=os.read(fd,CAP+1-len(data))
        if not x:return bytes(data)
        data.extend(x);need(len(data)<=CAP)
    raise ValueError("invented-ready-timeout")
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
def wrapper(fd,write_ready,read_ack):
    p=obj(fromseal(fd,CAP));os.close(fd)
    need(set(p)=={"hostNS","nonce","controlSha256","capture","fault","workerCode","nodeStage"})
    need(p["workerCode"] in (0,31))
    inner=isolated(p["hostNS"])
    # Distinct invented-only Node profile. Python's signed 256 MiB default
    # remains unchanged. V8 requires larger virtual address reservations;
    # bounded heap + explicit AS, CPU, FD, file and core caps.
    for k,maxv in ((resource.RLIMIT_AS,NODE_AS),(resource.RLIMIT_CPU,10),(resource.RLIMIT_NOFILE,48),
                   (resource.RLIMIT_FSIZE,65536),(resource.RLIMIT_CORE,0)):
        old=resource.getrlimit(k)[1]
        if old>=0:maxv=min(maxv,old)
        resource.setrlimit(k,(maxv,maxv))
    ready=dict(schema="invented.private-derived-ready/v1",nonce=p["nonce"],controlSha256=p["controlSha256"],innerNS=inner)
    if p["fault"]=="missing":
        os.close(write_ready);time.sleep(3);return
    if p["fault"]=="timeout":
        time.sleep(3);return
    if p["fault"]=="malformed":raw=b"bad\n"
    elif p["fault"]=="wrong":raw=wire(ready|dict(nonce="0"*64))
    elif p["fault"]=="namespace":raw=wire(ready|dict(innerNS=p["hostNS"]))
    elif p["fault"]=="duplicate":raw=wire(ready)*2
    else:raw=wire(ready)
    need(os.write(write_ready,raw)==len(raw));os.close(write_ready)
    ack=obj(bounded(read_ack,time.monotonic()+2));os.close(read_ack)
    need(set(ack)=={"nonce","readySha256"} and ack["nonce"]==p["nonce"])
    out=exact_dir(*p["capture"])
    try:
        # Only the independent parent writes ready.json before ACK.
        from private_restored_batch_runner import leaf
        receipt,_=leaf(out,"ready.json",CAP);need(sha(receipt)==ack["readySha256"])
        observed=obj(receipt)
        need(observed["nonceSha256"]==sha(bytes.fromhex(p["nonce"])) and observed["innerNS"]==inner and observed["controlSha256"]==p["controlSha256"])
        exclusive(out,"worker-start.json",wire(dict(readySha256=sha(receipt),candidateOnly=True)))
        so,se=memfd("invented-worker-out"),memfd("invented-worker-err")
        try:
            stage=p["nodeStage"]
            result=process([NODE,"--max-old-space-size=64","--max-semi-space-size=4","--permission",
                            "--allow-fs-read="+stage,os.path.join(stage,"derived-driver.mjs"),p["controlSha256"]],(),so,se,5)
            exclusive(out,"worker-exit.json",wire(result))
            size=os.fstat(so).st_size;err=os.fstat(se).st_size
            need(0<size<=65536 and err==0)
            data=os.pread(so,size+1,0);need(len(data)==size)
            exclusive(out,"worker-streams.json",wire(dict(stdoutBytes=size,stdoutSha256=sha(data),stderrBytes=err,
                peakWorkerRSSKiB=resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss)))
            exclusive(out,"private-worker-packet.json",data)
            need(result==dict(returncode=p["workerCode"],disposition="returned"))
        finally:os.close(so);os.close(se)
    finally:os.close(out)
    raise SystemExit(p["workerCode"])
def run(root,node_stage,control_pin,code):
    fault="none"
    out=exact_dir(str(root),ident(root.lstat()));host=ns();nonce=os.urandom(32).hex();control=control_pin
    p=dict(hostNS=host,nonce=nonce,controlSha256=control,capture=[str(root),ident(root.lstat())],fault=fault,workerCode=code,nodeStage=str(node_stage))
    fd=memfd("invented-ready-control",wire(p));ready_rd,ready_wr=os.pipe2(os.O_CLOEXEC);ack_rd,ack_wr=os.pipe2(os.O_CLOEXEC)
    so,se=memfd("invented-wrapper-out"),memfd("invented-wrapper-err")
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
        ready=obj(bytes(buf));need(set(ready)=={"schema","nonce","controlSha256","innerNS"} and ready["schema"]=="invented.private-derived-ready/v1" and ready["nonce"]==nonce and ready["controlSha256"]==control)
        evidence=observation(leader,ready["innerNS"],host)
        need(time.monotonic()<until and not stopped())
        receipt=wire(dict(schema="invented.private-derived-ready-observed/v1",controlSha256=control,nonceSha256=sha(bytes.fromhex(nonce)),hostNS=host,**evidence))
        exclusive(out,"ready.json",receipt)
        # Revalidate live independently immediately before releasing ACK.
        stop_signals={signal.SIGINT,signal.SIGTERM}
        oldmask=signal.pthread_sigmask(signal.SIG_BLOCK,stop_signals)
        try:
            need(observation(leader,ready["innerNS"],host)==evidence and time.monotonic()<until and not stopped()
                 and not(signal.sigpending()&stop_signals))
            ack=wire(dict(nonce=nonce,readySha256=sha(receipt)))
            need(os.write(ack_wr,ack)==len(ack));close(ack_wr);acknowledged=True
        finally:signal.pthread_sigmask(signal.SIG_SETMASK,oldmask)
    try:
        exclusive(out,"attempt.json",wire(dict(controlSha256=control,nonceSha256=sha(bytes.fromhex(nonce)),candidateOnly=True)))
        result=process([UNSHARE,"--map-current-user","--net","--pid","--fork","--kill-child=SIGKILL","--mount-proc",
             PYTHON,"-ISBO",SCRIPT,"wrapper",str(fd),str(ready_wr),str(ack_rd)],(fd,ready_wr,ack_rd),so,se,8,_ready_poll=poll)
        exclusive(out,"wrapper-exit.json",wire(result))
        streams=[os.fstat(v).st_size for v in (so,se)];exclusive(out,"wrapper-streams.json",wire(streams))
        return result,acknowledged,streams
    finally:
        for v in list(opened):close(v)
        os.close(out)

class TestReady(unittest.TestCase):
    def test_real_node_derived_ready_and_true_exits(self):
        for code,count in ((0,2),(31,2),(0,6)):
            with self.subTest(code=code,count=count),tempfile.TemporaryDirectory() as tmp,tempfile.TemporaryDirectory() as st:
                root=Path(tmp);stage=Path(st)
                make_fixture(stage,code,count)
                pin=sha((stage/"control.json").read_bytes())
                result,ready,streams=run(root,stage,pin,code)
                self.assertTrue(ready);self.assertEqual(result,dict(returncode=code,disposition="returned"));self.assertEqual(streams,[0,0])
                self.assertEqual(json.loads((root/"worker-exit.json").read_bytes()),result)
                self.assertEqual(json.loads((root/"worker-start.json").read_bytes())["readySha256"],sha((root/"ready.json").read_bytes()))
                record=json.loads((root/"worker-streams.json").read_bytes());raw=(root/"private-worker-packet.json").read_bytes()
                self.assertEqual((len(raw),sha(raw)),(record["stdoutBytes"],record["stdoutSha256"]))
                self.assertEqual(record["stderrBytes"],0);self.assertLessEqual(len(raw),65536)
                obj=json.loads(raw)
                self.assertEqual(obj["controlSha256"],pin)
                flags=["censusAuthority","roleAuthority","routeAuthority","searchAuthority","releaseAuthority"]
                self.assertTrue(all(obj[k] is False for k in flags))
                if code==0:
                    self.assertEqual(obj["schema"],"usct.private-derived-batch-result/v1");self.assertEqual(len(obj["result"]["matched"]),count)
                else:
                    self.assertEqual(obj,dict(schema="usct.private-derived-batch-held/v1",controlSha256=pin,
                       phase="derived-envelope-held",candidateOnly=True,**dict.fromkeys(flags,False)))
                print(json.dumps(dict(workerCode=code,wrapperCode=result["returncode"],ready=True,inventedSupported=count,**record)))

def make_fixture(stage,code,count):
    import shutil
    base=Path(SCRIPT).parent
    for name in ("package.json","derived-driver.mjs","private-retained-notes-batch-join.mjs","private-title-profile-matrix.mjs",
                 "private-neutral-notes-ast.js","private-neutral-notes-content.js","owned-owner-frame.js","candidate-typed-notes.js",
                 "private-retained-notes-batch-join.fixture.mjs"):
        shutil.copyfile(base/name,stage/name)
    shutil.copytree(base/"node_modules",stage/"node_modules")
    # Exact invented fixture only; no actual frame/source/model path.
    program="""import{fixture,canon,H,pinned}from './private-retained-notes-batch-join.fixture.mjs';
      import{writeFileSync}from 'node:fs';import{Buffer}from 'node:buffer';
      const {inputs}=fixture({supported:Number(process.argv[2])});if(process.argv[1]==='31'){const c=JSON.parse(inputs.candidateReceipt.raw);c.routeAuthority=true;inputs.candidateReceipt=pinned(canon(c)+'\\n');}
      const names={selection:'selection.json',roster:'roster.ndjson',census:'census.json',witness:'coordinate-witness.json',scopes:'scopes.json',inventory:'inventory.json',expected:'expected.json',etReceipt:'et-receipt.json',candidateReceipt:'candidate-receipt.json'};
      const control={schema:'usct.private-derived-batch-control/v1',inputs:{},frames:[],expectedOwners:JSON.parse(inputs.expected.raw).owners,nativeOwners:JSON.parse(inputs.census.raw).nativeOwners,purposeReviewSha256:'1'.repeat(64),candidatePostflightSha256:'2'.repeat(64),candidateTerminalSha256:'3'.repeat(64)};
      const put=(n,r)=>writeFileSync(n,r,{mode:0o400,flag:'wx'});
      for(const [k,n]of Object.entries(names)){put(n,inputs[k].raw);control.inputs[k]={bytes:Buffer.byteLength(inputs[k].raw),sha256:inputs[k].sha256};}
      for(const f of inputs.frames){put(f.name,f.raw);control.frames.push({name:f.name,bytes:Buffer.byteLength(f.raw),sha256:f.sha256});}put('control.json',canon(control));"""
    proc=subprocess.run([NODE,"--input-type=module","-e",program,str(code),str(count)],cwd=stage,capture_output=True,timeout=5,
                        env={"PATH":"/usr/bin:/bin"})
    need(proc.returncode==0 and not proc.stdout and not proc.stderr)
if __name__=="__main__":
    if len(sys.argv)==5 and sys.argv[1]=="wrapper":
        try:wrapper(*map(int,sys.argv[2:]))
        except (Exception,KeyboardInterrupt):raise SystemExit(31) from None
    else:unittest.main()
