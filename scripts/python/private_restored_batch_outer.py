"""One private T28 attempt collector; never authorizes or admits measurements."""
import hashlib
import json
import os
import resource
import re
import signal
import stat
import sys
import time
import types

RUNNER=(20650,'bcfc398fc663ceac6da4bca83166492348c20b94c2dca755e1345aa44ddd1afc')
RUNNER_CURRENT=(20869,'1e7fa3a6640743f4c95fe3fa4b42b764b8664bddc2779b1f1324b52d61de699e')
REVIEW_RUNNERS={'usct.private-restored-batch-outer-review/v2':RUNNER,
                'usct.private-restored-batch-outer-review/v3':RUNNER_CURRENT}
CAP=65536
LAUNCH_FILES={'runner.py':32768,'deployment.json':16384,'intent.json':8192}

def need(ok):
    if not ok:
        raise ValueError('external-attempt-held')

def sha(raw):
    return hashlib.sha256(raw).hexdigest()

def wire(obj):
    return json.dumps(obj,sort_keys=True,separators=(',',':'),allow_nan=False).encode()+b'\n'

def file_stamp(s):
    return (s.st_dev,s.st_ino,s.st_mode,s.st_uid,s.st_gid,s.st_nlink,s.st_size,s.st_mtime_ns,s.st_ctime_ns)

def external(path):
    need(path==os.path.realpath(path))
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
    try:
        pre=os.fstat(fd)
        need(stat.S_ISREG(pre.st_mode) and stat.S_IMODE(pre.st_mode)==0o400 and pre.st_nlink==1 and
             pre.st_uid==os.geteuid() and 0<pre.st_size<=8192)
        raw=os.pread(fd,pre.st_size+1,0)
        need(len(raw)==pre.st_size and file_stamp(os.fstat(fd))==file_stamp(pre)==file_stamp(os.lstat(path)))
        return raw
    finally:os.close(fd)

def reviewed_runner(schema):
    need(type(schema) is str and schema in REVIEW_RUNNERS)
    return REVIEW_RUNNERS[schema]

def launch_files(root,pins,expected_runner=RUNNER):
    need(type(expected_runner) is tuple and expected_runner in REVIEW_RUNNERS.values() and
         set(pins)==set(LAUNCH_FILES) and pins['runner.py']==list(expected_runner))
    contents={}
    for n,limit in LAUNCH_FILES.items():
        size,digest=pins[n]
        need(type(size) is int and 0<size<=limit and isinstance(digest,str))
        fd=os.open(n,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK,dir_fd=root)
        try:
            pre=os.fstat(fd)
            need(stat.S_ISREG(pre.st_mode) and stat.S_IMODE(pre.st_mode)==0o400 and pre.st_nlink==1 and
                 pre.st_uid==os.geteuid() and pre.st_size==size)
            raw=os.pread(fd,size+1,0)
            need(len(raw)==size and sha(raw)==digest and
                 file_stamp(pre)==file_stamp(os.fstat(fd))==file_stamp(os.stat(n,dir_fd=root,follow_symlinks=False)))
            contents[n]=(raw,file_stamp(pre))
        finally:os.close(fd)
    return contents

def write_new(directory,name,raw):
    fd=os.open(name,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o400,dir_fd=directory)
    with os.fdopen(fd,'wb') as f:
        f.write(raw); f.flush(); os.fsync(f.fileno())
    os.fsync(directory)

def joined(actor,host,attempt,record,raw,transaction,worker,wrapper,candidate):
    tx,h=actor.obj(transaction),sha(transaction)
    att=actor.obj(attempt);parent=actor.obj(record)
    seen=actor.obj(candidate);inner=seen.get('wrapperNS')
    scope=actor.obj(raw['selection.json'])
    need(att['hostNS']==host and att['selectionSha256']==sha(raw['selection.json']) and
         att['intentSha256']==scope['intentSha256'] and att['members']==[t['member'] for t in scope['targets']] and
         parent['attemptSha256']==sha(attempt) and parent['exit']=={'returncode':0,'disposition':'returned'} and
         actor.separated(inner,host) and actor.transaction(raw,host)==transaction)
    worker_exit=dict(returncode=0,disposition='returned',transactionSha256=h,wrapperNS=inner)
    wrapper_exit=dict(returncode=0,disposition='returned',transactionSha256=h,hostNS=host)
    need(worker==wire(worker_exit) and wrapper==wire(wrapper_exit))
    measurement=seen['measurement'];actor.shape(measurement,raw,transaction)
    want=dict(schema='usct.private-restored-batch-candidate-terminal/v1',candidateOnly=True,authority=False,
              hostNS=host,wrapperNS=inner,transactionSha256=h,intentSha256=tx['intentSha256'],
              workerExitSha256=sha(worker),wrapperExitSha256=sha(wrapper),
              packetSha256=sha(wire(measurement)),measurement=measurement)
    need(candidate==wire(want))
    return dict(schema='usct.private-external-batch-namespace-join/v1',candidateOnly=True,authority=False,
                parentExitSha256=sha(record),candidateSha256=sha(candidate),transactionSha256=h,
                workerExitSha256=sha(worker),wrapperExitSha256=sha(wrapper),hostNS=host,wrapperNS=inner)

def finish(directory,attempt,result,a,b,validate):
    # Persist the true waited status before any capture or validation.
    record=wire(dict(schema='usct.private-external-parent-exit/v1',attemptSha256=sha(attempt),
                exit=result,finishedAtUnixNs=time.time_ns(),candidateOnly=True))
    write_new(directory,'parent-exit.json',record)
    raws={}
    for n,fd in (('stdout',a),('stderr',b)):
        size=os.fstat(fd).st_size
        need(0<=size<=CAP)
        raw=os.pread(fd,CAP+1,0);need(len(raw)==size)
        write_new(directory,n,raw);raws[n]={'bytes':size,'sha256':sha(raw)}
    write_new(directory,'capture.json',wire(dict(schema='usct.private-external-capture/v1',
                parentExitSha256=sha(record),output=raws,candidateOnly=True)))
    need(result=={'returncode':0,'disposition':'returned'} and
         raws['stdout']['bytes']==0 and raws['stderr']['bytes']==0)
    write_new(directory,'namespace-join.json',wire(validate(record)))

def approved_runtime(actor,approval,policy):
    python,expected=approval['python'],approval['pythonSha256']
    need(python==sys.executable==policy['python'] and expected==policy['pythonSha256'])
    return python,expected,actor.runtime_pin(python,expected)

def main():
    need(sys.flags.isolated and sys.flags.no_site and sys.flags.dont_write_bytecode and
         len(sys.argv)==3 and signal.getsignal(signal.SIGCHLD)==signal.SIG_DFL)
    approval_raw=external(sys.argv[1]);need(sha(approval_raw)==sys.argv[2]);approval=json.loads(approval_raw)
    need(wire(approval)==approval_raw and set(approval)=={'schema','rootPath','root','pins','reviewSha256','python','pythonSha256'} and
         re.fullmatch(r'[0-9a-f]{64}',approval['reviewSha256']) and
         re.fullmatch(r'[0-9a-f]{64}',approval['pythonSha256']) and approval['python']==sys.executable)
    expected_runner=reviewed_runner(approval['schema'])
    root=approval['rootPath'];need(root==os.path.realpath(root))
    from contextlib import ExitStack
    with ExitStack() as close:
        def held(fd):close.callback(os.close,fd);return fd
        rf=held(os.open(root,os.O_DIRECTORY|os.O_RDONLY|os.O_NOFOLLOW))
        files=launch_files(rf,approval['pins'],expected_runner)
        code,deploy,intent=(files[n][0] for n in ('runner.py','deployment.json','intent.json'))
        actor=types.ModuleType('reviewed_batch')
        exec(compile(code,'reviewed-batch.py','exec',dont_inherit=True),actor.__dict__)
        need(actor.ident(os.fstat(rf))==approval['root']==actor.ident(os.lstat(root)) and
             os.fstat(rf).st_uid==os.geteuid() and stat.S_IMODE(os.fstat(rf).st_mode)==0o700)
        policy=actor.obj(deploy);host=actor.capture_host(policy)
        python,pysha,py_pin=approved_runtime(actor,approval,policy)
        need(policy['intentSha256']==sha(intent))
        sf,of,reg=(held(actor.exact_dir(policy[n+'Path'],policy[n])) for n in ('stage','output','registry'))
        raw,snap=actor.collect(sf,policy['inputPins'])
        selection=actor.obj(raw['selection.json']);ordered=[t['member'] for t in selection['targets']]
        need(actor.obj(intent)['members']==ordered and selection['intentSha256']==sha(intent) and not os.listdir(of))
        txn=actor.transaction(raw,host);claim_name='batch-'+sha(txn)+'.claim'
        # Parent owns the mutex and conflict checks; mere absence here grants nothing.
        try:actor.named(reg,claim_name)
        except FileNotFoundError:pass
        else:need(False)
        need(actor.ns()==host)
        soft,hard=resource.getrlimit(resource.RLIMIT_FSIZE)
        bound=min([2000000]+[v for v in (soft,hard) if v>=0]);need(bound==2000000)
        resource.setrlimit(resource.RLIMIT_FSIZE,(bound,bound))
        os.mkdir('outer-control',0o700,dir_fd=rf) # never adopt an existing attempt
        df=held(os.open('outer-control',os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW,dir_fd=rf))
        attempt=wire(dict(schema='usct.private-external-batch-attempt/v1',candidateOnly=True,
            members=ordered,hostNS=host,approvalSha256=sha(approval_raw),
            codeSha256=sha(code),deploymentSha256=sha(deploy),intentSha256=sha(intent),
            selectionSha256=sha(raw['selection.json']),startedAtUnixNs=time.time_ns()))
        write_new(df,'attempt.json',attempt);os.fsync(rf)
        a=held(actor.memfd('outer-parent-stdout'));b=held(actor.memfd('outer-parent-stderr'))
        need(actor.ns()==host)
        result=actor.process([python,'-ISBO',os.path.join(root,'runner.py'),'parent',
                    os.path.join(root,'deployment.json'),sha(deploy),os.path.join(root,'intent.json')],(),a,b,45)
        def verify(record):
            need(actor.ns()==host and actor.ident(os.fstat(rf))==approval['root']==actor.ident(os.lstat(root)) and
                 launch_files(rf,approval['pins'],expected_runner)==files and external(sys.argv[1])==approval_raw and
                 actor.runtime_pin(python,pysha)==py_pin)
            for n,fd in (('stage',sf),('output',of),('registry',reg)):
                need(actor.ident(os.fstat(fd))==policy[n]==actor.ident(os.lstat(policy[n+'Path'])))
            need(actor.collect(sf,policy['inputPins'])==(raw,snap))
            names=('worker-exit.json','wrapper-exit.json','candidate.json')
            need(set(os.listdir(of))==set(names))
            claim=actor.leaf(reg,claim_name,8192)
            need(claim[0]==txn)
            inputs=[actor.leaf(of,n,CAP) for n in names]
            proof=joined(actor,host,attempt,record,raw,txn,*(p[0] for p in inputs))
            need(actor.leaf(reg,claim_name,8192)==claim and [actor.leaf(of,n,CAP) for n in names]==inputs)
            return proof
        finish(df,attempt,result,a,b,verify)

if __name__=='__main__':
    try:main()
    except (Exception,KeyboardInterrupt):raise SystemExit(31) from None
