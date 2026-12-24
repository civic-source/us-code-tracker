"""Explicit compact-only path bridge for one already prepared source window.

Reuses the maintained independent batch_checks (same PreparedSource and exact
manifest/HTML bytes). Never reads original XML, rerenders, qualifies source or
changes loose V2. Caller binds source custody and independent plan, owns the
scratch and result parent, and must independently observe true process exit.
"""
import hashlib,json,os,re,stat
from pathlib import Path
from private_audit_compact_window_reader import CompactWindowReader
from uslm_fidelity_batch import batch_checks

CAP_HTML=16*1024**2
CAP_PLAN=1024**2
CAP_RESULT=32*1024**2
CAP_WINDOW=256*1024**2
RESERVE=2*1024**3
HEX=re.compile(r"[a-f0-9]{64}")
IDENT=re.compile(r"[0-9]+[A-Za-z]*-(?:candidate|stored)")
def need(ok):
    if not ok:raise ValueError("Private compact witness window held")
def sha(b):return hashlib.sha256(b).hexdigest()
def identity(s):return (s.st_dev,s.st_ino,s.st_mode,s.st_uid,s.st_gid)
def stamp(s):return (*identity(s),s.st_nlink,s.st_size,s.st_mtime_ns,s.st_ctime_ns)
def exact(v,k):return type(v) is dict and set(v)==set(k.split())
def integer(v,cap,lower=0):return type(v) is int and lower<=v<=cap
def pin(v,cap):return exact(v,"bytes sha256") and integer(v["bytes"],cap,1) and type(v["sha256"]) is str and HEX.fullmatch(v["sha256"])
def parse(raw):
    def unique(pairs):
        out={}
        for k,v in pairs:need(k not in out);out[k]=v
        return out
    def bad(_):raise ValueError("Private compact witness window held")
    return json.loads(raw.decode("utf-8"),object_pairs_hook=unique,parse_constant=bad)
def dir_open(p):
    need(p.is_absolute() and p.resolve(strict=True)==p)
    fd=os.open(p,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW|os.O_CLOEXEC)
    try:
        s=os.fstat(fd);need(stat.S_ISDIR(s.st_mode) and stat.S_IMODE(s.st_mode)==0o700 and s.st_uid==os.getuid() and identity(s)==identity(p.lstat()))
        return fd,identity(s)
    except BaseException:os.close(fd);raise
def stable_dir(p,d):
    fd,i=d;need(identity(os.fstat(fd))==identity(p.lstat())==i and p.resolve(strict=True)==p)
def read_pin(path,expected,cap,mode=None):
    need(pin(expected,cap) and path.is_absolute() and path.resolve(strict=True)==path)
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_CLOEXEC)
    try:
        before=os.fstat(fd)
        need(stat.S_ISREG(before.st_mode) and before.st_nlink==1 and before.st_uid==os.getuid() and not before.st_mode&0o022
             and (mode is None or stat.S_IMODE(before.st_mode)==mode)
             and before.st_size==expected["bytes"] and stamp(before)==stamp(path.lstat()))
        raw=bytearray()
        while len(raw)<expected["bytes"]:
            part=os.read(fd,min(65536,expected["bytes"]-len(raw)));need(part);raw.extend(part)
        need(not os.read(fd,1) and sha(raw)==expected["sha256"] and stamp(before)==stamp(os.fstat(fd))==stamp(path.lstat()))
        return bytes(raw),stamp(before)
    finally:os.close(fd)
def capacity(fd,n):
    s=os.fstatvfs(fd);need(s.f_bavail*s.f_frsize>=RESERVE+n)
def validate_controls(manifest_raw,checks,expected,source):
    v=parse(manifest_raw)
    need(exact(v,"schemaVersion checks") and v["schemaVersion"]=="usct.fidelity-batch/v1" and type(v["checks"]) is list and 1<=len(v["checks"])<=200
         and type(checks) is list and len(checks)==len(v["checks"]) and type(expected) is list and len(expected)==len(checks))
    seen=set();sections=set();total=0
    for m,c,e in zip(v["checks"],checks,expected):
        need(exact(m,"id section html fragment") and exact(c,"id html bytes sha256") and exact(e,"path byteLength sha256")
             and type(m["id"]) is str and IDENT.fullmatch(m["id"]) and m["id"] not in seen
             and type(m["section"]) is str and re.fullmatch(r"/us/usc/t(?:[1-9]|[1-4][0-9]|5[0-4])/s[0-9]+[A-Za-z]*",m["section"])
             and m["section"].rsplit("/s",1)[-1]==m["id"].rsplit("-",1)[0] and m["fragment"] is True
             and m["html"]==f"records/{m['id']}.html" and c["id"]==m["id"] and c["html"]==m["html"]==e["path"]
             and pin({"bytes":c["bytes"],"sha256":c["sha256"]},CAP_HTML)
             and type(e["byteLength"]) is int and e["byteLength"]==c["bytes"] and e["sha256"]==c["sha256"])
        seen.add(m["id"]);sections.add(m["section"]);total+=c["bytes"];need(total<=CAP_WINDOW)
    need(len(sections)<=100)
    return v

class CompactWitnessWindow:
    """Own newly created scratch; result persists separately before retirement.

    External caller must provide exact independent whole-title controls, source
    custody, archive index pin, and ordered expected *observed render* hashes.
    Output receipt is transport/diagnostic only. Failure retains partial scratch,
    no retry; close never removes files. Retirement requires exact persisted
    witness result bytes at independently designated result output path.
    """
    def __init__(self,parent,ordinal,source,manifest_path,manifest_pin,checks,packed,expected,index_sha):
        need(type(ordinal) is int and 0<=ordinal<=9999 and pin(manifest_pin,CAP_PLAN))
        self.parent=Path(parent);self.source=source;self.manifest_path=Path(manifest_path)
        self.manifest_pin=manifest_pin;self.scratch=self.parent/f"witness-window-{ordinal:04d}"
        self.records=self.scratch/"records";self.manifest=self.scratch/"checks.json"
        self.pd=None;self.sd=None;self.rd=None;self.reader=None;self.own={};self.raw=None;self.closed=False;self.failed=False;self.retired=False
        try:
            self.original,self.original_stamp=read_pin(self.manifest_path,manifest_pin,CAP_PLAN)
            self.plan=validate_controls(self.original,checks,expected,source)
            self.checks=[dict(c) for c in checks]
            self.reader=CompactWindowReader(packed,expected,index_sha)
            self.reader.verify_all()
            self.pd=dir_open(self.parent);capacity(self.pd[0],0)
            os.mkdir(self.scratch,mode=0o700);self.sd=dir_open(self.scratch)
            os.mkdir(self.records,mode=0o700);self.rd=dir_open(self.records);os.fsync(self.pd[0])
            self._roots()
        except BaseException:
            self.failed=True;self.close();raise

    def _roots(self):
        need(not self.closed)
        for p,d in ((self.parent,self.pd),(self.scratch,self.sd),(self.records,self.rd)):stable_dir(p,d)
        self.reader.stable()
    def _original(self):
        raw,st=read_pin(self.manifest_path,self.manifest_pin,CAP_PLAN)
        need(raw==self.original and st==self.original_stamp)
    def _write(self,path,raw,expected,cap,d):
        self._roots();need(pin(expected,cap) and len(raw)==expected["bytes"] and sha(raw)==expected["sha256"] and path not in self.own)
        capacity(d[0],len(raw))
        fd=os.open(path.name,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW|os.O_CLOEXEC,0o400,dir_fd=d[0])
        with os.fdopen(fd,"wb") as f:f.write(raw);f.flush();os.fsync(f.fileno())
        os.fsync(d[0])
        observed,st=read_pin(path,expected,cap,0o400);need(observed==raw)
        self.own[path]=(expected,cap,st,d)
    def _scratch_roster(self):
        self._roots()
        need(set(os.listdir(self.sd[0]))=={"records","checks.json"} and set(os.listdir(self.rd[0]))=={p.name for p in self.own if p.parent==self.records}
             and len(self.own)==len(self.checks)+1)
        for p,(pin0,cap,st,_) in self.own.items():
            _,now=read_pin(p,pin0,cap,0o400);need(now==st)
    def run(self):
        need(not self.failed and not self.closed and self.raw is None)
        try:
            self._original()
            self._write(self.manifest,self.original,self.manifest_pin,CAP_PLAN,self.sd)
            for c in self.checks:
                expected={"bytes":c["bytes"],"sha256":c["sha256"]}
                raw=self.reader.read(c["html"],expected)
                self._write(self.records/(c["id"]+".html"),raw,expected,CAP_HTML,self.rd)
            self._scratch_roster()
            value=batch_checks(self.source,self.manifest,True,True,True)
            need(value.get("source_xml_sha256")==self.source.sha256 and type(value.get("checks")) is list and len(value["checks"])==len(self.checks))
            for item,c in zip(value["checks"],self.checks):
                need(item["id"]==c["id"] and type(item["exitCode"]) is int and item["exitCode"] in (0,1,2))
                if item["exitCode"]!=2:need(item["result"].get("html_sha256")==c["sha256"])
            raw=(json.dumps(value,ensure_ascii=False,sort_keys=True)+"\n").encode()
            need(0<len(raw)<=CAP_RESULT)
            self._scratch_roster();self._original();self.reader.verify_all()
            self.raw=raw
            return raw
        except BaseException:
            self.failed=True;raise

    def retire(self,result_path,result_pin):
        """Delete exact invocation-owned scratch only after durable result exists.
        Trusted sole-writer directory; no concurrent modification permitted.
        This is not a receipt of process exit or qualification.
        """
        need(not self.failed and not self.closed and not self.retired and self.raw is not None)
        try:
            p=Path(result_path);need(p.is_absolute() and self.scratch not in p.parents and p!=self.scratch and self.reader.root not in p.parents)
            raw,result_stamp=read_pin(p,result_pin,CAP_RESULT,0o400);need(raw==self.raw)
            self._scratch_roster();self._original();self.reader.verify_all()
            for path,(_,_,st,d) in self.own.items():
                self._roots();need(stamp(path.lstat())==st)
                os.unlink(path.name,dir_fd=d[0]);os.fsync(d[0])
            self._roots();need(not os.listdir(self.rd[0]) and set(os.listdir(self.sd[0]))=={"records"})
            # Leave empty private directories for explicit caller accounting.
            raw,st=read_pin(p,result_pin,CAP_RESULT,0o400);need(raw==self.raw and st==result_stamp)
            self.reader.verify_all();self._original();self.retired=True
            return {"retiredScratchLeaves":len(self.own),"resultSha256":sha(self.raw),"releaseAuthority":False}
        except BaseException:
            self.failed=True;raise
    def close(self):
        if not self.closed:
            self.closed=True
            if self.reader is not None:self.reader.close()
            for d in (self.rd,self.sd,self.pd):
                if d is not None:os.close(d[0])
    def __enter__(self):return self
    def __exit__(self,*_):self.close()
