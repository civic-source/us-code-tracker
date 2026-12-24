"""Normal Pages build-identity declaration and conservative no-op proof ingress."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import urllib.request
import time
import stat

from private_pages_change_classifier import classify

REPO="civic-source/us-code-tracker"
API="https://api.github.com/repos/"+REPO
LIVE="https://civic-source.github.io/us-code-tracker/"
WORKFLOW_ID=253091268
MARKER="pages-build-identity.json"
RECEIPT="publication-receipt.json"
SCHEMA="usct.pages-build-identity/v1"
HEX40=re.compile("[0-9a-f]{40}")
HEX64=re.compile("[0-9a-f]{64}")
RUN=re.compile("[1-9][0-9]{0,19}")


def need(ok):
    if not ok:
        raise ValueError("pages identity unavailable")


def wire(value):
    return json.dumps(value,sort_keys=True,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode()


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def valid(value, pattern):
    return type(value) is str and pattern.fullmatch(value) is not None


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_args, **_kwargs):
        return None


def get(url, cap, *, api=False):
    need(url.startswith(API+"/") if api else url in (LIVE+MARKER,LIVE+RECEIPT))
    headers={"Accept":"application/json","Cache-Control":"no-cache","User-Agent":"CivicSource-Pages-identity"}
    if api:
        token=os.environ.get("GITHUB_TOKEN")
        need(type(token) is str and bool(token))
        headers["Authorization"]="Bearer "+token
    req=urllib.request.Request(url,headers=headers)
    with urllib.request.build_opener(NoRedirect()).open(req,timeout=8) as response:
        need(response.status==200 and response.geturl()==url)
        raw=response.read(cap+1)
    need(0<len(raw)<=cap)
    return raw


def api(path,cap=2*1024**2):
    return json.loads(get(API+path,cap,api=True))


def receipt(raw,data):
    need(type(raw) is bytes and 0<len(raw)<=65536)
    r=json.loads(raw)
    need(r.get("schemaVersion")=="usct.publication-receipt/v1" and
         r.get("validationPassed") is True and r.get("requiredScopesComplete") is True and
         r.get("acceptedDataCommitSha")==r.get("trackerSubmodulePinSha")==data and
         valid(data,HEX40) and valid(r.get("trackerBuildCommitSha"),HEX40) and
         valid(r.get("manifestDigest"),HEX64) and type(r.get("acceptedDataTag")) is str and
         re.fullmatch(r"pl-[1-9][0-9]{0,2}-[1-9][0-9]{0,4}(?:not[1-9][0-9]{0,4}(?:and[1-9][0-9]{0,4})*)?",r["acceptedDataTag"]) and
         r.get("publicationId")=="pub-"+r["acceptedDataTag"]+"-"+data[:12])
    return r


def marker(raw):
    need(type(raw) is bytes and 0<len(raw)<=4096)
    v=json.loads(raw)
    need(type(v) is dict and wire(v)+b"\n"==raw and v.keys()=={
         "schema","trackerCommitSha","trackerTreeSha","dataSha","receiptSha256","runId","runAttempt"} and
         v["schema"]==SCHEMA and all(valid(v[k],HEX40) for k in ("trackerCommitSha","trackerTreeSha","dataSha")) and
         valid(v["receiptSha256"],HEX64) and valid(v["runId"],RUN) and valid(v["runAttempt"],RUN))
    return v


def local_git(*args):
    return subprocess.check_output(["git",*args],text=True,timeout=8).strip()


def signed_tree(commit):
    need(valid(commit,HEX40))
    result=api("/git/commits/"+commit)
    need(result.get("sha")==commit and result.get("verification",{}).get("verified") is True and
         valid(result.get("tree",{}).get("sha"),HEX40))
    return result["tree"]["sha"]


def entries(tree_sha):
    need(valid(tree_sha,HEX40))
    result=api("/git/trees/"+tree_sha+"?recursive=1")
    need(result.get("sha")==tree_sha and result.get("truncated") is False and type(result.get("tree")) is list)
    return [{k:r[k] for k in ("path","mode","type","sha")} for r in result["tree"] if r["type"]!="tree"]


def protection():
    b=api("/branches/main")
    need(b.get("protected") is True and b.get("protection",{}).get("enabled") is True)
    checks=b["protection"]["required_status_checks"]
    need(checks.get("contexts")==["build"] and checks.get("checks")==[{"context":"build","app_id":15368}])
    need(api("/rulesets?includes_parents=true")==[])
    return True


def deployed(v):
    run=api("/actions/runs/"+v["runId"])
    need(str(run.get("id"))==v["runId"] and str(run.get("run_attempt"))==v["runAttempt"] and
         run.get("head_sha")==v["trackerCommitSha"] and run.get("head_branch")=="main" and
         run.get("event") in ("push","workflow_dispatch") and run.get("status")=="completed" and
         run.get("conclusion")=="success" and run.get("workflow_id")==WORKFLOW_ID and run.get("path")==".github/workflows/deploy-site.yml" and
         run.get("repository",{}).get("full_name")==REPO and run.get("head_repository",{}).get("full_name")==REPO)
    jobs=api("/actions/runs/"+v["runId"]+"/attempts/"+v["runAttempt"]+"/jobs?per_page=100")
    need(type(jobs.get("jobs")) is list and jobs.get("total_count")==len(jobs["jobs"]))
    deploy=[j for j in jobs["jobs"] if j.get("name")=="deploy"]
    need(len(deploy)==1 and deploy[0].get("status")=="completed" and deploy[0].get("conclusion")=="success")
    steps=[s for s in deploy[0].get("steps",[]) if s.get("name")=="Deploy to GitHub Pages"]
    need(len(steps)==1 and steps[0].get("conclusion")=="success")
    job=deploy[0]
    jid=job.get("id")
    need(type(jid) is int and jid>0 and str(job.get("run_id"))==v["runId"] and
         str(job.get("run_attempt"))==v["runAttempt"])
    expected=f"https://github.com/{REPO}/actions/runs/{v['runId']}/job/{jid}"
    need(job.get("html_url")==expected)
    return expected


# Read-only GraphQL query uses GitHub's environment latest-completed object,
# rather than created-order workflow runs (which miss older-run reruns).
DEPLOYMENT_QUERY = """
query {
 repository(owner:"civic-source", name:"us-code-tracker") {
  nameWithOwner
  environment(name:"github-pages") {
   name
   latestCompletedDeployment {
    databaseId commitOid latestStatus { state environment environmentUrl logUrl }
   }
  }
  deployments(first:1,environments:["github-pages"],orderBy:{field:CREATED_AT,direction:DESC}) {
   nodes { databaseId commitOid latestStatus { state environment environmentUrl logUrl } }
  }
 }
}
"""


def deployment_snapshot():
    token=os.environ.get("GITHUB_TOKEN")
    need(type(token) is str and bool(token))
    url="https://api.github.com/graphql"
    req=urllib.request.Request(url,data=wire({"query":DEPLOYMENT_QUERY}),headers={
        "Accept":"application/json","Content-Type":"application/json","Cache-Control":"no-cache",
        "User-Agent":"CivicSource-Pages-identity","Authorization":"Bearer "+token})
    with urllib.request.build_opener(NoRedirect()).open(req,timeout=8) as response:
        need(response.status==200 and response.geturl()==url)
        raw=response.read(16385)
    need(0<len(raw)<=16384)
    value=json.loads(raw)
    need(type(value) is dict and not value.get("errors"))
    return value["data"]["repository"]


def latest_deployment(v, job_url):
    repo=deployment_snapshot()
    need(repo["nameWithOwner"]==REPO and repo["environment"]["name"]=="github-pages")
    latest=repo["environment"]["latestCompletedDeployment"]
    created=repo["deployments"]["nodes"]
    # Latest-created and authoritative last completed must agree. Pending,
    # failed or older-created-but-later-executed deployments cannot be hidden.
    need(type(latest) is dict and type(created) is list and len(created)==1 and created[0]==latest and
         type(latest["databaseId"]) is int and latest["databaseId"]>0 and
         latest["commitOid"]==v["trackerCommitSha"])
    status=latest["latestStatus"]
    need(status["state"]=="SUCCESS" and status["environment"]=="github-pages" and
         status["environmentUrl"] in (LIVE,LIVE.rstrip("/")) and status["logUrl"]==job_url)
    return latest["databaseId"]

def eligible():
    if os.environ.get("GITHUB_EVENT_NAME")!="push" or os.environ.get("GITHUB_REF")!="refs/heads/main":
        return False
    commit=os.environ.get("GITHUB_SHA")
    need(valid(commit,HEX40) and local_git("rev-parse","HEAD")==commit)
    before_raw=get(LIVE+MARKER,4096)
    before=marker(before_raw)
    live=get(LIVE+RECEIPT,65536)
    receipt(live,before["dataSha"])
    need(sha(live)==before["receiptSha256"])
    job_url=deployed(before)
    deployment_id=latest_deployment(before,job_url)
    previous=signed_tree(before["trackerCommitSha"]); current=signed_tree(commit)
    need(previous==before["trackerTreeSha"] and current==local_git("rev-parse","HEAD^{tree}"))
    a,b=entries(previous),entries(current)
    data=before["dataSha"]
    # The classifier itself binds exact gitlink entries. Protected check is
    # separately verified on main push; PR CI and CodeQL remain independent.
    controls=dict(baselineSigned=True,currentSigned=True,baselineDeployVerified=True,liveReceiptVerified=True,
                  requiredCheckPolicyVerified=protection(),baselineTreeComplete=True,currentTreeComplete=True,
                  baselineDataSha=data,currentDataSha=data,liveDataSha=data)
    if classify(event="push",baseline=a,current=b,controls=controls)!="eligible-for-reviewed-noop":
        return False
    # Re-read both live leaves after proof, then recheck the authoritative
    # deployment identity. Any change or unavailable proof means full.
    need(get(LIVE+MARKER,4096)==before_raw and get(LIVE+RECEIPT,65536)==live and
         latest_deployment(before,job_url)==deployment_id)
    return True


def read_regular(path, cap):
    with os.fdopen(os.open(path, os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK), 'rb') as f:
        a=os.fstat(f.fileno())
        need(stat.S_ISREG(a.st_mode) and a.st_nlink==1 and 0<a.st_size<=cap)
        raw=f.read(cap+1)
        b=os.fstat(f.fileno())
        need(len(raw)==a.st_size and (a.st_dev,a.st_ino,a.st_size,a.st_mtime_ns,a.st_ctime_ns)==
             (b.st_dev,b.st_ino,b.st_size,b.st_mtime_ns,b.st_ctime_ns))
        return raw


def write_marker(dist):
    data=local_git("rev-parse","HEAD:apps/web/content-data")
    raw=read_regular(dist/RECEIPT,65536)
    receipt(raw,data)
    commit=local_git("rev-parse","HEAD")
    need(commit==os.environ.get("GITHUB_SHA"))
    value=dict(schema=SCHEMA,trackerCommitSha=commit,trackerTreeSha=local_git("rev-parse","HEAD^{tree}"),
               dataSha=data,receiptSha256=sha(raw),runId=os.environ.get("GITHUB_RUN_ID"),
               runAttempt=os.environ.get("GITHUB_RUN_ATTEMPT"))
    encoded=wire(value)+b"\n"
    marker(encoded)
    with (dist/MARKER).open("xb") as out:
        out.write(encoded);out.flush();os.fsync(out.fileno())
    need(read_regular(dist/MARKER,4096)==encoded)
    print(sha(encoded))


def live_readback(expected):
    need(valid(expected,HEX64))
    # Pages may need a short propagation window. No retry extends the outer
    # workflow timeout and only an exact marker+receipt has success meaning.
    for _ in range(5):
        try:
            raw=get(LIVE+MARKER,4096);v=marker(raw);legal=get(LIVE+RECEIPT,65536)
            need(sha(raw)==expected and sha(legal)==v["receiptSha256"])
            receipt(legal,v["dataSha"])
            return
        except (ValueError,OSError):
            time.sleep(3)
    raise ValueError("live Pages identity not verified")


def main():
    try:
        if sys.argv[1:]==["gate"]:
            return 0 if eligible() else 1
        if len(sys.argv)==3 and sys.argv[1]=="write":
            write_marker(Path(sys.argv[2]));return 0
        if len(sys.argv)==3 and sys.argv[1]=="readback":
            live_readback(sys.argv[2]);return 0
    except (ValueError,TypeError,KeyError,IndexError,OSError,RecursionError,subprocess.SubprocessError):
        pass
    print("Pages identity proof unavailable",file=sys.stderr)
    return 1


if __name__=="__main__":
    raise SystemExit(main())
