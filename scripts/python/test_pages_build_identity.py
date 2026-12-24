"""Invented metadata/API only; no network, source, build or deployment."""
from copy import deepcopy
import unittest
from pathlib import Path
import tempfile
import io
from contextlib import redirect_stdout
from unittest.mock import patch
import pages_build_identity as p

DATA="a"*40
OLD="b"*40
CURRENT="c"*40
OLD_TREE="d"*40
NEW_TREE="e"*40
LEGAL=p.wire(dict(schemaVersion="usct.publication-receipt/v1",acceptedDataCommitSha=DATA,
    trackerSubmodulePinSha=DATA,trackerBuildCommitSha="f"*40,manifestDigest="e"*64,
    acceptedDataTag="pl-119-142",publicationId="pub-pl-119-142-"+DATA[:12],
    validationPassed=True,requiredScopesComplete=True))
MARK=p.wire(dict(schema=p.SCHEMA,trackerCommitSha=OLD,trackerTreeSha=OLD_TREE,dataSha=DATA,
                 receiptSha256=p.sha(LEGAL),runId="123",runAttempt="1"))+b"\n"


def api_fixture():
    oldtree=[dict(path="apps/web/content-data",mode="160000",type="commit",sha=DATA),
             dict(path="scripts/python/private_qualification_queue.py",mode="100644",type="blob",sha=OLD)]
    newtree=deepcopy(oldtree);newtree[-1]["sha"]=CURRENT
    return {"/git/commits/"+OLD:dict(sha=OLD,tree={"sha":OLD_TREE},verification={"verified":True}),
            "/git/commits/"+CURRENT:dict(sha=CURRENT,tree={"sha":NEW_TREE},verification={"verified":True}),
            "/git/trees/"+OLD_TREE+"?recursive=1":dict(sha=OLD_TREE,truncated=False,tree=oldtree),
            "/git/trees/"+NEW_TREE+"?recursive=1":dict(sha=NEW_TREE,truncated=False,tree=newtree),
            "/actions/runs/123":dict(id=123,run_attempt=1,head_sha=OLD,head_branch="main",event="push",
                status="completed",conclusion="success",workflow_id=p.WORKFLOW_ID,path=".github/workflows/deploy-site.yml",
                repository={"full_name":p.REPO},head_repository={"full_name":p.REPO}),
            "/actions/runs/123/attempts/1/jobs?per_page=100":dict(total_count=1,jobs=[
                dict(name="deploy",status="completed",conclusion="success",id=42,run_id=123,run_attempt=1,
                     html_url="https://github.com/civic-source/us-code-tracker/actions/runs/123/job/42",
                     steps=[dict(name="Deploy to GitHub Pages",conclusion="success")])]),
            "/branches/main":dict(protected=True,protection=dict(enabled=True,
                required_status_checks=dict(contexts=["build"],checks=[dict(context="build",app_id=15368)]))),
            "/rulesets?includes_parents=true":[]}


def deployment_fixture():
    status=dict(state="SUCCESS",environment="github-pages",environmentUrl=p.LIVE,
                logUrl="https://github.com/civic-source/us-code-tracker/actions/runs/123/job/42")
    dep=dict(databaseId=7,commitOid=OLD,latestStatus=status)
    return dict(nameWithOwner=p.REPO,environment=dict(name="github-pages",latestCompletedDeployment=deepcopy(dep)),
                deployments=dict(nodes=[deepcopy(dep)]))


class BuildIdentity(unittest.TestCase):
    def probe(self, api, marker=MARK, legal=LEGAL, event="push", deployment=None, final_marker=None):
        reads=0
        def get(url,cap):
            nonlocal reads
            if url.endswith(p.MARKER):
                reads += 1
                return final_marker if reads>1 and final_marker is not None else marker
            return legal
        with patch.dict(p.os.environ,GITHUB_EVENT_NAME=event,GITHUB_REF="refs/heads/main",GITHUB_SHA=CURRENT,GITHUB_RUN_ID="124"), \
             patch.object(p,"api",side_effect=lambda path,**kwargs:api[path]),patch.object(p,"get",side_effect=get), \
             patch.object(p,"local_git",side_effect=lambda *args:NEW_TREE if args[-1]=="HEAD^{tree}" else CURRENT), \
             patch.object(p,"deployment_snapshot",return_value=deployment if deployment is not None else deployment_fixture()):
            try:
                return p.eligible()
            except (ValueError,KeyError,TypeError,OSError):
                return False

    def test_verified_live_baseline_and_offsite_candidate(self):
        self.assertTrue(self.probe(api_fixture()))

    def test_uncertainty_falls_back(self):
        for path in api_fixture():
            ap=api_fixture();del ap[path]
            self.assertFalse(self.probe(ap))
        self.assertFalse(self.probe(api_fixture(),event="workflow_dispatch"))
        self.assertFalse(self.probe(api_fixture(),marker=b"{}"))
        self.assertFalse(self.probe(api_fixture(),legal=LEGAL+b" "))

    def test_older_created_newer_completed_rerun_and_final_readback(self):
        # Old marker still served. Environment's latest completed deploy
        # points to an older-created run rerun afterward, even on same commit.
        snapshot=deployment_fixture()
        older=snapshot["environment"]["latestCompletedDeployment"]
        older["databaseId"]=6
        older["latestStatus"]["logUrl"]="https://github.com/civic-source/us-code-tracker/actions/runs/100/job/77"
        self.assertFalse(self.probe(api_fixture(),deployment=snapshot))
        # Even if latest-created and latest-completed agree, wrong job/attempt holds.
        snapshot["deployments"]["nodes"]=[deepcopy(older)]
        self.assertFalse(self.probe(api_fixture(),deployment=snapshot))
        # No later skip if a newer deployment is pending or a final leaf changes.
        pending=deployment_fixture()
        pending["deployments"]["nodes"][0]["latestStatus"]["state"]="PENDING"
        self.assertFalse(self.probe(api_fixture(),deployment=pending))
        self.assertFalse(self.probe(api_fixture(),final_marker=b"{}"))

    def test_invented_staged_identity_and_live_readback(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder);(root/p.RECEIPT).write_bytes(LEGAL)
            answers={"HEAD:apps/web/content-data":DATA,"HEAD":OLD,"HEAD^{tree}":OLD_TREE}
            with patch.dict(p.os.environ,GITHUB_SHA=OLD,GITHUB_RUN_ID="123",GITHUB_RUN_ATTEMPT="1"), \
                 patch.object(p,"local_git",side_effect=lambda *args:answers[args[-1]]),redirect_stdout(io.StringIO()) as out:
                p.write_marker(root)
                self.assertEqual((root/p.MARKER).read_bytes(),MARK)
                self.assertEqual(out.getvalue().strip(),p.sha(MARK))
                with self.assertRaises(FileExistsError):
                    p.write_marker(root)
        with patch.object(p,"get",side_effect=lambda url,cap:MARK if url.endswith(p.MARKER) else LEGAL):
            p.live_readback(p.sha(MARK))
        with patch.object(p,"get",side_effect=lambda url,cap:MARK if url.endswith(p.MARKER) else LEGAL+b" "),patch.object(p.time,"sleep"):
            with self.assertRaises(ValueError):
                p.live_readback(p.sha(MARK))

    def test_failed_run_changed_policy_and_truncated_tree(self):
        for path, key, val in (
            ("/actions/runs/123","conclusion","failure"),
            ("/actions/runs/123","run_attempt",2),
            ("/git/trees/"+NEW_TREE+"?recursive=1","truncated",True),
            ("/branches/main","protected",False),
            ("/git/commits/"+OLD,"verification",{"verified":False}),
        ):
            ap=api_fixture();ap[path][key]=val
            self.assertFalse(self.probe(ap))

if __name__=="__main__":
    unittest.main()
