"""Private opt-in retained chapter frame-pin bridge; no claim or authority.
The parent must bind independent control pins, scope approval and one-use issuance.
"""
import json,os,stat
from current_owner_frame_fold import canon,digest
from private_restored_batch_runner import stamp
from regular_chapter_frame_pin_oracle import _plan,_reviewed_census,issue_retained_regular_chapter_frame_pins
from regular_ordered_census import HEX,N,NS,OWNER,MAX_DEPTH,domain

WFLAGS=dict(censusAuthority=False,roleAuthority=False,routeAuthority=False,searchAuthority=False,releaseAuthority=False)
REPORT=dict(phase="neutral-chapter-frame-pins-observed",custody="retained-member-bytes-verified",
            censusAuthority=False,roleAuthority=False,releaseAuthority=False)
CAP=64*1024
def need(ok):
    if not ok:raise ValueError("private-retained-frame-pins-held")
def pinned(raw,pin,cap):
    need(type(raw) is bytes and 0<len(raw)<=cap and type(pin) is str and HEX.fullmatch(pin) and digest(raw)==pin)
def prepare(*,selection_raw,selection_sha256,roster_raw,census_raw,census_sha256,witness_raw,witness_sha256):
    """Pure exact roster/coordinate/selection join; no retained source access."""
    p,title=_plan(selection_raw,selection_sha256)
    r,t,old=_reviewed_census(census_raw,census_sha256,roster_raw)
    need(title==t and (p["member"],p["memberBytes"],p["memberSha256"],p["memberCrc32"],p["edition"],p["rosterSha256"])==
         (r["member"],r["memberBytes"],r["memberSha256"],r["memberCrc32"],r["edition"],r["comparedRosterSha256"]))
    pinned(witness_raw,witness_sha256,2*1024*1024);w=json.loads(witness_raw)
    need(type(w) is dict and set(w)=={"schema","censusSha256","rosterSha256","member","memberSha256","edition","rows",*WFLAGS}
         and canon(w)==witness_raw and w["schema"]=="usct.private-regular-coordinate-preimages/v1"
         and (w["censusSha256"],w["rosterSha256"],w["member"],w["memberSha256"],w["edition"])==
             (census_sha256,p["rosterSha256"],p["member"],p["memberSha256"],p["edition"])
         and all(w[k] is False for k in WFLAGS) and type(w["rows"]) is list and len(w["rows"])==len(old))
    seen=set();direct=[]
    for i,(row,rr) in enumerate(zip(w["rows"],old,strict=True)):
        need(type(row) is dict and set(row)=={"ordinal","owner","identifier","publisherStatus","physical","coordinateSha256","coordinates"}
             and type(row["ordinal"]) is int and row["ordinal"]==i and type(row["physical"]) is list and len(row["physical"])==2
             and all(type(n) is int for n in row["physical"]) and row["physical"]==rr[:2]
             and row["publisherStatus"]==rr[5] and row["coordinateSha256"]==rr[6]
             and type(row["owner"]) is str and OWNER.fullmatch(row["owner"]) and row["owner"] not in seen
             and type(row["identifier"]) is str and domain(b"usct-native-owner-id-v1",row["owner"])==rr[3]
             and domain(b"usct-native-locator-v1",row["identifier"])==rr[4])
        where=row["coordinates"]
        need(type(where) is list and 4<=len(where)<=MAX_DEPTH and all(type(x) is list and len(x)==4
             and type(x[0]) is str and x[0].startswith(NS+" ") and type(x[1]) is int and 0<=x[1]<250000
             and all(v is None or type(v) is str and len(v.encode())<=160 for v in x[2:]) for x in where)
             and where[0][0]==NS+" uscDoc" and where[1][0]==NS+" main" and where[2][0]==NS+" title"
             and where[3][1]==rr[0] and where[-1][0]==NS+" section"
             and where[-1][2:]==[row["identifier"],row["owner"]]
             and domain(b"usct-large-coordinate-v1",where)==rr[6])
        seen.add(row["owner"])
        if len(where)==5 and where[-2][0]==NS+" chapter" and where[-2][2:]==[p["chapterIdentifier"],p["chapterId"]]:
            need(where[2][3]==p["titleId"] and where[2][2]=="/us/usc/t"+title)
            direct.append(row)
    selected=direct[p["start"]:p["start"]+p["count"]]
    need(len(selected)==p["count"] and 1<=len(selected)<=8 and
         all(row["publisherStatus"]=="active" for row in selected))
    return p,selected

def approval_owners(rows):
    return [dict(ownerOrdinal=r["ordinal"],owner=r["owner"],coordinateSha256=r["coordinateSha256"]) for r in rows]

def scope_file(p,rows,report,scopes):
    need(canon(report)==canon(REPORT) and type(scopes) is tuple and len(scopes)==len(rows))
    out=[]
    for row,pair in zip(rows,scopes,strict=True):
        need(type(pair) is tuple and len(pair)==2)
        raw,pin=pair;pinned(raw,pin,8192);s=json.loads(raw)
        need(type(s) is dict and canon(s)==raw and set(s)=={"schema","member","edition","memberSha256","frameSha256",
             "owner","identifier","ownerOrdinal","physicalOrdinals","ownerQName","publisherStatus"}
             and type(s["frameSha256"]) is str and HEX.fullmatch(s["frameSha256"])
             and type(s["ownerOrdinal"]) is int and type(s["physicalOrdinals"]) is list
             and all(type(n) is int for n in s["physicalOrdinals"])
             and s==dict(schema="usct.private-owner-notes-frame-scope/v1",member=p["member"],edition=p["edition"],
               memberSha256=p["memberSha256"],frameSha256=s["frameSha256"],owner=row["owner"],identifier=row["identifier"],
               ownerOrdinal=row["ordinal"],physicalOrdinals=[x[1] for x in row["coordinates"]],
               ownerQName=N+"section",publisherStatus=None))
        out.append([s,pin])
    raw=canon(dict(report=report,scopes=out))+b"\n";need(0<len(raw)<=CAP);return raw

def run_frame_pins(*,source,approved_owners,selection_raw,selection_sha256,roster_raw,census_raw,census_sha256,witness_raw,witness_sha256,_progress=None):
    """Exactly one signed retained frame-pin traversal; only scope hashes emitted."""
    progress = _progress if _progress is not None else lambda _: None
    progress("pre-source")
    p,selected=prepare(selection_raw=selection_raw,selection_sha256=selection_sha256,roster_raw=roster_raw,
         census_raw=census_raw,census_sha256=census_sha256,witness_raw=witness_raw,witness_sha256=witness_sha256)
    need(type(approved_owners) is list and canon(approved_owners)==canon(approval_owners(selected)))
    need(type(source) is list and len(source)==2 and type(source[0]) is str and os.path.isabs(source[0])
         and os.path.realpath(source[0])==source[0] and type(source[1]) is list and len(source[1])==9
         and all(type(n) is int for n in source[1]))
    path,pin=source
    progress("source-custody")
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_CLOEXEC)
    try:
        st=os.fstat(fd)
        need(stat.S_ISREG(st.st_mode) and stat.S_IMODE(st.st_mode)==0o400 and st.st_nlink==1 and st.st_uid==os.geteuid()
             and st.st_size==p["memberBytes"] and stamp(st)==pin==stamp(os.lstat(path)))
        progress("oracle-plan-or-roster")
        report,scopes=issue_retained_regular_chapter_frame_pins(path,plan_raw=selection_raw,
                 plan_sha256=selection_sha256,roster_raw=roster_raw,_progress=progress)
        success=canon(report)==canon(REPORT)
        if success:progress("source-final-custody")
        need(stamp(os.fstat(fd))==pin==stamp(os.lstat(path)))
        if success:progress("scope-bridge")
        raw=scope_file(p,selected,report,scopes)
        progress("source-final-custody")
        need(stamp(os.fstat(fd))==pin==stamp(os.lstat(path)))
        return raw
    finally:os.close(fd)
