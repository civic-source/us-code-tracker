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

# Append only to exact parse-offline-v2 fixture; its final ctx/cap are the
# independently parser-valid synthetic v4/v2 chapter. No source or stage.
def n(tag, attrs, *children):
    return {"tag":tag,"attrs":attrs,"children":list(children)}
def text(v):
    return {"text":v}
def t(v):
    return {"kind":"text","text":v}
def l(path, v):
    return {"kind":"locator","locator":path,"text":v}
def d(v, iso):
    return {"kind":"date","iso":iso,"text":v}

ctx, cap = copy.deepcopy((ctx,cap))
source_rows = [
    ("editorialNotes","Editorial Notes",None),
    ("amendments","Amendments",[t("See "),l("/us/pl/120/2","Synthetic Act"),t(".")]),
    ("statutoryNotes","Statutory Notes and Related Subsidiaries",None),
    ("effectiveDateOfAmendment","Effective Date of 2026 Amendment",
     [t("See "),l("/us/pl/120/2","Synthetic Act"),t(" on "),d("June 1, 2026","2026-06-01"),
      t(", "),l("/us/pl/120/2/s2","section 2"),t(" and "),l("/us/usc/t3/s21","section 21"),t(".")]),
    ("effectiveDate","Effective Date",
     [t("On "),d("June 2, 2026","2026-06-02"),t(", "),
      l("/us/pl/120/2/s2","section 2"),t(" and "),l("/us/usc/t3/s21","section 21"),t(".")]),
]
model_rows, typed_rows = [], []
for j,(topic, label, para) in enumerate(source_rows):
    nid = ident(60+j)
    cross = para is None
    if cross:
        attrs = {"id":nid,"data-note-topic":topic,"data-note-role":"crossHeading"}
        row = n("div", attrs, n("h3", {}, n("b", {}, text(label))))
    else:
        atoms = [text(a["text"]) if a["kind"]=="text"
                 else n("time",{"datetime":a["iso"]},text(a["text"])) if a["kind"]=="date"
                 else n("span",{"data-source-locator":a["locator"]},text(a["text"])) for a in para]
        row = n("div", {"id":nid,"data-note-topic":topic}, n("h4",{},text(label)), n("p",{},*atoms))
    model_rows.append({"id":nid,"topic":topic,"publisherRole":"crossHeading" if cross else None,
                       "heading":{"text":label,"level":3 if cross else 4,"strong":cross},"paragraph":para})
    typed_rows.append(row)
lane = n("div",{"data-editorial-lane":"notes","data-pagefind-ignore":"all"},n("h2",{"id":"notes"},text("Notes")),
         n("div",{"id":wrapper,"data-editorial-notes":"","data-pagefind-ignore":""},*typed_rows))
model_notes = {"owner":ctx["owners"][0]["owner"],"identifier":ctx["owners"][0]["identifier"],"edition":"PL 120-2",
               "memberSha256":member,"chapterIdentifier":ctx["chapterIdentifier"],"chapterId":ctx["chapterId"],
               "titleId":ctx["titleId"],"wrapper":wrapper,"wrapperSlot":4,"notes":model_rows}
source_wire = g["source_notes_model_wire"]
def evidence(model):
    exact = source_wire(model)
    return (source_wire({"schema":"usct.owned-complete-ordered-notes/v1","memberSha256":member,
                         "inventorySha256":"f"*64,"title":"3","edition":"PL 120-2",
                         "owners":[{"owner":model["owner"],"projectionSha256":digest(exact)}]}), exact)
receipt_raw, model_raw = evidence(model_notes)
content = cap["bodies"][leaf_routes[1]]["content"]
content[2] = lane
ctx["owners"][0]["bodySha256"] = digest(wire(content))
def repin_chapter(a, c, rr, mm):
    a,c=copy.deepcopy((a,c))
    decl = {**c["mixedOwnedNotes"],"sourceNotesModelSha256":digest(mm),"expectedNotesLaneSha256":digest(wire(lane))}
    c["mixedOwnedNotes"]=decl
    a["mixedOwnedNotes"]={**decl,"sourceNotesReceiptSha256":digest(rr)}
    c["contextSha256"]=digest(wire(a))
    return a,c
ctx,cap=repin_chapter(ctx,cap,receipt_raw,model_raw)
need(g["parse_capsule"](wire(cap),digest(wire(cap)),digest(wire(ctx)),source_chapter=ctx)
     ["mixedOwnedNotes"]==cap["mixedOwnedNotes"],"synthetic mixed child scope invalid")

# Separate independent oracle: v4 child renders printed browse labels, unlike v1.
mixed_edges = [
    [title_route, chapter_routes[0], "Chapter 2"],
    [title_route, chapter_routes[1], "Chapter 5"],
    [chapter_routes[0], title_route, "Title 3"],
    [chapter_routes[0], leaf_routes[0], "Fixture Seven"],
    [chapter_routes[1], title_route, "Title 3"],
    [chapter_routes[1], leaf_routes[1], "§ 21. Fixture Twenty-One"],
    [leaf_routes[0], chapter_routes[0], "Chapter 2"],
    [leaf_routes[1], chapter_routes[1], "Chapter 5"],
]
def mixed_title(a,c,rr,mm,mixed_input=None):
    # Schemas are test proposals, not approved source or title credentials.
    binding={"profile":"chapter-owned-mixed-notes-v1","receiptSha256":digest(rr),"modelSha256":digest(mm)}
    row={**child_pin((a,c)),"sourceNotes":binding}
    legacy={**pins[0],"sourceNotes":None}
    v2_authority=wire({**authority,"schema":"usct.private-reader-title-authority/v2","children":[legacy,row],"orderedEdges":mixed_edges})
    apin=digest(v2_authority)
    candidate=wire({**packet,"schema":"usct.private-reader-title-composition/v2","authoritySha256":apin,"children":[legacy,row],"orderedEdges":mixed_edges})
    inputs=[(wire(children[0][0]),wire(children[0][1]),None,None),
            mixed_input if mixed_input is not None else (wire(a),wire(c),rr,mm)]
    return candidate, apin, v2_authority, inputs

def apply_case(args):
    candidate, apin, raw_auth, inputs=args
    return g["parse_title_composition"](candidate,digest(candidate),raw_auth,apin,inputs)

grant=g["admitted_source_notes"](cap,ctx,receipt_raw,digest(receipt_raw),model_raw)
g["require_chapter_role_grant"](cap,grant)
print("standalone exact synthetic mixed chapter grant compared to declaration",flush=True)
params=mixed_title(ctx,cap,receipt_raw,model_raw)
print("mixed title synthetic source receipt/model SHA-256",digest(receipt_raw),digest(model_raw),flush=True)
print("mixed title synthetic capsule/authority SHA-256",digest(params[0]),params[1],flush=True)
need(apply_case(params)=={"roles":roles,"orderedEdges":mixed_edges,"searchEligible":False,"releaseEligible":False},
     "mixed composition must stay private parse-only")
for name,args,reason in (
    ("omitted evidence",mixed_title(ctx,cap,receipt_raw,model_raw,(wire(ctx),wire(cap),None,None)),"evidence"),
    ("detached receipt",mixed_title(ctx,cap,receipt_raw,model_raw,(wire(ctx),wire(cap),receipt_raw+b" ",model_raw)),"receipt"),
):
    try:
        apply_case(args)
    except ValueError as exc:
        need(reason in str(exc).lower(),(name,str(exc)))
    else:
        raise AssertionError(f"accepted {name}")
    print("refused "+name,flush=True)
for name, spoof, reason in (
    ("foreign child owner",{**model_notes,"owner":ident(99)},"owner"),
    ("foreign child context",{**model_notes,"chapterId":ident(99)},"ancestry"),
):
    rr,mm=evidence(spoof)
    a,c=repin_chapter(ctx,cap,rr,mm)
    try:
        apply_case(mixed_title(a,c,rr,mm))
    except ValueError as exc:
        need(reason in str(exc).lower(),(name,str(exc)))
    else:
        raise AssertionError(f"accepted {name}")
    print("refused "+name,flush=True)

# Keep exact same displayed words but promote one source Note's role inside a
# coherently hashed child body. The existing source projection, not pin spelling,
# must reject the changed native lane.
wrong_ctx,wrong_cap=copy.deepcopy((ctx,cap))
wrong_lane=wrong_cap["bodies"][leaf_routes[1]]["content"][2]
wrong_lane["children"][1]["children"][0]["attrs"]["data-note-role"]="amendments"
wrong_ctx["owners"][0]["bodySha256"]=digest(wire(wrong_cap["bodies"][leaf_routes[1]]["content"]))
for obj in (wrong_ctx,wrong_cap):
    obj["mixedOwnedNotes"]["expectedNotesLaneSha256"]=digest(wire(wrong_lane))
wrong_cap["contextSha256"]=digest(wire(wrong_ctx))
need(g["parse_capsule"](wire(wrong_cap),digest(wire(wrong_cap)),digest(wire(wrong_ctx)),source_chapter=wrong_ctx)
     ["mixedOwnedNotes"]==wrong_cap["mixedOwnedNotes"],"same-display role control did not reach source verification")
try:
    apply_case(mixed_title(wrong_ctx,wrong_cap,receipt_raw,model_raw))
except ValueError as exc:
    need("full native source Notes lane differs"==str(exc),str(exc))
else:
    raise AssertionError("accepted same-display repinned mixed Notes role")
print("refused same-display repinned child Notes role",flush=True)

# Grant objects are not a wire input, even if both caller hashes are recalculated.
packet_raw, _, authority_raw, inputs=params
import json
bad_authority=json.loads(authority_raw)
bad_packet=json.loads(packet_raw)
for val in (bad_authority,bad_packet):
    val["children"][1]["sourceNotes"]["grant"]=grant
bad_authority=wire(bad_authority)
bad_hash=digest(bad_authority)
bad_packet["authoritySha256"]=bad_hash
try:
    apply_case((wire(bad_packet),bad_hash,bad_authority,inputs))
except ValueError as exc:
    need("wrong title child source Notes evidence profile"==str(exc),str(exc))
else:
    raise AssertionError("accepted caller-supplied grant object")
print("refused externally encoded grant; legacy standalone and mixed title remain parse-only",flush=True)

# Nine runs on the final Effective Date role; existing seven-run composition
# above is the independent old control. Keep added date and original date distinct.
native_nine = copy.deepcopy(model_notes)
native_nine["notes"][-1]["paragraph"][:0] = [t("Published "),d("May 1, 2026","2026-05-01")]
nine_ctx,nine_cap=copy.deepcopy((ctx,cap))
nine_content=nine_cap["bodies"][leaf_routes[1]]["content"]
nine_lane=nine_content[2]
nine_lane["children"][1]["children"][-1]["children"][1]["children"][:0] = [
    text("Published "),n("time",{"datetime":"2026-05-01"},text("May 1, 2026"))]
nine_ctx["owners"][0]["bodySha256"]=digest(wire(nine_content))
nine_rr,nine_mm=evidence(native_nine)
for obj in (nine_cap,nine_ctx):
    obj["mixedOwnedNotes"]["expectedNotesLaneSha256"]=digest(wire(nine_lane))
    obj["mixedOwnedNotes"]["sourceNotesModelSha256"]=digest(nine_mm)
nine_ctx["mixedOwnedNotes"]["sourceNotesReceiptSha256"]=digest(nine_rr)
nine_cap["contextSha256"]=digest(wire(nine_ctx))
need(apply_case(mixed_title(nine_ctx,nine_cap,nine_rr,nine_mm))==
     {"roles":roles,"orderedEdges":mixed_edges,"searchEligible":False,"releaseEligible":False},
     "nine-run mixed title graph differs or becomes eligible")
# Coherently pin a same-visible mutation: change only the new date's ISO in
# the capsule markup; original source evidence remains independently intact.
fake_ctx,fake_cap=copy.deepcopy((nine_ctx,nine_cap))
fake_content=fake_cap["bodies"][leaf_routes[1]]["content"]
fake_lane=fake_content[2]
fake_lane["children"][1]["children"][-1]["children"][1]["children"][1]["attrs"]["datetime"]="2026-05-02"
fake_ctx["owners"][0]["bodySha256"]=digest(wire(fake_content))
for obj in (fake_ctx,fake_cap):
    obj["mixedOwnedNotes"]["expectedNotesLaneSha256"]=digest(wire(fake_lane))
fake_cap["contextSha256"]=digest(wire(fake_ctx))
try:
    apply_case(mixed_title(fake_ctx,fake_cap,nine_rr,nine_mm))
except ValueError as exc:
    need("full native source Notes lane differs"==str(exc),str(exc))
else:
    raise AssertionError("accepted same-visible repinned mixed date identity")

# Append after the existing mixed-title fixture. Reuses its exact pre-validated
# synthetic mixed+legacy title and expected graph. Never writes a stage.
nine_params = mixed_title(nine_ctx,nine_cap,nine_rr,nine_mm)
candidate, title_authority_pin, title_authority_raw, title_children = nine_params
nine_grant = g["admitted_source_notes"](nine_cap,nine_ctx,nine_rr,digest(nine_rr),nine_mm)
need(apply_case(nine_params)=={"roles":roles,"orderedEdges":mixed_edges,"searchEligible":False,"releaseEligible":False},
     "exact title parse no longer precedes prepare")
# Separate independently authored full-root specimen. The compact parsed root
# is only an identity/pin witness, not enough content to present.
def rt(v):
    return {"kind":"text","text":v}
def ref(href,v):
    return {"kind":"ref","href":href,"text":v}
structured_root={"route":title_route,"owner":None,"heading":"SYNTHETIC TITLE",
    "source":{k:authority[k] for k in ("edition","memberSha256","titleId","titleIdentifier")},
    "directNotes":[
        {"id":ident(100),"topic":"enacting","sourceSlot":2,"paragraph":[rt("Enacted by "),ref("/us/act/2025-01-02/ch1/s1","Synthetic Act"),
                                                       rt(", "),ref("/us/stat/139/1","139 Stat. 1")]},
        {"id":ident(101),"topic":"miscellaneous","sourceSlot":3,"paragraph":[rt("Current through\u2000synthetic edition")]},
    ],
    "content":{"id":ident(102),"notes":[
        {"id":ident(103),"topic":"editorialNotes","role":"crossHeading","heading":"Editorial Notes"},
        {"id":ident(104),"topic":"amendments","role":None,"heading":"Amendments","paragraphs":[[rt("Synthetic amendment.")]]},
        {"id":ident(105),"topic":"miscellaneous","role":None,"heading":"Crosswalk","paragraphs":[[rt("Synthetic crosswalk.")]],
         "table":{"id":ident(106),"headers":["Claim","Sources","Disposition"],
                  "rows":[[[rt("One")],[ref("/us/pl/120/2","Synthetic Act"),rt(" and "),
                                      ref("/us/stat/140/1","140 Stat. 1")],[rt("No disposition")]]]}},
        {"id":ident(107),"topic":"statutoryNotes","role":"crossHeading","heading":"Statutory Notes and Related Subsidiaries"},
        {"id":ident(108),"topic":"codification","role":None,"heading":"Codification","paragraphs":[[rt("Synthetic codification.")]]},
        {"id":ident(109),"topic":"repeals","role":None,"heading":"Repeals","paragraphs":[[rt("Synthetic repeals.")]]},
    ]}}
# Proposed single authority for app preparation, detached from title packet,
# binding both the exact parsed graph and the complete root payload ahead of
# byte snapshot. These specimen pins are never publisher authority.
presentation={"schema":"usct.private-reader-title-preparation-authority/v1",
              "compositionSha256":digest(candidate),"compositionAuthoritySha256":title_authority_pin,
              "rootPresentationSha256":digest(wire(structured_root)),"roles":roles,"orderedEdges":mixed_edges}
presentation_raw=wire(presentation)
presentation_pin=digest(presentation_raw)
print("synthetic full root presentation SHA-256",presentation["rootPresentationSha256"],flush=True)
print("synthetic app preparation authority SHA-256",presentation_pin,flush=True)

def title_prepare(raw, root_presentation):
    prepare=g["prepare_title_payloads"]
    return prepare(raw,digest(raw),title_authority_raw,title_authority_pin,title_children,
                   wire(root_presentation),presentation_raw,presentation_pin)

prepared=title_prepare(candidate,structured_root)
# Prospective pure stage projection, not published output or existing route claim.
need(prepared["roles"]==roles and prepared["orderedEdges"]==mixed_edges,
     "title prepare omitted ownerless root, child placement or reciprocal edges")
need(prepared["stageEligible"] is False and prepared["searchEligible"] is False and prepared["releaseEligible"] is False,
     "prepare cannot confer search or release")
need(set(prepared["ownerInputs"]) == set(leaf_routes) and set(prepared["browseInputs"]) == {title_route,*chapter_routes},
     "prepared concrete route rows differ")
need(prepared["browseInputs"][title_route]["input"]["content"]==structured_root["content"]
     and prepared["browseInputs"][title_route]["directNotes"]==structured_root["directNotes"]
     and prepared["browseInputs"][title_route]["parent"] is None,
     "full ownerless root presentation did not survive")
need(all(prepared["browseInputs"][chapter]["parent"] == {"route":title_route,"label":"Title 3"}
         for chapter in chapter_routes), "missing prepared source-parent link")
need(prepared["chapterFrames"][chapter_routes[0]]["grant"] is None
     and prepared["chapterFrames"][chapter_routes[1]]["grant"]==nine_grant
     and prepared["chapterFrames"][chapter_routes[1]]["declaration"]==nine_cap["mixedOwnedNotes"]
     and [prepared["ownerInputs"][r]["chapter"] for r in leaf_routes]==list(chapter_routes)
     and prepared["ownerInputs"][leaf_routes[1]]["input"]==nine_cap["bodies"][leaf_routes[1]],
     "projection lost/rebound existing child frame or did not preserve child input")
print("full in-memory title roles, root Notes, parent links and existing chapter frames verified",flush=True)
wrong_root=copy.deepcopy(structured_root)
wrong_root["directNotes"][0]["paragraph"][1]["href"]="/us/act/2025-01-02/ch1/s2"
for raw_candidate, full_root, label in (
    (candidate,root,"abbreviated source root"),
    (candidate,wrong_root,"same-display changed direct Note locator"),
    (wire({**json.loads(candidate),"orderedEdges":[edge for edge in mixed_edges if edge[:2]!=[chapter_routes[1],title_route]]}),
     structured_root,"missing reciprocal chapter parent backlink"),
):
    try:
        title_prepare(raw_candidate,full_root)
    except ValueError:
        pass
    else:
        raise AssertionError("prepared "+label)

wrong_role=copy.deepcopy(structured_root)
wrong_role["directNotes"][0]["topic"]="operative"
repinned=wire({**presentation,"rootPresentationSha256":digest(wire(wrong_role))})
try:
    g["prepare_title_payloads"](candidate,digest(candidate),title_authority_raw,title_authority_pin,title_children,
                                wire(wrong_role),repinned,digest(repinned))
except ValueError as exc:
    need(str(exc)=="wrong ordered ownerless direct title Notes",str(exc))
else:
    raise AssertionError("same-visible ownerless source role promoted with refreshed synthetic pins")
print("coherently repinned source role rejected; no stage/search/release",flush=True)

bad_locator=copy.deepcopy(structured_root)
bad_locator["directNotes"][0]["paragraph"][1]["href"]="/us/stat/139/1"
same_display_pin=wire({**presentation,"rootPresentationSha256":digest(wire(bad_locator))})
try:
    g["prepare_title_payloads"](candidate,digest(candidate),title_authority_raw,title_authority_pin,title_children,
                                wire(bad_locator),same_display_pin,digest(same_display_pin))
except ValueError as exc:
    need(str(exc)=="invalid inert direct title Note locator",str(exc))
else:
    raise AssertionError("coherently repinned wrong direct Note locator family")
print("coherently repinned malformed direct locator rejected",flush=True)


# Ordinary child authority v2 separates the printed browse citation from the
# article heading. It still uses the ordinary v1 capsule and no Notes grant.
split_context, split_capsule = copy.deepcopy(children[1])
split_context["schema"] = "usct.private-reader-chapter-authority/v2"
split_context["owners"][0]["browseLabel"] = "§ 21. Fixture Twenty-One"
split_capsule["browse"]["approved"]["routes"][leaf_routes[1]]["label"] = "§ 21. Fixture Twenty-One"
split_capsule["contextSha256"] = digest(wire(split_context))
split_edges = [
    [title_route, chapter_routes[0], "Chapter 2"],
    [title_route, chapter_routes[1], "Chapter 5"],
    [chapter_routes[0], title_route, "Title 3"],
    [chapter_routes[0], leaf_routes[0], "Fixture Seven"],
    [chapter_routes[1], title_route, "Title 3"],
    [chapter_routes[1], leaf_routes[1], "§ 21. Fixture Twenty-One"],
    [leaf_routes[0], chapter_routes[0], "Chapter 2"],
    [leaf_routes[1], chapter_routes[1], "Chapter 5"],
]
def split_inputs(context, capsule, graph):
    child_descriptors = [pins[0], child_pin((context, capsule))]
    policy = wire({**authority, "children":child_descriptors, "orderedEdges":graph})
    composition = wire({**packet, "authoritySha256":digest(policy),
                        "children":child_descriptors, "orderedEdges":graph})
    pairs = [(wire(c), wire(p)) for c,p in [children[0], (context, capsule)]]
    return composition, digest(composition), policy, digest(policy), pairs

split_args = split_inputs(split_context, split_capsule, split_edges)
need(g["parse_title_composition"](*split_args) == {
    "roles":roles, "orderedEdges":split_edges, "searchEligible":False, "releaseEligible":False,
}, "ordinary split-label child did not join the independently specified title graph")
split_prepare = wire({**presentation, "compositionSha256":split_args[1],
                      "compositionAuthoritySha256":split_args[3], "orderedEdges":split_edges})
split_prepared = g["prepare_title_payloads"](*split_args, wire(structured_root),
                                             split_prepare, digest(split_prepare))
split_browse = split_prepared["browseInputs"][chapter_routes[1]]["input"]
split_body = split_prepared["ownerInputs"][leaf_routes[1]]["input"]
need(split_browse["approved"]["routes"][leaf_routes[1]]["label"] == "§ 21. Fixture Twenty-One"
     and split_body["selected"]["label"] == "Fixture Twenty-One"
     and split_body["content"][0]["children"] == [{"text":"Fixture Twenty-One"}]
     and split_prepared["chapterFrames"][chapter_routes[1]]["grant"] is None
     and split_prepared["stageEligible"] is split_prepared["searchEligible"]
     is split_prepared["releaseEligible"] is False,
     "split-label preparation conflated headings or granted route/release authority")

def refuse_split(args, message):
    try:
        g["parse_title_composition"](*args)
    except ValueError as exc:
        need(str(exc) == message, str(exc))
    else:
        raise AssertionError("unsupported split-label title composition was accepted")

# Outer composition can be rehashed by a candidate, but cannot reissue title
# authority, swap source context, or stand in for the expected title graph.
refuse_split((*split_args[:3], authority_pin, split_args[4]),
             "title authority byte envelope or independent pin mismatch")
refuse_split((*split_args[:4], [split_args[4][0],
              (wire(children[1][0]), split_args[4][1][1])]),
             "title child authority byte envelope or independent pin mismatch")
refuse_split(split_inputs(split_context, split_capsule, edges),
             "title graph differs from independently expected roles or ordered reciprocal edges")
for kind in ("printed label", "body H1", "owner path", "mixed capsule", "authority v3", "unknown authority"):
    context, capsule = copy.deepcopy((split_context, split_capsule))
    body = capsule["bodies"][leaf_routes[1]]
    if kind == "printed label":
        context["owners"][0]["browseLabel"] = "Fixture Twenty-One"
        capsule["browse"]["approved"]["routes"][leaf_routes[1]]["label"] = "Fixture Twenty-One"
    elif kind == "body H1":
        body["content"][0]["children"][0]["text"] = "§ 21. Fixture Twenty-One"
    elif kind == "owner path":
        body["route"] = leaf_routes[0]
    elif kind == "mixed capsule":
        capsule["schema"] = "usct.private-reader-chapter-capsule/v2"
    else:
        context["schema"] = "usct.private-reader-chapter-authority/" + ("v3" if kind == "authority v3" else "v9")
    capsule["contextSha256"] = digest(wire(context))
    message = ("wrong or duplicate title child identity" if kind in ("authority v3", "unknown authority")
               else "invalid reusable title child capsule")
    refuse_split(split_inputs(context, capsule, split_edges), message)
