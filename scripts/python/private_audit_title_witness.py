"""Private cold aggregate title witness: one PreparedSource, exact old window checks.

No source acquisition, parser rewrite, role or release authority. Caller supplies
an independently pinned ordered plan after all candidate/HTML artifacts close.
"""
from __future__ import annotations
import hashlib,json,os,re,stat,sys
from pathlib import Path
from uslm_fidelity import prepare_source
from uslm_fidelity_inventory import source_inventory
from uslm_fidelity_batch import batch_checks

PLAN="title-witness-plan.json";OUT="title-witness-result"
MAX_PLAN=1024*1024;MAX_BATCH=32*1024**2;MAX_INPUT=128*1024**2
RESERVE=2*1024**3;HEX=re.compile(r"[a-f0-9]{64}")
SECTION=re.compile(r"[0-9]+[A-Za-z]*")


def need(ok):
    if not ok:raise ValueError("Private title witness held")


def sha(raw):return hashlib.sha256(raw).hexdigest()


def stamp(s):
    return (s.st_dev,s.st_ino,s.st_mode,s.st_uid,s.st_gid,s.st_nlink,s.st_size,s.st_mtime_ns,s.st_ctime_ns)


def identity(s):return [str(x) for x in (s.st_dev,s.st_ino,s.st_mode,s.st_uid,s.st_gid)]


def exact(value,keys):return type(value) is dict and set(value)==set(keys)


def decimals(value,width):
    return type(value) is list and len(value)==width and all(type(x) is str and re.fullmatch(r"0|[1-9][0-9]{0,24}",x) for x in value)


def pin(value,cap):
    need(exact(value,("bytes","sha256")) and type(value["bytes"]) is int and 0<value["bytes"]<=cap and
         type(value["sha256"]) is str and HEX.fullmatch(value["sha256"]))
    return value


def absent(path):
    try:path.lstat()
    except FileNotFoundError:return True
    return False


def regular(s):
    return stat.S_ISREG(s.st_mode) and s.st_nlink==1 and s.st_uid==os.geteuid() and not s.st_mode&0o022


def read_pin(path,expected,cap,*,retain=True):
    pin(expected,cap);need(path.resolve(strict=True)==path)
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_CLOEXEC)
    try:
        s=os.fstat(fd);need(regular(s) and stamp(s)==stamp(path.lstat()) and s.st_size==expected["bytes"])
        h=hashlib.sha256();parts=[];count=0
        while True:
            chunk=os.read(fd,min(65536,expected["bytes"]-count+1))
            if not chunk:break
            count+=len(chunk);need(count<=expected["bytes"]);h.update(chunk)
            if retain:parts.append(chunk)
        need(count==expected["bytes"] and h.hexdigest()==expected["sha256"] and stamp(os.fstat(fd))==stamp(path.lstat())==stamp(s))
        return (b"".join(parts) if retain else None),stamp(s)
    finally:os.close(fd)


def raw_plan(root,pin_sha):
    need(type(pin_sha) is str and HEX.fullmatch(pin_sha))
    path=root/PLAN;s=path.lstat();need(regular(s) and 0<s.st_size<=MAX_PLAN)
    raw,_=read_pin(path,{"bytes":s.st_size,"sha256":pin_sha},MAX_PLAN)
    plan=json.loads(raw)
    need((json.dumps(plan,ensure_ascii=False,indent=2)+"\n").encode()==raw)
    need(exact(plan,("schema","source","rootIdentity","inventory","windows","maxOutputBytes")) and
         plan["schema"]=="usct.private-audit-title-witness-plan/v2" and decimals(plan["rootIdentity"],5) and
         type(plan["maxOutputBytes"]) is int and 0<plan["maxOutputBytes"]<=16*1024**3)
    src=plan["source"]
    need(exact(src,("bytes","sha256","stamp","title","edition")) and decimals(src["stamp"],9) and
         type(src["title"]) is str and re.fullmatch(r"(?:[1-9]|[1-4][0-9]|5[0-24])",src["title"]) and
         type(src["edition"]) is str and re.fullmatch(r"PL [0-9]+-[0-9]+(?:not[0-9]+)*",src["edition"]))
    pin({"bytes":src["bytes"],"sha256":src["sha256"]},MAX_INPUT)
    return plan


def window_controls(root,plan):
    raw,_=read_pin(root/"inventory.stdout.json",plan["inventory"],MAX_BATCH)
    inv=json.loads(raw);src=plan["source"]
    need(inv.get("schemaVersion")=="usct.source-fidelity-inventory/v1" and inv.get("source_xml_sha256")==src["sha256"]
         and inv.get("title")==src["title"] and inv.get("releaseLabel")==src["edition"]
         and type(inv.get("records")) is list and type(inv.get("topLevelSourceRecords")) is int and len(inv["records"])==inv.get("topLevelSourceRecords"))
    canonical=[]
    for i,row in enumerate(inv["records"]):
        need(type(row) is dict and type(row.get("index")) is int and row["index"]==i)
        if row.get("identityState")=="canonical_single":
            section=row.get("section")
            need(type(section) is str and SECTION.fullmatch(section) and row.get("identifier")==f'/us/usc/t{src["title"]}/s{section}')
            canonical.append(section)
    need(0<len(canonical)<=25600 and len(set(canonical))==len(canonical))
    windows=plan["windows"];need(type(windows) is list and len(windows)==(len(canonical)+99)//100)
    result=[]
    for i,window in enumerate(windows):
        name=f"batch-{i:04d}";sections=canonical[i*100:(i+1)*100]
        need(exact(window,("name","candidateManifest","checks","htmlPins")) and window["name"]==name)
        candidate_raw,_=read_pin(root/(name+"-candidate-manifest.json"),window["candidateManifest"],2*1024**2)
        candidate=json.loads(candidate_raw)
        need(candidate.get("schemaVersion")=="usct.source-correction-candidate/v1" and candidate.get("state")=="candidate"
             and candidate.get("source")=={"sha256":src["sha256"],"byteLength":src["bytes"]} and candidate.get("title")==src["title"]
             and candidate.get("releaseLabel")==src["edition"] and type(candidate.get("sections")) is list
             and len(candidate["sections"])==len(sections) and set(candidate["sections"])==set(sections)
             and type(candidate.get("files")) is list and type(candidate.get("heldSections")) is list)
        emitted=[r.get("section") for r in candidate["files"]];held=[r.get("section") for r in candidate["heldSections"]]
        need(len(emitted+held)==len(sections) and len(set(emitted+held))==len(sections) and set(emitted+held)==set(sections))
        if not emitted:
            need(window["checks"] is None and window["htmlPins"] is None and absent(root/(name+"-checks.json"))
                 and absent(root/(name+"-witness-pins.json")))
            result.append((name,None,None,[]));continue
        checks_path=root/(name+"-checks.json")
        ck_raw,ck_stamp=read_pin(checks_path,window["checks"],MAX_PLAN);checks=json.loads(ck_raw)
        html_raw,_=read_pin(root/(name+"-witness-pins.json"),window["htmlPins"],MAX_PLAN);html=json.loads(html_raw)
        need(exact(checks,("schemaVersion","checks")) and checks["schemaVersion"]=="usct.fidelity-batch/v1" and
             exact(html,("schema","rows")) and html["schema"]=="usct.private-title-witness-html-pins/v1" and
             type(checks["checks"]) is list and type(html["rows"]) is list and len(checks["checks"])==len(html["rows"])<=200)
        expected=[sec for sec in sections if sec in set(emitted)];position=0;rows=[]
        for sec in expected:
            for lane in ("candidate","stored"):
                id=f"{sec}-{lane}"
                if lane=="stored" and (position==len(checks["checks"]) or checks["checks"][position].get("id")!=id):continue
                need(position<len(checks["checks"]))
                check=checks["checks"][position];hp=html["rows"][position];position+=1
                relative=f"records/{id}.html"
                need(type(check) is dict and type(check.get("fragment")) is bool and
                     check=={"id":id,"section":f'/us/usc/t{src["title"]}/s{sec}',"html":relative,"fragment":True} and
                     exact(hp,("id","html","bytes","sha256")) and hp["id"]==id and hp["html"]==relative)
                expected_pin=pin({"bytes":hp["bytes"],"sha256":hp["sha256"]},16*1024**2)
                rows.append((id,relative,expected_pin))
        need(position==len(checks["checks"]) and position>0)
        result.append((name,checks_path,ck_stamp,rows))
    return result


def run(root:Path,plan_sha:str):
    need(root.is_absolute() and root.resolve(strict=True)==root)
    dfd=os.open(root,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW|os.O_CLOEXEC)
    sfd=None;outfd=None;terminal_id=None;terminal_complete=False
    try:
        plan=raw_plan(root,plan_sha);src=plan["source"]
        def check_root():
            s=os.fstat(dfd)
            need(stat.S_ISDIR(s.st_mode) and stat.S_IMODE(s.st_mode)==0o700 and s.st_uid==os.geteuid() and
                 identity(s)==identity(root.lstat())==plan["rootIdentity"] and root.resolve()==root)
        check_root();controls=window_controls(root,plan)
        source_path=root/"input.xml";sfd=os.open("input.xml",os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_CLOEXEC,dir_fd=dfd)
        ss=os.fstat(sfd)
        def check_source():
            s=os.fstat(sfd)
            need(regular(s) and stat.S_IMODE(s.st_mode)==0o400 and s.st_size==src["bytes"] and
                 stamp(s)==stamp(ss)==stamp(source_path.lstat()) and [str(x) for x in stamp(s)]==src["stamp"])
        check_source()
        # No output or parser invocation until all window metadata preflight succeeds.
        os.mkdir(OUT,mode=0o700,dir_fd=dfd);outfd=os.open(OUT,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW|os.O_CLOEXEC,dir_fd=dfd)
        out_id=identity(os.fstat(outfd))
        def check_output():
            s=os.fstat(outfd);need(stat.S_ISDIR(s.st_mode) and stat.S_IMODE(s.st_mode)==0o700 and s.st_uid==os.geteuid()
                 and identity(s)==identity((root/OUT).lstat())==out_id)
        written=0
        def write(name,raw):
            nonlocal terminal_id,written
            need(written+len(raw)<=plan["maxOutputBytes"])
            check_root();check_output();fs=os.fstatvfs(outfd);need(fs.f_bavail*fs.f_frsize>=RESERVE+len(raw))
            fd=os.open(name,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW|os.O_CLOEXEC,0o400,dir_fd=outfd)
            if name=="receipt.json":terminal_id=identity(os.fstat(fd))
            with os.fdopen(fd,"wb") as f:f.write(raw);f.flush();os.fsync(f.fileno())
            os.fsync(outfd)
            data,_=read_pin(root/OUT/name,{"bytes":len(raw),"sha256":sha(raw)},MAX_BATCH)
            need(data==raw);check_output();written+=len(raw)
        source=prepare_source(Path(f"/proc/self/fd/{sfd}"),src["sha256"])
        check_source();check_root()
        # Compare independently parsed full source inventory base rows, not only
        # selected emitted checks. Optional existing footnote/table plans remain
        # in the original independent inventory; all base identity fields must agree.
        raw_inv,_=read_pin(root/"inventory.stdout.json",plan["inventory"],MAX_BATCH)
        pinned_inventory=json.loads(raw_inv)
        actual_inventory=source_inventory(source,src["title"],src["edition"],aggregate_subdivisions=True)
        # JSON equality is type/presence preserving (bool is not int, null is
        # not absent). Only these existing independent aggregate profile plans
        # may be extra row keys; no arbitrary identity fields may be hidden.
        profile_keys={"footnote","notesTables","operativeBlank","deepItems"}
        def same_json(a,b):
            return json.dumps(a,ensure_ascii=False,sort_keys=True,separators=(",",":"),allow_nan=False)==json.dumps(b,ensure_ascii=False,sort_keys=True,separators=(",",":"),allow_nan=False)
        need(same_json({k:v for k,v in pinned_inventory.items() if k!="records"},
                       {k:v for k,v in actual_inventory.items() if k!="records"})
             and len(pinned_inventory["records"])==len(actual_inventory["records"])
             and all(same_json({k:v for k,v in p.items() if k not in profile_keys},a)
                     for p,a in zip(pinned_inventory["records"],actual_inventory["records"])))
        completed=[];codes=[];html_observations=[]
        for name,manifest,manifest_stamp,rows in controls:
            if manifest is None:
                completed.append({"name":name,"checks":0,"exitCode":None,"bytes":0,"sha256":None});continue
            need(stamp(manifest.lstat())==manifest_stamp)
            seen={}
            for id,relative,expected in rows:
                _,file_stamp=read_pin(root/relative,expected,16*1024**2,retain=False);seen[id]=file_stamp
                html_observations.append((relative,expected,file_stamp))
            result=batch_checks(source,manifest,True,True,True)
            need(result.get("source_xml_sha256")==src["sha256"] and len(result["checks"])==len(rows))
            for item,(id,relative,expected) in zip(result["checks"],rows):
                need(item["id"]==id and type(item["exitCode"]) is int and item["exitCode"] in (0,1,2) and
                     stamp((root/relative).lstat())==seen[id])
                if item["exitCode"]!=2:need(item["result"].get("html_sha256")==expected["sha256"])
            need(stamp(manifest.lstat())==manifest_stamp)
            check_source();check_root()
            raw=(json.dumps(result,ensure_ascii=False,sort_keys=True)+"\n").encode()
            need(len(raw)-1<=MAX_BATCH);code=max(item["exitCode"] for item in result["checks"])
            # Old maxBuffer and payload width limit remain; no cap increase.
            need(len(raw)<=MAX_BATCH)
            write(name+".stdout.json",raw)
            completed.append({"name":name,"checks":len(rows),"exitCode":code,"bytes":len(raw),"sha256":sha(raw)});codes.append(code)
        check_source();check_root();check_output()
        # A fresh exact plan and all windows must survive to terminal.
        need(raw_plan(root,plan_sha)==plan and window_controls(root,plan)==controls and len(completed)==len(controls))
        # Reauthenticate every previously consumed HTML name/byte pin before
        # terminal, including early-window pages after later-window reads.
        def check_html_observations():
            for relative,expected,original_stamp in html_observations:
                _,observed_stamp=read_pin(root/relative,expected,16*1024**2,retain=False)
                need(observed_stamp==original_stamp)
        check_html_observations()
        code=max(codes,default=0)
        receipt={"schema":"usct.private-audit-title-witness-result/v1","planSha256":plan_sha,
                 "sourceSha256":src["sha256"],"windows":completed,"exitCode":code,
                 "candidateOnly":True,"releaseAuthority":False}
        raw=(json.dumps(receipt,sort_keys=True,separators=(",",":"))+"\n").encode();need(len(raw)<=MAX_PLAN)
        write("receipt.json",raw);check_html_observations();check_root();check_source();check_output()
        terminal_complete=True
        return code
    finally:
        if not terminal_complete and terminal_id is not None and outfd is not None:
            try:
                if identity(os.stat("receipt.json",dir_fd=outfd,follow_symlinks=False))==terminal_id:
                    os.unlink("receipt.json",dir_fd=outfd);os.fsync(outfd)
            except OSError:pass
        if sfd is not None:os.close(sfd)
        if outfd is not None:os.close(outfd)
        os.close(dfd)


def main():
    if len(sys.argv)!=3: return 2
    try:return run(Path(sys.argv[1]),sys.argv[2])
    except Exception:
        # Partial output has no receipted completion; never resume/adopt blindly.
        print("Private title witness held",file=sys.stderr);return 2


if __name__=="__main__":raise SystemExit(main())
