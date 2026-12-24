"""Explicit-profile opt-in replacement transport. No default caller.

Invented and independently approved replacement scopes share one actor.
External exact approval and actual outer wait remain separate. Existing
runner/outer defaults unchanged.
"""
import base64
import hashlib
import json
import os
import re
import signal
import stat
import sys
import time
import types
from pathlib import Path

CODE_PINS={
 'olrc_archive_member.py':(18216,'4808cc264e9a77b580ad910be0ed7328a50a2ebbe1100a4e9669dc303cb26dbb'),
 'fresh_member_measurement.py':(16422,'2e29a7ee7bf3d6a64fbc8d6c3cec0a98efb671a87b7ea3e55ae4392b61268239'),
 'private_restored_member_registry.py':(7902,'8f7d6f96d502bab4ce94ad34074b3709cc81f759d2ffcbe1053bec060d809ea5'),
 'private_restored_documentary_recovery.py':(14859,'2366d824a0f8baa00a084cc8ae4bc4e53de7356839ff0cc60d83202e4878f1b6'),
 'private_restored_replacement_scan.py':(9850,'ccc0d70c0b2b9f41942b4a8f1d11a92da749a5a8acf59d832e6c032bd8420ed6'),
 'private_restored_replacement_measurement.py':(5955,'0806de65754b81d339c4f6edf3972e3850664848082b25bfb7e038a4dbe1cc11'),
 'private_restored_batch_runner.py':(20869,'1e7fa3a6640743f4c95fe3fa4b42b764b8664bddc2779b1f1324b52d61de699e'),
 'private_derived_collector.py':(27408,'69e844aba50b1f95feafa4b4082fcfe1968c7181313fef36792aa4fc354898da'),
 'private_owned_namespace_teardown.py':(7309,'c93bd7d9ba4c52d90320da94f3de066ec7c958084223fbb42fadf062fdd6484d')}
SCRIPT=Path(os.path.realpath(__file__))
ROOT=SCRIPT.parent.parent
WORKSPACE=Path('/workspace/scratch/a3b7b0c32f94')
REAL_REGISTRY=WORKSPACE/'civic-431-restored-v0-singleton-registry'
PYTHON='/usr/bin/python3.13'
UNSHARE='/usr/bin/unshare'
CAP=512*1024
REVIEWS_CAP=8*1024*1024
APPROVAL='usct.private-restored-invented-replacement-transport-approval/v2'
REAL_APPROVAL='usct.private-restored-reviewed-replacement-transport-approval/v1'
BUNDLE='usct.private-restored-replacement-transport-bundle/v2'
FALSES=dict(candidateAuthority=False,censusAuthority=False,roleAuthority=False,routeAuthority=False,searchAuthority=False,releaseAuthority=False)
SUCCESS={'returncode':0,'disposition':'returned'}
STOP=[]
STOP_SIGNALS={signal.SIGINT,signal.SIGTERM}

def running():return not STOP and not signal.sigpending()&STOP_SIGNALS
def latch(sig,_frame):STOP.append(sig)


def need(v):
    if not v:raise ValueError('invented-replacement-transport-held')
def sha(b):return hashlib.sha256(b).hexdigest()
def hexpin(s):return type(s) is str and re.fullmatch('[0-9a-f]{64}',s) is not None
def wire(x):return json.dumps(x,sort_keys=True,separators=(',',':'),allow_nan=False).encode('ascii')+b'\n'
def obj(b):
    x=json.loads(b);need(type(x) is dict and wire(x)==b);return x
def exact(x,*keys):return type(x) is dict and set(x)==set(keys)
def stamp(s):return [s.st_dev,s.st_ino,s.st_mode,s.st_uid,s.st_gid,s.st_nlink,s.st_size,s.st_mtime_ns,s.st_ctime_ns]
def root_profile():
    if ROOT.parent==Path('/tmp') and re.fullmatch('civic-restored-replacement-invented-[A-Za-z0-9_-]+',ROOT.name):return 'invented'
    if ROOT.parent==WORKSPACE and re.fullmatch('civic-431-restored-replacement-v1-[A-Za-z0-9_-]+',ROOT.name):return 'replacement'
    need(False)

def root_guard():
    need(sys.flags.isolated and sys.flags.no_site and sys.flags.dont_write_bytecode and sys.executable==PYTHON and
         ROOT.resolve()==ROOT and SCRIPT.parent==ROOT/'code' and SCRIPT.name=='private_restored_replacement_runner.py')
    profile=root_profile()
    for directory in (ROOT,SCRIPT.parent):
        st=directory.lstat();need(stat.S_ISDIR(st.st_mode) and stat.S_IMODE(st.st_mode)==0o700 and st.st_uid==os.geteuid())
    return profile

def scope_paths(profile,archive,registry):
    need(profile==root_profile() and type(archive) is str and type(registry) is str)
    if profile=='invented':
        need(archive==str(ROOT/'invented.zip') and registry==str(ROOT/'registry'))
    else:
        path=Path(archive)
        need(registry==str(REAL_REGISTRY) and path.parent.parent==WORKSPACE and path.name=='fresh-source.zip' and
             re.fullmatch('civic-431-aggregate-v0-custody-[A-Za-z0-9_-]+',path.parent.name) is not None)

def scope_approval(p,profile):
    need(exact(p,'schema','profile','inventedOnly','inventedRunAuthorized','actualRunAuthorized','rootPath','rootIdentity','codeIdentity',
              'registryPath','registryIdentity','lockStamp','archivePath','custodySha256','source','outputIdentity','evidencePin',
              'registryReviewsPin','recipeSha256','runnerSha256','python','pythonSha256','unshare','unshareSha256','independentReviewSha256')
         and p['profile']==profile and p['rootPath']==str(ROOT) and p['python']==PYTHON and p['unshare']==UNSHARE and
         all(hexpin(p[k]) for k in ('custodySha256','recipeSha256','runnerSha256','independentReviewSha256','pythonSha256','unshareSha256')))
    if profile=='invented':
        need(p['schema']==APPROVAL and p['inventedOnly'] is p['inventedRunAuthorized'] is True and p['actualRunAuthorized'] is False)
    else:
        need(profile=='replacement' and p['schema']==REAL_APPROVAL and p['inventedOnly'] is p['inventedRunAuthorized'] is False and p['actualRunAuthorized'] is True)
    scope_paths(profile,p['archivePath'],p['registryPath'])


def code_leaf(name,pin=None):
    p=SCRIPT.parent/name
    need(p.resolve()==p)
    fd=os.open(p,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
    try:
        s=os.fstat(fd);need(stat.S_ISREG(s.st_mode) and s.st_uid==os.geteuid() and s.st_nlink==1 and
              stat.S_IMODE(s.st_mode)==0o400 and 0<s.st_size<=65536)
        b=os.pread(fd,s.st_size+1,0)
        need(len(b)==s.st_size and stamp(s)==stamp(os.fstat(fd))==stamp(p.lstat()))
        need(pin is None or (len(b),sha(b))==pin)
        return b,stamp(s)
    finally:os.close(fd)

def code_snapshot():
    root_guard();need(set(os.listdir(SCRIPT.parent))==set(CODE_PINS)|{SCRIPT.name})
    return {n:code_leaf(n,CODE_PINS.get(n)) for n in (*CODE_PINS,SCRIPT.name)}

def load_reviewed(snapshot):
    # Exact closed sibling modules only; no ambient sys.path prepending.
    # Collector independently loads its exact reviewed ordinary process helper.
    order=('olrc_archive_member.py','fresh_member_measurement.py','private_restored_member_registry.py',
           'private_restored_documentary_recovery.py','private_restored_replacement_scan.py',
           'private_restored_replacement_measurement.py','private_derived_collector.py','private_owned_namespace_teardown.py')
    for n in order:
        name=n[:-3];m=types.ModuleType(name);m.__file__=str(SCRIPT.parent/n);sys.modules[name]=m
        exec(compile(snapshot[n][0],m.__file__,'exec',dont_inherit=True),m.__dict__)
    return (sys.modules['private_restored_batch_runner'],sys.modules['private_restored_replacement_scan'],
            sys.modules['private_restored_replacement_measurement'],sys.modules['private_owned_namespace_teardown'],
            sys.modules['private_derived_collector'])

def recipe(snapshot):
    return wire(dict(schema='usct.private-restored-recipe-identity/v1',runnerSha256=sha(snapshot[SCRIPT.name][0]),
                     measurementSha256=CODE_PINS['private_restored_replacement_measurement.py'][1],
                     archiveReaderSha256=CODE_PINS['olrc_archive_member.py'][1],
                     registrySha256=CODE_PINS['private_restored_replacement_scan.py'][1]))

def decode(raw):
    need(type(raw) is str and len(raw)<=CAP)
    b=base64.b64decode(raw,validate=True)
    need(base64.b64encode(b).decode('ascii')==raw)
    return b

def decode_evidence(x):
    need(exact(x,'review_raw','review_sha256','inputs','proposalSha256','intent_raw','intent_sha256','approval_raw','approval_sha256') and type(x['inputs']) is dict)
    y=dict(x)
    for k in ('review_raw','intent_raw','approval_raw'):y[k]=decode(x[k])
    y['inputs']={k:decode(v) for k,v in x['inputs'].items()}
    return y

def worker_args(b,actor):
    need(exact(b,'schema','profile','hostNS','nonce','gateTokenSha256','transactionSha256','attemptSha256','transportApproval','transportApprovalSha256',
              'evidence','registryIdentity','lockStamp','claim','claimName','claimStamp','recipeSha256','runnerSha256') and b['schema']==BUNDLE and
         all(hexpin(b[k]) for k in ('nonce','gateTokenSha256','transactionSha256','attemptSha256','transportApprovalSha256','recipeSha256','runnerSha256')))
    approval=decode(b['transportApproval']);need(sha(approval)==b['transportApprovalSha256'])
    p=obj(approval);scope_approval(p,b['profile'])
    rootfd=os.open(ROOT,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:need(actor.leaf(rootfd,'external-approval.json',16384)[0]==approval and wire(actor.ident(os.fstat(rootfd)))==wire(p['rootIdentity']))
    finally:os.close(rootfd)
    evidence=decode_evidence(b['evidence']);custody=obj(evidence['inputs']['custody'])
    need(custody['path']==p['archivePath'] and sha(evidence['inputs']['custody'])==p['custodySha256'] and
         wire(b['registryIdentity'])==wire(p['registryIdentity']) and wire(b['lockStamp'])==wire(p['lockStamp']) and
         b['recipeSha256']==p['recipeSha256'] and b['runnerSha256']==p['runnerSha256'])
    if b['profile']=='invented':need(custody['libraryFileId']=='libfile_invented')
    else:need(custody['libraryFileId']!='libfile_invented')
    claim=decode(b['claim']);need(sha(claim)==b['transactionSha256'])
    record=obj(claim);need(wire(record['proposal']['source'])==wire(p['source']) and
         hexpin(record['recipeConflictKey']) and b['claimName']=='replacement-'+record['recipeConflictKey']+'.claim')
    return dict(path=custody['path'],evidence=evidence,host=b['hostNS'],registry_path=p['registryPath'],
        registry_id=b['registryIdentity'],lock_stamp=b['lockStamp'],claim_raw=claim,
        claim_sha256=b['transactionSha256'],reviewed_recipe_sha256=b['recipeSha256'])

def verify_inherited_claim(b,args,regfd,lockfd):
    # Original reserve-winning parent's open file descriptions, inherited
    # through both pass_fds boundaries. Never reopen or unlock in a child.
    registry=sys.modules['private_restored_member_registry']
    need(regfd!=lockfd)
    registry.registry_names(args['registry_path'],regfd,b['registryIdentity'],lockfd,b['lockStamp'])
    claim,stamp=registry.leaf(regfd,b['claimName'])
    need(claim==args['claim_raw'] and wire(stamp)==wire(b['claimStamp']))


def worker(snapshot,mods,bfd,out,ackfd,parentfd,gatefd,regfd,lockfd):
    actor,_,measure,teardown,collector=mods
    b=obj(actor.fromseal(bfd,CAP));args=worker_args(b,actor);verify_inherited_claim(b,args,regfd,lockfd)
    need(b['runnerSha256']==sha(snapshot[SCRIPT.name][0]) and sha(recipe(snapshot))==b['recipeSha256'] and
         args['evidence']['inputs']['newRecipe']==recipe(snapshot))
    inner=actor.ns()
    need(os.getppid()==1 and inner==actor.ns('1') and actor.separated(inner,b['hostNS']))
    ack=obj(actor.fromseal(ackfd,8192));ready,_=actor.leaf(out,'namespace-ready.json',8192);r=obj(ready)
    need(ack==dict(nonce=b['nonce'],readySha256=sha(ready)) and r['transactionSha256']==b['transactionSha256'] and
         r['nonceSha256']==sha(bytes.fromhex(b['nonce'])) and r['innerNS']==inner and r['hostNS']==b['hostNS'])
    attempt,_=actor.leaf(out,'attempt.json',8192);at=obj(attempt)
    need(sha(attempt)==b['attemptSha256'] and at['transactionSha256']==b['transactionSha256'] and at['transportApprovalSha256']==b['transportApprovalSha256'] and
         at['nonceSha256']==sha(bytes.fromhex(b['nonce'])) and at['gateTokenSha256']==b['gateTokenSha256'] and at['profile']==b['profile'] and
         at['claimName']==b['claimName'] and wire(at['claimStamp'])==wire(b['claimStamp']))
    gate=collector.bounded(gatefd,time.monotonic()+2);os.close(gatefd)
    need(len(gate)==32 and sha(gate)==b['gateTokenSha256'] and not teardown.dead(parentfd))
    actor.exclusive(out,'worker-start.json',wire(dict(transactionSha256=b['transactionSha256'],attemptSha256=b['attemptSha256'],
        readySha256=sha(ready),gateTokenSha256=b['gateTokenSha256'],candidateOnly=True,authority=False)))
    # Live parent-only token, parent pidfd and consumed start marker precede
    # worker data access. The inherited lock description retains the lease
    # even if the reserve-winning parent dies during the bounded read.
    verify_inherited_claim(b,args,regfd,lockfd);need(not teardown.dead(parentfd))
    receipt=wire(measure.measure_replacement_worker(**args))
    verify_inherited_claim(b,args,regfd,lockfd);need(not teardown.dead(parentfd))
    need(len(receipt)<=actor.CAP and code_snapshot()==snapshot)
    actor.writeall(1,receipt)

def wrapper(snapshot,mods,bfd,out,rw,ar,parentfd,gatefd,regfd,lockfd):
    actor,_,_,teardown,collector=mods
    b=obj(actor.fromseal(bfd,CAP));args=worker_args(b,actor);verify_inherited_claim(b,args,regfd,lockfd);need(not teardown.dead(parentfd))
    need(b['runnerSha256']==sha(snapshot[SCRIPT.name][0]) and sha(recipe(snapshot))==b['recipeSha256'])
    inner=actor.isolated(b['hostNS']);actor.limits()
    pkt=wire(dict(schema=teardown.READY,transactionSha256=b['transactionSha256'],nonce=b['nonce'],innerNS=inner))
    need(os.write(rw,pkt)==len(pkt));os.close(rw)
    ack=obj(collector.bounded(ar,time.monotonic()+2));os.close(ar)
    ready,_=actor.leaf(out,'namespace-ready.json',8192);r=obj(ready)
    need(ack==dict(nonce=b['nonce'],readySha256=sha(ready)) and r['transactionSha256']==b['transactionSha256'] and
         r['innerNS']==inner and r['hostNS']==b['hostNS'])
    token=actor.memfd('invented-replacement-ack',wire(ack))
    a,err=actor.memfd('invented-replacement-worker'),actor.memfd('invented-replacement-err')
    try:
        result=actor.process([sys.executable,'-ISBO',str(SCRIPT),'worker',str(bfd),str(out),str(token),str(parentfd),str(gatefd),str(regfd),str(lockfd)],
                             (bfd,out,token,parentfd,gatefd,regfd,lockfd),a,err,20)
        actor.exclusive(out,'worker-exit.json',wire(dict(result,transactionSha256=b['transactionSha256'],wrapperNS=inner)))
        verify_inherited_claim(b,args,regfd,lockfd)
        need(result==SUCCESS and os.fstat(err).st_size==0)
        raw=actor.readfd(a,actor.CAP);need(code_snapshot()==snapshot)
        actor.writeall(1,raw)
    finally:os.close(token);os.close(a);os.close(err)

def expected_receipt(got,measure,record,restored,plan,evidence,claim_sha):
    p=record['proposal'];member_sha=got.get('memberSha256');need(hexpin(member_sha))
    want=dict(schema=measure.SCHEMA,archiveSha256=restored['archiveSha256'],edition=p['source']['edition'],generation=plan['generation'],
        inventorySha256=plan['inventorySha256'],listingSha256=plan['listingSha256'],restrictionSha256=p['restrictionSha256'],
        restoredCustodySha256=p['custodySha256'],legacyMemberKey=p['legacyMemberKey'],replacementKey=p['replacementKey'],
        executableRecipeSha256=p['executableRecipeSha256'],newRecipeSha256=p['newRecipeSha256'],
        proposalSha256=evidence['proposalSha256'],intentSha256=record['intentSha256'],approvalSha256=record['approvalSha256'],
        registryCommitSha256=claim_sha,member=plan['member'],memberBytes=plan['memberBytes'],memberCrc32=plan['memberCrc32'],
        memberSha256=member_sha,originalMemberEofVerified=True,measurementOnly=True,historicalNeverIssuedProven=False,
        workerExitObserved=False,outerExitObserved=False,**FALSES)
    need(wire(got)==wire(want))

def parent(snapshot,mods,profile,approval_path,approval_pin):
    actor,scan,measure,teardown,_=mods
    need(approval_path==str(ROOT/'external-approval.json') and hexpin(approval_pin))
    rootfd=os.open(ROOT,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:
        raw,approval_stamp=actor.leaf(rootfd,'external-approval.json',16384);need(sha(raw)==approval_pin)
        p=obj(raw)
        scope_approval(p,profile)
        need(wire(p['rootIdentity'])==wire(actor.ident(os.fstat(rootfd)))==wire(actor.ident(os.lstat(ROOT))) and
             wire(p['codeIdentity'])==wire(actor.ident(os.lstat(SCRIPT.parent))) and p['runnerSha256']==sha(snapshot[SCRIPT.name][0]) and
             p['recipeSha256']==sha(recipe(snapshot)))
        py=actor.runtime_pin(p['python'],p['pythonSha256']);un=actor.runtime_pin(p['unshare'],p['unshareSha256'])
        ev,ev_stamp=actor.leaf(rootfd,'evidence.json',CAP)
        need(wire(p['evidencePin'])==wire([len(ev),sha(ev),ev_stamp]))
        encoded=obj(ev);evidence=decode_evidence(encoded)
        reviews_raw,reviews_stamp=actor.leaf(rootfd,'registry-reviews.json',REVIEWS_CAP)
        need(wire(p['registryReviewsPin'])==wire([len(reviews_raw),sha(reviews_raw),reviews_stamp]))
        reviews_obj=obj(reviews_raw);need(len(reviews_obj)<=128 and all(hexpin(k) for k in reviews_obj))
        reviews={k:decode_evidence(v) for k,v in reviews_obj.items()}
        if profile=='invented':need(not reviews)
        need(evidence['inputs']['newRecipe']==recipe(snapshot))
        custody=obj(evidence['inputs']['custody'])
        need(custody['path']==p['archivePath'] and sha(evidence['inputs']['custody'])==p['custodySha256'])
        if profile=='invented':need(custody['libraryFileId']=='libfile_invented')
        else:need(custody['libraryFileId']!='libfile_invented')
        arch=actor.archive_metadata(custody)
        out=actor.exact_dir(str(ROOT/'output'),p['outputIdentity']);host=actor.ns()
        try:
            need(not os.listdir(out) and running())
            # Pure documentary approval verification before reservation.
            record,_=scan.reviewed_claim(evidence,host,p['registryPath'],p['registryIdentity'],p['lockStamp'])
            need(wire(record['proposal']['source'])==wire(p['source']))
            # Bound sealed bundle before consuming the claim. This is only a
            # conservative encoded-size calculation, never an issued claim.
            need(len(ev)+2*len(raw)+2*len(wire(record))+8192<=CAP and running())
            with scan.reserve_replacement(path=p['registryPath'],registry_id=p['registryIdentity'],lock_stamp=p['lockStamp'],
                                          evidence=evidence,reviews=reviews,host=host) as lease:
                claim=lease['transaction'];txn=lease['registryCommitSha256']
                need(claim==wire(record) and txn==sha(claim));lease['requireLive']()
                _,restored,plan,_=measure.approved_replacement(evidence=evidence,host=host,registry_path=p['registryPath'],
                    registry_id=p['registryIdentity'],lock_stamp=p['lockStamp'],claim_raw=claim,claim_sha256=txn,
                    reviewed_recipe_sha256=p['recipeSha256'])
                nonce=os.urandom(32).hex();gate_token=os.urandom(32)
                parentfd=os.pidfd_open(os.getpid(),0)
                need(not os.get_inheritable(parentfd) and not teardown.dead(parentfd))
                attempt=wire(dict(schema='usct.private-restored-replacement-transport-attempt/v2',profile=profile,
                    transactionSha256=txn,transportApprovalSha256=approval_pin,recipeSha256=p['recipeSha256'],
                    nonceSha256=sha(bytes.fromhex(nonce)),gateTokenSha256=sha(gate_token),
                    parentHostPid=os.getpid(),parentStarttime=mods[-1].starttime(os.getpid()),
                    claimName=lease['claimName'],claimStamp=lease['claimStamp'],candidateOnly=True,authority=False))
                attempt_stamp=actor.exclusive(out,'attempt.json',attempt)
                bundle=actor.memfd('replacement-inputs',wire(dict(schema=BUNDLE,profile=profile,hostNS=host,nonce=nonce,
                    gateTokenSha256=sha(gate_token),transactionSha256=txn,attemptSha256=sha(attempt),
                    transportApproval=base64.b64encode(raw).decode('ascii'),transportApprovalSha256=approval_pin,
                    evidence=encoded,registryIdentity=p['registryIdentity'],lockStamp=p['lockStamp'],
                    claim=base64.b64encode(claim).decode('ascii'),claimName=lease['claimName'],claimStamp=lease['claimStamp'],
                    recipeSha256=p['recipeSha256'],runnerSha256=p['runnerSha256'])))
                rr,rw=os.pipe2(os.O_CLOEXEC);ar,aw=os.pipe2(os.O_CLOEXEC);gr,gw=os.pipe2(os.O_CLOEXEC)
                os.set_blocking(rr,False);os.set_blocking(aw,False);os.set_blocking(gw,False)
                a,err=actor.memfd('replacement-wrapper'),actor.memfd('replacement-wrapper-err')
                fds={parentfd,bundle,rr,rw,ar,aw,gr,gw,a,err};buf=bytearray();owner=None;started=False
                def close(fd):
                    if fd in fds:os.close(fd);fds.remove(fd)
                def unchanged():
                    need(running() and actor.ns()==host and wire(actor.ident(os.fstat(rootfd)))==wire(p['rootIdentity'])==wire(actor.ident(os.lstat(ROOT))) and
                        wire(actor.ident(os.fstat(out)))==wire(p['outputIdentity'])==wire(actor.ident(os.lstat(ROOT/'output'))) and
                        wire(actor.ident(os.lstat(SCRIPT.parent)))==wire(p['codeIdentity']) and code_snapshot()==snapshot and
                        actor.leaf(rootfd,'external-approval.json',16384)==(raw,approval_stamp) and
                        actor.leaf(rootfd,'evidence.json',CAP)==(ev,ev_stamp) and actor.leaf(rootfd,'registry-reviews.json',REVIEWS_CAP)==(reviews_raw,reviews_stamp) and actor.archive_metadata(custody)==arch and
                        actor.runtime_pin(p['python'],p['pythonSha256'])==py and actor.runtime_pin(p['unshare'],p['unshareSha256'])==un)
                    lease['requireLive']()
                def poll(leader,until,stopped):
                    nonlocal owner,started
                    if owner is not None:return
                    if not started:close(rw);close(ar);close(gr);started=True
                    try:z=os.read(rr,8193-len(buf))
                    except BlockingIOError:return
                    need(bool(z));buf.extend(z);need(len(buf)<=8192)
                    if b'\n' not in buf:return
                    need(buf.endswith(b'\n') and buf.count(b'\n')==1)
                    try:need(os.read(rr,1)==b'')
                    except BlockingIOError:pass
                    # Parent owns the held registry lease and checks custody
                    # immediately before enabling the exact isolated worker.
                    unchanged()
                    owner=teardown.ReadyOwner(leader,bytes(buf),txn,nonce,host,out)
                    lease['requireLive']();owner.ack(aw,until,lambda:stopped() or not running());close(aw)
                    mask=signal.pthread_sigmask(signal.SIG_BLOCK,STOP_SIGNALS)
                    try:
                        lease['requireLive']();need(running() and not stopped() and time.monotonic()<until and not teardown.dead(parentfd))
                        need(os.write(gw,gate_token)==len(gate_token));close(gw)
                    finally:signal.pthread_sigmask(signal.SIG_SETMASK,mask)
                try:
                    unchanged()
                    result=actor.process([p['unshare'],'--map-current-user','--net','--pid','--fork','--kill-child=SIGKILL','--mount-proc',
                        p['python'],'-ISBO',str(SCRIPT),'wrapper',*map(str,(bundle,out,rw,ar,parentfd,gr,lease['registryFd'],lease['lockFd']))],
                        (bundle,out,rw,ar,parentfd,gr,lease['registryFd'],lease['lockFd']),a,err,25,_ready_poll=poll)
                    wrapper_exit=wire(dict(result,transactionSha256=txn,hostNS=host))
                    wrapper_stamp=actor.exclusive(out,'wrapper-exit.json',wrapper_exit)
                    need(result==SUCCESS and owner is not None and os.fstat(err).st_size==0)
                    worker_exit,worker_stamp=actor.leaf(out,'worker-exit.json',8192)
                    packet=actor.readfd(a,actor.CAP);expected_receipt(obj(packet),measure,record,restored,plan,evidence,txn)
                    joined=owner.success(result,worker_exit,wrapper_exit)
                    unchanged()
                    joined_pair=actor.leaf(out,'namespace-teardown.json',8192);need(joined_pair[0]==joined)
                    worker_start=actor.leaf(out,'worker-start.json',8192)
                    need(worker_start[0]==wire(dict(transactionSha256=txn,attemptSha256=sha(attempt),readySha256=sha(owner.ready),gateTokenSha256=sha(gate_token),candidateOnly=True,authority=False)))
                    receipts={'attempt.json':(attempt,attempt_stamp),'namespace-ready.json':(owner.ready,owner.ready_stamp),'worker-start.json':worker_start,
                        'worker-exit.json':(worker_exit,worker_stamp),'wrapper-exit.json':(wrapper_exit,wrapper_stamp),
                        'namespace-teardown.json':joined_pair}
                    need(set(os.listdir(out))==set(receipts) and all(actor.leaf(out,n,actor.CAP)==pair for n,pair in receipts.items()))
                    receipts['worker-receipt.json']=(packet,actor.exclusive(out,'worker-receipt.json',packet))
                    terminal=wire(dict(schema='usct.private-restored-replacement-transport-terminal/v2',profile=profile,
                        transactionSha256=txn,transportApprovalSha256=approval_pin,recipeSha256=p['recipeSha256'],
                        workerReceiptSha256=sha(packet),workerStartSha256=sha(worker_start[0]),workerExitSha256=sha(worker_exit),wrapperExitSha256=sha(wrapper_exit),
                        teardownSha256=sha(joined),workerExitObserved=True,outerExitObserved=False,custodyObserved=True,
                        registryObserved=True,candidateOnly=True,authority=False,actualRunAuthorized=False,claimAuthority=False,publicationAuthority=False,**FALSES))
                    receipts['transport-terminal.json']=(terminal,actor.exclusive(out,'transport-terminal.json',terminal))
                    unchanged();need(set(os.listdir(out))==set(receipts) and all(actor.leaf(out,n,actor.CAP)==pair for n,pair in receipts.items()))
                finally:
                    if owner is not None:owner.close()
                    for fd in tuple(fds):close(fd)
        finally:os.close(out)
    finally:os.close(rootfd)

def main():
    root_guard();snapshot=code_snapshot();mods=load_reviewed(snapshot)
    if len(sys.argv)==4 and sys.argv[1] in ('parent-invented','parent-replacement'):
        profile=sys.argv[1].removeprefix('parent-');need(profile==root_profile())
        for sig in STOP_SIGNALS:signal.signal(sig,latch)
        parent(snapshot,mods,profile,sys.argv[2],sys.argv[3]);need(running())
    elif len(sys.argv)==10 and sys.argv[1]=='wrapper':wrapper(snapshot,mods,*map(int,sys.argv[2:]))
    elif len(sys.argv)==9 and sys.argv[1]=='worker':worker(snapshot,mods,*map(int,sys.argv[2:]))
    else:need(False)
if __name__=='__main__':
    try:main()
    except (Exception,KeyboardInterrupt):raise SystemExit(31) from None
