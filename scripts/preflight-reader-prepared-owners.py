"""Offline prepared-owner inventory/role reconciliation; not archive or release admission."""
import argparse, hashlib, json, os, re, stat, sys
from collections import Counter
from pathlib import Path

states=("matched","held","unclaimed","not-examined")
inventory_schema="usct.publisher-owner-inventory/v1"
ledger_schema="usct.prepared-owner-coverage/v1"
members_schema="usct.prepared-owner-policy/v1"
edition="PL 119-154"
digest=lambda data:hashlib.sha256(data).hexdigest()
wire=lambda x:json.dumps(x,sort_keys=True,ensure_ascii=False,separators=(",",":"),allow_nan=False).encode()
is_sha=lambda x:isinstance(x,str) and re.fullmatch("[0-9a-f]{64}",x) is not None
id_re=re.compile(r"id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\Z")
def req(ok,msg):
    if not ok: raise ValueError(msg)
def exact(x,*keys):
    return type(x) is dict and set(x)==set(keys)
def unique(pairs):
    out={}
    for k,v in pairs:
        req(k not in out,"duplicate JSON key")
        out[k]=v
    return out
def sized(path,cap):
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
    with os.fdopen(fd,"rb") as file:
        s=os.fstat(file.fileno())
        req(stat.S_ISREG(s.st_mode) and 0<s.st_size<=cap,"bad input descriptor or cap")
        data=file.read(cap+1)
        after=os.fstat(file.fileno())
        stamp=lambda x:(x.st_dev,x.st_ino,x.st_size,x.st_ctime_ns,x.st_mtime_ns)
        req(len(data)==s.st_size and file.read(1)==b"" and stamp(s)==stamp(after),"input changed or missing EOF")
        return data
def load(path,pin=None,cap=2*1024*1024):
    raw=sized(path,cap)
    req(pin is None or (is_sha(pin) and digest(raw)==pin),"bad pinned JSON bytes")
    return json.loads(raw,object_pairs_hook=unique),digest(raw)
def source_members(census):
    req(census["release"]=="Online@119-154" and is_sha(census["publisherArchiveSha256"]),"wrong source census")
    docs=census["documents"]
    rows={x["title"]:x["sha256"] for x in docs}
    req(len(docs)==len(rows)==58 and all(is_sha(h) for h in rows.values()),"source member census mismatch")
    return rows
def policy_ok(policy,census):
    req(exact(policy,"schema","edition","censusSha256","sourceArchiveSha256","profile","titles")
        and policy["schema"]==members_schema and policy["edition"]==edition
        and policy["sourceArchiveSha256"]==census["publisherArchiveSha256"]
        and policy["profile"]=="mixed-numbered-prose","wrong role policy")
    docs=source_members(census)
    titles=policy["titles"]
    req(type(titles) is dict and 0<len(titles)<=53,"missing scoped title policy")
    for t,p in titles.items():
        req(re.fullmatch(r"[1-9][0-9]?",t) and t in docs and exact(p,"memberSha256","inventorySha256","observations")
            and p["memberSha256"]==docs[t] and is_sha(p["inventorySha256"]) and type(p["observations"]) is list,"untrusted member policy")
    return docs
def build(t,policy,census,inventory,inventory_sha):
    docs=policy_ok(policy,census)
    req(t in policy["titles"],"title outside qualification plan")
    p=policy["titles"][t]
    req(exact(inventory,"schema","release","title","sourceSha256","records") and inventory["schema"]==inventory_schema
        and inventory["release"]==edition and inventory["title"]==t
        and inventory["sourceSha256"]==docs[t] and inventory_sha==p["inventorySha256"],"wrong independent inventory")
    rs=inventory["records"]
    req(type(rs) is list and 0<len(rs)<=5000,"owner inventory bound")
    observations={}
    for o in p["observations"]:
        req(exact(o,"publisherId","identifier","sourcePath","role","state","evidenceSha256","sourceExtentSha256","reason")
            and o["publisherId"] not in observations
            and o["state"] in states[:3] and is_sha(o["evidenceSha256"]) and is_sha(o["sourceExtentSha256"])
            and (o["role"],o["state"],o["reason"]) in {
                ("numbered-mixed-prose","matched","independent-typed-ordered-text"),
                ("section-content","held","unsupported-parent-no-native-numbered-owner"),
                ("numbered-mixed-prose","unclaimed","verified-other-structure"),
            },"contradictory role, evidence, verdict, or repeated observation")
        observations[o["publisherId"]]=o
    ids=set()
    rows=[]
    for x in rs:
        req(exact(x,"chapterIdentifier","disposition","identifier","label","members","path","publisherId","sourceStatus")
            and isinstance(x["publisherId"],str) and id_re.fullmatch(x["publisherId"])
            and x["publisherId"] not in ids,"bad or duplicate inventory owner")
        ids.add(x["publisherId"])
        o=observations.get(x["publisherId"])
        row={"source":x,"outcome":{"state":"not-examined"}}
        if o is not None:
            req((o["identifier"],o["sourcePath"])==(x["identifier"],x["path"])
                and x["sourceStatus"] is None and x["disposition"]=="chapter","wrong owner placement or source disposition")
            row["outcome"]={k:o[k] for k in ("state","role","reason","evidenceSha256","sourceExtentSha256")}
        rows.append(row)
    req(set(observations)<=ids,"missing source owner in inventory")
    rows.sort(key=lambda r:r["source"]["publisherId"])
    counts=Counter(r["outcome"]["state"] for r in rows)
    # Cursor authenticates the processed prefix in deterministic ID order, not publisher XML order.
    pages=[]
    prev=digest(wire([edition,t,inventory_sha,docs[t],policy["profile"]]))
    for start in range(0,len(rows),128):
        page=rows[start:start+128]
        end=start+len(page)
        root=digest(wire([prev,start,end,page]))
        pages.append({"start":start,"end":end,"previous":prev,"cursor":root})
        prev=root
    return {"schema":ledger_schema,"profile":policy["profile"],"edition":edition,"title":t,
            "memberSha256":docs[t],"inventorySha256":inventory_sha,"stats":{k:counts[k] for k in states},
            "rows":rows,"pages":pages,"cursor":prev,"releaseEligible":False}
def verify_merge(shards,policy,census,inventories):
    docs=policy_ok(policy,census)
    expected=policy["titles"]
    req(type(shards) is list and all(type(s) is dict and type(s.get("title")) is str for s in shards),
        "malformed shard")
    titles=[s["title"] for s in shards]
    req(len(titles)==len(set(titles)) and set(titles)==set(expected),"missing, duplicate or unexpected title shard")
    summary=[]
    totals=Counter()
    for s in sorted(shards,key=lambda x:int(x["title"])):
        t=s["title"]
        a,sha=inventories[t]
        fresh=build(t,policy,census,a,sha)
        req(wire(fresh)==wire(s),"stale cursor, owner, path, verdict, counters or quarantine")
        summary.append({"title":t,"memberSha256":s["memberSha256"],"owners":len(s["rows"]),"cursor":s["cursor"]})
        totals.update(s["stats"])
    return {"scope":"retained prepared projection observations only","edition":edition,"sourceMembersInRetainedCensus":len(docs),
            "titleShards":summary,"stats":dict(totals),"unshardedSourceMembers":len(docs)-len(summary),
            "physicalArchiveVerified":False,"publicationAuthorized":False}
def main(argv=None):
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--policy",type=Path,required=True)
    p.add_argument("--policy-sha256",required=True,help="independently reviewed policy bytes")
    p.add_argument("--census",type=Path,required=True)
    p.add_argument("--inventories",type=Path,required=True)
    p.add_argument("--check-shard",type=Path,action="append")
    p.add_argument("--title")
    a=p.parse_args(argv)
    try:
        policy,_=load(a.policy,a.policy_sha256)
        census,_=load(a.census,policy["censusSha256"])
        inv=lambda t:load(a.inventories/("title-"+t+".json"),policy["titles"][t]["inventorySha256"])
        policy_ok(policy,census)
        req(bool(a.title)!=bool(a.check_shard),"select one build title or check all planned shards")
        if a.title:
            req(a.title in policy["titles"],"title not in review policy")
            out=build(a.title,policy,census,*inv(a.title))
        else:
            req(len(a.check_shard)==len(policy["titles"]),"wrong shard count")
            out=verify_merge([load(p)[0] for p in a.check_shard],policy,census,{t:inv(t) for t in policy["titles"]})
        sys.stdout.buffer.write(wire(out)+b"\n")
    except (OSError,ValueError,KeyError,TypeError) as e:
        p.exit(2,f"prepared-owner coverage refused: {e}\n")
if __name__=="__main__":
    main()
