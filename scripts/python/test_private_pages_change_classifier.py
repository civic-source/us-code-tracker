"""No network, source, workflow or filesystem reads in classifier tests."""
from copy import deepcopy
import unittest
from private_pages_change_classifier import classify


def fixture():
    data="a"*40
    path="scripts/python/private_qualification_queue.py"
    base=[dict(path="apps/web/content-data",mode="160000",type="commit",sha=data),
          dict(path=path,mode="100644",type="blob",sha="b"*40),
          dict(path="pnpm-lock.yaml",mode="100644",type="blob",sha="c"*40)]
    current=deepcopy(base);current[1]["sha"]="d"*40
    flags={k:True for k in ("baselineSigned","currentSigned","baselineDeployVerified",
                            "liveReceiptVerified","requiredCheckPolicyVerified","baselineTreeComplete","currentTreeComplete")}
    flags.update(baselineDataSha=data,currentDataSha=data,liveDataSha=data)
    return dict(event="push",baseline=base,current=current,controls=flags)


class TestPagesClassifier(unittest.TestCase):
    def test_exact_offsite_candidate(self):
        self.assertEqual(classify(**fixture()),"eligible-for-reviewed-noop")

    def test_uncertainty_or_dispatch_means_full(self):
        for k in fixture()["controls"]:
            args=fixture();args["controls"][k]=None
            self.assertEqual(classify(**args),"full")
        args=fixture();args["event"]="workflow_dispatch"
        self.assertEqual(classify(**args),"full")

    def test_other_dependencies_and_data_change_full(self):
        for p in ("pnpm-lock.yaml","apps/web/src/pages/index.astro",
                  "packages/transformer/src/transformer.ts",".github/workflows/deploy-site.yml",
                  "scripts/lib/source-audit-input.ts","scripts/lib/olrc-archive-member.ts"):
            args=fixture()
            row=dict(path=p,mode="100644",type="blob",sha="f"*40)
            args["current"]=[r for r in args["current"] if r["path"]!=p]+[row]
            self.assertEqual(classify(**args),"full")
        args=fixture();args["current"][0]["sha"]="f"*40
        self.assertEqual(classify(**args),"full")

    def test_modes_duplicates_removals_and_no_change_full(self):
        for mode in ("100755","120000"):
            args=fixture();args["current"][1]["mode"]=mode
            self.assertEqual(classify(**args),"full")
        args=fixture();args["current"].append(args["current"][1])
        self.assertEqual(classify(**args),"full")
        args=fixture();args["current"].pop(1)
        self.assertEqual(classify(**args),"full")
        args=fixture();args["current"]=args["baseline"]
        self.assertEqual(classify(**args),"full")


if __name__=="__main__":
    unittest.main()
