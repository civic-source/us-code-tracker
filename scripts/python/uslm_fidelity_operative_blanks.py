"""Independent optional native operative underscore atom classifier.

Source is the already-authenticated PreparedSource, and inventory is the existing
whole-title scope. No candidate Markdown, parser output, source prose, or grant
is used as expectation. No source acquisition or renderer here.
"""
from collections import Counter
import hashlib
import re
import unicodedata

U="{http://xml.house.gov/schemas/uslm/1.0}"
ID=re.compile(r"id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")
STRUCTURAL={U+x for x in ("subsection","paragraph","subparagraph","clause","subclause")}
BODY={U+"content",U+"chapeau"}
CONTAINERS={U+x for x in ('subtitle','part','subpart','chapter','subchapter','division')}
PUNCT=set(" \t\r\n.,;:!?()–—_-")

def need(ok):
    if not ok:raise ValueError("Reviewed operative form blank held")

def local(tag):
    return tag.rsplit("}",1)[-1]

def folded(value):
    return value.strip(" \t\r\n").casefold()

def layout(node):
    return not (node.text or "").strip(" \t\r\n") and all(not (c.tail or "").strip(" \t\r\n") for c in node)

def result(state,scope=None):
    return {"state":state,"scope":scope}

def native_scope(source,inventory):
    document=source.document;title=inventory["title"];release=inventory["releaseLabel"]
    need(inventory["source_xml_sha256"]==source.sha256 and
         re.fullmatch(r"[1-9][0-9]?",title) and re.fullmatch(r"PL [0-9]+-[0-9]+(?:not[0-9]+)*",release))
    need(document.tag==U+"uscDoc")
    metas=[e for e in document if local(e.tag)=="meta"]
    need(len(metas)==1 and metas[0].tag==U+"meta")
    labels=[e for e in metas[0] if local(e.tag)=="docPublicationName"]
    need(len(labels)==1 and labels[0].tag==U+"docPublicationName" and not labels[0].attrib and len(labels[0])==0 and
         labels[0].text=="Online@"+release[3:])
    titles=[e for e in document.iter() if local(e.tag)=="title" and folded(e.get("identifier",""))=="/us/usc/t"+title]
    need(len(titles)==1 and titles[0].tag==U+"title" and titles[0].get("identifier")=="/us/usc/t"+title)
    return title,titles[0]

def discover(section):
    if any(local(k).casefold()=="status" for k in section.attrib):return result("held-status")
    # Text/tail slots correspond to source XML, not HTML or normalized Markdown.
    hits=[]
    for node in section.iter():
        if "_" in (node.text or ""):hits.append((node,False))
        if node is not section and "_" in (node.tail or ""):hits.append((node,True))
        if len(hits)>1:return result("held-multiple-or-mixed")
    if not hits:return result("not-applicable")
    # Structural families handled separately must not be composed here.
    if any(not n.tag.startswith(U) for n in section.iter()):return result("held-foreign-role")
    if any(local(n.tag) in {"table","signature","subdivision"} or n.get("class")=="footnoteRef" or
           (local(n.tag)=="note" and n.get("type")=="footnote") or
           (n is not section and local(n.tag)=="section") for n in section.iter()):
        return result("held-mixed-profile")
    atom,tail=hits[0]
    if tail or atom.attrib or len(atom) or atom.tag not in BODY|{U+"p"}:
        return result("held-unsupported-atom")
    text=atom.text or ""
    try:raw=text.encode("utf-8")
    except UnicodeError:return result("held-unsupported-atom")
    if not 0<len(raw)<=4096 or any(c not in PUNCT and unicodedata.category(c)[0] not in "LMN" for c in text):
        return result("held-unsupported-atom")
    widths=[len(m.group()) for m in re.finditer(r"_+",text)]
    if not 1<=len(widths)<=16 or any(not 1<=w<=64 for w in widths) or sum(widths)>256:
        return result("held-unsupported-widths")
    parents={child:parent for parent in section.iter() for child in parent}
    body=atom
    if atom.tag==U+"p":
        body=parents.get(atom)
        if body is None or body.tag not in BODY or body.attrib or not layout(body) or any(c.tag!=U+"p" for c in body):
            return result("held-unsupported-path")
    current=body
    while current is not section:
        parent=parents.get(current)
        if parent is None:return result("held-unsupported-path")
        if current is body:
            # Legacy body emitter has exactly one native content/chapeau here.
            if parent is not section and parent.tag not in STRUCTURAL:return result("held-unsupported-path")
            if sum(local(c.tag) in {"content","chapeau"} for c in parent)!=1:
                return result("held-unsupported-path")
        elif current.tag not in STRUCTURAL:
            return result("held-unsupported-path")
        current=parent
    path=[];current=atom
    while current is not section:
        parent=parents[current];path.append(list(parent).index(current));current=parent
    path.reverse()
    if not 1<=len(path)<=7 or any(not 0<=i<=511 for i in path):
        return result("held-unsupported-path")
    owner=section.get("identifier","");pub=section.get("id","")
    if section.tag!=U+"section" or not ID.fullmatch(pub) or not re.fullmatch(r"/us/usc/t[1-9][0-9]?/s[1-9][0-9]*[a-z]?",owner):
        return result("held-identity")
    return result("candidate",dict(ownerIdentifier=owner,publisherId=pub,path=path,textSha256=hashlib.sha256(raw).hexdigest(),blankWidths=widths))

def classify_operative_blanks(source,inventory):
    """Return one finite disposition per assessed canonical owner, no raw text.

    Whole inventory is already verified by the caller. The selected native
    title and exact publisher edition are checked again, and only candidate
    IDs/identifiers are counted globally, once (not once per owner).
    """
    title,title_node=native_scope(source,inventory)
    parents={child:parent for parent in source.document.iter() for child in parent}
    need(parents.get(title_node) is not None and parents[title_node].tag==U+"main" and parents.get(parents[title_node]) is source.document)
    title_section_ids={id(e) for e in title_node.iter() if e.tag==U+"section"}
    assessments={};targets=set()
    for row in inventory["records"]:
        owner=row["identifier"]
        if row["identityState"]!="canonical_single":continue
        need(type(owner) is str and owner not in assessments)
        if not re.fullmatch(r"/us/usc/t"+title+r"/s[1-9][0-9]*[a-z]?",owner):
            assessments[owner]=result("held-identity");continue
        try:section=source.section(owner)
        except ValueError:
            assessments[owner]=result("held-identity");continue
        if id(section) not in title_section_ids:
            assessments[owner]=result("held-identity");continue
        ancestor=parents.get(section);chapter=False;valid=True
        while ancestor is not title_node:
            if ancestor is None or ancestor.tag not in CONTAINERS:valid=False;break
            chapter=chapter or ancestor.tag==U+"chapter"
            ancestor=parents.get(ancestor)
        if not valid or not chapter:
            assessments[owner]=result("held-identity");continue
        assessment=discover(section)
        if assessment["state"]=="candidate":
            scope=assessment["scope"]
            try:need(source.section(owner,publisher_id=scope["publisherId"]) is section)
            except ValueError:assessment=result("held-identity")
            else:targets.update((("identifier",folded(owner)),("id",folded(scope["publisherId"]))))
        assessments[owner]=assessment
    need(len(targets)<=100000)
    counts=Counter()
    for node in source.document.iter():
        for key,value in node.attrib.items():
            target=(local(key).casefold(),folded(value))
            if target in targets:counts[target]+=1
    for owner,assessment in assessments.items():
        if assessment["state"]!="candidate":continue
        scope=assessment["scope"]
        if counts[("identifier",folded(owner))]!=1 or counts[("id",folded(scope["publisherId"]))]!=1:
            assessments[owner]=result("held-identity")
        else:assessments[owner]=result("eligible",scope)
    return assessments

def inventory_operative_blanks(source,inventory):
    """Existing complete independent inventory, additive eligible scopes only.
    Held/non-applicable owners retain baseline audit outcomes and no repair.
    The returned finite counts are private diagnostics, not authority.
    """
    need(not any("operativeBlank" in row for row in inventory["records"]))
    try:assessments=classify_operative_blanks(source,inventory)
    except ValueError:return {"held-envelope":len(inventory["records"])}
    for row in inventory["records"]:
        a=assessments.get(row["identifier"])
        if a is not None and a["state"]=="eligible" and row["identityState"]=="canonical_single":
            # Explicitly refuse concurrent independently scoped repair families.
            if any(k in row for k in ("footnote","notesTables","nativeSubdivision")):
                assessments[row["identifier"]]=result("held-mixed-profile");continue
            row["operativeBlank"]=a["scope"]
    return dict(Counter(a["state"] for a in assessments.values()))
