"""Independent read-only compact evidence transport verifier (no extraction).
Caller supplies independent ordered raw roster and exact index SHA; this
function alone issues no source, qualification, publication or wait authority.
"""
import hashlib
import json
import os
import re
import stat
import zlib
from pathlib import Path

M=1024**2
G=1024**3
HARD={"entries":200000,"leafRaw":32*M,"leafFrame":33*M,"raw":16*G,"compressed":16*G,"manifest":32*M,"physical":16*G}
ARCHIVE="evidence.gzframes"
INDEX="evidence-index.json"
HEX=re.compile(r"[a-f0-9]{64}")
PART=re.compile(r"[A-Za-z0-9_-][A-Za-z0-9_.-]*")
def need(v):
    if not v:raise ValueError("Private compact evidence held")
def sha(b):return hashlib.sha256(b).hexdigest()
def wire(v):return (json.dumps(v,ensure_ascii=False,separators=(",",":"),allow_nan=False)+"\n").encode()
def integer(v,cap,lower=0):return type(v) is int and lower<=v<=cap
def digest(v):return type(v) is str and HEX.fullmatch(v) is not None
def safe(p):return type(p) is str and len(p)<=512 and all(PART.fullmatch(x) and x not in (".","..") for x in p.split("/"))
def exact(v,keys):return type(v) is dict and set(v)==set(keys.split())
def identity(s):return (s.st_dev,s.st_ino,s.st_mode,s.st_uid,s.st_gid)
def stamp(s):return (*identity(s),s.st_nlink,s.st_size,s.st_blocks,s.st_mtime_ns,s.st_ctime_ns)
def unique(pairs):
    d={}
    for k,v in pairs:
        need(k not in d);d[k]=v
    return d
def parse(b):
    def bad(_):raise ValueError("Private compact evidence held")
    return json.loads(b.decode("utf-8"),object_pairs_hook=unique,parse_constant=bad)
def limits(overrides):
    need(type(overrides) is dict and all(k in HARD and integer(v,HARD[k],1) for k,v in overrides.items()))
    return {**HARD,**overrides}
def roster(expected,L):
    need(type(expected) is list and len(expected)<=L["entries"])
    seen=set();total=0;meta=2;out=[]
    for r in expected:
        need(exact(r,"path byteLength sha256") and safe(r["path"]) and integer(r["byteLength"],L["leafRaw"]) and digest(r["sha256"]) and r["path"] not in seen)
        e={"path":r["path"],"byteLength":r["byteLength"],"sha256":r["sha256"]}
        meta+=len(wire(e))-1+bool(seen);need(meta<=L["manifest"])
        seen.add(r["path"]);total+=r["byteLength"];need(total<=L["raw"])
        out.append(e)
    for e in out:
        p=e["path"];i=p.rfind("/")
        while i>=0:
            need(p[:i] not in seen);i=p.rfind("/",0,i)
    return out
def index_value(entries,compressed,raw):
    return {"schema":"usct.private-compact-evidence/v1","format":"gzip-independent-frames/v1","entries":entries,"archiveBytes":compressed,"rawBytes":raw,"candidateOnly":True,"releaseAuthority":False}
def index_width(row_bytes,row_count,end,total):
    return len(wire(index_value([],end,total)))+row_bytes+max(0,row_count-1)
def read_exact(fd,n,offset):
    # Byte buffers are bounded by the caller's per-leaf or manifest cap.
    out=bytearray()
    while len(out)<n:
        b=os.pread(fd,min(65536,n-len(out)),offset+len(out));need(b)
        out.extend(b)
    return bytes(out)
def read_index(raw,expected,L):
    v=parse(raw)
    need(exact(v,"schema format entries archiveBytes rawBytes candidateOnly releaseAuthority") and type(v["entries"]) is list and len(v["entries"])==len(expected))
    rows=[];end=total=row_bytes=0
    for r,e in zip(v["entries"],expected):
        need(exact(r,"path byteLength sha256 offset frameBytes frameSha256") and r["path"]==e["path"] and type(r["byteLength"]) is int and r["byteLength"]==e["byteLength"] and r["sha256"]==e["sha256"]
             and type(r["offset"]) is int and r["offset"]==end and integer(r["frameBytes"],L["leafFrame"],20) and digest(r["frameSha256"]))
        total+=r["byteLength"];end+=r["frameBytes"];need(total<=L["raw"] and end<=L["compressed"])
        row={**e,"offset":r["offset"],"frameBytes":r["frameBytes"],"frameSha256":r["frameSha256"]}
        row_bytes+=len(wire(row))-1;need(index_width(row_bytes,len(rows)+1,end,total)<=L["manifest"])
        rows.append(row)
    want=index_value(rows,end,total);need(index_width(row_bytes,len(rows),end,total)==len(raw) and wire(want)==raw)
    return want
def unpack(frame,row,L):
    need(len(frame)==row["frameBytes"] and sha(frame)==row["frameSha256"] and len(frame)>=20 and frame[:4]==b"\x1f\x8b\x08\x00" and frame[4:8]==b"\0"*4)
    # The gzip decoder independently verifies trailer CRC/size. Refuse
    # second members, zero padding, concatenated frames, or incomplete EOF.
    d=zlib.decompressobj(31)
    try:raw=d.decompress(frame,row["byteLength"]+1)
    except zlib.error:raise ValueError("Private compact evidence held") from None
    need(d.eof and not d.unused_data and not d.unconsumed_tail and len(raw)==row["byteLength"] and len(raw)<=L["leafRaw"] and sha(raw)==row["sha256"])
    return raw
def verify_compact_evidence(root,expected,index_sha,overrides=None):
    """Walk all frames without writing any output. Exceptions are a hold."""
    L=limits({} if overrides is None else overrides);expected=roster(expected,L);need(digest(index_sha))
    p=Path(root);need(p.is_absolute() and p.resolve(strict=True)==p)
    d=os.open(p,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    fds=[]
    try:
        ds=os.fstat(d);di=identity(ds)
        need(stat.S_ISDIR(ds.st_mode) and stat.S_IMODE(ds.st_mode)==0o700 and ds.st_uid==os.getuid())
        def stable_dir():
            need(identity(os.fstat(d))==identity(p.lstat())==di and p.resolve(strict=True)==p and set(os.listdir(d))=={INDEX,ARCHIVE})
        def open_file(name):
            f=os.open(name,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK,dir_fd=d);fds.append(f)
            s=os.fstat(f)
            need(stat.S_ISREG(s.st_mode) and s.st_nlink==1 and s.st_uid==os.getuid() and stat.S_IMODE(s.st_mode)==0o400 and stamp(s)==stamp(os.stat(name,dir_fd=d,follow_symlinks=False)))
            return f,s
        stable_dir();i,isz=open_file(INDEX);a,asz=open_file(ARCHIVE)
        need(0<isz.st_size<=L["manifest"] and asz.st_size<=L["compressed"] and (isz.st_blocks+asz.st_blocks)*512<=L["physical"])
        def stable():
            stable_dir()
            for name,f,s in ((INDEX,i,isz),(ARCHIVE,a,asz)):
                need(stamp(s)==stamp(os.fstat(f))==stamp(os.stat(name,dir_fd=d,follow_symlinks=False)))
        raw=read_exact(i,isz.st_size,0);need(sha(raw)==index_sha)
        v=read_index(raw,expected,L);need(v["archiveBytes"]==asz.st_size)
        for row in v["entries"]:
            stable();unpack(read_exact(a,row["frameBytes"],row["offset"]),row,L);stable()
        need(not os.pread(a,1,asz.st_size) and not os.pread(i,1,isz.st_size));stable()
        return {"entries":len(v["entries"]),"rawBytes":v["rawBytes"],"archiveBytes":v["archiveBytes"],"indexSha256":index_sha,"releaseAuthority":False}
    finally:
        for f in fds:os.close(f)
        os.close(d)
