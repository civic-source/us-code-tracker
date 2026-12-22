"""Offline proposal only: no stage writes, Astro, Pagefind, or release."""
import hashlib, json, subprocess, sys
from pathlib import Path

CAP = "fae904042a90c80149b05e223cd2ff2cee1a9be30b5d1c1443f74962fc9a1837"
GRANT = "69b198f4e9d10f2abdbdc7bd8babc7c5937d368f87036b55d330dbfe7edbacfa"
SOURCE = "2b7a9ff95d202aca2dff847d6b0a15fd3b3cf4ea2dfb396cd5fef00f2eaa04ca"
CONTEXT = "5ae1be9cea71a86d81ba13ea1a2cdd9a92b52daa09c04c5a7daf3fb799477919"
MEMBER = "3745b8ab3e76a6e7626c9000abd8c2471954fb62f75da80b06eaa231640e6b58"
EDITION = "pl-119-162not155"
ROUTE = "src/pages/statute/[...slug].astro"
INPUTS = ("src/inputs/capsule.json","src/inputs/source-notes-grant.json",ROUTE)
FIXTURE = "scripts/__tests__/current-title9-chapter2-fixture.py"
TOKENS = "7ca310e2 7ca310e7 7ca310ec 7ca581f1 7ca581f6 7ca581fb 7ca58200 7ca58205".split()
OWNERS = {f"statute/title-9/chapter-2/section-{n}/": f"id{i}-76cd-11f0-b8ae-e369934592a4"
          for n,i in zip(range(201,209), TOKENS, strict=True)}

def sha(b):
    return hashlib.sha256(b).hexdigest()

def need(ok):
    if not ok:
        raise ValueError("Held: current test-only chapter installation differs")

def leaf(path, maximum):
    with path.open("rb") as fp:
        b=fp.read(maximum+1)
    need(0<len(b)<=maximum)
    return b

def build_proposed_source(capsule_raw, grant_raw, route_raw):
    need(tuple(map(sha,(capsule_raw,grant_raw,route_raw)))==(CAP,GRANT,SOURCE))
    c,g=map(json.loads,(capsule_raw,grant_raw))
    need(c["schema"]=="usct.private-reader-chapter-capsule/v2" and c["contextSha256"]==CONTEXT
         and c["partition"]=="title9chapter2" and c["releaseEligible"] is False)
    need(set(g)=={"schema","grants"} and g["schema"]=="usct.private-chapter-paired-notes-grants/v1"
         and set(OWNERS)==set(c["bodies"])==set(g["grants"]))
    for n,(route,owner) in enumerate(OWNERS.items(),201):
        b,grant=c["bodies"][route],g["grants"][route]
        selected=b["selected"]
        need(b["route"]==route and b["edition"]==EDITION and b["base"]=="/us-code-tracker/"
             and selected["role"]=="statute" and selected["owner"]==grant["owner"]==owner
             and selected["identifier"]==grant["identifier"]==f"/us/usc/t9/s{n}"
             and selected["memberSha256"]==grant["memberSha256"]==MEMBER
             and grant["edition"]==EDITION and grant["route"]==route and grant["position"]==3)
    src=route_raw.decode()
    boundary='\n---\n{sourceDatedHeading && sourceNotesWrapper'
    anchor=' sourceNotesWrapper={sourceNotesWrapper}'
    need(src.count(boundary)==1 and src.count(anchor)==2)
    # Isolated proposed test source only. Unchanged fallback arm has no proof.
    arm=r'''
const reviewedSearchOwners: Readonly<Record<string, string>> = __OWNERS__;
const reviewedCapsule = capsule as typeof capsule & { contextSha256?: string; releaseEligible?: boolean };
if (!chapterMixed || frame !== 'capsule-chapter-statute-v1' || !paired || ordinary
    || installed.schema !== 'usct.private-chapter-paired-notes-grants/v1'
    || reviewedCapsule.contextSha256 !== '__CONTEXT__' || reviewedCapsule.releaseEligible !== false
    || !sourceNotesWrapper || !grant || input.edition !== '__EDITION__'
    || Astro.url.pathname !== input.base + input.route || grant.route !== input.route
    || !Object.hasOwn(reviewedSearchOwners, input.route) || reviewedSearchOwners[input.route] !== input.selected.owner
    || grant.owner !== input.selected.owner || grant.identifier !== input.selected.identifier
    || grant.memberSha256 !== '__MEMBER__' || input.selected.memberSha256 !== '__MEMBER__'
    || grant.edition !== input.edition) {
  throw new Error('Wrong current test-only installed statute identity');
}
const sourceChapterSearchProof = Object.freeze({
  token: Symbol.for('usct.test-only-installed-chapter-search/v1'),
  selected: input.selected, content: input.content, route: input.route, edition: input.edition,
});
'''
    for old,new in (("__OWNERS__",json.dumps(OWNERS,separators=(",",":"))),
                    ("__CONTEXT__",CONTEXT),("__EDITION__",EDITION),("__MEMBER__",MEMBER)):
        arm=arm.replace(old,new)
    return src.replace(boundary,'\n'+arm+boundary).replace(anchor,anchor+' sourceChapterSearchProof={sourceChapterSearchProof}')

def run():
    checkout, stage = map(Path,sys.argv[1:3])
    fixture=(checkout/FIXTURE).resolve()
    def check(*args):
        p=subprocess.run([sys.executable,"-I","-S","-B",str(fixture),*args],cwd=checkout,
                         check=True,capture_output=True,timeout=5)
        need(not p.stderr and len(p.stdout)<=256*1024)
        return p.stdout
    expected=json.loads(check("--inputs"))
    need(check("--readback",str(stage.resolve())).strip()==
         b"nine private Astro output pages; exact V1 Notes and Credit; no search or release")
    raws=tuple(leaf(stage/leaf_name,65536) for leaf_name in INPUTS)
    need(raws==tuple(expected[p].encode() for p in INPUTS))
    proposed=build_proposed_source(*raws)
    for i,a,b in ((0,b"119-162not155",b"119-154"),(1,b"section-208/",b"section-209/"),
                 (0,b"1958-06-10",b"1958-06-11")):
        changed=list(raws)
        need(a in changed[i]); changed[i]=changed[i].replace(a,b,1)
        try: build_proposed_source(*changed)
        except ValueError: continue
        raise AssertionError("changed stage input admitted")
    if len(sys.argv)==4 and sys.argv[3]=="--emit-review-source":
        sys.stdout.write(proposed)
    else:
        print(json.dumps({"candidateOnly":True,"releaseEligible":False,"owners":len(OWNERS),
                          "baselineReadback":"passed","proposedSourceSha256":sha(proposed.encode()),
                          "proposedSourceBytes":len(proposed.encode()),"nativeSearchExecuted":False,
                          "requiredReview":True},sort_keys=True))
if __name__=="__main__":
    run()
