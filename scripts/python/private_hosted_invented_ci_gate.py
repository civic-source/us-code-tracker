"""Event gate for invented-only hosted PR CI. Not a real source admission."""
import json,os,pathlib,re,sys
from private_hosted_title_audit_seed import REPO,clean_env,fixed_capture,gate,validate_policy
REPOSITORY="civic-source/us-code-tracker"
def need(ok):
    if not ok:raise ValueError("invented hosted CI gate held")
def approved_event(event,ref,attempt,repository,sha,payload):
    need(repository==REPOSITORY and attempt=="1" and isinstance(sha,str) and re.fullmatch("[a-f0-9]{40}",sha))
    if event=="workflow_dispatch":
        need(ref=="refs/heads/main")
        return
    need(event=="pull_request" and isinstance(payload,dict))
    number=payload.get("number"); pr=payload.get("pull_request")
    need(type(number) is int and number>0 and ref==f"refs/pull/{number}/merge" and isinstance(pr,dict))
    base=pr.get("base");head=pr.get("head");need(isinstance(base,dict) and isinstance(head,dict))
    br=base.get("repo");hr=head.get("repo");need(isinstance(br,dict) and isinstance(hr,dict))
    need(base.get("ref")=="main" and br.get("full_name")==REPOSITORY and hr.get("full_name")==REPOSITORY)
def main():
    event=os.environ.get("GITHUB_EVENT_NAME");payload={}
    if event=="pull_request":
        path=pathlib.Path(os.environ["GITHUB_EVENT_PATH"])
        with path.open("rb") as f:raw=f.read(1024**2+1)
        need(len(raw)<=1024**2);payload=json.loads(raw)
    approved_event(event,os.environ.get("GITHUB_REF"),os.environ.get("GITHUB_RUN_ATTEMPT"),os.environ.get("GITHUB_REPOSITORY"),os.environ.get("GITHUB_SHA"),payload)
    # This is ordinary invented CI only. Never issue the T7 policy.
    policy=validate_policy((REPO/"scripts/python/private_hosted_title_audit_policy.json").read_bytes())
    gate(policy,os.environ.get("SELECTED_SCOPE"))
    raw,err=fixed_capture(["git","rev-parse","--verify","HEAD"],clean_env(),4096,10)
    need(not err and raw.decode().strip()==os.environ["GITHUB_SHA"])
if __name__=="__main__":
    try:main()
    except Exception:sys.exit("invented hosted CI gate held")
