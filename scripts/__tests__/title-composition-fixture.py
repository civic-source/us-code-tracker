"""Synthetic, test-only title composition contract. No writes, rendering, or grants."""
import copy
import runpy
import sys

g = runpy.run_path(sys.argv[1])
wire, digest = g["wire"], g["digest"]
def need(ok, reason):
    if not ok:
        raise AssertionError(reason)

edition, member = "pl-120-2", "a" * 64
title_route, title_id = "browse/title-3/", "id00000001-0000-0000-0000-000000000000"
chapter_routes = ("browse/title-3/chapter-2/", "browse/title-3/chapter-5/")
leaf_routes = ("statute/title-3/chapter-2/section-7/", "statute/title-3/chapter-5/section-21/")
# Directly authored independent graph oracle, not copied from capsule navigation.
edges = [
    [title_route, chapter_routes[0], "Chapter 2"],
    [title_route, chapter_routes[1], "Chapter 5"],
    [chapter_routes[0], title_route, "Title 3"],
    [chapter_routes[0], leaf_routes[0], "Fixture Seven"],
    [chapter_routes[1], title_route, "Title 3"],
    [chapter_routes[1], leaf_routes[1], "Fixture Twenty-One"],
    [leaf_routes[0], chapter_routes[0], "Chapter 2"],
    [leaf_routes[1], chapter_routes[1], "Chapter 5"],
]
roles = {title_route: "browse-title", **dict.fromkeys(chapter_routes, "browse-chapter"),
         **dict.fromkeys(leaf_routes, "statute")}
def ident(i):
    return f"id{i:08x}-0000-0000-0000-000000000000"

def child(ch, section, heading, label, index, title=3):
    path = f"browse/title-{title}/chapter-{ch}/"
    leaf = f"statute/title-{title}/chapter-{ch}/section-{section}/"
    title_uuid = title_id if title == 3 else ident(50)
    owner = ident(10 + index)
    selected = {"role": "statute", "owner": owner, "label": label,
                "identifier": f"/us/usc/t{title}/s{section}", "memberSha256": member}
    content = [{"tag":"h1","attrs":{},"children":[{"text":label}]},
               {"tag":"p","attrs":{},"children":[{"text":"Synthetic operative text."}]}]
    chapter_label = f"Chapter {ch}"
    context = {"schema":"usct.private-reader-chapter-authority/v1","edition":edition,
               "memberSha256":member,"titleId":title_uuid,"chapterId":ident(20+index),
               "chapterIdentifier":f"/us/usc/t{title}/ch{ch}","heading":heading,"chapterNotes":None,
               "owners":[{"route":leaf,"owner":owner,"label":label,"identifier":selected["identifier"],
                          "bodySha256":digest(wire(content)),"hold":None,"sourceStatus":None,"disposition":"chapter"}]}
    nav = {"edition":edition,"memberSha256":member,"titleLabel":f"Title {title}","chapterLabel":chapter_label,
           "routes":{path:{"role":"browse-chapter","links":[leaf]}}}
    base = "/us-code-tracker/"
    browse = {"base":base,"edition":edition,"route":path,"content":None,
              "approved":{"edition":edition,"memberSha256":member,"routes":{
                  leaf:{"role":"statute","label":label},path:{"role":"browse-chapter","label":chapter_label,
                  "heading":heading,"links":[leaf],"notes":"none","notesId":None}}}}
    cap = {"schema":"usct.private-reader-chapter-capsule/v1","partition":f"fixture-{index}",
           "releaseEligible":False,"contextSha256":digest(wire(context)),"browse":browse,
           "bodies":{leaf:{"base":base,"edition":edition,"route":leaf,"selected":selected,"content":content,
                          "navigation":nav,"approvedRoutes":{leaf:{**selected,"externalHrefs":[]}}}}}
    return context, cap

children = [child(2,7,"FIRST SYNTHETIC CHAPTER","Fixture Seven",0),
            child(5,21,"SECOND SYNTHETIC CHAPTER","Fixture Twenty-One",1)]
def child_pin(pair):
    context, cap = pair
    return {"route":cap["browse"]["route"],"chapterId":context["chapterId"],
            "contextSha256":digest(wire(context)),"capsuleSha256":digest(wire(cap))}
for context, cap in children:
    got = g["parse_capsule"](wire(cap),digest(wire(cap)),digest(wire(context)),source_chapter=context)
    need(got["browse"] == cap["browse"],"legacy positive shape changed")
print("legacy maintained chapter parser: two independent positive children", flush=True)

# Synthetic root models a separate publisher ownerless lane. It is not a Title9
# note, a real publication receipt, or a request for search indexing.
root = {"route":title_route,"role":"browse-title","owner":None,"heading":"SYNTHETIC TITLE",
        "notes":{"role":"publisher-title-direct","id":ident(30),"text":"Synthetic title note."}}
pins = list(map(child_pin,children))
authority = {"schema":"usct.private-reader-title-authority/v1","edition":edition,"memberSha256":member,
             "titleId":title_id,"titleIdentifier":"/us/usc/t3","rootSha256":digest(wire(root)),
             "children":pins,"roles":roles,"orderedEdges":edges}
authority_pin = digest(wire(authority))
packet = {"schema":"usct.private-reader-title-composition/v1","authoritySha256":authority_pin,
          "children":pins,"root":root,"orderedEdges":edges}
foreign = child(5,21,"SECOND SYNTHETIC CHAPTER","Fixture Twenty-One",1,title=4)
foreign_context, foreign_capsule = foreign
need(g["parse_capsule"](wire(foreign_capsule),digest(wire(foreign_capsule)),digest(wire(foreign_context)),
                          source_chapter=foreign_context)["browse"]["route"] == "browse/title-4/chapter-5/","foreign child was not independently valid")
wrong_child = {**packet,"children":[pins[0],child_pin(foreign)]}
wrong_role = copy.deepcopy(packet)
wrong_role["root"]["notes"]["role"] = "operative"
missing_link = {**packet,"orderedEdges":[row for row in edges if row[:2] != [chapter_routes[1],title_route]]}

def prospective(raw, supplied, expected_authority, supplied_children):
    return g["parse_title_composition"](raw,supplied,wire(authority),expected_authority,supplied_children)

def admit(value, inputs=children):
    raw = wire(value)
    return prospective(raw,digest(raw),authority_pin,[(wire(c),wire(p)) for c,p in inputs])

print(f"synthetic title authority SHA-256 {authority_pin}",flush=True)
print(f"synthetic title capsule SHA-256 {digest(wire(packet))}",flush=True)
need(admit(packet) == {"roles":roles,"orderedEdges":edges,
                         "searchEligible":False,"releaseEligible":False},"unexpected composed dry result")
for label, changed, inputs, phrase in (
    ("valid foreign/repinned child",wrong_child,[children[0],foreign],"child"),
    ("missing reciprocal link",missing_link,children,"graph"),
    ("ownerless Notes promoted to operative",wrong_role,children,"root"),
):
    try:
        admit(changed,inputs)
    except ValueError as exc:
        need(phrase in str(exc).lower(), (label,str(exc)))
    else:
        raise AssertionError(f"accepted {label}")
    print("refused " + label)
for label, changed, inputs, pin, phrase in (
    ("duplicate child", {**packet,"children":[pins[0],pins[0]]}, [children[0],children[0]], authority_pin,"child"),
    ("swapped child payloads", packet, list(reversed(children)), authority_pin,"child"),
    ("detached authority pin", packet, children, "0"*64, "authority"),
):
    try:
        raw=wire(changed)
        prospective(raw,digest(raw),pin,[(wire(c),wire(p)) for c,p in inputs])
    except ValueError as exc:
        need(phrase in str(exc).lower(),(label,str(exc)))
    else:
        raise AssertionError(f"accepted {label}")
    print("refused " + label)
# Fresh synthetic expectation pins can test structural policy, but are never
# authentic authority. Even a consistently repinned fixture cannot reparent.
foreign_authority={**authority,"children":wrong_child["children"]}
foreign_authority_raw=wire(foreign_authority)
foreign_pin=digest(foreign_authority_raw)
reparented=wire({**wrong_child,"authoritySha256":foreign_pin})
try:
    g["parse_title_composition"](reparented,digest(reparented),foreign_authority_raw,foreign_pin,
                                 [(wire(c),wire(p)) for c,p in [children[0],foreign]])
except ValueError as exc:
    need("title child identity" in str(exc),str(exc))
else:
    raise AssertionError("accepted structurally foreign chapter with coherent synthetic pins")
print("refused coherently repinned foreign title child identity")

def varied_title(pair, reason, name):
    changed_context, changed_capsule = pair
    changed_pin = child_pin(pair)
    varied_authority = {**authority,"children":[pins[0],changed_pin]}
    raw_authority = wire(varied_authority)
    varied_pin = digest(raw_authority)
    raw_packet = wire({**packet,"authoritySha256":varied_pin,
                       "children":varied_authority["children"]})
    try:
        g["parse_title_composition"](raw_packet,digest(raw_packet),raw_authority,varied_pin,
                                      [(wire(c),wire(p)) for c,p in [children[0],pair]])
    except ValueError as exc:
        need(reason == str(exc),(name,str(exc)))
    else:
        raise AssertionError(f"accepted {name}")
    print("refused "+name+" at "+reason)

ctx, cap = copy.deepcopy(children[1])
same_owner = children[0][0]["owners"][0]["owner"]
ctx["owners"][0]["owner"] = same_owner
body = cap["bodies"][leaf_routes[1]]
body["selected"]["owner"] = same_owner
body["approvedRoutes"][leaf_routes[1]]["owner"] = same_owner
cap["contextSha256"] = digest(wire(ctx))
need(g["parse_capsule"](wire(cap),digest(wire(cap)),cap["contextSha256"],source_chapter=ctx)
     ["bodies"][leaf_routes[1]]["selected"]["owner"] == same_owner, "duplicate owner child not standalone valid")
varied_title((ctx,cap),"duplicate title child owner or route","coherently repinned cross-chapter same owner UUID")

# Same route but different chapter UUID, owner and statute number. Each child
# admits on its own; duplicate placement is refused even with matching fresh pins.
ctx, cap = child(2,21,"DISTINCT SYNTHETIC CHILD","Fixture Twenty-One",1)
need(g["parse_capsule"](wire(cap),digest(wire(cap)),cap["contextSha256"],source_chapter=ctx)
     ["browse"]["route"] == chapter_routes[0], "duplicate browse route child not standalone valid")
varied_title((ctx,cap),"wrong or duplicate title child identity",
             "coherently repinned duplicate chapter browse route")

# A raw chapter-v2 packet cannot enter this v1-only composition (even with
# canonical bytes and refreshed synthetic pins); this is not mixed authority.
ctx, cap = copy.deepcopy(children[1])
cap["schema"] = "usct.private-reader-chapter-capsule/v2"
varied_title((ctx,cap),"invalid reusable title child capsule","unsupported chapter capsule v2 under legacy authority")


# Independently parser-valid v4 authority/v2 capsule pair. Detached digest
# placeholders only, with no app-owned grant or source-Notes admission.
ctx, cap = copy.deepcopy(children[1])
ctx["schema"] = "usct.private-reader-chapter-authority/v4"
cap["schema"] = "usct.private-reader-chapter-capsule/v2"
ctx["owners"][0]["browseLabel"] = "§ 21. Fixture Twenty-One"
browse = cap["browse"]
browse["approved"]["routes"][leaf_routes[1]]["label"] = ctx["owners"][0]["browseLabel"]
aux = {"id":ident(40),"notes":[
    {"id":ident(41),"heading":"Editorial Notes","topic":"editorialNotes","role":"crossHeading"},
    {"id":ident(42),"heading":"Amendments","topic":"amendments","role":None,
     "paragraphs":[[{"kind":"ref","href":"/us/pl/120/2/s2/b/2/A","text":"Synthetic auxiliary citation"}]]},
]}
browse["content"] = aux
browse["approved"]["routes"][chapter_routes[1]].update(notes="chapter-amendments",notesId=aux["id"])
ctx["chapterNotes"] = {"role":"chapter-amendments","id":aux["id"],"notesIds":[ident(41),ident(42)],
                       "contentSha256":digest(wire(aux))}
wrapper = ident(43)
lane = {"tag":"div","attrs":{"data-editorial-lane":"notes","data-pagefind-ignore":"all"},"children":[
    {"tag":"h2","attrs":{"id":"notes"},"children":[{"text":"Notes"}]},
    {"tag":"div","attrs":{"id":wrapper,"data-editorial-notes":"","data-pagefind-ignore":""},"children":[]},
]}
content = cap["bodies"][leaf_routes[1]]["content"]
content.append(lane)
ctx["owners"][0]["bodySha256"] = digest(wire(content))
decl = {"profile":"chapter-owned-mixed-notes-v1","route":leaf_routes[1],"owner":ctx["owners"][0]["owner"],
        "wrapper":wrapper,"position":2,"sourceWrapperSlot":4,"sourceNotesModelSha256":"b"*64,
        "expectedNotesLaneSha256":digest(wire(lane))}
cap["mixedOwnedNotes"] = decl
ctx["mixedOwnedNotes"] = {**decl,"sourceNotesReceiptSha256":"c"*64}
cap["contextSha256"] = digest(wire(ctx))
need(g["parse_capsule"](wire(cap),digest(wire(cap)),cap["contextSha256"],source_chapter=ctx)
     ["mixedOwnedNotes"] == decl, "v4/v2 declaration pair not standalone parser-valid")
varied_title((ctx,cap),"invalid canonical title child authority","unsupported paired mixed chapter v4/v2")

print("synthetic title composition passes; no stage, search or release")
