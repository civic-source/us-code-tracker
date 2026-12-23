"""Private registry transaction for an independently reviewed restored-member scope."""
from contextlib import contextmanager
import fcntl
import hashlib
import json
import os
import re
import stat

HEX=re.compile(r'[0-9a-f]{64}')
MEMBER=re.compile(r'usc(?:0[1-9]|[1-4][0-9]|5[0-4])\.xml')
STOP={'usc01.xml','usc25.xml','usc51.xml','usc52.xml','usc53.xml'}
LEGACY=re.compile(r'([0-9a-f]{64})\.claim')
BATCH=re.compile(r'batch-([0-9a-f]{64})\.claim')
FLAGS=os.O_CLOEXEC|os.O_NOFOLLOW|os.O_NONBLOCK
CAP=8192
FILES=128
TOTAL=16*1024*1024
LARGE_MAX=128*1024*1024
SELECTION='usct.private-restored-member-selection/v1'
LARGE_SELECTION='usct.private-restored-large-singleton-selection/v1'
RESERVATION='usct.private-restored-member-reservation/v1'
LARGE_RESERVATION='usct.private-restored-large-singleton-reservation/v1'

def need(ok):
    if not ok:raise ValueError('private-member-reservation-held')

def wire(obj):
    return json.dumps(obj,sort_keys=True,separators=(',',':'),allow_nan=False).encode('ascii')+b'\n'

def digest(raw):return hashlib.sha256(raw).hexdigest()

def hexpin(value):return type(value) is str and bool(HEX.fullmatch(value))

def parse(raw):
    need(type(raw) is bytes and 0<len(raw)<=CAP)
    val=json.loads(raw)
    need(type(val) is dict and wire(val)==raw)
    return val

def identity(s):return [s.st_dev,s.st_ino,s.st_mode,s.st_uid,s.st_gid]

def stamp(s):return identity(s)+[s.st_nlink,s.st_size,s.st_mtime_ns,s.st_ctime_ns]

def named(fd,name):return os.stat(name,dir_fd=fd,follow_symlinks=False)

def member_key(archive,member):
    need(hexpin(archive) and type(member) is str and MEMBER.fullmatch(member) and member not in STOP)
    return digest(wire(dict(archiveSha256=archive,member=member,purpose='digest-only')))

def targets(items,archive,*,large=False):
    need(type(large) is bool and type(items) is list and 1<=len(items)<=(1 if large else 2))
    for r in items:
        need(type(r) is dict and set(r)=={'member','memberBytes','conflictKey','eligibilitySha256','planSha256','policySha256'} and
             r['conflictKey']==member_key(archive,r['member']) and type(r['memberBytes']) is int and
             (TOTAL if large else 0)<r['memberBytes']<=(LARGE_MAX if large else TOTAL) and all(hexpin(r[k]) for k in ('eligibilitySha256','planSha256','policySha256')))
    keys=[r['conflictKey'] for r in items]
    need(len(set(keys))==len(keys) and (large or sum(r['memberBytes'] for r in items)<=TOTAL))
    return keys

def observed_host(v):
    return type(v) is list and len(v)==2 and all(type(value) is str and
        re.fullmatch(rf'{name}:\[[1-9][0-9]*\]',value)
        for name,value in zip(('net','pid'),v,strict=True))

def leaf(reg,name):
    fd=os.open(name,os.O_RDONLY|FLAGS,dir_fd=reg)
    try:
        s=os.fstat(fd)
        need(stat.S_ISREG(s.st_mode) and stat.S_IMODE(s.st_mode)==0o400 and
             s.st_uid==os.geteuid() and s.st_nlink==1 and 0<s.st_size<=CAP)
        raw=os.pread(fd,s.st_size+1,0)
        need(len(raw)==s.st_size and stamp(s)==stamp(os.fstat(fd))==stamp(named(reg,name)))
        return raw,stamp(s)
    finally:os.close(fd)

def scan(reg):
    used=set();count=0
    with os.scandir(reg) as entries:
        for entry in entries:
            name=entry.name;count+=1;need(count<=FILES)
            if name=='registry.lock':continue
            old=LEGACY.fullmatch(name)
            if old:
                # An existing singleton name consumes the key, including
                # empty/partial files. Never interpret it as an authorization.
                key=old[1];need(key not in used);used.add(key);continue
            pat=BATCH.fullmatch(name);need(pat is not None)
            raw,_=leaf(reg,name);tx=parse(raw)
            need(pat[1]==digest(raw) and set(tx)=={'schema','purpose','archiveSha256','intentSha256',
                 'hostNS','targets','selectionSha256'} and
                 tx['schema'] in (RESERVATION,LARGE_RESERVATION) and tx['purpose']=='digest-only' and
                 observed_host(tx['hostNS']) and all(hexpin(tx[k]) for k in ('archiveSha256','intentSha256','selectionSha256')))
            keys=targets(tx['targets'],tx['archiveSha256'],large=tx['schema']==LARGE_RESERVATION)
            need(used.isdisjoint(keys));used.update(keys)
    return used,count

def registry_names(path,reg,reg_id,lock,lock_pin):
    need(path==os.path.realpath(path) and identity(os.lstat(path))==reg_id==identity(os.fstat(reg)) and
         stamp(named(reg,'registry.lock'))==lock_pin==stamp(os.fstat(lock)))

def write_claim(reg,name,raw):
    fd=os.open(name,os.O_WRONLY|os.O_CREAT|os.O_EXCL|FLAGS,0o400,dir_fd=reg)
    try:
        view=memoryview(raw)
        while view:
            n=os.write(fd,view);need(n>0);view=view[n:]
        os.fsync(fd);st=stamp(os.fstat(fd));need(st==stamp(named(reg,name)))
    finally:os.close(fd)
    os.fsync(reg)
    need(leaf(reg,name)==(raw,st))
    return st

@contextmanager
def reserve_targets(*,path,registry_id,lock_stamp,selection,selection_sha256,host):
    """Yield only to this lock owner after durable allocation.

    Selection and physical registry pins come from the exact independent
    rollout approval; SHA equality alone is not authorization. Both old and
    new future writers must use this registry/lock protocol. Caller must
    confirm current namespace, source control eligibility and process scope
    before entry and keep both FDs held/inherited through worker completion.
    """
    need(type(selection) is bytes and 0<len(selection)<=CAP and hexpin(selection_sha256) and
         digest(selection)==selection_sha256 and observed_host(host))
    scope=parse(selection)
    need(set(scope)=={'schema','archiveSha256','intentSha256','targets','knownTombstones'} and
         scope['schema'] in (SELECTION,LARGE_SELECTION) and
         hexpin(scope['archiveSha256']) and hexpin(scope['intentSha256']))
    large=scope['schema']==LARGE_SELECTION
    keys=targets(scope['targets'],scope['archiveSha256'],large=large)
    known=scope['knownTombstones']
    need(type(known) is list and len(known)<=256 and all(hexpin(k) for k in known) and
         known==sorted(set(known)) and set(known).isdisjoint(keys))
    need(type(path) is str and path.startswith('/') and path==os.path.realpath(path))
    reg=os.open(path,os.O_RDONLY|os.O_DIRECTORY|FLAGS)
    try:
        st=os.fstat(reg)
        need(st.st_uid==os.geteuid() and stat.S_IMODE(st.st_mode)==0o700 and registry_id==identity(st))
        lock=os.open('registry.lock',os.O_RDWR|FLAGS,dir_fd=reg)
        try:
            st=os.fstat(lock)
            need(stat.S_ISREG(st.st_mode) and stat.S_IMODE(st.st_mode)==0o600 and st.st_nlink==1 and
                 st.st_uid==os.geteuid() and st.st_size==0 and lock_stamp==stamp(st))
            fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
            registry_names(path,reg,registry_id,lock,lock_stamp)
            occupied,count=scan(reg)
            need(count<FILES and occupied.isdisjoint(keys))
            b=wire(dict(schema=LARGE_RESERVATION if large else RESERVATION,purpose='digest-only',
                archiveSha256=scope['archiveSha256'],intentSha256=scope['intentSha256'],
                hostNS=host,targets=scope['targets'],selectionSha256=selection_sha256))
            need(len(b)<=CAP)
            h=digest(b);name='batch-'+h+'.claim'
            registry_names(path,reg,registry_id,lock,lock_stamp)
            pinned=write_claim(reg,name,b)
            def live():
                registry_names(path,reg,registry_id,lock,lock_stamp)
                need(leaf(reg,name)==(b,pinned))
            live()
            # No exception after this point can remove or reuse the mark.
            yield dict(registryFd=reg,lockFd=lock,claimName=name,claimStamp=pinned,
                       transaction=b,registryCommitSha256=h,requireLive=live)
            live()
        finally:os.close(lock)
    finally:os.close(reg)
