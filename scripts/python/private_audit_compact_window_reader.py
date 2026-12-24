"""Held selective compact window reader for a future private title witness.

Only explicit independently pinned window controls may instantiate it. No
extraction, source parsing, renderer, new witness semantics or authority.
Reuse the exact maintained independent frame/index validation from #701.
"""
import os,stat
from pathlib import Path
from private_audit_compact_evidence import (
    ARCHIVE, INDEX, need, sha, digest, integer, identity, stamp, limits,
    roster, read_exact, read_index, unpack,
)

WINDOW_LIMITS={"entries":1600,"raw":256*1024**2,"manifest":1024**2}
HTML_CAP=16*1024**2

class CompactWindowReader:
    """Keep both physical file identities held over all selected reads.
    The caller owns a trusted no-concurrent-writer private scratch root, and
    separately verifies true worker/parent exit before accepting any receipt.
    """
    def __init__(self,root,expected,index_sha):
        self.root=Path(root);self.L=limits(WINDOW_LIMITS);self.expected=roster(expected,self.L)
        need(digest(index_sha) and self.expected and self.root.is_absolute() and self.root.resolve(strict=True)==self.root)
        self.index_sha=index_sha
        self.d=None;self.fds={};self.closed=False
        try:
            self.d=os.open(self.root,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
            ds=os.fstat(self.d);self.di=identity(ds)
            need(stat.S_ISDIR(ds.st_mode) and stat.S_IMODE(ds.st_mode)==0o700 and ds.st_uid==os.getuid())
            self._stable_dir()
            for name in (INDEX,ARCHIVE):
                fd=os.open(name,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK,dir_fd=self.d)
                self.fds[name]=(fd,None)
                s=os.fstat(fd)
                need(stat.S_ISREG(s.st_mode) and s.st_nlink==1 and s.st_uid==os.getuid() and stat.S_IMODE(s.st_mode)==0o400
                     and stamp(s)==stamp(os.stat(name,dir_fd=self.d,follow_symlinks=False)))
                self.fds[name]=(fd,s)
            i,isz=self.fds[INDEX];_,asz=self.fds[ARCHIVE]
            need(0<isz.st_size<=self.L["manifest"] and asz.st_size<=self.L["compressed"]
                 and (isz.st_blocks+asz.st_blocks)*512<=self.L["physical"])
            raw=read_exact(i,isz.st_size,0);need(sha(raw)==index_sha)
            v=read_index(raw,self.expected,self.L);need(v["archiveBytes"]==asz.st_size)
            self.rows={r["path"]:r for r in v["entries"]}
            self.stable()
        except BaseException:
            self.close();raise

    def _stable_dir(self):
        need(not self.closed and self.d is not None and identity(os.fstat(self.d))==identity(self.root.lstat())==self.di
             and self.root.resolve(strict=True)==self.root and set(os.listdir(self.d))=={INDEX,ARCHIVE})

    def stable(self):
        self._stable_dir()
        for name,(fd,s) in self.fds.items():
            need(s is not None and stamp(s)==stamp(os.fstat(fd))==stamp(os.stat(name,dir_fd=self.d,follow_symlinks=False)))
        return self.index_sha

    def read(self,relative,expected_pin):
        # Separate pinned plan row is required even though the archive has a
        # descriptor. No lookup by candidate-generated filename or hash alone.
        need(type(relative) is str and relative in self.rows and type(expected_pin) is dict
             and set(expected_pin)=={"bytes","sha256"} and integer(expected_pin["bytes"],HTML_CAP,1)
             and digest(expected_pin["sha256"]))
        row=self.rows[relative];need(row["byteLength"]==expected_pin["bytes"] and row["sha256"]==expected_pin["sha256"])
        self.stable();fd,_=self.fds[ARCHIVE]
        raw=unpack(read_exact(fd,row["frameBytes"],row["offset"]),row,self.L)
        self.stable();return raw

    def verify_all(self):
        self.stable();fd,s=self.fds[ARCHIVE];i,isz=self.fds[INDEX]
        for row in self.rows.values():
            self.stable();unpack(read_exact(fd,row["frameBytes"],row["offset"]),row,self.L);self.stable()
        need(not os.pread(fd,1,s.st_size) and not os.pread(i,1,isz.st_size));self.stable()

    def close(self):
        if not self.closed:
            self.closed=True
            for fd,_ in self.fds.values():os.close(fd)
            if self.d is not None:os.close(self.d)

    def __enter__(self):return self
    def __exit__(self,*_):self.close()
