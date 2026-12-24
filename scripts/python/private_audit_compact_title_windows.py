"""Compact-only private title-window dispatcher; one caller-owned PreparedSource.
The maintained title worker must separately validate complete whole-title source
inventory/controls and true process exit. Existing loose V2 path unchanged.
"""
from pathlib import Path
import os,stat,json,re,hashlib
from private_audit_compact_witness_window import CompactWitnessWindow,read_pin,pin,need,stamp
from private_audit_compact_window_reader import CompactWindowReader
HEX=re.compile("[a-f0-9]{64}")
def sha(b):return hashlib.sha256(b).hexdigest()
def exact(v,k):return type(v) is dict and set(v)==set(k.split())
def wire(v):return (json.dumps(v,ensure_ascii=False,indent=2)+"\n").encode()
def pack_stamps(path):
    need(path.resolve(strict=True)==path)
    out=[]
    for p in (path,path/"evidence-index.json",path/"evidence.gzframes"):
        s=p.lstat();need(s.st_uid==os.getuid())
        if p==path:need(stat.S_ISDIR(s.st_mode) and stat.S_IMODE(s.st_mode)==0o700)
        else:need(stat.S_ISREG(s.st_mode) and s.st_nlink==1 and stat.S_IMODE(s.st_mode)==0o400)
        out.append(tuple(stamp(s)))
    return tuple(out)
def compact_controls(root,controls,descriptors,plan_windows):
    """Join independently prepared V2 control rows with compact descriptors.
    The raw hashes are actual observed renderer pins, not expected semantics.
    All-held windows explicitly have a null descriptor.
    """
    need(type(controls) is list and type(descriptors) is list and type(plan_windows) is list and len(controls)==len(descriptors)==len(plan_windows)<=256)
    result=[]
    for i,((name,manifest,manifest_stamp,rows),d,plan_window) in enumerate(zip(controls,descriptors,plan_windows)):
        need(name==f"batch-{i:04d}" and plan_window["name"]==name)
        if not rows:
            need(d is None and manifest is None and plan_window['checks'] is None);result.append(None);continue
        need(exact(d,"batch packedRelative indexSha256 indexBytes archiveBytes rawBytes planSha256 verificationSha256 retirementSha256")
             and d["batch"]==name and d["packedRelative"]==f"compact-evidence/packed-{i:04d}"
             and all(type(d[k]) is str and HEX.fullmatch(d[k]) for k in ("indexSha256","planSha256","verificationSha256","retirementSha256"))
             and type(d["indexBytes"]) is int and 0<d["indexBytes"]<=1024**2
             and type(d["archiveBytes"]) is int and 0<d["archiveBytes"]<=16*1024**3
             and type(d["rawBytes"]) is int and 0<d["rawBytes"]<=256*1024**2)
        expected=[{"path":relative,"byteLength":p["bytes"],"sha256":p["sha256"]} for _,relative,p in rows]
        need(len(expected)<=200 and sum(x["byteLength"] for x in expected)==d["rawBytes"])
        # Exact finite parent verification plan and true-child packet, already
        # independently observed before original generated scratch retirement.
        plan={"schema":"usct.private-compact-html-verify-plan/v1","batch":name,"packedRelative":d["packedRelative"],"indexSha256":d["indexSha256"],
              "expected":expected,"archiveBytes":d["archiveBytes"],"rawBytes":d["rawBytes"],"candidateOnly":True,"releaseAuthority":False}
        receipt={"entries":len(expected),"rawBytes":d["rawBytes"],"archiveBytes":d["archiveBytes"],"indexSha256":d["indexSha256"],"releaseAuthority":False}
        retirement={"schema":"usct.private-compact-html-retirement/v1","batch":name,"planSha256":d["planSha256"],"verificationSha256":d["verificationSha256"],
                    "indexSha256":d["indexSha256"],"retiredScratchLeaves":len(expected),"candidateOnly":True,"releaseAuthority":False}
        for suffix,raw,digest in (("verify-plan",wire(plan),d["planSha256"]),("verify-receipt",(json.dumps(receipt,separators=(",",":"))+"\n").encode(),d["verificationSha256"]),("retirement",wire(retirement),d["retirementSha256"])):
            p=root/(name+"-compact-html-"+suffix+".json")
            need(sha(raw)==digest and read_pin(p,{"bytes":len(raw),"sha256":digest},1024**2)[0]==raw)
        packed=root/d["packedRelative"];stamps=pack_stamps(packed)
        need((packed/"evidence-index.json").lstat().st_size==d["indexBytes"] and (packed/"evidence.gzframes").lstat().st_size==d["archiveBytes"])
        with CompactWindowReader(packed,expected,d["indexSha256"]) as r:r.verify_all()
        need(pack_stamps(packed)==stamps)
        manifest_pin=plan_window["checks"]
        need(manifest is not None and pin(manifest_pin,1024**2) and read_pin(manifest,manifest_pin,1024**2)[1]==manifest_stamp)
        checks=[{"id":id0,"html":relative,**p} for id0,relative,p in rows]
        result.append((packed,expected,d["indexSha256"],stamps,checks,manifest_pin))
    return result

def verify_compact_windows_late(windows):
    for item in windows:
        if item is None:continue
        packed,expected,index_sha,stamps,_,_=item
        need(pack_stamps(packed)==stamps)
        with CompactWindowReader(packed,expected,index_sha) as r:r.verify_all()
        need(pack_stamps(packed)==stamps)

def run_compact_title_windows(source,root,scratch_parent,controls,windows,write_result):
    """Use exact existing result writer callback; it must persist under the
    maintained output root and return that exact newly written 0400 path.
    No actual process/terminal authority here. Caller rechecks source and
    full plan/controls before and after, and late archive closure pre/post
    terminal; this function never opens source files or publishes a terminal.
    """
    need(len(controls)==len(windows)<=256)
    completed=[];codes=[]
    for i,((name,manifest,mstamp,rows),item) in enumerate(zip(controls,windows)):
        if item is None:
            need(not rows and manifest is None)
            completed.append({"name":name,"checks":0,"exitCode":None,"bytes":0,"sha256":None});continue
        packed,expected,index_sha,stamps,checks,manifest_pin=item
        need(stamp(manifest.lstat())==mstamp and pack_stamps(packed)==stamps)
        need(read_pin(manifest,manifest_pin,1024**2)[1]==mstamp)
        with CompactWitnessWindow(scratch_parent,i,source,manifest,manifest_pin,checks,packed,expected,index_sha) as w:
            raw=w.run();value=json.loads(raw);code=max(x["exitCode"] for x in value["checks"])
            result_path=write_result(name+".stdout.json",raw)
            need(Path(result_path)==root/"title-witness-result"/(name+".stdout.json"))
            retired=w.retire(result_path,{"bytes":len(raw),"sha256":sha(raw)})
            need(retired["retiredScratchLeaves"]==len(checks)+1 and retired["releaseAuthority"] is False)
        need(stamp(manifest.lstat())==mstamp and pack_stamps(packed)==stamps)
        completed.append({"name":name,"checks":len(rows),"exitCode":code,"bytes":len(raw),"sha256":sha(raw)});codes.append(code)
    verify_compact_windows_late(windows)
    return completed,codes
