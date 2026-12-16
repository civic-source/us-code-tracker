"""Candidate-only admission witness for repeated direct USLM prose; needs exact owner and independent pins."""
import hashlib
import re
import argparse
import json
import os
import stat
import xml.etree.ElementTree as ET
from pathlib import Path

from uslm_fidelity import Node, PageParser, VOID_TAGS, page_text, walk

U="{http://xml.house.gov/schemas/uslm/1.0}"
BRANCHES={"subsection","paragraph","subparagraph","clause","subclause","item"}
PROSE={"chapeau","continuation"}
SKIP={"num","note","notes","sourceCredit","heading"}
NO_OWNER={"note","notes","sourceCredit","quotedContent"}


XML_MAX = 96 * 1024 * 1024
HTML_MAX = 8 * 1024 * 1024
NONREADING = frozenset({"template","script","style","noscript","svg","math","select","option","textarea",
                        "iframe","object","noembed","noframes","plaintext","xmp","embed","dialog","button",
                        "title","audio","video","canvas"})
FULL_PAGE = frozenset({"html", "head", "body", "main", "article", "aside", "nav", "footer"})
SAFE_INLINE = frozenset({"a","strong","em","i","b","span","sub","sup","code","time","abbr","q"})
NUMBER = re.compile(r"^\([A-Za-z0-9]+\)")
HIDDEN = re.compile(r"(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse))\b", re.I)


def k(node):
    return node.tag[len(U):] if isinstance(node.tag,str) and node.tag.startswith(U) else ""


def words(s):
    return " ".join(s.split())


def source_text(n):
    return (n.text or "") + "".join(("" if k(c) in {"note","notes"} else source_text(c))+(c.tail or "") for c in n)


def label(node):
    tokens=node.findall(U+"num")
    if len(tokens)!=1 or not re.fullmatch(r"[A-Za-z0-9]+",tokens[0].get("value","")):
        raise ValueError("unsupported source grammar for anchored scope")
    return tokens[0].get("value")


def witness(raw, pin, edition, section_identifier, publisher_id):
    if not 0 < len(raw) <= XML_MAX:
        raise ValueError("source member exceeds proof limit")
    if hashlib.sha256(raw).hexdigest()!=pin:
        raise ValueError("wrong independent source member pin")
    if re.search(br"<!\s*(?:DOCTYPE|ENTITY)\b",raw,re.I):
        raise ValueError("unexpected source XML declarations")
    root=ET.fromstring(raw.decode("utf-8"))
    parents={child:parent for parent in root.iter() for child in parent}

    def ancestors(node):
        while node in parents:
            node=parents[node]
            yield node
    main_nodes=root.findall(U+"main")
    if root.tag!=U+"uscDoc" or len(main_nodes)!=1:
        raise ValueError("wrong USLM main document envelope")
    if [n.text for n in root.findall(f"{U}meta/{U}docPublicationName")]!=[edition]:
        raise ValueError("wrong exact source edition")
    owners=[n for n in root.iter(U+"section") if n.get("identifier")==section_identifier
            and main_nodes[0] in tuple(ancestors(n))
            and not any(k(a) in NO_OWNER|{"section"} for a in ancestors(n))]
    if len(owners)!=1 or owners[0].get("id")!=publisher_id:
        raise ValueError("wrong exact source owner")
    owner=owners[0]
    seen={}
    for node in owner.iter():
        if k(node) not in BRANCHES:
            continue
        trail=list(ancestors(node))
        within=trail[:trail.index(owner)]
        if any(k(a) not in BRANCHES for a in within):
            continue
        children=[c for c in node if isinstance(c.tag,str)]
        if not any(k(left)==k(right)=="chapeau" for left,right in zip(children, children[1:])):
            continue
        labels=[label(a) for a in [*reversed(within),node]]
        anchor_path=tuple("subsec-"+"-".join(labels[:i]) for i in range(1,len(labels)+1))
        anchor=anchor_path[-1]
        if anchor in seen:
            raise ValueError("duplicate potential owner fragment")
        parts=[]
        for c in children:
            if k(c) in PROSE:
                text=words(source_text(c))
                if not text:
                    raise ValueError("empty direct source prose")
                parts.append((k(c), text))
            elif k(c) in BRANCHES:
                parts.append(("child",anchor+"-"+label(c)))
            elif k(c) not in SKIP:
                raise ValueError("unclassified direct source child in prose-sensitive owner")
        visible_label=words(source_text(node.find(U+"num")))
        if not re.fullmatch(r"\([A-Za-z0-9]+\)",visible_label):
            raise ValueError("unsupported printed source label")
        seen[anchor]=(anchor_path,visible_label,parts)
    return seen


class BoundPageParser(PageParser):
    def handle_starttag(self, tag, attrs):
        if len(dict(attrs))!=len(attrs):
            raise ValueError("ambiguous duplicate rendered attribute")
        super().handle_starttag(tag,attrs)

    def handle_startendtag(self, tag, attrs):
        if tag not in VOID_TAGS:
            raise ValueError("unsupported self-closing non-void HTML element")
        self.handle_starttag(tag,attrs)


def visible(n):
    return (n.tag not in NONREADING and n.tag not in FULL_PAGE
            and "hidden" not in n.attrs and "inert" not in n.attrs and (n.attrs.get("aria-hidden") or "").strip().lower()!="true"
            and not HIDDEN.search(n.attrs.get("style") or "")
            and (n.tag!="details" or "open" in n.attrs))


def check_anchor_path(target, path, counts):
    current=target
    for ident in reversed(path):
        if (current is None or current.tag!="li" or current.attrs.get("id")!=ident
                or len(counts.get(ident,[]))!=1 or counts[ident][0] is not current):
            raise ValueError(f"{path[-1]}: wrong anchored source ancestor")
        listing=current.parent
        if listing is None or listing.tag not in {"ol","ul"}:
            raise ValueError(f"{path[-1]}: owner is not a direct list item")
        current=listing.parent
    while current is not None:
        if current.tag in {"li","ol","ul"}:
            raise ValueError(f"{path[-1]}: unexpected outer list owner")
        current=current.parent


def check(fragment, expected):
    if not 0 < len(fragment) <= HTML_MAX:
        raise ValueError("rendered page exceeds proof limit")
    page=BoundPageParser()
    page.feed(fragment.decode("utf-8"))
    page.close()
    if len(page.stack)!=1:
        raise ValueError("unclosed rendered structure")
    nodes=list(walk(page.root))
    if any(node.tag in FULL_PAGE for node in nodes):
        raise ValueError("expected trusted operative HTML fragment, not a page or editorial wrapper")
    if not expected:
        return {"checkedScopes":0,"status":"not-applicable","releaseEligible":False}
    counts={}
    for node in nodes:
        key=node.attrs.get("id")
        if key:
            counts.setdefault(key,[]).append(node)
    for ident,(source_path,visible_label,parts) in expected.items():
        matches=counts.get(ident,[])
        if len(matches)!=1 or matches[0].tag!="li":
            raise ValueError(f"{ident}: wrong or unavailable output owner")
        target=matches[0]
        check_anchor_path(target,source_path,counts)
        outer=target.parent
        while outer is not None:
            if not visible(outer):
                raise ValueError(f"{ident}: hidden output owner")
            outer=outer.parent
        if any(not visible(child) for child in walk(target)):
            raise ValueError(f"{ident}: hidden direct prose")
        count=0
        events=[]
        for child in target.children:
            if isinstance(child,str) and not child.strip():
                continue
            if isinstance(child,Node) and child.tag=="p":
                if any(node.tag not in SAFE_INLINE for node in walk(child) if node is not child):
                    raise ValueError(f"{ident}: unsupported inline element inside direct prose")
                events.append(("p",words(page_text(child))))
            elif isinstance(child,Node) and child.tag in {"ul","ol"}:
                for item in child.children:
                    if isinstance(item,str) and not item.strip():
                        continue
                    if not isinstance(item,Node) or item.tag!="li" or len(counts.get(item.attrs.get("id"),[]))!=1:
                        raise ValueError(f"{ident}: unsupported list branch")
                    events.append(("li",item.attrs.get("id")))
            else:
                raise ValueError(f"{ident}: unsupported output scope element")
        if not events or events[0][0]!="p":
            raise ValueError(f"{ident}: missing visible numbering paragraph")
        marker=NUMBER.match(events[0][1])
        if marker is None or marker.group()!=visible_label:
            raise ValueError(f"{ident}: incorrect visible subsection label")
        events[0]=("p",events[0][1][marker.end():].lstrip())
        if not events[0][1]:
            events.pop(0)
        for i,(kind,text) in enumerate(parts):
            want=("li" if kind=="child" else "p",text)
            if i>=len(events) or events[i]!=want:
                raise ValueError(f"{ident}: wrong direct {kind} at event {i+1}: expected {text[:160]!r}")
            count+=1
        if count!=len(events):
            raise ValueError(f"{ident}: extra direct events outside proven source scope")
    return {"checkedScopes":len(expected),"status":"scoped-pass","releaseEligible":False}


def read(path, limit):
    fd=os.open(path, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW)
    with os.fdopen(fd,"rb") as file:
        info=os.fstat(file.fileno())
        if not stat.S_ISREG(info.st_mode) or not 0 < info.st_size <= limit:
            raise ValueError("expected bounded regular proof input")
        payload=file.read(info.st_size+1)
    if len(payload)!=info.st_size:
        raise ValueError("proof input outside byte limit")
    return payload


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--xml",type=Path,required=True)
    parser.add_argument("--html",type=Path,required=True,help="Reviewed operative fragment bytes only; not a full page")
    for name in ("source-sha256","html-sha256","edition","section","publisher-id"):
        parser.add_argument("--"+name,required=True)
    args=parser.parse_args()
    try:
        fragment=read(args.html, HTML_MAX)
        if hashlib.sha256(fragment).hexdigest()!=args.html_sha256:
            raise ValueError("wrong expected rendered artifact SHA")
        w=witness(read(args.xml, XML_MAX),args.source_sha256,args.edition,args.section,args.publisher_id)
        print(json.dumps(check(fragment,w),sort_keys=True))
    except (ValueError,OSError,ET.ParseError,RecursionError) as error:
        parser.exit(1,f"Direct prose candidate held: {error}\n")


if __name__=="__main__":
    main()
