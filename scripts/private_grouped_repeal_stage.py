"""Proposed private grouped staging seam; no parsing or release authority here."""
import hashlib
import json
import os
import stat
import tempfile
from pathlib import Path

PART_CAP=32768
PART_LIMIT=3
MANIFEST_CAP=4096
AUTHORITY_CAP=16384
PROFILE_PIN='f1d9402f0a247c7a7ce2866d466a1f7ad3e6dc4bbaa7eb781cd5e7e6ed45478c'

def need(ok,message):
    if not ok:
        raise ValueError(message)

def sha(raw):
    return hashlib.sha256(raw).hexdigest()

def authority(raw):
    # Scope is immutable. An optional caller-provided SHA is not a trust upgrade.
    need(type(raw) is bytes and 0<len(raw)<=AUTHORITY_CAP and sha(raw)==PROFILE_PIN,
         'wrong independently reviewed grouped projection manifest')
    return json.loads(raw)

def commit_private(root, files, manifest):
    # Caller has finished whole ZIP/member/inventory checks, model SHA comparison,
    # and verified the receipt manifest against all independently expected owners.
    # This helper only provides bounded staging and single namespace exposure.
    need(type(manifest) is bytes and 0<len(manifest)<=MANIFEST_CAP,'size of commit manifest')
    need(type(files) is dict and 1<=len(files)<=PART_LIMIT,'receipt count cap')
    names=[f'receipt-{i:02d}.json' for i in range(1,len(files)+1)]
    need(list(files)==names and all(type(b) is bytes and 0<len(b)<=PART_CAP for b in files.values()) and
         sum(map(len,files.values()))<=PART_CAP*PART_LIMIT,'fixed receipt names and byte budget')
    rows=[dict(name=k,bytes=len(b),sha256=sha(b)) for k,b in files.items()]
    control=json.loads(manifest)
    need(control['releaseEligible'] is False and control['searchEligible'] is False and type(control['receipts']) is list and all(type(x.get('bytes')) is int for x in control['receipts']) and
         control['receipts']==rows,
         'commit manifest/receipt digests or private role differ')
    # Only one fresh owner-private Linux host directory and cooperative writer.
    # No path supplied by reviewed JSON, no arbitrary destination names.
    flags=os.O_RDONLY|os.O_NOFOLLOW|os.O_DIRECTORY
    rootfd=os.open(root,flags)
    try:
        info=os.fstat(rootfd)
        need(info.st_uid==os.geteuid() and stat.S_IMODE(info.st_mode)==0o700,'private 0700 owner directory required')
        lock='.grouped-writer'
        lockfd=os.open(lock,os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW|os.O_WRONLY,0o600,dir_fd=rootfd)
        os.close(lockfd)
        try:
            need(os.listdir(rootfd)==[lock],'private workspace must start empty')
            # procfs path below refers to our already-open directory.
            stage=Path(tempfile.mkdtemp(prefix='.grouped-staged-',dir=f'/proc/self/fd/{rootfd}')).name
            staging_fd=None
            created=[]
            visible=False
            try:
                staging_fd=os.open(stage,flags,dir_fd=rootfd)
                s=os.fstat(staging_fd)
                need(s.st_uid==os.geteuid() and stat.S_IMODE(s.st_mode)&~0o700==0,
                     'exclusive owner-private stage')
                for k,b in {**files,'manifest.json':manifest}.items():
                    fd=os.open(k,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600,dir_fd=staging_fd)
                    created.append(k)
                    with os.fdopen(fd,'wb') as out:
                        st=os.fstat(out.fileno())
                        need(stat.S_ISREG(st.st_mode) and st.st_uid==os.geteuid() and
                             stat.S_IMODE(st.st_mode)&~0o600==0,'owner-private regular receipt')
                        out.write(b)
                        out.flush()
                        os.fsync(out.fileno())
                    fd=os.open(k,os.O_RDONLY|os.O_NOFOLLOW,dir_fd=staging_fd)
                    with os.fdopen(fd,'rb') as inp:
                        now=os.fstat(inp.fileno())
                        need((now.st_dev,now.st_ino)==(st.st_dev,st.st_ino) and now.st_size==len(b) and
                             inp.read(len(b)+1)==b,'exact staged receipt readback')
                need(set(os.listdir(rootfd))=={lock,stage},'unexpected scope mutation')
                os.rename(stage,'committed',src_dir_fd=rootfd,dst_dir_fd=rootfd)
                visible=True
            finally:
                try:
                    if not visible:
                        # Never enumerate/unlink unrecognized names. If open failed, the stage is still empty.
                        if staging_fd is not None:
                            for k in created:
                                os.unlink(k,dir_fd=staging_fd)
                        os.rmdir(stage,dir_fd=rootfd)
                finally:
                    if staging_fd is not None:
                        os.close(staging_fd)
        finally:
            os.unlink(lock,dir_fd=rootfd)
    finally:
        os.close(rootfd)
