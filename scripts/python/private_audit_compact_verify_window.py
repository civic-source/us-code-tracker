"""Private source-free compact window verification CLI for a future caller.
No source/renderer/producer, extraction, retirement, or release authority.
"""
import hashlib,json,os,re,stat,sys
from pathlib import Path
from private_audit_compact_evidence import verify_compact_evidence,wire
HEX=re.compile(r"[a-f0-9]{64}")
def need(v):
    if not v:raise ValueError("Private compact verify held")
def sha(b):return hashlib.sha256(b).hexdigest()
def stamp(s):return (s.st_dev,s.st_ino,s.st_mode,s.st_uid,s.st_gid,s.st_nlink,s.st_size,s.st_mtime_ns,s.st_ctime_ns)
def exact(v,k):return type(v) is dict and set(v)==set(k.split())
def main(args):
    need(sys.flags.isolated and sys.flags.no_site and sys.flags.dont_write_bytecode and sys.flags.ignore_environment)
    need(len(args)==3 and HEX.fullmatch(args[2]))
    root=Path(args[0]);name=args[1]
    need(root.is_absolute() and root.resolve(strict=True)==root and re.fullmatch(r"batch-[0-9]{4}-compact-html-verify-plan\.json",name))
    d=os.open(root,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:
        ds=os.fstat(d);need(stat.S_ISDIR(ds.st_mode) and stat.S_IMODE(ds.st_mode)==0o700 and ds.st_uid==os.getuid())
        f=os.open(name,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK,dir_fd=d)
        try:
            a=os.fstat(f);need(stat.S_ISREG(a.st_mode) and a.st_uid==os.getuid() and a.st_nlink==1 and not a.st_mode&0o022 and 0<a.st_size<=1024**2)
            raw=os.pread(f,a.st_size+1,0)
            need(len(raw)==a.st_size and sha(raw)==args[2] and stamp(a)==stamp(os.fstat(f))==stamp(os.stat(name,dir_fd=d,follow_symlinks=False)))
            c=json.loads(raw)
            need((json.dumps(c,ensure_ascii=False,indent=2)+"\n").encode()==raw and exact(c,"schema batch packedRelative indexSha256 expected archiveBytes rawBytes candidateOnly releaseAuthority")
                 and c["schema"]=="usct.private-compact-html-verify-plan/v1" and c["batch"]==name[:10] and c["packedRelative"]=="compact-evidence/packed-"+c["batch"][6:]
                 and c["candidateOnly"] is True and c["releaseAuthority"] is False and type(c["archiveBytes"]) is int and 0<c["archiveBytes"]<=16*1024**3
                 and type(c["rawBytes"]) is int and 0<c["rawBytes"]<=256*1024**2 and type(c["expected"]) is list and 0<len(c["expected"])<=200)
            seen=set();sections=set();last=None;stored=False
            for e in c["expected"]:
                need(exact(e,"path byteLength sha256") and type(e["path"]) is str and type(e["byteLength"]) is int and 0<e["byteLength"]<=16*1024**2
                     and type(e["sha256"]) is str and HEX.fullmatch(e["sha256"]) and e["path"] not in seen)
                m=re.fullmatch(r"records/([0-9]+[A-Za-z]*)-(candidate|stored)\.html",e["path"]);need(m and len(m.group(1))<=64)
                if m.group(2)=="candidate":
                    need(m.group(1) not in sections);sections.add(m.group(1));last=m.group(1);stored=False
                else:
                    need(last==m.group(1) and not stored);stored=True
                need(len(sections)<=100);seen.add(e["path"])
            p=root/c["packedRelative"];need(p.resolve(strict=True)==p)
            result=verify_compact_evidence(p,c["expected"],c["indexSha256"],{"entries":200,"raw":256*1024**2,"manifest":1024**2})
            need(result["archiveBytes"]==c["archiveBytes"] and result["rawBytes"]==c["rawBytes"] and result["entries"]==len(c["expected"]))
            need(stamp(a)==stamp(os.fstat(f))==stamp(os.stat(name,dir_fd=d,follow_symlinks=False)) and stamp(ds)==stamp(os.fstat(d))==stamp(root.lstat()))
            sys.stdout.buffer.write(wire(result));return 0
        finally:os.close(f)
    finally:os.close(d)
if __name__=="__main__":
    try:sys.exit(main(sys.argv[1:]))
    except Exception:
        print("Private compact verify held",file=sys.stderr);sys.exit(31)
