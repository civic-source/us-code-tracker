"""Independent bounded native HNR editorial table geometry and HTML witness.

Candidate-only opt-in: no source authority, CSS/layout claim, or release.
"""
from __future__ import annotations
from copy import deepcopy
from collections import Counter
import hashlib,json,re
from uslm_fidelity import PageParser,Node,walk,page_lanes,source_lanes,normalized,page_text,VOID_TAGS

U="{http://xml.house.gov/schemas/uslm/1.0}"
X="{http://www.w3.org/1999/xhtml}"
ID=re.compile(r"id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")
PT=re.compile(r"(?:[0-9]{1,3})(?:\.[0-9]{1,3})?pt")
LOC=re.compile(r"/us/(?:act|stat|pl|usc)(?:/[A-Za-z0-9][A-Za-z0-9-]*){1,10}")
TWO_COLUMN_LAYOUT="c2,L2,tp7,s10,xls80,xs80"
# Exact inert publisher layout token -> required native column count.
LAYOUT_COLUMNS={
 TWO_COLUMN_LAYOUT:2,
 "c2,L1,tp7,s10,xs94,tp7,s10,xs94":2,
 "c3,L2,tp7,s10,xls80,xs80,tp7,s10,xls80,xs80":3,
 "c3,L2,tp7,s10,xls64,xs90,tp7,s10,xls64,xs90":3,
 "c3,L2,tp7,p6,7/8,xs42,r42,r75,tp7,p6,7/8,xs42,r42,r75":3,
}
LAYOUTS=set(LAYOUT_COLUMNS)
ALLOWED={
 "table":{"class","id","style","width"},"colgroup":set(),"col":{"style"},"thead":set(),"tbody":{"style"},
 "tr":{"class","style"},"th":{"colspan","style"},"td":{"style"},"p":{"class","style"},
 "i":set(),"span":{"class","style"},"a":{"href"},
}
CSS={
 "table":{"border-collapse","border-bottom","-uslm-lc"},"col":{"width","min-width","max-width"},
 "tbody":{"font-size","line-height"},"tr":{"font-size","border-bottom","border-top","-uslm-lc"},
 "th":{"width","min-width","max-width","text-align","vertical-align","border-left","border-right"},
 "td":{"text-align","vertical-align","border-left","border-right","padding-left","padding-right"},
 "p":{"text-align","text-indent","padding-left","margin-top","margin-bottom"},"span":{"font-variant"},
}


def need(ok):
    if not ok:raise ValueError("Reviewed Notes table held")


def ws(text):
    return not (text or "").strip(" \t\r\n")


def sha(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def wire(value):
    return json.dumps(value,ensure_ascii=False,separators=(",",":"))


def tags(element):
    return [child.tag for child in element]


def layout(element):
    return ws(element.text) and all(ws(child.tail) for child in element)


def css(element,tag):
    values={}
    raw=element.get("style","")
    need(len(raw)<=384)
    for item in raw.split(";"):
        if not item.strip():continue
        pieces=item.strip().split(":")
        need(len(pieces)==2)
        key,value=(part.strip() for part in pieces)
        need(key in CSS.get(tag,set()) and value and key not in values)
        if key=="border-collapse":good=value=="collapse"
        elif key.startswith("border-"):good=value=="1px solid black"
        elif key=="-uslm-lc":good=value in (LAYOUTS if tag=="table" else {"I95","I01","I22","h1"})
        elif key=="text-align":good=value in {"left","right","center"}
        elif key=="vertical-align":good=value in {"top","middle"}
        elif key=="text-indent":good=value=="-1em"
        elif key=="font-variant":good=value=="small-caps"
        elif key.startswith("margin-"):good=value=="0em"
        elif key.startswith("padding-"):good=value=="1em" or PT.fullmatch(value)
        else:good=PT.fullmatch(value)
        need(good);values[key]=value
    return values


def html_model(element,depth=0,budget=None,columns=3):
    """Independent source-to-semantic model, not a candidate model reader."""
    if budget is None:budget=[0,0]
    budget[0]+=1
    need(depth<=8 and budget[0]<=256 and element.tag.startswith(X))
    tag=element.tag[len(X):]
    need(tag in ALLOWED and set(element.attrib)<=ALLOWED[tag])
    for key,value in element.attrib.items():
        need(len(value.encode("utf-8"))<=384)
        budget[1]+=len(key.encode("utf-8"))+len(value.encode("utf-8"))
    need(budget[1]<=32768)
    style=css(element,tag)
    roles=tags(element)
    if tag=="table":
        need(set(element.attrib)=={"class","id","style","width"} and element.get("class")=="HNR"
             and ID.fullmatch(element.get("id","")) and element.get("width")=="50%"
             and "-uslm-lc" in style and roles==[X+"colgroup",X+"thead",X+"tbody"])
        columns=LAYOUT_COLUMNS[style["-uslm-lc"]]
    elif tag=="colgroup":need(roles==[X+"col"]*columns)
    elif tag=="col":need(not roles)
    elif tag=="thead":
        need(2<=len(element)<=(2 if columns==2 else 3) and roles==[X+"tr"]*len(element))
        for row in element[:-1]:
            need(len(row)==1 and row[0].tag==X+"th" and row[0].get("colspan")==str(columns))
        need(tags(element[-1])==[X+"th"]*columns and all("colspan" not in c.attrib for c in element[-1]))
        for column,cell in enumerate(element[-1]):
            paragraphs=tags(cell)
            need(paragraphs==[X+"p"] or (columns==3 and len(element)==2 and column==0 and paragraphs==[X+"p"]*2))
    elif tag=="tbody":
        need(1<=len(element)<=(1 if columns==2 else 12) and roles==[X+"tr"]*len(element)
             and all(tags(row)==[X+"td"]*columns for row in element))
    elif tag=="tr":
        need(roles in ([X+"th"],[X+"th"]*columns,[X+"td"]*columns) and element.get("class") in (None,"title","header"))
    elif tag=="th":need((roles==[X+"p"] and element.get("colspan") in (None,str(columns))) or (columns==3 and roles==[X+"p"]*2 and "colspan" not in element.attrib))
    elif tag=="td":need(len(element)<=16 and all(role==X+"p" for role in roles))
    elif tag=="p":need(len(element)<=16 and all(role in {X+"i",X+"span",X+"a"} for role in roles)
                        and element.get("class") in (None,"leaders"))
    elif tag=="span":need(not roles and element.get("class") in (None,"date") and not ("class" in element.attrib and "style" in element.attrib))
    elif tag=="i":need(not roles)
    elif tag=="a":need(not roles and len(element.get("href",""))<=160 and LOC.fullmatch(element.get("href","")))
    inline=tag in {"p","i","span","a"}
    if not inline:need(layout(element))
    attrs={}
    if tag=="th" and element.get("colspan"):attrs["colspan"]=element.get("colspan")
    if tag=="a":
        attrs["data-source-role"]="inert-citation"
        attrs["data-source-locator-sha256"]=sha(element.get("href"))
    if tag=="span" and "font-variant" in style:attrs["data-source-variant"]="small-caps"
    if tag=="span" and element.get("class")=="date":attrs["data-source-variant"]="date"
    if tag=="p" and element.get("class")=="leaders":attrs["data-source-variant"]="leaders"
    children=[]
    def add_text(value):
        if value:
            width=len(value.encode("utf-8"));need(width<=4096);budget[1]+=width;need(budget[1]<=32768)
            if children and "text" in children[-1]:children[-1]["text"]+=value
            else:children.append({"text":value})
    if inline:add_text(element.text)
    for child in element:
        children.append(html_model(child,depth+1,budget,columns))
        if inline:add_text(child.tail)
    return {"tag":"span" if tag=="a" else tag,"attrs":attrs,"children":children}


def table_alias_counts(document,sections):
    """One bounded folded-ID census over table-bearing selected owners."""
    targets=set()
    for section in sections:
        if not any(e.tag.rsplit("}",1)[-1]=="table" for e in section.iter()):
            continue
        for element in section.iter():
            if element is section or element.tag.rsplit("}",1)[-1] in {"notes","note","table"}:
                value=element.get("id","")
                if ID.fullmatch(value):targets.add(value.casefold())
    need(len(targets)<=100000)
    counts=Counter()
    for element in document.iter():
        for key,value in element.attrib.items():
            if key.rsplit("}",1)[-1].casefold()=="id" and value.strip(" \t\r\n").casefold() in targets:
                counts[value.strip(" \t\r\n").casefold()]+=1
    return counts


def source_models(document,section,aliases=None):
    owner=section.get("identifier","");pub=section.get("id","")
    need(section.tag==U+"section" and re.fullmatch(r"/us/usc/t[1-9][0-9]?/s[1-9][0-9]*[a-z]?",owner) and ID.fullmatch(pub))
    parents={child:parent for parent in section.iter() for child in parent}
    tables=[e for e in section.iter() if e.tag.rsplit("}",1)[-1]=="table"]
    need(1<=len(tables)<=2)
    found=[]
    identity_targets={pub.casefold()}
    for table in tables:
        need(table in parents);note=parents[table];need(note in parents);wrapper=parents[note]
        need(table.tag==X+"table" and parents.get(wrapper) is section and wrapper.tag==U+"notes"
             and set(wrapper.attrib)=={"id","type"} and wrapper.get("type")=="uscNote"
             and note.tag==U+"note" and set(note.attrib)=={"id","topic"} and note.get("topic")=="historicalAndRevision"
             and 1<=len(wrapper)<=32 and all(n.tag==U+"note" for n in wrapper) and layout(wrapper)
             and len(note)>=1 and note[0] is table and all(n.tag==U+"p" for n in note[1:]) and layout(note))
        wid,nid,tid=wrapper.get("id",""),note.get("id",""),table.get("id","")
        need(all(ID.fullmatch(x) for x in (wid,nid,tid)) and len({pub,wid,nid,tid})==4)
        identity_targets.update((wid.casefold(),nid.casefold(),tid.casefold()))
        path=[list(section).index(wrapper),list(wrapper).index(note),0]
        need(all(0<=i<=511 for i in path))
        need(LAYOUT_COLUMNS.get(css(table,"table").get("-uslm-lc"))!=2 or len(tables)==1)
        model=html_model(table);model["attrs"]={"data-editorial-note":nid,"data-source-table":tid}
        found.append((table,{"wrapperId":wid,"noteId":nid,"tableId":tid,"path":path,"modelSha256":sha(wire(model))},model))
    need(len({item[1]["tableId"] for item in found})==len(found))
    counts=table_alias_counts(document,[section]) if aliases is None else aliases
    need(all(counts[key]==1 for key in identity_targets))
    return {"ownerIdentifier":owner,"publisherId":pub,"tables":[row for _,row,_ in found]}, found


def observe_notes_tables(document,section,aliases=None):
    """No source text or model payload in the independent placement receipt."""
    return source_models(document,section,aliases)[0]


class StrictTableParser(PageParser):
    def handle_starttag(self,tag,attrs):
        names=[name.casefold() for name,_ in attrs]
        need(len(names)==len(set(names)))
        super().handle_starttag(tag,attrs)

    def handle_startendtag(self,tag,attrs):
        need(tag in VOID_TAGS)
        super().handle_startendtag(tag,attrs)


def actual_model(node,expected):
    need(isinstance(node,Node) and node.tag==expected["tag"] and node.attrs==expected["attrs"])
    inline=node.tag in {"p","i","span"}
    children=[]
    for child in node.children:
        if isinstance(child,str):
            if not inline:
                need(ws(child))
                continue
            if children and isinstance(children[-1],str):children[-1]+=child
            elif child:children.append(child)
        else:children.append(child)
    expect=expected["children"]
    need(len(children)==len(expect))
    for left,right in zip(children,expect):
        if "text" in right:need(isinstance(left,str) and left==right["text"])
        else:actual_model(left,right)


def verify_reviewed_notes_tables(document,section,html,fragment=True,aliases=None):
    plan,found=source_models(document,section,aliases)
    parser=StrictTableParser();parser.feed(html);parser.close()
    roots=[parser.root] if fragment else [n for n in walk(parser.root) if n.attrs.get("id")=="current-statute-body"]
    need(len(parser.stack)==1 and len(roots)==1)
    root=roots[0];global_tables=[n for n in walk(parser.root) if n.tag=="table"]
    actual=[];lane="operative"
    for child in root.children:
        if not isinstance(child,Node):continue
        if child.tag=="h2" and normalized(page_text(child)) in {"Source Credit","Notes"}:
            lane="editorial_notes" if normalized(page_text(child))=="Notes" else "source_credit"
        if child.tag=="table":
            need(lane=="editorial_notes");actual.append(child)
    need(len(actual)==len(found)==len(global_tables) and all(a is b for a,b in zip(actual,global_tables)))
    for (source,scope,expected),target in zip(found,actual):
        actual_model(target,expected)
        ancestor=target
        while ancestor is not None:
            need(not {"style","hidden","aria-hidden","inert"}.intersection(ancestor.attrs)
                 and ancestor.tag not in {"head","script","style","template","noscript","details","dialog"})
            ancestor=ancestor.parent
        need(sum(1 for node in walk(parser.root) if node.attrs.get("data-source-table")==scope["tableId"])==1)

    source_parent={c:p for p in section.iter() for c in p}
    original=source_lanes(section,source_parent)
    rendered,_=page_lanes(root)
    need(original==rendered)
    # Bind original source-table positions among editorial siblings even when
    # neighboring source text is identical. Only copies receive sentinels.
    a=deepcopy(section);b=deepcopy(root);orig_source=list(section.iter());copy_source=list(a.iter())
    orig_html=list(walk(root));copy_html=list(walk(b))
    for index,((source,scope,_),target) in enumerate(zip(found,actual)):
        marker="CIVIC-WITNESS-NOTES-TABLE-"+str(index)
        need(all(marker not in value for value in (*original.values(),*rendered.values())))
        copied_source=next(clone for item,clone in zip(orig_source,copy_source) if item is source)
        copied_html=next(clone for item,clone in zip(orig_html,copy_html) if item is target)
        copied_source.text=marker+" "+(copied_source.text or "")
        copied_html.children.insert(0,marker+" ")
    marked=source_lanes(a,{c:p for p in a.iter() for c in p})
    need(marked==page_lanes(b)[0])
    return plan

def qualify_reviewed_notes_tables(source,section_id,html,fragment,result,aliases=None):
    """Actual audit wrapper: preserve every original issue except the exact
    independently witnessed table-only structural hold. Mixed footnote
    structural holds remain unchanged in this first profile."""
    from uslm_fidelity import source_locator
    if hashlib.sha256(html).hexdigest()!=result["html_sha256"]:
        raise ValueError("Audit Notes table HTML differs from original witness")
    section=source.section(section_id)
    try:
        plan=verify_reviewed_notes_tables(source.document,section,html.decode("utf-8"),fragment,aliases)
    except ValueError:
        return result
    parents={c:p for p in section.iter() for c in p}
    nodes=[]
    for scope in plan["tables"]:
        wi,ni,ti=scope["path"]
        table=section[wi][ni][ti]
        nodes.append({"element":"table","locator":source_locator(table,parents)})
    issue={"reason":"table_or_footnote_structure_not_qualified","nodes":nodes}
    if result["issues"].count(issue)!=1:return result
    issues=[item for item in result["issues"] if item!=issue]
    return {**result,"issues":issues,"accepted":not issues}
