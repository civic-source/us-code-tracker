"""Pure hosted invented PR event controls; no workflow or actor."""
import copy,unittest
from private_hosted_invented_ci_gate import approved_event,REPOSITORY
SHA="a"*40
class InventedCiEventTests(unittest.TestCase):
    def setUp(self):
        self.pr=dict(number=704,pull_request={"base":{"ref":"main","repo":{"full_name":REPOSITORY}},"head":{"repo":{"full_name":REPOSITORY}}})
    def check(self,event="pull_request",ref="refs/pull/704/merge",attempt="1",repo=REPOSITORY,sha=SHA,payload=None):
        return approved_event(event,ref,attempt,repo,sha,self.pr if payload is None else payload)
    def test_same_repository_pr(self):self.assertIsNone(self.check())
    def test_manual_main(self):self.assertIsNone(self.check(event="workflow_dispatch",ref="refs/heads/main"))
    def test_fork_refusal(self):
        p=copy.deepcopy(self.pr);p["pull_request"]["head"]["repo"]["full_name"]="invented/fork"
        with self.assertRaises(ValueError):self.check(payload=p)
    def test_pull_request_target_refusal(self):
        with self.assertRaises(ValueError):self.check(event="pull_request_target")
    def test_wrong_ref(self):
        with self.assertRaises(ValueError):self.check(ref="refs/pull/704/head")
    def test_wrong_base(self):
        p=copy.deepcopy(self.pr);p["pull_request"]["base"]["ref"]="other"
        with self.assertRaises(ValueError):self.check(payload=p)
    def test_retry(self):
        with self.assertRaises(ValueError):self.check(attempt="2")
    def test_wrong_repo(self):
        with self.assertRaises(ValueError):self.check(repo="invented/fork")
    def test_wrong_sha(self):
        with self.assertRaises(ValueError):self.check(sha="main")
    def test_manual_pr_ref(self):
        with self.assertRaises(ValueError):self.check(event="workflow_dispatch")
if __name__=="__main__":unittest.main()
