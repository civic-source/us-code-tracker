"""Independent current Rule 2 DOM expectations from exact scoped Expat source facts."""
from datetime import date
from hashlib import sha256
import json
import os
import re
import stat

PINS = (("rule2-latest-source-facts.json",1609,"7f520fda2d6864ecc7dd92948e463f20b7870f2e818707a02851f9aa1821ab3c"),
        ("rule2-latest-source-tape.json",3102,"943e50e1163c4e01b76b272ee5ccad246b094e97fb97d7dcb6304a9b81162bc3"))
US = "http://xml.house.gov/schemas/uslm/1.0|"
ROUTE = "appendix/pl-119-162not155/title-18a/criminal-procedure/rule-2/"
MEMBER = "06bbd4cf1ce9b567d85a5a34a723fd00d2f94c2b8830750b9ab1af7b52bde388"
EDITION = "pl-119-162not155"
BASE = "/us-code-tracker/"
COORD = "/us/usc/t18a/courtRules/Crim/rule2"


def need(ok):
    if not ok:
        raise ValueError("independent latest Rule 2 source facts do not qualify")


def canonical(value):
    return json.dumps(value,ensure_ascii=True,separators=(",",":"),sort_keys=True).encode("ascii")


def stamp(st):
    return (st.st_dev,st.st_ino,st.st_mode,st.st_nlink,st.st_uid,st.st_gid,
            st.st_size,st.st_mtime_ns,st.st_ctime_ns)


def load(paths):
    need(len(paths)==len(PINS))
    rows=[]
    for path, (name,size,pin) in zip(paths,PINS,strict=True):
        need(os.path.basename(path)==name)
        fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC|os.O_NONBLOCK)
        with os.fdopen(fd,"rb") as f:
            a=stamp(os.fstat(f.fileno()))
            need(stat.S_ISREG(a[2]) and a[3]==1 and a[6]==size)
            raw=f.read(size+1)
            need(len(raw)==size and sha256(raw).hexdigest()==pin and
                 a==stamp(os.fstat(f.fileno()))==stamp(os.lstat(path)))
        value=json.loads(raw)
        need(canonical(value)==raw)
        rows.append(value)
    return model(*rows)


def tag(node,name,attrs):
    need(type(node) is list and len(node)==5 and node[0]==US+name and
         set(node[1])==set(attrs))
    return node


def whitespace(text):
    return text is None or re.fullmatch(r"[ \t\r\n]*",text) is not None


def leaf(node,name,attrs=()):
    tag(node,name,attrs)
    need(not node[3] and type(node[2]) is str and bool(node[2]))
    return {"text":node[2]}


def element(name,attrs,*children):
    return {"tag":name,"attrs":attrs,"children":list(children)}


def source_ids(node):
    return ([node[1]["id"]] if "id" in node[1] else []) + [x for c in node[3] for x in source_ids(c)]


def slots(node):
    return [node[2],[[slots(c),c[4]] for c in node[3]]]


def model(expected,tape):
    need(expected["schema"]=="usct.candidate-latest-rule2-fields/v2" and
         expected["edition"]=="Online@119-162not155" and expected["route"]==ROUTE and
         expected["memberSha256"]==MEMBER and expected["coordinate"]==COORD and
         expected["ordinal"]==[2,8,5,4] and expected["releaseEligible"] is False and
         tape["candidateOnly"] is True and tape["releaseEligible"] is False and
         whitespace(tape["ownerDirectText"]))
    roles=("num","heading","content","sourceCredit","notes")
    num,heading,body,credit,notes=tape["directRoles"]
    for role,node,fact in zip(roles,tape["directRoles"],expected["roleFacts"],strict=True):
        need(fact["role"]==role and source_ids(node)==fact["ids"] and
             sha256(canonical([slots(node),node[4]])).hexdigest()==fact["textSlotsSha256"] and whitespace(node[4]))
    for parent,seal in zip(tape["ancestorHeadings"],expected["parentHeadingTextSha256"],strict=True):
        need(sha256(canonical(slots(parent) if parent is not None else None)).hexdigest()==seal)
    label=leaf(num,"num",("value",))["text"]
    caption=leaf(heading,"heading")["text"]
    need(num[1]["value"]=="2" and label==expected["label"] and caption.startswith(" ") and
         not caption.startswith("  "))
    title=label+caption  # Exact authored separator; no H1 recanonicalization.
    tag(body,"content",())
    need(whitespace(body[2]) and len(body[3])==1)
    legal=body[3][0]
    need(whitespace(legal[4]))
    operative=element("div",{"class":"operative"},element("p",{},leaf(legal,"p",("class","style"))))
    tag(credit,"sourceCredit",("id",))
    need(type(credit[2]) is str and len(credit[3])==2)
    runs=[{"text":credit[2]}]
    for native in credit[3]:
        shown=leaf(native,"date",("date",))
        iso=native[1]["date"]
        need(date.fromisoformat(iso).isoformat()==iso and type(native[4]) is str and bool(native[4]))
        runs.extend((element("time",{"datetime":iso},shown),{"text":native[4]}))
    tag(notes,"notes",("id","type"))
    need(whitespace(notes[2]) and len(notes[3])==2)
    sections=[]
    for count,note in zip((1,2),notes[3],strict=True):
        tag(note,"note",("id","style","topic"))
        need(whitespace(note[2]) and whitespace(note[4]) and len(note[3])==1+count)
        h,*paras=note[3]
        need(whitespace(h[4]) and all(whitespace(p[4]) for p in paras))
        sections.append(element("section",{},element("h3",{},leaf(h,"heading",("class",))),
                               *(element("p",{},leaf(p,"p",("class","style"))) for p in paras)))
    # Closed native shape above permits no ref/a in any admitted role. This
    # profile displays only the UI Notes anchor, never aliases native UUIDs.
    aside=element("aside",{"data-pagefind-ignore":"","aria-labelledby":"source-notes"},
                  element("h2",{"id":"source-notes"},{"text":"Source notes"}),*sections)
    return {"headerText":"Private candidate. Not published or accepted.",
            "route":ROUTE,"selected":{"owner":expected["ownerId"],"identifier":COORD,"memberSha256":MEMBER},
            "sourceContext":{"requiresSeparateShellAside":False}, "title":title,
            "content":[element("h1",{},{"text":title}),operative,element("p",{"class":"source-credit"},*runs),aside]}
