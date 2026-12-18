"""Candidate-only frame transaction fold. No XML parsing, IO, or stage API."""
from hashlib import sha256
import json

MAX_FRAME = 4 * 1024 * 1024
MAX_MEMBER = 128 * 1024 * 1024
MAX_EVENTS = 32768
# This first permanent fixture fold is deliberately in-memory and small.
# A real producer will need separately reviewed private spool custody.
MAX_TEST_BATCH = 8 * 1024 * 1024
OUTCOMES = {"ordinary", "nonoperative", "ownerless-editorial"}


def need(ok):
    if not ok:
        raise ValueError("private-owner-frame-hold")


def digest(raw):
    return sha256(raw).hexdigest()


def canon(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True,
                      separators=(",", ":"), allow_nan=False).encode("utf-8")


def validate_frame(raw):
    need(type(raw) is bytes and 0 < len(raw) <= MAX_FRAME)
    frame = json.loads(raw)
    need(type(frame) is dict and set(frame)=={"ownerOrdinal","outcome","context","events"} and canon(frame)==raw)
    need(type(frame["ownerOrdinal"]) is int and 0 <= frame["ownerOrdinal"] < 250000 and
         frame["outcome"] in OUTCOMES and type(frame["context"]) is list and
         1 <= len(frame["context"]) <= 96 and type(frame["events"]) is list and
         2 <= len(frame["events"]) <= MAX_EVENTS)

    def name(text):
        return type(text) is str and 0 < len(text) <= 512

    # Actual locations and role/attribute authorization must be checked by
    # the eventual same-source owner producer. This fold only keeps fidelity.
    for parent in frame["context"]:
        need(type(parent) is list and len(parent)==3 and name(parent[0]) and
             all(v is None or name(v) for v in parent[1:]))
    stack=[]
    root_done=False
    for e in frame["events"]:
        need(type(e) is list and len(e)>1 and not root_done)
        kind=e[0]
        if kind=="open":
            need(len(e)==3 and name(e[1]) and type(e[2]) is list and len(e[2])<=64 and len(stack)<96 and
                 all(type(pair) is list and len(pair)==2 and name(pair[0]) and type(pair[1]) is str for pair in e[2]))
            attrs=[pair[0] for pair in e[2]]
            need(attrs==sorted(set(attrs)))
            if stack:
                stack[-1][1]=True
            stack.append([e[1],False,False,False])
        elif kind=="text":
            need(len(e)==2 and type(e[1]) is str and stack and not stack[-1][1] and not stack[-1][2])
            stack[-1][2]=True
        elif kind=="tail":
            # Explicit decoded tail belongs to the just-closed direct child.
            need(len(e)==2 and type(e[1]) is str and stack and stack[-1][3])
            stack[-1][3]=False
        else:
            need(kind=="close" and len(e)==2 and stack and stack[-1][0]==e[1])
            stack.pop()
            if stack:
                stack[-1][3]=True
            else:
                root_done=True
    need(root_done and not stack)


def finalize_test_batch(chunks, frames, expected, expected_sha):
    """Pure fixture transaction; raw/frame same-source proof is external."""
    need(type(expected) is bytes and len(expected)<=128*1024 and digest(expected)==expected_sha)
    want=json.loads(expected)
    need(type(want) is dict and set(want)=={"schema","memberBytes","memberSha256","frameSha256"} and
         canon(want)==expected and want["schema"]=="usct.private-owner-frame-test/v1" and
         type(want["memberBytes"]) is int and 0<want["memberBytes"]<=MAX_MEMBER and
         type(want["frameSha256"]) is list and 0<len(want["frameSha256"])<=1024)
    private=[]
    used=0
    for raw in frames:
        need(len(private)<len(want["frameSha256"]))
        validate_frame(raw)
        used+=len(raw)
        need(used<=MAX_TEST_BATCH and digest(raw)==want["frameSha256"][len(private)] and
             json.loads(raw)["ownerOrdinal"]==len(private))
        private.append(raw)
    need(len(private)==len(want["frameSha256"]))
    h=sha256()
    width=0
    for chunk in chunks:
        need(type(chunk) is bytes and 0<len(chunk)<=65536)
        width+=len(chunk)
        need(width<=want["memberBytes"])
        h.update(chunk)
    need(width==want["memberBytes"] and h.hexdigest()==want["memberSha256"])
    # No caller callback or writable path. Nothing escapes before all checks.
    return tuple(private), {"candidateOnly":True,"releaseEligible":False,
                            "memberSha256":h.hexdigest(),"frames":len(private)}
