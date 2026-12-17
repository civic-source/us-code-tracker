import copy,json,sys
from pathlib import Path
g={"__name__":"mixed_test","__file__":sys.argv[1]}
exec(compile(Path(sys.argv[1]).read_bytes(),sys.argv[1],"exec"),g)
W,S=g["wire"],g["sha"]
def require(ok):
    if not ok: raise ValueError("fixture expectation failed")
def uid(n):return f"id{n:08x}-0000-0000-0000-000000000000"
def node(tag,attrs,*children):return dict(tag=tag,attrs=attrs,children=list(children))
def txt(s):return dict(text=s)
def literal(s):return dict(kind="text",text=s)
def ref(s):return dict(kind="locator",locator=s,text="literal cite")
date=dict(kind="date",iso="2026-01-01",text="Jan. 1, 2026")
a,b,c=map(literal,("One "," and ","."))
pub="/us/pl/120/2"; part=pub+"/s1"; us="/us/usc/t3/s1"
topics=("editorialNotes","amendments","statutoryNotes","effectiveDateOfAmendment","effectiveDate")
heads=("Editorial Notes","Amendments","Statutory Notes and Related Subsidiaries","Effective Date of 2026 Amendment","Effective Date")
paragraphs=(None,[a,ref(pub),c],None,[a,ref(pub),b,date,b,ref(part),b,ref(us),c],[a,date,b,ref(part),b,ref(us),c])
model=[]; expected=[]
for i,(topic,label,paragraph) in enumerate(zip(topics,heads,paragraphs,strict=True)):
    strong=i in (0,2)
    model.append(dict(id=uid(i+10),topic=topic,publisherRole="crossHeading" if strong else None,
                      heading=dict(level=3 if strong else 4,strong=strong,text=label),paragraph=paragraph))
    fields={"id":uid(i+10),"data-note-topic":topic}
    if strong:
        fields["data-note-role"]="crossHeading"
        expected.append(node("div",fields,node("h3",{},node("b",{},txt(label)))))
    else:
        chunks=[txt(z["text"]) if z["kind"]=="text" else
                node("span",{"data-source-locator":z["locator"]},txt("literal cite")) if z["kind"]=="locator" else
                node("time",{"datetime":"2026-01-01"},txt("Jan. 1, 2026")) for z in paragraph]
        expected.append(node("div",fields,node("h4",{},txt(label)),node("p",{},*chunks)))
lane=node("div",{"data-editorial-lane":"notes","data-pagefind-ignore":"all"},node("h2",{"id":"notes"},txt("Notes")),
          node("div",{"id":uid(3),"data-editorial-notes":"","data-pagefind-ignore":""},*expected))
pin=S(W(lane))
route="statute/title-3/chapter-1/section-2/"
scope=dict(owner=uid(4),identifier="/us/usc/t3/s2",memberSha256="a"*64,edition="pl-120-2",route=route)
selected={k:scope[k] for k in ("owner","identifier","memberSha256")}
selected.update(role="statute",label="Synthetic owner")
dto=dict(profile="private-composite-owner-v1",role="candidate-only",route=route,owner=scope["owner"],
         stageEligible=False,releaseEligible=False,notes={"model":{
             **{k:scope[k] for k in ("owner","identifier","memberSha256")},"edition":"PL 120-2","wrapper":uid(3),"notes":model}},
         mixed=dict(profile="two-publication-mixed-notes-v1",creditArtifactSha256="b"*64,expectedNotesLaneSha256=pin))
data=dict(base="/us-code-tracker/",edition=scope["edition"],route=route,selected=selected,approvedRoutes={route:{**selected,"externalHrefs":[]}},
          content=[node("h1",{},txt("Synthetic owner")),node("p",{},txt("Synthetic operative text.")),lane])
profile="private-single-owner-mixed-notes-v1"
policy={**scope,"profile":profile,"notesLaneSha256":pin,"notesPosition":2,"notesWrapper":uid(3),"contentSha256":S(W(data["content"],False))}
grant={**scope,"profile":profile,"notesLaneSha256":pin,"position":2,"wrapper":uid(3)}
inputs={g["INPUT"]:W(data,False),g["POLICY"]:W(policy),g["GRANT"]:W(grant)}
app={k:k.encode() for k in g["APP"]}; conf=b"synthetic config"
def plan(args):
    files={"package.json":b'{"private":true,"type":"module"}',"astro.config.mjs":conf,**app,**args}
    return W(dict(schema="usct.private-one-owner-expected-stage/v1",compositeSha256=S(W(dto)),
                  files={k:[len(v),S(v)] for k,v in files.items()}))
sealed=plan(inputs); calls=[]
def capture(_spec,_cap):
    calls.append(1);return app
def run(seed=inputs, raw=sealed):
    return g["prepare_single_payloads"](raw,S(sealed),W(dto),seed,capture,conf)
require(len(run())==9 and len(calls)==1)
def red(fn,detail):
    try:fn()
    except ValueError as e:require(detail in str(e) and len(calls)==1)
    else:raise ValueError("mixed Notes false accept")
for missing in ({g["POLICY"]},{g["GRANT"]},{g["POLICY"],g["GRANT"]}):
    red(lambda:run({k:v for k,v in inputs.items() if k not in missing}),"required policy/grant/input roster")
for mutate in (lambda w:w.reverse(),lambda w:w[0]["attrs"].update({"data-note-role":"ordinary"})):
    changed=copy.deepcopy(data)
    mutate(changed["content"][2]["children"][1]["children"])
    args={**inputs,g["INPUT"]:W(changed,False),g["POLICY"]:W({**policy,"contentSha256":S(W(changed["content"],False))})}
    red(lambda:run(args),"exact independently expected mixed Notes lane")
    red(lambda:run(args,plan(args)),"independent single-owner prepare pin")
red(lambda:run({**inputs,g["GRANT"]:W({**scope,"position":2,"wrapper":uid(3)})}),"exact source Notes grant required")
if sys.argv[2:] == ["--frontmatter-fixture"]:
    print(json.dumps(dict(input=data,policy=policy,grant=grant),ensure_ascii=False))
elif sys.argv[2:]:
    raise ValueError("unknown synthetic fixture mode")
else:
    print("synthetic mixed profile: nine in-memory leaves, eight negatives, no stage")
