"""Opt-in private selected-member materialization, no XML parse or authority.

Uses the maintained selected streaming observer and retained readback unchanged.
Caller supplies independently reviewed exact source pins/stamp and fresh private
directory identity. No default audit or acquisition caller is changed.
"""
from __future__ import annotations
import argparse
import json
import os
import re
import sys
import stat
from pathlib import Path
from olrc_archive_member import BLOCK, MAX_BYTES, _hold_pinned_archive, _extract_member, read_retained_member

PENDING=".input.xml.pending"
FINAL="input.xml"
RESERVE=2*1024**3
HEX=re.compile(r"[0-9a-f]{64}")
MEMBER=re.compile(r"usc[0-9]+[A-Za-z]?\.xml")


def need(ok):
    if not ok:raise ValueError("Private selected member materialization held")


def stamp(s):
    return (s.st_dev,s.st_ino,s.st_mode,s.st_uid,s.st_gid,s.st_nlink,
            s.st_size,s.st_mtime_ns,s.st_ctime_ns)


def directory_identity(s):
    return (s.st_dev,s.st_ino,s.st_mode,s.st_uid,s.st_gid)


def file_identity(s):
    return (s.st_dev,s.st_ino,s.st_mode,s.st_uid,s.st_gid)


def pinned_tuple(value,width):
    return type(value) is tuple and len(value)==width and all(type(x) is int and x>=0 for x in value)


def real(path):
    need(isinstance(path,Path) and path.is_absolute() and path.resolve(strict=True)==path)


def absent(dfd,name):
    try:os.stat(name,dir_fd=dfd,follow_symlinks=False)
    except FileNotFoundError:return True
    return False


def write_all(fd,data):
    view=memoryview(data)
    while view:
        n=os.write(fd,view)
        need(type(n) is int and 0<n<=len(view))
        view=view[n:]


def materialize_selected_member(archive:Path,output:Path,*,archive_bytes:int,
    archive_sha256:str,archive_stamp:tuple,archive_entries:int,member:str,
    member_bytes:int,member_sha256:str,member_crc32:int,output_identity:tuple)->dict:
    """Return digest-only custody receipt only after authenticated EOF/postflight.

    Pending file is never accepted. Final no-replace link is created only after
    source verification; failed partial/final leaves are removed only if positively
    identified as our held inode. An interruption may leave a pending or multi-link
    artifact, which blocks future use. Cooperative private directory, not a
    hostile concurrent same-UID process security boundary.
    """
    need(type(archive_bytes) is int and 0<archive_bytes<=MAX_BYTES and
         type(member_bytes) is int and 0<member_bytes<=MAX_BYTES and
         type(archive_sha256) is str and HEX.fullmatch(archive_sha256) and
         type(member_sha256) is str and HEX.fullmatch(member_sha256) and
         type(archive_entries) is int and 1<archive_entries<=64 and
         type(member_crc32) is int and 0<=member_crc32<=0xffffffff and
         type(member) is str and MEMBER.fullmatch(member) and
         pinned_tuple(archive_stamp,9) and pinned_tuple(output_identity,5))
    real(archive);real(output)
    need(stat.S_ISREG(archive_stamp[2]) and archive_stamp[5]==1 and
         archive_stamp[6]==archive_bytes and stamp(archive.lstat())==archive_stamp)
    dfd=os.open(output,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW|os.O_CLOEXEC)
    fd=None;own=None
    try:
        def check_directory():
            s=os.fstat(dfd)
            need(stat.S_ISDIR(s.st_mode) and stat.S_IMODE(s.st_mode)==0o700 and s.st_uid==os.geteuid()
                 and directory_identity(s)==directory_identity(output.lstat())==output_identity)
            real(output)
        def check_file(name,links):
            s=os.fstat(fd);named=os.stat(name,dir_fd=dfd,follow_symlinks=False)
            need(stat.S_ISREG(s.st_mode) and stat.S_IMODE(s.st_mode)==0o400 and s.st_uid==os.geteuid()
                 and s.st_nlink==links and s.st_size==member_bytes and stamp(s)==stamp(named)
                 and file_identity(s)==own)
            return stamp(s)
        def capacity(additional):
            fs=os.fstatvfs(dfd);need(fs.f_bavail*fs.f_frsize>=RESERVE+additional)
        check_directory();capacity(member_bytes)
        need(absent(dfd,PENDING) and absent(dfd,FINAL))
        fd=os.open(PENDING,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW|os.O_CLOEXEC,0o400,dir_fd=dfd)
        # Ownership established before any later error; mode is explicitly exact.
        own=file_identity(os.fstat(fd))
        os.fchmod(fd,0o400)
        own=file_identity(os.fstat(fd))
        def observe(read):
            count=0
            while True:
                chunk=read(BLOCK)
                if not chunk:break
                need(type(chunk) is bytes and len(chunk)<=BLOCK and count+len(chunk)<=member_bytes)
                write_all(fd,chunk);count+=len(chunk)
            need(count==member_bytes)
            return count
        def archive_preflight(stream):
            need(stamp(os.fstat(stream.fileno()))==stamp(archive.lstat())==archive_stamp)
        # Same exact selected reader as read_pinned. Its held-file preflight seam
        # additionally binds the independently supplied complete archive stamp.
        with _hold_pinned_archive(archive,archive_bytes,archive_sha256,_preflight=archive_preflight) as stream:
            count=_extract_member(stream,member,member_bytes,member_sha256,archive_entries,member_crc32,
                                  verify_only=True,_observer=observe)
            archive_preflight(stream)
        # Only after authenticated original EOF and held archive postflight.
        need(count==member_bytes and stamp(archive.lstat())==archive_stamp)
        os.fsync(fd);check_directory();capacity(0);check_file(PENDING,1)
        os.link(PENDING,FINAL,src_dir_fd=dfd,dst_dir_fd=dfd,follow_symlinks=False)
        check_file(FINAL,2);check_file(PENDING,2)
        os.unlink(PENDING,dir_fd=dfd);os.fsync(dfd)
        final_stamp=check_file(FINAL,1);check_directory()
        def discard(read):
            width=0
            while True:
                block=read(BLOCK)
                if not block:break
                width+=len(block)
            return width
        need(read_retained_member(output/FINAL,member_bytes,member_sha256,member_crc32,_observer=discard)==member_bytes)
        need(check_file(FINAL,1)==final_stamp and absent(dfd,PENDING) and stamp(archive.lstat())==archive_stamp)
        check_directory();capacity(0)
        return {"schema":"usct.private-audit-selected-materialization/v1",
                "archive":{"bytes":archive_bytes,"entries":archive_entries,"sha256":archive_sha256},
                "member":{"bytes":member_bytes,"crc32":f"{member_crc32:08x}","name":member,"sha256":member_sha256},
                "retained":{"name":FINAL,"stamp":list(final_stamp)},
                "originalMemberEofVerified":True,"outerCustodyVerified":True,"retainedReadbackVerified":True,
                "candidateOnly":True,"publisherAcquisitionVerified":False,"releaseAuthority":False}
    except BaseException:
        # Only remove our positively identified name(s). Never remove any
        # preexisting or swapped name. Cleanup failures leave unusable scope.
        if fd is not None and own is not None:
            # Also inspect FINAL if link succeeded but raised before returning.
            for name in (FINAL,PENDING):
                try:
                    current=os.stat(name,dir_fd=dfd,follow_symlinks=False)
                    if file_identity(current)==file_identity(os.fstat(fd))==own:
                        os.unlink(name,dir_fd=dfd)
                except OSError:pass
            try:os.fsync(dfd)
            except OSError:pass
        raise
    finally:
        if fd is not None:os.close(fd)
        os.close(dfd)

def decimal_tuple(raw,width):
    value=json.loads(raw)
    need(type(value) is list and len(value)==width and
         all(type(x) is str and re.fullmatch(r"0|[1-9][0-9]{0,24}",x) for x in value)
         and json.dumps(value,separators=(",",":"))==raw)
    return tuple(int(x) for x in value)


def main(argv=None):
    parser=argparse.ArgumentParser()
    parser.add_argument("--archive",required=True,type=Path);parser.add_argument("--output",required=True,type=Path)
    parser.add_argument("--archive-bytes",required=True,type=int);parser.add_argument("--archive-sha256",required=True)
    parser.add_argument("--archive-stamp",required=True);parser.add_argument("--archive-entries",required=True,type=int)
    parser.add_argument("--member",required=True);parser.add_argument("--member-bytes",required=True,type=int)
    parser.add_argument("--member-sha256",required=True);parser.add_argument("--member-crc32",required=True)
    parser.add_argument("--output-identity",required=True)
    args=parser.parse_args(argv)
    try:
        archive_stamp=decimal_tuple(args.archive_stamp,9)
        directory=decimal_tuple(args.output_identity,5)
        need(re.fullmatch(r"[0-9a-f]{8}",args.member_crc32))
        receipt=materialize_selected_member(args.archive,args.output,archive_bytes=args.archive_bytes,
            archive_sha256=args.archive_sha256,archive_stamp=archive_stamp,archive_entries=args.archive_entries,
            member=args.member,member_bytes=args.member_bytes,member_sha256=args.member_sha256,
            member_crc32=int(args.member_crc32,16),output_identity=directory)
        # Python nanosecond stamps travel as exact decimal strings, not JS numbers.
        transport={**receipt,"schema":"usct.private-audit-selected-materialization-transport/v1",
            "archiveStamp":[str(x) for x in archive_stamp],"outputIdentity":[str(x) for x in directory],
            "retained":{"name":FINAL,"stamp":[str(x) for x in receipt["retained"]["stamp"]]}}
        print(json.dumps(transport,sort_keys=True,separators=(",",":")))
        return 0
    except Exception:
        print("Private selected member materialization held",file=sys.stderr)
        return 2


if __name__=="__main__":raise SystemExit(main())
