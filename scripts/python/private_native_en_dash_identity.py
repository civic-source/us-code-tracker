"""Candidate-only evidence for one narrowly profiled native en-dash identity.

No file/source I/O; PreparedSource custody and all independent control pins
belong to the caller. Never writes routes, modifies the source, or changes the
ordinary inventory / transformer. Unknown forms remain outside this profile.
"""
from collections import Counter
import hashlib
import json
import re
from uslm_fidelity import source_locator
from uslm_fidelity_inventory import U, SUBDIVISION_CONTAINERS

HEX = re.compile(r"[0-9a-f]{64}")
TITLE = re.compile(r"(?:[1-9]|[1-4][0-9]|5[0-4])")
PUB_ID = re.compile(r"id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")
NATIVE_NUMBER = re.compile(r"[0-9]+[A-Za-z]*–[0-9]+[A-Za-z]*")
TRANSPORT_NUMBER = re.compile(r"[0-9]+[A-Za-z]*[-–][0-9]+[A-Za-z]*")
CAP_NODES = 1_000_000
CAP_DEPTH = 128
CAP_PATHS = 20_000
CAP_BYTES = 2 * 1024**2
WS = " \t\r\n"

def need(ok):
    if not ok:
        raise ValueError("Private native en-dash identity held")

def wire(value):
    return (json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n").encode()

def pin(raw, digest, cap):
    need(type(raw) is bytes and 0 < len(raw) <= cap
         and type(digest) is str and HEX.fullmatch(digest)
         and hashlib.sha256(raw).hexdigest() == digest)

def decode(raw):
    def pairs(items):
        out = {}
        for key, value in items:
            need(key not in out)
            out[key] = value
        return out
    def bad(_):
        raise ValueError("Private native en-dash identity held")
    value = json.loads(raw.decode("utf-8"), object_pairs_hook=pairs, parse_constant=bad)
    need(wire(value) == raw)
    return value

def attrs(e, names):
    for key, value in e.attrib.items():
        lname = key.rsplit("}", 1)[-1].casefold()
        if lname in names:
            yield key, lname, value

def exact_aliases(e):
    need(all(key == name for key, name, _ in attrs(e, {"id", "identifier"})))
    # This profile is expressly status-attribute-absent; never interpret
    # absence as a legal active-status finding. Foreign/folded aliases hold.
    need(not any(True for _ in attrs(e, {"status"})))

def edition_valid(value):
    if type(value) is not str:
        return False
    m = re.fullmatch(r"Online@([1-9][0-9]{1,2})-([1-9][0-9]{0,4})(?:not([1-9][0-9]{0,4}(?:and[1-9][0-9]{0,4})*))?",value)
    if not m:
        return False
    exclusions = [int(x) for x in m.group(3).split("and")] if m.group(3) else []
    return len(exclusions)<=8 and exclusions==sorted(set(exclusions)) and all(x<int(m.group(2)) for x in exclusions)

def native_chain(doc, owner, title, parents):
    ancestry = [owner]
    while ancestry[-1] in parents:
        need(len(ancestry) < CAP_DEPTH)
        ancestry.append(parents[ancestry[-1]])
    ancestry.reverse()
    need(len(ancestry) >= 5 and ancestry[0] is doc and
         [e.tag for e in ancestry[:3]] == [U+"uscDoc", U+"main", U+"title"] and
         ancestry[2].get("identifier") == "/us/usc/t"+title and
         all(e.tag in SUBDIVISION_CONTAINERS - {U+"subdivision"} for e in ancestry[3:-1]) and
         ancestry[-1].tag == U+"section")
    def same_local(e,name):
        return isinstance(e.tag,str) and e.tag.rsplit("}",1)[-1].casefold()==name
    need([e for e in doc if same_local(e,"main")]==[ancestry[1]] and
         [e for e in ancestry[1] if same_local(e,"title")]==[ancestry[2]])
    chapters = [e for e in ancestry if e.tag == U+"chapter"]
    need(len(chapters) == 1)
    chapter = chapters[0].get("identifier", "")
    need(re.fullmatch(re.escape("/us/usc/t"+title) + r"/(?:[A-Za-z0-9-]+/)*ch[A-Za-z0-9-]+", chapter))
    for e in ancestry:
        exact_aliases(e)
    return ancestry, chapter

def evidence(source, *, control_raw, control_sha256, accepted_raw, accepted_sha256):
    """Return bounded exact candidate evidence; no route or active-role grant.

    Detached control gives the independently reviewed source/edition, exact
    owner/publisher/physical locator/number/ancestor chapter, verified status
    eligibility and accepted roster digest. Existing accepted path claims are
    conservatively held, even if a human suspects the same owner.
    """
    pin(control_raw, control_sha256, 4096)
    pin(accepted_raw, accepted_sha256, CAP_BYTES)
    c = decode(control_raw)
    need(type(c) is dict and set(c) == {"schema", "sourceSha256", "edition", "title", "ownerIdentifier",
        "publisherId", "physicalLocator", "chapterIdentifier", "number", "reviewedStatus", "acceptedSha256"}
        and c["schema"] == "usct.private-native-en-dash-control/v1"
        and c["acceptedSha256"] == accepted_sha256 and c["reviewedStatus"] == "active"
        and type(c["sourceSha256"]) is str and HEX.fullmatch(c["sourceSha256"])
        and source.sha256 == c["sourceSha256"])
    title, number, ident, pid = (c[k] for k in ("title","number","ownerIdentifier","publisherId"))
    need(type(title) is str and TITLE.fullmatch(title) and type(number) is str and len(number) <= 64
         and NATIVE_NUMBER.fullmatch(number) and ident == "/us/usc/t"+title+"/s"+number
         and type(pid) is str and PUB_ID.fullmatch(pid)
         and edition_valid(c["edition"])
         and type(c["physicalLocator"]) is str and 0 < len(c["physicalLocator"]) <= 2048)
    doc = source.document
    need(doc.tag == U+"uscDoc")
    meta = [e for e in doc if isinstance(e.tag,str) and e.tag.rsplit("}",1)[-1].casefold()=="meta"]
    need(len(meta)==1 and meta[0].tag==U+"meta")
    editions = [e for e in meta[0] if isinstance(e.tag,str) and e.tag.rsplit("}",1)[-1].casefold()=="docpublicationname"]
    need(len(editions)==1 and editions[0].tag==U+"docPublicationName" and not editions[0].attrib
         and len(editions[0])==0 and editions[0].text==c["edition"])
    owner = source.section(ident, publisher_id=pid)
    need(owner.get("identifier")==ident and owner.get("id")==pid)
    parents = {}
    count = 0
    for e in doc.iter():
        count += 1
        need(count <= CAP_NODES)
        for child in e:
            need(child not in parents and len(parents)<CAP_NODES-1)
            parents[child] = e
    ancestry, chapter = native_chain(doc, owner, title, parents)
    need(chapter == c["chapterIdentifier"] and source_locator(owner, parents)==c["physicalLocator"])
    num = [e for e in owner if isinstance(e.tag,str) and e.tag.rsplit("}",1)[-1].casefold()=="num"]
    need(len(num)==1 and num[0].tag==U+"num" and not num[0].attrib and len(num[0])==0
         and num[0].text == "§ "+number+".")
    canonical_title = "/us/usc/t"+title
    targets = {}
    for e in ancestry:
        for name in ("id","identifier"):
            value = e.get(name)
            if value is None:
                continue
            need(type(value) is str and 0 < len(value) <= 512 and value.strip(WS)==value)
            target = (name,value.casefold())
            owners = targets.setdefault(target,[])
            if owners:
                need(target==("identifier",canonical_title) and value==canonical_title
                     and owners==[doc] and e is ancestry[2] and doc.get("identifier")==canonical_title)
            owners.append(e)
    key=number.replace("–","-")
    prefix=canonical_title+"/s"
    counts=Counter()
    collisions=0
    for e in doc.iter():
        for attr,name,value in attrs(e,{"id","identifier"}):
            need(type(value) is str)
            folded=value.strip(WS).casefold()
            target=(name,folded)
            if target in targets:
                need(attr==name and any(e is item for item in targets[target]))
                counts[target]+=1
            if name=="identifier" and folded.startswith(prefix):
                tail=folded[len(prefix):]
                if TRANSPORT_NUMBER.fullmatch(tail) and tail.replace("–","-")==key.casefold():
                    need(attr=="identifier" and e is owner and value==ident)
                    collisions+=1
    need(all(counts[k]==len(v) for k,v in targets.items()) and collisions==1)
    accepted=decode(accepted_raw)
    need(type(accepted) is list and len(accepted)<=CAP_PATHS and
         all(type(path) is str and 0<len(path)<=512 for path in accepted)
         and accepted==sorted(set(accepted)))
    accepted_pattern=re.compile(r"statutes/title-"+re.escape(title)+r"/chapter-[A-Za-z0-9-]+/section-([A-Za-z0-9–-]+)\.md")
    for path in accepted:
        m=accepted_pattern.fullmatch(path)
        need(m and m.group(1).replace("–","-").casefold()!=key.casefold())
    return {"schema":"usct.private-native-en-dash-evidence/v1", "controlSha256":control_sha256,
            "sourceSha256":source.sha256,"edition":c["edition"],"ownerIdentifier":ident,"publisherId":pid,
            "physicalLocator":c["physicalLocator"],"chapterIdentifier":chapter,"nativeNumber":number,
            "transportKey":key,"acceptedSha256":accepted_sha256,"statusAttributeAbsent":True,
            "candidateOnly":True,"sourceRoleAuthority":False,"routeAuthority":False,
            "releaseAuthority":False}
