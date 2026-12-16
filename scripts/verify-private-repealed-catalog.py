"""Private regular repealed catalog pre-admission, not the v1 composition checker."""
import argparse
import importlib.util
import io
import json
from pathlib import Path
import re
import tarfile
from html.parser import HTMLParser
from hashlib import sha256
_spec = importlib.util.spec_from_file_location("private_composition", Path(__file__).with_name("verify-private-reader-composition.py"))
_composition = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_composition)
CAP = _composition.CAP
ROW_CAP = _composition.ROW_CAP
need = _composition.need
PROFILE = "files-only-zero-device-octal/v1"
SCHEMA="usct.private-regular-repealed-catalog/v1"
ROLE="regular-repealed-catalog"
H=lambda s:sha256(s).hexdigest()
def device_octal_header(path, size):
    """The sole transport variant: explicit zero devices instead of empty slots."""
    member = tarfile.TarInfo(path)
    member.size, member.mode = size, 0o644
    header = bytearray(member.tobuf(format=tarfile.USTAR_FORMAT))
    need(header[329:345] == bytes(16), "unexpected canonical stdlib device fields")
    header[329:345] = b"0000000\0" * 2
    header[148:156] = b" " * 8
    header[148:156] = f"{sum(header):06o}".encode("ascii") + b"\0 "
    return bytes(header)


def scoped_tar(raw, members):
    """Walk the sealed file roster, without parsing any untrusted header fields."""
    found = {}
    offset = 0
    view = memoryview(raw)
    for name, row in sorted(members.items()):
        size = row["bytes"]
        start, end = offset + 512, offset + 512 + size
        padded = (end + 511) // 512 * 512
        need(padded <= len(raw) and view[offset:start] == device_octal_header(name, size),
             "unexpected catalog member header or length")
        need(not any(view[end:padded]), "nonzero catalog member padding")
        found[name] = view[start:end]
        offset = padded
    need(len(raw) == (offset + 1024 + 10239) // 10240 * 10240, "noncanonical catalog terminal padding")
    _composition.gate.verify_trailer(io.BytesIO(raw), offset, len(raw))
    return found


def validate(raw, policy_bytes, trusted_digest):
    need(type(raw) is bytes and 0<len(raw)<=CAP,"archive byte budget")
    need(type(policy_bytes) is bytes and 0<len(policy_bytes)<=CAP,"policy byte budget")
    need(type(trusted_digest) is str and H(policy_bytes)==trusted_digest,"untrusted catalog policy")
    p=_composition.strict_json(policy_bytes)
    need(type(p) is dict and set(p)=={"schema","role","releaseEligible","edition","archiveSha256","members","ustarProfile"}
         and p["ustarProfile"]==PROFILE and p["schema"]==SCHEMA and p["role"]==ROLE and p["releaseEligible"] is False,"unapproved profile")
    edition=p["edition"]
    need(type(edition) is str and _composition.EDITION.fullmatch(edition),"invalid catalog edition")
    members=p["members"]
    need(type(members) is dict and 0<len(members)<=ROW_CAP,"catalog path ceiling")
    total=0; seen=set()
    for path,row in members.items():
        need(_composition.portable_path(path) and bool(re.fullmatch(r"private-reader/[a-z0-9-]+/[a-z0-9-]+/index\.html",path)),"unapproved private member path")
        need(type(row) is dict and set(row)=={"sha256","bytes","count","chapter","chapterId","sourceSha256","owners","excluded"},"unapproved member policy")
        need(type(row["bytes"]) is int and 0<row["bytes"]<=CAP and all(type(row[key]) is str and bool(re.fullmatch("[0-9a-f]{64}",row[key])) for key in ("sha256","sourceSha256")),"invalid member pins")
        need(type(row["chapter"]) is str and re.fullmatch(r"/us/usc/t[0-9]+[a-z]?(?:/[a-zA-Z0-9]+)*/ch[A-Za-z0-9]+",row["chapter"]) and type(row["chapterId"]) is str and _composition.PID.fullmatch(row["chapterId"]),"invalid source document role")
        excluded=row["excluded"]
        need(type(excluded) is list and len(excluded)<=64 and all(type(x) is str and _composition.PID.fullmatch(x) for x in excluded) and len(set(excluded))==len(excluded),"invalid exclusions")
        owners=row["owners"]; count=row["count"]
        need(type(count) is int and 0<count<=64 and type(owners) is list and len(owners)==count,"catalog group cardinality")
        total+=count
        need(total<=6400,"catalog aggregate owner ceiling")
        for o in owners:
            need(type(o) is dict and set(o)=={"id","fragment","status","identifier","kind","members"},"invalid owner fields")
            ident=o["identifier"]; m=o["members"]; oid=o["id"]
            need(type(oid) is str and _composition.PID.fullmatch(oid) and oid not in seen and oid not in excluded and o["fragment"]=="notice-"+oid and o["status"]=="repealed" and o["kind"] in ("range","list") and type(ident) is str,"unapproved notice owner role")
            prefix=re.match(r"/us/usc/t[0-9]+[a-z]?/",row["chapter"])[0]+"s"
            need(type(m) is list and 2<=len(m)<=64 and all(type(x) is str and bool(re.fullmatch(r"[a-zA-Z0-9]+",x)) for x in m) and len(set(m))==len(m),"invalid grouped member labels")
            derived=prefix+"...".join(m) if o["kind"]=="range" and len(m)==2 else " ".join(prefix+x for x in m) if o["kind"]=="list" else None
            need(ident==derived,"publisher syntax or member order mismatch")
            seen.add(oid)
    need(H(raw)==p["archiveSha256"],"wrong re-pinned archive")
    files=scoped_tar(raw,members)
    for path,value in files.items():
        row=members[path]
        need((len(value),H(value))==(row["bytes"],row["sha256"]),"wrong exact physical member")
    for path,value in files.items():markup(bytes(value),path,edition,members[path])
    return {"role":ROLE,"paths":len(files),"owners":total,"archiveBytes":len(raw),"releaseEligible":False}

VOID={"meta","link","br","hr"}
ALLOWED={"html","head","meta","title","link","style","body","main","h1","h2","h3","h4","p","nav","ul","li","a","section","span","div","table","caption","thead","tbody","tr","th","td","i","b","time","br","hr"}
REQUIRED_ATTRS={
 "html":(("lang",),), "meta":(("charset",),("name","content")),
 "link":(("rel","href"),), "main":(("data-pagefind-ignore","data-chapter","data-chapter-id"),),
 "p":((),("data-executive-summary-policy",),("data-withheld-count",)),
 "nav":(("aria-label",),), "a":(("href",),),
 "section":(("id","aria-labelledby","data-publisher-id","data-source-identifier","data-source-member-sha256","data-edition","data-disposition","data-status","data-role","data-members"),),
 "h2":(("id",),), "h4":((),("class",)), "span":((),("data-source-num",),("data-source-heading",),("data-source-locator",)),
 "time":(("datetime",),), "div":(("id","data-editorial-note","data-source-role"),("id","data-editorial-note"),("data-editorial-notes","id")),
 "table":(("id","data-source-caption"),), "th":(("scope",),)
}
SAFE_CSS=".source-small-caps{font-variant-caps:small-caps;text-align:center}"
def markup(raw,path,edition,row):
    class Catalog(HTMLParser):
        def __init__(self):
            super().__init__(convert_charrefs=True)
            self.stack=[]; self.mains=[]; self.sections=[]; self.ids=set(); self.links=[]
            self.css=[]; self.canonical=[]; self.robots=[]; self.charset=[]
            self.document=[]; self.h1=0; self.h2=[]; self.declarations=[]
        def handle_decl(self,s):self.declarations.append(s.lower())
        def unknown_decl(self,s):raise ValueError("unsupported markup declaration")
        def handle_pi(self,s):raise ValueError("unsupported processing instruction")
        def handle_startendtag(self,tag,attrs):
            need(tag in VOID,"nonvoid self-close")
            self.handle_starttag(tag,attrs)
        def handle_starttag(self,tag,attrs):
            a=dict(attrs); chain=[x[0] for x in self.stack]
            need(tag in ALLOWED and len(a)==len(attrs),"invalid catalog DOM tag or duplicate attribute")
            need(not any(k in {"hidden","inert","aria-hidden","style","src","srcset","data-pagefind-body","data-source-operative"} or k.startswith("on") for k in a),"hidden, operative or search markup")
            need(frozenset(a) in {frozenset(keys) for keys in REQUIRED_ATTRS.get(tag,((),))},"unapproved element attributes")
            if tag in ("html","head","body"):
                need(chain==([] if tag=="html" else ["html"]),"wrong document hierarchy")
                self.document.append(tag)
                if tag=="html":need(a["lang"]=="en","wrong catalog language")
            if tag=="h1":
                need(chain==["html","body","main"],"detached catalog heading")
                self.h1+=1
            if tag=="h2":
                need(chain==["html","body","main","section"] and self.stack[-1][1].get("aria-labelledby")==a["id"],
                     "wrong owner heading binding")
                self.h2.append(a["id"])
            if "class" in a:need(tag=="h4" and a["class"]=="source-small-caps","unapproved CSS class")
            if tag=="th":need(a["scope"]=="col","unapproved table scope")
            if "id" in a:
                need(a["id"] not in self.ids and a["id"] not in row["excluded"],"duplicate or excluded fragment")
                self.ids.add(a["id"])
            if tag=="main":
                need(chain==["html","body"] and a.get("data-pagefind-ignore")=="all","wrong catalog document role")
                self.mains.append((a.get("data-chapter"),a.get("data-chapter-id")))
            if tag=="meta":
                need(chain==["html","head"] and ("charset" in a or a.get("name")=="robots"),"unapproved document metadata")
                if a.get("name")=="robots":self.robots.append(a.get("content"))
                if "charset" in a:self.charset.append(a["charset"].lower())
            if tag=="link":
                need(chain==["html","head"] and a.get("rel")=="canonical","unapproved external asset")
                self.canonical.append(a.get("href"))
            elif "href" in a:
                need(tag=="a" and chain==["html","body","main","nav","ul","li"],"synthetic citation or detached navigation")
                self.links.append(a["href"])
            if tag=="style":need(chain==["html","head"] and not a,"unapproved styling")
            if "data-publisher-id" in a or tag=="section":
                need(tag=="section" and chain==["html","body","main"] and a.get("data-role")=="grouped-notice"
                     and a.get("data-edition")==edition and a.get("data-source-member-sha256")==row["sourceSha256"],
                     "detached owner, wrong source edition or role")
                self.sections.append(dict(id=a.get("data-publisher-id"),fragment=a.get("id"),status=a.get("data-status"),
                    identifier=a.get("data-source-identifier"),kind=a.get("data-disposition"),
                    members=json_members(a.get("data-members"),need)))
            if tag not in VOID:
                need(len(self.stack)<32,"DOM nesting ceiling")
                self.stack.append((tag,a))
        def handle_endtag(self,tag):
            need(self.stack and self.stack[-1][0]==tag,"unbalanced catalog structure")
            self.stack.pop()
        def handle_data(self,s):
            if self.stack and self.stack[-1][0]=="style":self.css.append(s)
    seen=Catalog();seen.feed(raw.decode("utf-8"));seen.close()
    need(seen.declarations in ([],["doctype html"]) and seen.document==["html","head","body"] and seen.charset==["utf-8"] and seen.h1==1,"invalid document envelope or heading")
    need(not seen.stack and seen.mains==[(row["chapter"],row["chapterId"])],"wrong catalog document identity")
    need(seen.css in ([],[SAFE_CSS]) and seen.robots==["noindex,nofollow"]
         and seen.canonical==["https://candidate.invalid/"+path.removesuffix("index.html")],"private/visibility metadata mismatch")
    need(seen.sections==row["owners"],"exact visible owner roster/order mismatch")
    need(seen.h2==["notice-heading-"+o["id"] for o in row["owners"]],"wrong owner heading roster")
    need(seen.links==["#"+o["fragment"] for o in row["owners"]],"unexpected private owner fragment links")
def json_members(value,need):
    import json
    need(type(value) is str and len(value)<=2048,"missing owner member label witness")
    return json.loads(value)

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", type=Path, required=True)
    parser.add_argument("--policy", type=Path, required=True)
    parser.add_argument("--policy-sha256", required=True, help="independently trusted policy digest")
    args = parser.parse_args()
    try:
        need(re.fullmatch(r"[0-9a-f]{64}", args.policy_sha256), "invalid independent policy digest")
        raw = _composition.read_regular(args.archive, CAP)
        policy = _composition.read_regular(args.policy, CAP)
        print(json.dumps(validate(raw, policy, args.policy_sha256), sort_keys=True))
        return 0
    except (ValueError, OSError, UnicodeError) as exc:
        parser.exit(1, f"catalog rejected: {exc}\n")


if __name__ == "__main__":
    raise SystemExit(main())
