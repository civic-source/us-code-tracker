import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { adaptIssuedForests, adaptIssuedLegalForest } from '../../packages/transformer/src/candidate-private-list-forest.ts';

const id=(n:string)=>'id0000000'+n+'-0000-0000-0000-000000000000';
const t=(value:string)=>({kind:'text',text:value});
const position={owner:id('1'),identifier:'/us/usc/t17/s1',
  route:'statute/title-17/chapter-7/section-1/',
  ancestors:[['title','/us/usc/t17',id('2')],['chapter','/us/usc/t17/ch7',id('3')]]};
const fixedForest=[{owner:position.owner,identifier:position.identifier,ancestors:position.ancestors,
  number:'§ 1. ',heading:'Example provision',creditId:id('4'),
  credit:[t('('),{kind:'locator',locator:'/us/pl/117/1',text:'Pub. L. 117–1'},t(', '),
    {kind:'date',iso:'2021-01-01',text:'Jan. 1, 2021'},t(', '),{kind:'locator',locator:'/us/stat/135/1',text:'135 Stat. 1'},t('.)')],
  blocks:[{kind:'provision',id:id('5'),identifier:position.identifier+'/a',anchor:'subsec-a',marker:'(a)',
    heading:[t(' '),{kind:'smallcaps',text:'Publisher heading'},t('.—')],
    children:[{kind:'paragraph',runs:[t('Exact original words.')]}]}]}];
const raw=Buffer.from(JSON.stringify(fixedForest));
const sha=(x:Uint8Array)=>createHash('sha256').update(x).digest('hex');
const memberSha256='a'.repeat(64);
const proof={memberSha256,modelSha256:sha(raw),positions:[position as Parameters<typeof adaptIssuedForests>[1]['positions'][number]]};

test('authenticated issued forest preflights real capsule and does not broaden publication', () => {
  const d=mkdtempSync(join(tmpdir(),'private-numbered-list-'));
  try{
    const forest=join(d,'forest.json'),context=join(d,'context.json');
    writeFileSync(forest,raw);
    const c={edition:'pl-119-154',memberSha256,modelSha256:proof.modelSha256,partition:'private-test',
      positions:proof.positions,schema:'usct.private-numbered-list-context/v1'};
    const run=(v:Record<string,unknown>,expectEdition='pl-119-154')=>{
      const bytes=Buffer.from(JSON.stringify(v));
      writeFileSync(context,bytes);
      return spawnSync(process.execPath,[fileURLToPath(new URL('../prepare-private-list-capsule.mjs',import.meta.url)),
        forest,context,sha(bytes),expectEdition],{encoding:'utf8',timeout:12000});
    };
    const ok=run(c);
    expect(ok.stderr).toBe('');
    expect(ok.status).toBe(0);
    const capsule=JSON.parse(ok.stdout);
    expect(capsule.releaseEligible).toBe(false);
    const record=capsule.bodies[position.route];
    expect(record.edition).toBe(c.edition);
    expect(record.content[1].children[0].attrs).toEqual({id:'subsec-a'});
    expect(record.content[1].children[0].children[2]).toEqual({tag:'span',attrs:{class:'publisher-inline-heading'},
      children:[{text:'Publisher heading'}]});
    expect(record.content[1].children[0].children[3]).toEqual({text:'.—'});
    expect(record.content[2].attrs['data-pagefind-ignore']).toBe('all');
    expect(ok.stdout).not.toMatch(/data-pagefind-body|https:|accepted-release/);
    for(const malformed of [{edition:'pl-119-142'},{edition:['pl-119-154']},{memberSha256:[memberSha256]},
      {positions:[{...position,route:[position.route]}]}]){
      const wrong=run({...c,...malformed});
      expect(wrong.status).toBe(1);
      expect(wrong.stdout).toBe('');
    }
    const first=fixedForest[0]!;
    const firstBlock=first.blocks[0]!;
    for (const [replacement, reason] of [
      [{...first,blocks:[firstBlock,{...firstBlock,id:id('6')}]},'Duplicate source bookmark'],
      [{...first,heading:'a'.repeat(238)},'Candidate H1 label limit'],
    ] as const) {
      const bytes=Buffer.from(JSON.stringify([replacement]));
      writeFileSync(forest,bytes);
      const wrong=run({...c,modelSha256:sha(bytes)});
      expect(wrong.status).toBe(1);
      expect(wrong.stderr).toContain(reason);
      expect(wrong.stdout).toBe('');
    }
    writeFileSync(forest,raw);
    const wrongExpected=run(c,'pl-119-142');
    expect(wrongExpected.status).toBe(1);
    expect(wrongExpected.stdout).toBe('');
    for(const changed of [{...proof,memberSha256:new String(memberSha256)},
      {...proof,positions:[{...position,route:new String(position.route)}]}]){
      expect(()=>adaptIssuedForests(raw,changed as unknown as typeof proof)).toThrow();
    }
  }finally{rmSync(d,{recursive:true,force:true});}
},30000);

test('sealed legal-only projection cannot accidentally emulate the full prior single-Credit output',()=>{
  const a=adaptIssuedLegalForest(raw,proof);
  const old=adaptIssuedForests(raw,proof)[0]!;
  expect(a.payload).toEqual({...old,content:old.content.slice(0,-1)});
  expect(a.creditId).toBe(fixedForest[0]!.creditId);
  expect(JSON.stringify(a.payload)).not.toMatch(/source-credit|data-editorial-lane|1998|data-pagefind-body/);
  const validFixture=structuredClone(fixedForest);
  const c=validFixture[0]!.credit;
  validFixture[0]!.credit=[...c.slice(0,-1),t('; '),...c.slice(1)];
  const two=Buffer.from(JSON.stringify(validFixture));
  expect(()=>adaptIssuedForests(two,{...proof,modelSha256:sha(two)})).toThrow(/Exact dated Source Credit profile/);
  const separate=adaptIssuedLegalForest(two,{...proof,modelSha256:sha(two)});
  expect(separate).toEqual(a);
  expect(()=>adaptIssuedLegalForest(two,proof)).toThrow(/Independently issued forest pin/);
});

test('dry capsule staging copies the native serializer in the exact app source roster', () => {
  const fixture = String.raw`
import runpy, sys, tempfile
from pathlib import Path
entry=Path(sys.argv[1])
capsule=runpy.run_path(str(entry))
app=entry.parents[1]/"apps/web"
payload=b'{"releaseEligible":false}'
child="src/components/candidate/ContentNodes.astro"
shared={
    "src/components/ReaderStatuteBody.astro",
    "src/components/candidate/PrivateOwnerLayout.astro",
    child,
}
mode_browse="src/components/candidate/PrivateBrowseLayout.astro"
statute_route="src/pages/statute/[...slug].astro"
browse_route="src/pages/browse/[...slug].astro"
for chapter in (False, True):
    with tempfile.TemporaryDirectory(prefix="capsule-component-roster-") as temp:
        stage=Path(temp)
        capsule["paths_for"](stage,payload,chapter=chapter)
        copied=shared | ({mode_browse} if chapter else set())
        paths=copied | {"package.json","astro.config.mjs","src/inputs/capsule.json","src/inputs/source-notes-grant.json",statute_route}
        if chapter:
            paths.add(browse_route)
        files={p.relative_to(stage).as_posix() for p in stage.rglob("*") if p.is_file()}
        if child not in files:
            raise ValueError("missing staged ContentNodes child")
        if files != paths:
            raise ValueError("unexpected dry capsule source roster: "+repr(sorted(files ^ paths)))
        for path in copied:
            if (stage/path).read_bytes() != (app/path).read_bytes():
                raise ValueError("altered protected staged component: "+path)
        if (stage/"src/inputs/capsule.json").read_bytes()!=payload:
            raise ValueError("staging changed private capsule bytes")
        if (stage/"src/inputs/source-notes-grant.json").read_bytes()!=b"null":
            raise ValueError("ordinary stage gained a source Notes grant")
        if (stage/"astro.config.mjs").read_text()!=capsule["CONFIG"]:
            raise ValueError("staging changed private capsule config")
        if (stage/statute_route).read_bytes()!=(entry.parent/"private-reader-capsule-route.astro").read_bytes():
            raise ValueError("staging changed statute route")
        if chapter and (stage/browse_route).read_bytes()!=(entry.parent/"private-reader-capsule-browse-route.astro").read_bytes():
            raise ValueError("staging changed browse route")
`;
  const run = spawnSync('python3', ['-I', '-B', '-c', fixture,
    fileURLToPath(new URL('../render-private-reader-capsule.py', import.meta.url))],
  { encoding: 'utf8', timeout: 5000 });
  expect(run.error).toBeUndefined();
  expect(run.status, run.stderr).toBe(0);
  expect(run.stdout).toBe('');
  expect(run.stderr).toBe('');
});

test('source Notes grant joins separately pinned native projection to the complete chapter body', () => {
  // This tiny deterministic profile is mechanics-only; genuine owner authority is not committed.
  const fixture = String.raw`
import copy, json, runpy, sys
g=runpy.run_path(sys.argv[1])
D=g["digest"]
W=g["wire"]
S=g["source_notes_model_wire"]
def need(x):
    if not x:
        raise ValueError("source Notes test failure")
def uid(n):
    return "id%08x-0000-0000-0000-000000000000"%n
def node(tag, attrs, *children):
    return dict(tag=tag,attrs=attrs,children=list(children))
owner, wrapper, nh, na, title, chapter=map(uid,range(1,7))
identifier="/us/usc/t3/s2"
route="statute/title-3/chapter-1/section-2/"
citation="/us/pl/120/1"
member="f"*64
text=lambda s:{"text":s}
model={"owner":owner,"identifier":identifier,"edition":"PL 120-1","memberSha256":member,
    "chapterIdentifier":"/us/usc/t3/ch1","chapterId":chapter,"titleId":title,"wrapper":wrapper,
    "wrapperSlot":5,"notes":[
        {"id":nh,"topic":"editorialNotes","publisherRole":"crossHeading",
         "heading":{"level":2,"text":"Editorial Notes","strong":True},"paragraph":None},
        {"id":na,"topic":"amendments","publisherRole":None,
         "heading":{"level":3,"text":"Amendments","strong":False},
         "paragraph":[{"kind":"text","text":"In "},{"kind":"locator","text":"the Act","locator":citation},
                      {"kind":"text","text":"."}]}]}
lane=node("div",{"data-editorial-lane":"notes","data-pagefind-ignore":"all"},
    node("section",{"id":wrapper,"aria-label":"Editorial Notes"},
        node("div",{"id":nh,"data-note-role":"editorialNotes"},
            node("h2",{},node("b",{},text("Editorial Notes")))),
        node("div",{"id":na,"data-note-role":"amendments"},
            node("h3",{},text("Amendments")),
            node("p",{},text("In "),node("span",{"data-source-locator":citation},text("the Act")),text(".")))))
receipt={"schema":"usct.owned-complete-ordered-notes/v1","title":"3","edition":"PL 120-1",
    "inventorySha256":"e"*64,"memberSha256":member,"owners":[{"owner":owner,"projectionSha256":D(S(model))}]}
pins=D(S(receipt))
content=[node("h1",{},text("§ 2")),node("p",{},text("Fixture")),lane]
row={"owner":owner,"identifier":identifier,"route":route,"bodySha256":D(W(content))}
context={k:model[k] for k in ("memberSha256","titleId","chapterId","chapterIdentifier")}
context.update(owners=[row],edition="pl-120-1")
capsule={"schema":g["CHAPTER_SCHEMA"],"bodies":{route:{"base":g["BASE"],"route":route,
    "edition":"pl-120-1","content":content,"selected":{"owner":owner,"identifier":identifier,
        "memberSha256":member}}}}
admit=g["admitted_source_notes"]
grant=admit(capsule,context,S(receipt),pins,S(model))
need(grant==dict(route=route,owner=owner,edition="pl-120-1",memberSha256=member,
    identifier=identifier,position=2,wrapper=wrapper))
def red(c= capsule,x=context,r=receipt,m=model,why=None):
    try:
        admit(c,x,S(r),pins,S(m))
    except g["Refused"] as e:
        need(why is None or why in str(e))
    else:
        raise ValueError("source Notes mutation accepted")
old=copy.deepcopy(capsule); old["schema"]=g["SCHEMA"]; red(c=old)
bad=copy.deepcopy(model); bad["owner"]=uid(7); red(m=bad)
bad=copy.deepcopy(model); bad["wrapperSlot"]+=1; red(m=bad)
bad=copy.deepcopy(receipt); bad["owners"][0]["projectionSha256"]="0"*64; red(r=bad)
for change in ("wrapper", "order", "locator", "omit"):
    bad=copy.deepcopy(capsule); changed=bad["bodies"][route]["content"]
    section=changed[2]["children"][0]
    if change=="wrapper": section["attrs"]["id"]=uid(8)
    if change=="order": section["children"].reverse()
    if change=="locator": section["children"][1]["children"][1]["children"][1]["attrs"]["data-source-locator"]="/us/pl/120/2"
    if change=="omit": changed.pop()
    # Even with a coherent synthetic body pin, the independent Notes producer must win.
    x=copy.deepcopy(context); x["owners"][0]["bodySha256"]=D(W(changed))
    red(c=bad,x=x,why="full native source Notes lane differs")
`;
  const run = spawnSync('python3', ['-I', '-BO', '-c', fixture,
    fileURLToPath(new URL('../render-private-reader-capsule.py', import.meta.url))],
  { encoding: 'utf8', timeout: 5000 });
  expect(run.error).toBeUndefined();
  expect(run.status, run.stderr).toBe(0);
  expect(run.stdout).toBe('');
  expect(run.stderr).toBe('');
});

test('prepare-only refuses incomplete authority and seals an exact staged input roster without build', () => {
  const fixture = String.raw`
import runpy, sys
g=runpy.run_path(sys.argv[1])
def need(ok):
    if not ok:
        raise ValueError("prepare-only regression")
def scan_probes(g):
    from contextlib import nullcontext
    from io import BytesIO
    from pathlib import PurePosixPath
    from types import SimpleNamespace
    from unittest.mock import patch
    payloads={"astro.config.mjs":b"config","package.json":b"package",
              "src/inputs/source-notes-grant.json":b"grant","src/inputs/capsule.json":b"capsule",
              "src/pages/statute/[...slug].astro":b"route","src/components/Owner.astro":b"component"}
    def run(current, wrong_kind="", fail_link=""):
        os=g["os"]
        mapping={1:PurePosixPath("/mock")}
        dirs={PurePosixPath("/mock"), *(p for k in current for p in (PurePosixPath("/mock")/k).parents if p!=PurePosixPath("/"))}
        def fake_open(name,_flags,dir_fd=None):
            dest=(mapping[dir_fd]/name) if dir_fd else PurePosixPath(name)
            if not (dest==PurePosixPath("/mock") or dest in dirs or dest.relative_to("/mock").as_posix() in current):
                raise FileNotFoundError(name)
            if dest.name==fail_link:
                raise OSError("nofollow")
            fd=len(mapping)+1
            mapping[fd]=dest
            return fd
        def fake_scan(fd):
            root=mapping[fd]
            available={p.relative_to(root).parts[0] for name in current
                        for p in [PurePosixPath("/mock")/name] if p.is_relative_to(root)}
            return nullcontext([SimpleNamespace(name=n) for n in sorted(available)])
        def fake_stat(fd):
            path=mapping[fd]
            if path in dirs:
                mode,size=0o40700,4096
            else:
                mode=0o10600 if path.name==wrong_kind else 0o100600
                size=len(current[path.relative_to("/mock").as_posix()])
            return SimpleNamespace(st_uid=os.geteuid(),st_mode=mode,st_dev=12,st_nlink=1,st_size=size,st_mtime_ns=42,st_ctime_ns=43)
        def fake_file(fd,mode):
            path=mapping[fd]
            return BytesIO(current[path.relative_to("/mock").as_posix()])
        with patch.multiple(os,open=fake_open,close=lambda fd:None,scandir=fake_scan,fstat=fake_stat,fdopen=fake_file):
            return g["prepared_files"]("/mock",payloads)
    reports=run(payloads)
    need(list(reports)==sorted(payloads) and reports["src/inputs/source-notes-grant.json"]["role"]=="source-notes-grant"
         and reports["src/pages/statute/[...slug].astro"]["role"]=="private-route")
    rejects=[
        lambda:run({**payloads,"extra.js":b"x"}),
        lambda:run({k:b for k,b in payloads.items() if k!="src/inputs/source-notes-grant.json"}),
        lambda:run({**payloads,"src/inputs/source-notes-grant.json":b"xxxxx"}),
        lambda:run({**payloads,"src/pages/statute/[...slug].astro":b"fault"}),
        lambda:run(payloads,wrong_kind="capsule.json"),
        lambda:run(payloads,fail_link="[...slug].astro"),
    ]
    for f in rejects:
        try: f()
        except (OSError,g["Refused"]): continue
        raise ValueError("test: prepared payload corruption was accepted")
    print("prepared file tree: deterministic physical roles and 6 descriptor/tree mutations safe (simulated OS, no writes)")
scan_probes(g)
def collector_probes(g, files, payload, grant):
    from collections import Counter
    from pathlib import PurePosixPath
    from types import SimpleNamespace
    from unittest.mock import patch
    fixed = {
        "apps/web/src/components/ReaderStatuteBody.astro":"reader",
        "apps/web/src/components/candidate/PrivateOwnerLayout.astro":"layout",
        "apps/web/src/components/candidate/ContentNodes.astro":"content-nodes",
        "scripts/private-reader-capsule-route.astro":"route",
        "apps/web/src/components/candidate/PrivateBrowseLayout.astro":"browse",
        "scripts/private-reader-capsule-browse-route.astro":"browse-route",
    }
    def run(length_overrides=None, changed=None, unsafe=None, nonregular=None, missing=None, source_payload=payload):
        length_overrides=length_overrides or {}
        calls=Counter()
        os=g["os"]
        fds={}
        offsets=Counter()
        next_fd=100
        def open_file(value, flags, dir_fd=None):
            nonlocal next_fd
            need(flags & os.O_NOFOLLOW)
            next_fd+=1
            path=(fds[dir_fd]/value if dir_fd is not None else PurePosixPath(""))
            calls["open"]+=1
            if path.as_posix()==unsafe:
                raise OSError("symlink blocked by nofollow")
            if path.as_posix()==missing:
                raise FileNotFoundError("expected source missing")
            fds[next_fd]=path
            return next_fd
        def duplicate(fd):
            nonlocal next_fd
            next_fd+=1
            fds[next_fd]=fds[fd]
            return next_fd
        def inspect(fd):
            path=fds[fd].as_posix()
            data=files[fixed[path]]
            calls["stat"]+=1
            return SimpleNamespace(st_mode=0o10600 if path==nonregular else 0o100644,st_dev=10,
                st_ino=fd,st_size=length_overrides.get(path,len(data)),st_mtime_ns=7,
                st_ctime_ns=8+int(path==changed and offsets[fd]>0))
        def read(fd,limit):
            calls["read"]+=1
            path=fds[fd].as_posix()
            data=files[fixed[path]]
            o=offsets[fd]
            offsets[fd]+=limit
            return data[o:o+limit]
        with patch.multiple(os,open=open_file,close=lambda fd:fds.pop(fd),dup=duplicate,fstat=inspect,read=read):
            try:
                result = g["prepare_payloads"](source_payload,grant)
            except (OSError,g["Refused"]) as e:
                return calls,None,str(e)
            finally:
                need(not fds)
        return calls,result,None
    calls, got, error=run()
    need(not error and len(got)==10 and got["src/inputs/capsule.json"]==payload
         and got["src/inputs/source-notes-grant.json"]==g["wire"](grant))
    for path, field in fixed.items():
        output=("src/pages/statute/[...slug].astro" if field=="route" else
                "src/pages/browse/[...slug].astro" if field=="browse-route" else path.removeprefix("apps/web/"))
        need(got[output]==files[field])
    check=[
        (dict(length_overrides={p:524289 for p in fixed}), "exceeds byte cap"),
        (dict(length_overrides={p:100000 for p in fixed}), "exceeds byte cap"),
        (dict(unsafe="apps/web/src/components/candidate"), "nofollow"),
        (dict(nonregular=next(iter(fixed))), "nonregular"),
        (dict(missing="scripts/private-reader-capsule-route.astro"), "missing"),
    ]
    for kwargs, reason in check:
        counters, result, error=run(**kwargs)
        need(result is None and reason in error and counters["read"]==0)
    calls,result,error=run(changed=next(iter(fixed)))
    need(result is None and "changed" in error and calls["read"]>0)
    print("bounded source collector: 10 exact files; 5 preflight mutations read none; late descriptor drift refused")

collector_probes(g,{key:("fixture "+key).encode() for key in
 ("reader","layout","content-nodes","route","browse","browse-route")},b"fixture capsule",{"profile":"fixture only"})
`;
  const launcher = fileURLToPath(new URL('../render-private-reader-capsule.py', import.meta.url));
  const scan = spawnSync('python3', ['-I', '-BO', '-c', fixture, launcher], {encoding:'utf8',timeout:5000});
  expect(scan.error).toBeUndefined();
  expect(scan.status, scan.stderr).toBe(0);
  expect(scan.stdout).toContain('6 descriptor/tree mutations safe');
  expect(scan.stdout).toContain('5 preflight mutations read none');
  const bad = spawnSync('python3', ['-I', '-BO', launcher, '--prepare-only',
    '--scratch-dir', '/must-not-open', '--capsule-sha256', '0'.repeat(64),
    '--context-sha256', '0'.repeat(64)], {encoding:'utf8',timeout:5000,input:'not parsed'});
  expect(bad.error).toBeUndefined();
  expect(bad.status, bad.stderr).toBe(1);
  expect(bad.stdout).toBe('');
  expect(bad.stderr).toContain('prepare-only requires an independently qualified chapter and source Notes grant');
});

test('admits only the ordered statutory Effective Date Note profiles', () => {
  const replay = String.raw`
import copy
import runpy
import sys

if sys.flags.optimize:
    raise RuntimeError("fixture assertions must be enabled")

lane = runpy.run_path(sys.argv[1])["source_notes_lane"]

def uid(i):
    return f"id00000000-0000-0000-0000-{i:012d}"

def plain(text):
    return dict(kind="text", text=text)

def date(iso):
    return dict(kind="date", iso=iso, text="Jan. 1, 2000")

def ref(locator):
    return dict(kind="locator", locator=locator, text="Cited law")

def reject(model):
    try:
        lane(model)
    except ValueError:
        return
    raise AssertionError("unexpected Notes acceptance")

pl = "/us/pl/1/1/s1"
quoted = [ref(pl), plain(", "), date("2000-01-01"), plain(", "),
          ref("/us/stat/1/1"), plain(": "),
          dict(kind="quote", origin=pl, children=[plain("“Fixture”")]),
          plain(" on "), date("2000-01-01"), plain(".")]
linked = [plain("Effective "), date("2000-01-01"), plain(", see "),
          ref(pl), plain(" and "), ref("/us/usc/t1/s1"), plain(".")]

for atoms, expected_tags in (
    (quoted, ["span", "time", "span", "span", "time"]),
    (linked, ["time", "span", "span"]),
):
    model = dict(wrapper=uid(1), notes=[
        dict(id=uid(2), topic="statutoryNotes", publisherRole="crossHeading", paragraph=None,
             heading=dict(level=3, strong=True, text="Statutory Notes and Related Subsidiaries")),
        dict(id=uid(3), topic="effectiveDate", publisherRole=None, paragraph=atoms,
             heading=dict(level=4, strong=False, text="Effective Date")),
    ])
    result = lane(model)
    assert result["attrs"]["data-pagefind-ignore"] == "all"
    wrapper, = result["children"]
    first, second = wrapper["children"]
    assert (first["attrs"]["id"], second["attrs"]["id"]) == (uid(2), uid(3))
    assert first["children"] == [{"tag":"h3","attrs":{},"children":[
        {"tag":"b","attrs":{},"children":[{"text":"Statutory Notes and Related Subsidiaries"}]}]}]
    heading, paragraph = second["children"]
    assert heading == {"tag":"h4","attrs":{},"children":[{"text":"Effective Date"}]}
    assert [a["tag"] for a in paragraph["children"] if "tag" in a] == expected_tags
    assert all("href" not in a.get("attrs", {}) for a in paragraph["children"])
    assert all(a["attrs"]["datetime"] == "2000-01-01"
               for a in paragraph["children"] if a.get("tag") == "time")
    bad = copy.deepcopy(model)
    if atoms is quoted:
        bad["notes"][1]["paragraph"][6]["origin"] = "/us/pl/1/1/s2"
        reject(bad)
        bad = copy.deepcopy(model)
    bad["notes"].reverse()
    reject(bad)
    bad = copy.deepcopy(model)
    bad["notes"][0]["heading"]["text"] = "Incorrect heading"
    reject(bad)
    bad = copy.deepcopy(model)
    next(a for a in bad["notes"][1]["paragraph"] if a["kind"] == "date")["iso"] = "2000-02-30"
    reject(bad)
`;
  const launcher = fileURLToPath(new URL('../render-private-reader-capsule.py', import.meta.url));
  const result = spawnSync('python3', ['-I', '-B', '-c', replay, launcher], { encoding: 'utf8', timeout: 5000 });
  expect(result.error).toBeUndefined();
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
});

test('statutory Notes region requires the exact installed wrapper object', async () => {
  const { transpileModule, ScriptTarget } = await import('typescript');
  const rawLayout = readFileSync(new URL('../../apps/web/src/components/candidate/PrivateOwnerLayout.astro', import.meta.url), 'utf8');
  const frontmatter = rawLayout.split('---')[1]!.replace(/^import .*;$/gm, '');
  const compiled = transpileModule(frontmatter, { compilerOptions: { target: ScriptTarget.ES2022 } }).outputText;
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor as
    new (arg: string, body: string) => (astro: { props: unknown }) => Promise<void>;
  const validate = new AsyncFunction('Astro', compiled);
  const route = position.route;
  const chapterRoute = 'browse/title-17/chapter-7/';
  const member = 'a'.repeat(64);
  const edition = 'pl-119-154';
  const label = 'Statutory Notes and Related Subsidiaries';
  const leaf = (text: string) => ({ text });
  const fixtureNode = (tag: string, attrs: Record<string, string>, children: unknown[]) => ({ tag, attrs, children });
  const wrapper = fixtureNode('section', { 'aria-label': label, id: id('6') }, [
    fixtureNode('div', { 'data-note-role': 'statutoryNotes', id: id('7') }, [
      fixtureNode('h3', {}, [fixtureNode('b', {}, [leaf(label)])]),
    ]),
    fixtureNode('div', { 'data-note-role': 'effectiveDate', id: id('8') }, [
      fixtureNode('h4', {}, [leaf('Effective Date')]),
      fixtureNode('p', {}, [leaf('Fixture date.')]),
    ]),
  ]);
  const selected = { role: 'statute', owner: position.owner, identifier: position.identifier,
    memberSha256: member, label: 'Fixture statute' };
  const props = {
    base: '/us-code-tracker/', edition, route, selected,
    approvedRoutes: { [route]: { ...selected, externalHrefs: [] } },
    readerFrame: 'capsule-chapter-statute-v1',
    navigation: { edition, memberSha256: member, titleLabel: 'Title 17', chapterLabel: 'Chapter 7',
      routes: { [chapterRoute]: { role: 'browse-chapter', links: [route] } } },
    content: [
      fixtureNode('h1', {}, [leaf('Fixture statute')]),
      fixtureNode('p', {}, [leaf('Fixture operative words.')]),
      fixtureNode('div', { 'data-editorial-lane': 'notes', 'data-pagefind-ignore': 'all' }, [wrapper]),
    ],
  };
  // Stands in for an app-installed grant solely to exercise this gate; not source evidence.
  const grant = { token: Symbol.for('usct.private-reader-app-owned-source-notes/v1'), position: 2, wrapper };
  await expect(validate({ props: { ...props, sourceNotesWrapper: grant } })).resolves.toBeUndefined();
  await expect(validate({ props })).rejects.toThrow('Incompatible editorial section role');
  await expect(validate({ props: { ...props, sourceNotesWrapper: { ...grant, wrapper: { ...wrapper } } } }))
    .rejects.toThrow('Unapproved source Notes wrapper placement');
});

test('versioned chapter requires exact staged declaration and mixed role grant', () => {
  const run = spawnSync('python3', ['-I', '-S', '-BO',
    fileURLToPath(new URL('./chapter-mixed-fixture.py', import.meta.url)),
    fileURLToPath(new URL('../render-private-reader-capsule.py', import.meta.url)),
  ], { encoding: 'utf8', timeout: 5000 });
  expect(run.error).toBeUndefined();
  expect(run.status, run.stderr).toBe(0);
  expect(run.stderr).toBe('');
  expect(run.stdout.trim().split('\n')).toEqual([
    'synthetic paired chapter scope, legacy, original-pin and grant negatives; no stage',
    'synthetic physical refused wrong-wrapper',
    'synthetic physical refused out-of-lane',
    'synthetic physical refused nonempty',
    'synthetic physical refused duplicate',
    'synthetic physical refused outer-minimized',
    'synthetic physical quoted-empty accepted',
    'synthetic physical minimized accepted',
  ]);
});

test('prepares an externally pinned title graph from individually valid chapter capsules', () => {
  const fixture = fileURLToPath(new URL('./title-composition-fixture.py', import.meta.url));
  const collector = fileURLToPath(new URL('../render-private-reader-capsule.py', import.meta.url));
  const out = spawnSync('python3', ['-I', '-B', fixture, collector], { encoding: 'utf8', timeout: 12_000 });
  if (out.error) throw out.error;
  expect(out.status, [out.stdout, out.stderr].join('\n')).toBe(0);
}, 15_000);

test('preserves the public OLRC Title 9 Chapter 3 ownerless Notes model', () => {
  const fixture = fileURLToPath(new URL('./title9-ch3-public-source-fixture.py', import.meta.url));
  const collector = fileURLToPath(new URL('../render-private-reader-capsule.py', import.meta.url));
  const witness = fileURLToPath(new URL('./fixtures/genuine-olrc/title9-ch3-ownerless-notes.json', import.meta.url));
  const out = spawnSync('python3', ['-I', '-S', '-BO', fixture, collector, witness], {
    encoding: 'utf8', timeout: 5000,
  });
  if (out.error) throw out.error;
  expect(out.status, out.stderr).toBe(0);
  expect(out.stderr).toBe('');
  expect(out.stdout.trim()).toBe('public Title 9 Chapter 3 Notes model and five mutations; no routes or rendering');
});

test('paired chapter build only consumes the held-FD snapshot checked in the fresh private stage', () => {
  const fixture = String.raw`
import argparse, contextlib, io, json, runpy, sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

loaded=runpy.run_path(sys.argv[1])
main=loaded["main"]
g=main.__globals__
def need(ok,why):
    if not ok:
        raise ValueError(why)

# Only a CLI dispatch test. Neither the stub grant nor this fake stage is operational evidence.
scratch=Path("/isolated-candidate-scratch")
stage=scratch/"fixture-stage"
route="statute/title-9/chapter-2/section-207/"
source={}
capsule={"mixedOwnedNotes":{"route":route},"partition":"fixture"}
grant={"grants":{route:{"fixtureOnly":True}}}
input_bytes=b"fixture"
argv=SimpleNamespace(source_notes_receipt=Path("held-receipt"),source_notes_receipt_sha256="receipt",
    source_notes_model=None,paired_notes_roster=Path("held-roster"),paired_notes_roster_sha256="roster",
    paired_notes_models=Path("held-models"),chapter_context=Path("held-context"),
    context_sha256="context",capsule_sha256="capsule",lettered_title27=False,prepare_only=False,scratch_dir=scratch)
paths={
    "src/components/ReaderStatuteBody.astro":"apps/web/src/components/ReaderStatuteBody.astro",
    "src/components/candidate/PrivateOwnerLayout.astro":"apps/web/src/components/candidate/PrivateOwnerLayout.astro",
    "src/components/candidate/ContentNodes.astro":"apps/web/src/components/candidate/ContentNodes.astro",
    "src/pages/statute/[...slug].astro":"scripts/private-reader-capsule-route.astro",
    "src/components/candidate/PrivateBrowseLayout.astro":"apps/web/src/components/candidate/PrivateBrowseLayout.astro",
    "src/pages/browse/[...slug].astro":"scripts/private-reader-capsule-browse-route.astro",
}
def replay(fail=None):
    events=[]
    sealed={}
    written={}
    def capture(expected,checkout):
        events.append("held-fd")
        need(dict(checkout)==paths and len(checkout)==len(paths),"wrong exact paired source roster")
        need(expected["src/inputs/capsule.json"]==input_bytes
             and expected["src/inputs/source-notes-grant.json"]==g["wire"](grant),"paired detached inputs changed")
        if fail=="hold":
            raise g["Refused"]("test held-FD preflight refused")
        sealed.update(expected)
        sealed.update((out,("held "+src).encode()) for out,src in checkout)
        return sealed.copy()
    def allocate(**kwargs):
        need(kwargs.get("dir")==scratch,"wrong stage parent")
        events.append("allocate")
        return str(stage)
    def put(root,relative,data):
        need(root==stage and relative not in written,"duplicate or foreign write")
        written[relative]=data
    def readback(root,payloads):
        events.append("check")
        need(root==stage and written==payloads==sealed,"stage did not consume captured bytes")
        if fail=="readback":
            raise g["Refused"]("test captured-stage readback refused")
    def build(root):
        need(root==stage and written==sealed,"build saw altered input")
        events.append("build")
    def dist(root,data,*,paired_installation):
        need(root==stage and data is capsule and paired_installation is grant,"paired readback scope changed")
        events.append("read")
        return {"private-fixture":{"sha256":"fixture"}}
    def forbidden(*_,**__):
        raise AssertionError("paired non-prepare reached unchecked checkout reads")
    models=g["wire"]({"schema":"usct.private-chapter-paired-notes-models/v1",
        "entries":[{"route":route,"model":"fixture"}]})
    out,err=io.StringIO(),io.StringIO()
    replacements={"chapter_context":lambda *_:source,"parse_capsule":lambda *_,**__:capsule,
        "_paired_notes_installation":lambda *_:grant,"require_chapter_role_grant":lambda *_:None,
        "notes_input":lambda p,_:models if p==argv.paired_notes_models else b"fixture",
        "snapshot_checkout_payloads":capture,"put":put,"prepared_files":readback,
        "paths_for":forbidden,"build":build,"read_dist":dist}
    with patch.dict(g,replacements), patch.object(argparse.ArgumentParser,"parse_args",return_value=argv), \
            patch.object(Path,"resolve",lambda p,strict=False:p), \
            patch.object(Path,"lstat",return_value=SimpleNamespace(st_mode=0o40700,st_uid=g["os"].geteuid())), \
            patch.object(Path,"is_dir",return_value=True), patch.object(g["tempfile"],"mkdtemp",side_effect=allocate), \
            patch.object(g["shutil"],"rmtree",side_effect=lambda p:events.append("cleanup")), \
            patch.object(sys,"stdin",SimpleNamespace(buffer=io.BytesIO(input_bytes))), \
            contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        status=main()
    return status,events,out.getvalue(),err.getvalue()

ok,order,out,err=replay()
need(ok==0 and not err and order==["held-fd","allocate","check","build","read"],"wrong paired capture order")
report=json.loads(out)
need(report["privateDryOnly"] is True and report["releaseEligible"] is False and report["completeSite"] is False,
     "paired diagnostic accidentally gained eligibility")
for mode,expected in (("hold",["held-fd"]),("readback",["held-fd","allocate","check","cleanup"])):
    status,order,out,err=replay(mode)
    need(status==1 and order==expected and not out and "refused" in err,"unsafe fail-open capture or stage")
print("paired modes: held-FD before allocate, captured stage rechecked before build, two refusals; no launches")
`;
  const launcher = fileURLToPath(new URL('../render-private-reader-capsule.py', import.meta.url));
  const run = spawnSync('python3', ['-I', '-S', '-BO', '-c', fixture, launcher], {
    encoding: 'utf8', timeout: 5000, maxBuffer: 16384,
  });
  expect(run.error).toBeUndefined();
  expect(run.status, run.stderr).toBe(0);
  expect(run.stderr).toBe('');
  expect(run.stdout.trim()).toBe('paired modes: held-FD before allocate, captured stage rechecked before build, two refusals; no launches');
});
