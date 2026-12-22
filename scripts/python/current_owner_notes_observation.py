"""Bounded private neutral owner Notes extracted from a separately pinned frame."""
import hashlib
import json
import re

from current_owner_frame_fold import validate_frame

N = "{http://xml.house.gov/schemas/uslm/1.0}"
OWNERS = {N+"section":"regular",N+"courtRule":"appendix"}
SCOPED = {"id","identifier","status","value","href","date","origin","role","topic"}
TOPICS = {N+x for x in ("notes","note","heading","p","ref","date","b","i","quotedContent")}
# Signed default owner-roster grammar: no declared active synonym.
STATUSES = {"omitted","repealed","transferred","reserved"}
MAX_FRAME=64*1024
MAX_NOTE=32*1024
UUID=re.compile(r"id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")
HASH=re.compile(r"[0-9a-f]{64}")

def wire(x):
    return json.dumps(x,sort_keys=True,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode()

def H(x):
    return hashlib.sha256(x).hexdigest()

def need(ok):
    if not ok:raise ValueError("private-owner-notes-scope-held")

def observe_owner_notes(frame, *, frame_sha256, scope, scope_sha256):
    """Return digest-only report and optional private event bytes; no source or stage I/O.

    Scope is a separately retained, independently issued binding of member/edition,
    owner coordinates/ID and the originating frame. This helper cannot issue it
    or recompute physical ordinals from the frame. ``present-observed`` means
    exact neutral source structure only, not typed Notes grammar or permission
    to route, index, or publish.
    """
    need(type(frame) is bytes and 0<len(frame)<=MAX_FRAME and type(frame_sha256) is str
         and HASH.fullmatch(frame_sha256) and H(frame)==frame_sha256
         and type(scope) is bytes and 0<len(scope)<=8192 and type(scope_sha256) is str
         and HASH.fullmatch(scope_sha256) and H(scope)==scope_sha256)
    try:
        s=json.loads(scope)
        need(type(s) is dict and wire(s)==scope and s.keys()=={"schema","member","edition","memberSha256",
                "frameSha256","owner","identifier","ownerOrdinal","physicalOrdinals","ownerQName","publisherStatus"}
             and s["schema"]=="usct.private-owner-notes-frame-scope/v1"
             and type(s["member"]) is str and re.fullmatch(r"usc[0-9]{2}[a-z]?\.xml",s["member"])
             and type(s["edition"]) is str and re.fullmatch(r"Online@[1-9][0-9]{0,2}-[1-9][0-9]{0,4}(?:not[1-9][0-9]{0,4})*",s["edition"])
             and type(s["memberSha256"]) is str and HASH.fullmatch(s["memberSha256"])
             and type(s["owner"]) is str and UUID.fullmatch(s["owner"]) and s["frameSha256"]==frame_sha256
             and type(s["identifier"]) is str and 0<len(s["identifier"])<=240
             and type(s["ownerOrdinal"]) is int and 0<=s["ownerOrdinal"]<250000
             and type(s["physicalOrdinals"]) is list and 1<=len(s["physicalOrdinals"])<=64
             and all(type(v) is int and 0<=v<250000 for v in s["physicalOrdinals"])
             and type(s["ownerQName"]) is str and s["ownerQName"] in OWNERS
             and (s["publisherStatus"] is None or type(s["publisherStatus"]) is str and 0<len(s["publisherStatus"])<=64))
        member=re.fullmatch(r"usc([0-9]{2})([a-z]?)[.]xml",s["member"])
        need(int(member[1])>0 and bool(member[2]) == (OWNERS[s["ownerQName"]]=="appendix")
             and s["identifier"].startswith(f"/us/usc/t{int(member[1])}{member[2]}/"))
        validate_frame(frame)
        f=json.loads(frame)
        events=f["events"];tag,at=events[0][1:]
        root=dict(at)
        need(tag==s["ownerQName"] and f["ownerOrdinal"]==s["ownerOrdinal"]
             and (root.get("id"),root.get("identifier"),root.get("status"))==
             (s["owner"],s["identifier"],s["publisherStatus"]))
    except (KeyError,TypeError,IndexError,ValueError,UnicodeError,RecursionError):
        raise ValueError("private-owner-notes-scope-held") from None

    status=s["publisherStatus"]
    status_class="undeclared" if status is None else status if status in STATUSES else "unknown"
    def report(state, reason, slot=None, raw=None):
        return (dict(schema="usct.private-owner-notes-observation/v1",scopeSha256=scope_sha256,
                     frameSha256=frame_sha256,ownerOrdinal=s["ownerOrdinal"],
                     sourceNotesSlot=slot,state=state,phase=reason,publisherStatusClass=status_class,
                     physicalOrdinalsRecomputed=False,
                     notesSha256=H(raw) if raw is not None else None,
                     candidateOnly=True,typedAdmission=False,routeAuthority=False,
                     searchAuthority=False,releaseAuthority=False),raw)

    def shadow(attrs):
        return any("}" in k and k.rsplit("}",1)[-1] in SCOPED for k,_ in attrs)

    if shadow(at) or status is not None and status not in STATUSES:
        return report("held","owner-identity-status")
    if f["outcome"]!="ordinary" or status is not None:
        return report("held","owner-nonoperative")
    depth=0;direct=-1;start=end=slot=None;seen_ids=set()
    for i,e in enumerate(events):
        k=e[0]
        if k=="open":
            q,attrs=e[1:]
            if depth==1:direct+=1
            local=q.rsplit("}",1)[-1]
            if local in ("section","courtRule") and depth>0:
                return report("held","nested-owner")
            if local=="notes":
                if q!=N+"notes" or depth!=1 or start is not None:
                    return report("held","notes-scope")
                start=i;slot=direct
                wrapper=dict(attrs).get("id")
                if type(wrapper) is not str or not UUID.fullmatch(wrapper) or wrapper==s["owner"]:
                    return report("held","notes-identity")
            ids=[v for k,v in attrs if k.rsplit("}",1)[-1]=="id"]
            if len(ids)>1 or any(v in seen_ids for v in ids):
                return report("held","notes-identity")
            seen_ids.update(ids)
            if start is not None and end is None and (q not in TOPICS or shadow(attrs)):
                return report("held","notes-shape")
            depth+=1
        elif k=="close":
            depth-=1
            if depth==1 and start is not None and end is None:end=i+1
    if start is None:return report("absent-observed","complete-owner-frame")
    need(end is not None)
    # Keep the direct wrapper tail as a separate source atom, never part of Notes text.
    tail=events[end][1] if events[end][0]=="tail" else None
    private=wire(dict(sourceNotesSlot=slot,events=events[start:end],wrapperTail=tail))
    if len(private)>MAX_NOTE:return report("held","notes-byte-cap")
    return report("present-observed","complete-owner-frame",slot,private)
