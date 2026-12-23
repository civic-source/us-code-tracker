"""Private one-use restored-member batch runner. No default deployment or issued intent."""
import base64
import fcntl
import hashlib
import json
import os
import re
import resource
import signal
import stat
import subprocess
import sys
import time
import types

CAP=65536
NAMES={'fresh_member_measurement.py':20000,'olrc_archive_member.py':20000,
       'inventory.json':131072,'listing.html':1048576,'restriction.json':8192,
       'selection.json':8192,'custody.json':8192,'private_restored_member_registry.py':10000}
TARGET_FIELDS=('plan','policy','eligibility')
FLAGS=os.O_CLOEXEC|os.O_NOFOLLOW|os.O_NONBLOCK
FALSES=('candidateAuthority','censusAuthority','roleAuthority','releaseAuthority')
STOP=[]
HEX=re.compile('[a-f0-9]{64}')
BLOB={'fresh_member_measurement.py':'2e29a7ee7bf3d6a64fbc8d6c3cec0a98efb671a87b7ea3e55ae4392b61268239',
      'olrc_archive_member.py':'4808cc264e9a77b580ad910be0ed7328a50a2ebbe1100a4e9669dc303cb26dbb',
      'private_restored_member_registry.py':'8f7d6f96d502bab4ce94ad34074b3709cc81f759d2ffcbe1053bec060d809ea5'}

def need(ok):
    if not ok:raise ValueError('private-restored-batch-held')

def wire(x):return json.dumps(x,sort_keys=True,separators=(',',':'),allow_nan=False).encode()+b'\n'
def sha(b):return hashlib.sha256(b).hexdigest()
def obj(b):
    x=json.loads(b)
    need(type(x) is dict and wire(x)==b)
    return x
def ident(s):return [s.st_dev,s.st_ino,s.st_mode,s.st_uid,s.st_gid]
def stamp(s):return ident(s)+[s.st_nlink,s.st_size,s.st_mtime_ns,s.st_ctime_ns]
def named(d,n):return os.stat(n,dir_fd=d,follow_symlinks=False)
def exact_dir(path,pin):
    need(type(path) is str and path==os.path.realpath(path))
    fd=os.open(path,os.O_RDONLY|os.O_DIRECTORY|FLAGS)
    try:
        s=os.fstat(fd)
        need(stat.S_IMODE(s.st_mode)==0o700 and s.st_uid==os.geteuid() and
             ident(s)==pin==ident(os.lstat(path)))
        return fd
    except BaseException:
        os.close(fd);raise
def readfd(fd,cap):
    s=os.fstat(fd)
    need(stat.S_ISREG(s.st_mode) and 0<s.st_size<=cap)
    b=os.pread(fd,s.st_size+1,0)
    need(len(b)==s.st_size and not os.pread(fd,1,s.st_size) and stamp(os.fstat(fd))==stamp(s))
    return b
def leaf(d,n,cap,mode=0o400):
    fd=os.open(n,os.O_RDONLY|FLAGS,dir_fd=d)
    try:
        s=os.fstat(fd)
        need(s.st_nlink==1 and s.st_uid==os.geteuid() and stat.S_IMODE(s.st_mode)==mode)
        b=readfd(fd,cap)
        need(stamp(s)==stamp(os.fstat(fd))==stamp(named(d,n)))
        return b,stamp(s)
    finally:os.close(fd)
def writeall(fd,b):
    while b:
        n=os.write(fd,b);need(n>0);b=b[n:]
def exclusive(d,n,b):
    fd=os.open(n,os.O_WRONLY|os.O_CREAT|os.O_EXCL|FLAGS,0o400,dir_fd=d)
    try:
        writeall(fd,b);os.fsync(fd)
        st=stamp(os.fstat(fd))
        need(st==stamp(named(d,n)))
    finally:os.close(fd)
    os.fsync(d)
    need(leaf(d,n,len(b))==(b,st))
    return st
def memfd(n,b=None):
    fd=os.memfd_create(n,os.MFD_CLOEXEC|os.MFD_ALLOW_SEALING)
    if b is not None:
        writeall(fd,b)
        fcntl.fcntl(fd,fcntl.F_ADD_SEALS,15)
    return fd
def fromseal(fd,cap):
    need(fcntl.fcntl(fd,fcntl.F_GET_SEALS)==15)
    return readfd(fd,cap)
def mods(raw):
    modules=[]
    for name in ('olrc_archive_member','fresh_member_measurement','private_restored_member_registry'):
        b=raw[name+'.py'];need(sha(b)==BLOB[name+'.py'])
        m=types.ModuleType(name);sys.modules[name]=m
        exec(compile(b,name+'.py','exec',dont_inherit=True),m.__dict__)
        modules.append(m)
    return modules[1],modules[2]
def roster(raw_names):
    for count in (1,2):
        want=dict(NAMES,**{f't{i}-{field}.json':8192 for i in range(count) for field in TARGET_FIELDS})
        if set(raw_names)==set(want):return want,count
    need(False)
def collect(stage,pins):
    caps,_=roster(pins);need(set(os.listdir(stage))==set(caps))
    raw={};state={}
    for n,cap in caps.items():
        raw[n],state[n]=leaf(stage,n,cap)
        need(type(pins[n]) is list and pins[n]==[len(raw[n]),sha(raw[n])])
    return raw,state
def archive_metadata(c):
    p=c['path'];need(os.path.realpath(p)==p)
    s=os.lstat(p)
    need([s.st_dev,s.st_ino,s.st_mode,s.st_nlink,s.st_uid,s.st_size,s.st_mtime_ns,s.st_ctime_ns]==c['archiveStamp'] and
         os.getxattr(p,'user.library-file-id',follow_symlinks=False)==c['libraryFileId'].encode('ascii') and
         os.getxattr(p,'user.library-file-version',follow_symlinks=False)==b'0')
    return stamp(s)
def process(argv,fds,stdout,stderr,budget,*,_ready_poll=None):
    # WNOWAIT leaves the original group leader owned until kill and sole reap.
    need(signal.getsignal(signal.SIGCHLD)==signal.SIG_DFL)
    stopped=[]
    def latch(sig,_frame):stopped.append(sig)
    prior=[signal.signal(s,latch) for s in (signal.SIGINT,signal.SIGTERM)]
    until=time.monotonic()+budget
    p=None;owned=False
    try:
        try:
            p=subprocess.Popen(argv,pass_fds=tuple(fds),cwd='/',env={'PATH':'/usr/bin:/bin','LC_ALL':'C.UTF-8'},
                               stdin=subprocess.DEVNULL,stdout=stdout,stderr=stderr,start_new_session=True)
        except (OSError,ValueError):
            return dict(returncode=None,disposition='spawn-held')
        try:
            phase='returned'
            while True:
                if stopped:phase='signal-held';break
                if time.monotonic()>=until:phase='deadline-held';break
                if os.waitid(os.P_PID,p.pid,os.WEXITED|os.WNOWAIT|os.WNOHANG) is not None:break
                if _ready_poll is not None:
                    try:_ready_poll(p.pid,until,lambda:bool(stopped))
                    except (Exception,KeyboardInterrupt):phase='readiness-held';break
                time.sleep(.01)
            # For stop/deadline, WNOHANG may return None; no other code can
            # reap this Popen under default SIGCHLD in this single-threaded runner.
            os.waitid(os.P_PID,p.pid,os.WEXITED|os.WNOWAIT|os.WNOHANG);owned=True
        except ChildProcessError:
            p.returncode=255
            return dict(returncode=None,disposition='ownership-held')
        finally:
            if owned:
                try:os.killpg(p.pid,signal.SIGKILL)
                except ProcessLookupError:pass
                try:rc=p.wait(timeout=2)
                except subprocess.TimeoutExpired:rc=None
        if stopped:phase='signal-held'
        if time.monotonic()>=until:phase='deadline-held'
        return dict(returncode=rc,disposition=phase)
    finally:
        for s,handler in zip((signal.SIGINT,signal.SIGTERM),prior):signal.signal(s,handler)

def runtime_pin(path,pin):
    need(path.startswith('/') and os.path.realpath(path)==path)
    fd=os.open(path,os.O_RDONLY|FLAGS)
    try:
        st=os.fstat(fd);s=stamp(st)
        need(stat.S_ISREG(st.st_mode) and 0<st.st_size<=128*1024*1024)
        h=hashlib.sha256();read=0
        while read<st.st_size:
            b=os.read(fd,min(65536,st.st_size-read));need(bool(b));h.update(b);read+=len(b)
        need(not os.read(fd,1) and h.hexdigest()==pin and s==stamp(os.fstat(fd))==stamp(os.lstat(path)))
        return s
    finally:os.close(fd)
def limits():
    for k,maxv in ((resource.RLIMIT_AS,268435456),(resource.RLIMIT_CPU,10),
                   (resource.RLIMIT_NOFILE,48),(resource.RLIMIT_FSIZE,CAP),(resource.RLIMIT_CORE,0)):
        old=resource.getrlimit(k)[1]
        if old>=0:maxv=min(maxv,old)
        resource.setrlimit(k,(maxv,maxv))
def ns(pid='self'):
    values=[os.readlink('/proc/'+pid+'/ns/'+n) for n in ('net','pid')]
    need(all(re.fullmatch(rf'{name}:\[[1-9][0-9]*\]',value)
             for name,value in zip(('net','pid'),values,strict=True)))
    return values
def capture_host(policy):
    need(policy.get('schema')=='usct.private-restored-batch-deployment/v1' and 'hostNS' not in policy)
    return ns()
def separated(inner,host):
    return type(inner) is list and len(inner)==2 and all(
        type(value) is str and re.fullmatch(rf'{name}:\[[1-9][0-9]*\]',value) and value!=parent
        for name,value,parent in zip(('net','pid'),inner,host,strict=True))
IPV4_HEADER='Iface Destination Gateway Flags RefCnt Use Metric Mask MTU Window IRTT'.split()
NET6_LINE=re.compile(r'(?:[0-9a-f]{32} [0-9a-f]{2} ){2}[0-9a-f]{32}(?: [0-9a-f]{8}){4} +lo')
STOP_SIGNALS={signal.SIGINT,signal.SIGTERM}

def routes(dev,ipv4,ipv6):
    need([line.split(':',1)[0].strip() for line in dev.splitlines()[2:]]==['lo'])
    need(not ipv4.strip() or (len(ipv4.splitlines())==1 and ipv4.split()==IPV4_HEADER))
    for line in ipv6.splitlines():
        need(NET6_LINE.fullmatch(line))
        row=line.split()
        need((row[0]=='0'*32 and row[1]=='00' and row[8]=='00200200') or
             (row[0]=='0'*31+'1' and row[1]=='80' and row[8]=='80200001'))

def isolated(host):
    inner=ns()
    need(os.getpid()==1 and inner==ns('1') and separated(inner,host))
    def proc(n):
        with open('/proc/net/'+n,'rt',encoding='ascii') as f:return f.read(16385)
    dev,ipv4,ipv6=(proc(n) for n in ('dev','route','ipv6_route'))
    need(all(len(x)<=16384 for x in (dev,ipv4,ipv6)))
    routes(dev,ipv4,ipv6)
    return inner

def commit_candidate(out,terminal):
    # The named bytes are candidate-only even if writing/readback fails or
    # a STOP lands. No rename, rollback, or quarantine name is needed.
    need(not STOP)
    exclusive(out,'candidate.json',terminal)
    old=signal.pthread_sigmask(signal.SIG_BLOCK,STOP_SIGNALS)
    try:
        # This final masked STOP observation is the only commit boundary.
        # A STOP observed here makes the outside parent nonzero. Signals
        # delivered after this observation cannot reinterpret the decision.
        need(not STOP and not (signal.sigpending() & STOP_SIGNALS))
    finally:signal.pthread_sigmask(signal.SIG_SETMASK,old)

def large_selection(scope):
    need(scope['schema'] in ('usct.private-restored-member-selection/v1',
         'usct.private-restored-large-singleton-selection/v1'))
    return scope['schema']=='usct.private-restored-large-singleton-selection/v1'

def bindings(raw,txn):
    scope=obj(raw['selection.json']);c=raw['custody.json'];r=raw['restriction.json']
    large=large_selection(scope)
    _,count=roster(raw);need(type(scope['targets']) is list and len(scope['targets'])==count and (not large or count==1))
    inputs=[];specs=[];plans=[]
    for i,t in enumerate(scope['targets']):
        plan,policy,e=(raw[f't{i}-{field}.json'] for field in TARGET_FIELDS)
        p=obj(plan);key=t['conflictKey']
        need((p['member'],p['memberBytes'],p['archiveSha256'])==
             (t['member'],t['memberBytes'],scope['archiveSha256']) and
             [sha(plan),sha(policy),sha(e)]==[t['planSha256'],t['policySha256'],t['eligibilitySha256']])
        claim=wire(dict(schema='usct.private-controlled-measurement-claim/v1',conflictKey=key,
                         member=p['member'],eligibilitySha256=sha(e),state='exclusive-claimed',
                         registryCommitSha256=sha(txn)))
        specs.append(dict(member=p['member'],planSha256=sha(plan),policySha256=sha(policy),
                          eligibilitySha256=sha(e),claimSha256=sha(claim)))
        inputs.append((plan,policy,e,claim));plans.append(p)
    schema='usct.private-restored-large-singleton/v1' if large else 'usct.private-restored-member-batch/v2'
    batch=wire(dict(schema=schema,inventorySha256=sha(raw['inventory.json']),
                    listingSha256=sha(raw['listing.html']),restrictionSha256=sha(r),
                    restoredCustodySha256=sha(c),targets=specs,measurementOnly=True))
    return (raw['inventory.json'],raw['listing.html'],r,sha(r),batch,sha(batch),c,tuple(inputs)),plans,specs

def shape(result,raw,txn):
    args,plans,specs=bindings(raw,txn)
    scope=obj(raw['selection.json'])
    rows=result.get('members');need(type(rows) is list and len(rows)==len(plans))
    expected=[]
    for m,p,s,t in zip(rows,plans,specs,scope['targets'],strict=True):
        need(type(m) is dict);d=m.get('memberSha256');need(type(d) is str and HEX.fullmatch(d))
        expected.append(dict(member=p['member'],memberBytes=p['memberBytes'],memberCrc32=p['memberCrc32'],
                memberSha256=d,conflictKey=t['conflictKey'],eligibilitySha256=s['eligibilitySha256'],
                claimSha256=s['claimSha256'],originalMemberEofVerified=True))
    want=dict(schema='usct.private-restored-member-digest-batch-receipt/v2',
        archiveSha256=scope['archiveSha256'],batchSha256=args[5],restoredCustodySha256=sha(args[6]),
        inventorySha256=sha(args[0]),listingSha256=sha(args[1]),restrictionSha256=args[3],
        historicalNeverIssuedProven=False,measurementOnly=True,members=expected)
    want.update({k:False for k in FALSES})
    need(wire(result)==wire(want))

def transaction(raw,host):
    scope=obj(raw['selection.json'])
    schema=('usct.private-restored-large-singleton-reservation/v1' if large_selection(scope)
            else 'usct.private-restored-member-reservation/v1')
    return wire(dict(schema=schema,purpose='digest-only',
        archiveSha256=scope['archiveSha256'],intentSha256=scope['intentSha256'],
        hostNS=host,targets=scope['targets'],selectionSha256=sha(raw['selection.json'])))

def unpack(bundle,reg,lock):
    b=obj(fromseal(bundle,2000000))
    tx=base64.b64decode(b['transaction'],validate=True);h=sha(tx)
    need(ident(os.fstat(reg))==b['registry'] and
         stamp(os.fstat(lock))==b['lock']==stamp(named(reg,'registry.lock')) and
         leaf(reg,'batch-'+h+'.claim',8192)==(tx,b['claimStamp']))
    raw={n:base64.b64decode(v,validate=True) for n,v in b['raw'].items()}
    caps,_=roster(raw)
    need(all(0<len(x)<=caps[n] for n,x in raw.items()) and tx==transaction(raw,b['hostNS']))
    return b,raw,tx

def worker(bundle,reg,lock):
    b,raw,txn=unpack(bundle,reg,lock)
    inner=ns();need(os.getppid()==1 and inner==ns('1') and separated(inner,b['hostNS']))
    mod,_=mods(raw);c=raw['custody.json'];args,_,_=bindings(raw,txn)
    r=mod.measure_restored_batch(obj(c)['path'],*args)
    shape(r,raw,txn);unpack(bundle,reg,lock);writeall(1,wire(r))

def wrapper(code,bundle,reg,out,lock):
    b,raw,txn=unpack(bundle,reg,lock);inner=isolated(b['hostNS']);limits()
    need(ident(os.fstat(out))==b['output'])
    result=memfd('worker-packet');err=memfd('worker-err')
    try:
        rc=process([sys.executable,'-ISBO','/proc/self/fd/'+str(code),'worker',str(bundle),str(reg),str(lock)],
                   (code,bundle,reg,lock),result,err,20)
        exclusive(out,'worker-exit.json',wire(dict(rc,transactionSha256=sha(txn),wrapperNS=inner)))
        need(rc=={'returncode':0,'disposition':'returned'} and os.fstat(err).st_size==0)
        packet=readfd(result,CAP);shape(obj(packet),raw,txn)
        writeall(1,packet)
    finally:os.close(err);os.close(result)

def ordered_scope_members(raw,intent,intent_sha):
    selected=obj(raw['selection.json'])
    need(selected['intentSha256']==intent_sha and intent['members']==[t['member'] for t in selected['targets']])

def parent(policy,intent,code):
    # policy has to be emitted and SHA-pinned by separate independent review;
    # neither policy nor intent can be issued by this file.
    need(sys.flags.isolated and sys.flags.no_site and sys.flags.dont_write_bytecode and
         signal.getsignal(signal.SIGCHLD)==signal.SIG_DFL)
    need(set(policy)=={'schema','registryPath','registry','lock','stagePath','stage','outputPath','output',
                      'python','pythonSha256','unshare','unshareSha256','inputPins','intentSha256'} and
         policy['schema']=='usct.private-restored-batch-deployment/v1' and
         policy['python']==sys.executable and
         len({tuple(policy[n][:2]) for n in ('registry','stage','output')})==3)
    need(sha(wire(intent))==policy['intentSha256'] and set(intent)=={'schema','codeSha256','members','approvalSha256'} and
         intent['schema']=='usct.private-restored-batch-intent/v1' and
         intent['codeSha256']==sha(code) and HEX.fullmatch(intent['approvalSha256']))
    py=runtime_pin(policy['python'],policy['pythonSha256'])
    un=runtime_pin(policy['unshare'],policy['unshareSha256'])
    from contextlib import ExitStack
    with ExitStack() as close:
        def held(fd):close.callback(os.close,fd);return fd
        stage,out=(held(exact_dir(policy[n+'Path'],policy[n])) for n in ('stage','output'))
        def held_names():
            for n,fd in (('stage',stage),('output',out)):
                need(ident(os.fstat(fd))==policy[n]==ident(os.lstat(policy[n+'Path'])))
        held_names();need(not os.listdir(out));host=capture_host(policy)
        raw,stamps=collect(stage,policy['inputPins']);c=raw['custody.json'];sel=raw['selection.json']
        ordered_scope_members(raw,intent,policy['intentSha256'])
        mod,registry=mods(raw);txn=transaction(raw,host)
        args,_,_=bindings(raw,txn)
        mod.approved_batch(*args) # Metadata/STOP validation before claim; never opens the archive.
        arch=archive_metadata(obj(c));held_names();need(not STOP and ns()==host)
        lease=close.enter_context(registry.reserve_targets(path=policy['registryPath'],registry_id=policy['registry'],
            lock_stamp=policy['lock'],selection=sel,selection_sha256=sha(sel),host=host))
        need(lease['transaction']==txn and lease['registryCommitSha256']==sha(txn))
        reg,lock=lease['registryFd'],lease['lockFd'];claim_stamp=lease['claimStamp']
        lease['requireLive']()
        bundle=held(memfd('reviewed-batch-inputs',wire(dict(
            registry=policy['registry'],lock=policy['lock'],output=policy['output'],hostNS=host,
            claimStamp=claim_stamp,transaction=base64.b64encode(txn).decode('ascii'),
            raw={n:base64.b64encode(x).decode('ascii') for n,x in raw.items()}))))
        runner=held(memfd('reviewed-batch-runner',code));packet=held(memfd('wrapper-packet'))
        err=held(memfd('wrapper-err'));held_names();unpack(bundle,reg,lock);need(not STOP and ns()==host)
        rc=process([policy['unshare'],'--map-current-user','--net','--pid','--fork',
                    '--kill-child=SIGKILL','--mount-proc',policy['python'],'-ISBO','/proc/self/fd/'+str(runner),
                    'wrapper',*map(str,(runner,bundle,reg,out,lock))],(runner,bundle,reg,out,lock),packet,err,25)
        wrapper_receipt=wire(dict(rc,transactionSha256=sha(txn),hostNS=host))
        wrapper_stamp=exclusive(out,'wrapper-exit.json',wrapper_receipt)
        need(rc=={'returncode':0,'disposition':'returned'} and os.fstat(err).st_size==0)
        worker_rc,worker_stamp=leaf(out,'worker-exit.json',1024)
        inner=obj(worker_rc).get('wrapperNS')
        need(separated(inner,host) and worker_rc==wire(dict(returncode=0,disposition='returned',
             transactionSha256=sha(txn),wrapperNS=inner)))
        terminal=readfd(packet,CAP);shape(obj(terminal),raw,txn)
        held_names();lease['requireLive']();unpack(bundle,reg,lock)
        need(set(os.listdir(out))=={'worker-exit.json','wrapper-exit.json'} and
             collect(stage,policy['inputPins'])==(raw,stamps) and archive_metadata(obj(c))==arch and
             runtime_pin(policy['python'],policy['pythonSha256'])==py and
             runtime_pin(policy['unshare'],policy['unshareSha256'])==un and ns()==host)
        need(not STOP)
        need(leaf(out,'worker-exit.json',1024)==(worker_rc,worker_stamp) and
             leaf(out,'wrapper-exit.json',1024)==(wrapper_receipt,wrapper_stamp))
        commit_candidate(out,wire(dict(
            schema='usct.private-restored-batch-candidate-terminal/v1',candidateOnly=True,hostNS=host,wrapperNS=inner,
            authority=False,transactionSha256=sha(txn),intentSha256=policy['intentSha256'],
            workerExitSha256=sha(worker_rc),wrapperExitSha256=sha(wrapper_receipt),
            packetSha256=sha(terminal),measurement=obj(terminal))))

def main():
    if len(sys.argv)==5 and sys.argv[1]=='worker':
        worker(*map(int,sys.argv[2:]));return
    if len(sys.argv)==7 and sys.argv[1]=='wrapper':
        wrapper(*map(int,sys.argv[2:]));return
    need(len(sys.argv)==5 and sys.argv[1]=='parent' and HEX.fullmatch(sys.argv[3]))
    def external(path,cap):
        f=os.open(path,os.O_RDONLY|FLAGS)
        try:
            st=os.fstat(f);raw=readfd(f,cap)
            need(st.st_nlink==1 and st.st_uid==os.geteuid() and
                 stat.S_IMODE(st.st_mode)==0o400 and stamp(st)==stamp(os.lstat(path)))
            return raw
        finally:os.close(f)
    pol=external(sys.argv[2],16384);need(sha(pol)==sys.argv[3])
    def stop(sig,_frame):STOP.append(sig)
    for sig in (signal.SIGINT,signal.SIGTERM):signal.signal(sig,stop)
    parent(obj(pol),obj(external(sys.argv[4],8192)),external(__file__,32768))

if __name__=='__main__':
    try:main()
    except (Exception,KeyboardInterrupt):raise SystemExit(31) from None
