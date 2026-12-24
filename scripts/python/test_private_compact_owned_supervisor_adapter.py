"""Invented pure owner-transport fixture; no process wait is asserted."""
import copy
import json
import unittest
import private_compact_owned_supervisor_adapter as m
from private_compact_t7_admission import wire,sha

H=sha(b"invented")
def raw(v): return wire(v)
def p(b): return dict(byteLength=len(b),sha256=sha(b))
def fixture():
    s=dict(schema="usct.private-compact-outer-scope/v1",purpose=m.PURPOSE,cohortSha256=H,scopeKey=H,reviewSha256=H,recipeSha256=H,
      sourceInventorySha256=H,archiveStamp=["0"]*9,sourceSha256=H,memberBytes=10,title="7",edition="PL 120-1",acceptedRef="a"*40,
      acceptedPathsSha256=H,generatedAt="2026-01-01T00:00:00.000Z",outputRoot="/invented/out",outputRootIdentity="1:2:16832:1000:1000",
      argv=["invented-node","invented-entry"],cwd="/invented",candidateOnly=True,releaseAuthority=False)
    a={k:s[k] for k in ("scopeKey","cohortSha256","title","argv","cwd","recipeSha256","reviewSha256","candidateOnly","releaseAuthority")}
    a["schema"]="usct.private-compact-audit-attempt/v1"
    w=dict(schema="usct.private-compact-audit-direct-wait/v1",attemptSha256=H,returncode=1,elapsedMs=10,peakSampledGroupRssKiB=1,
      reason=None,observedGroupDrained=True,cleanup="not-required")
    h={k:s[k] for k in ("sourceInventorySha256","sourceSha256","memberBytes","title","edition","acceptedRef","generatedAt","recipeSha256")}
    h.update(reportProfile=m.PROFILE,compactProfile="compact-html-window/v1",titleWitnessProfile="prepared-source-compact-title/v1",
      sourceTransportProfile="selected-stream-file/v1",acceptedGitReadProfile="git-object-batch/v1",titleWitnessOperation=dict(sha256=H),
      titleWitnessReceipt=dict(sha256=H))
    counts=dict(canonical=3,identityHeld=1,producerHeld=1,witnessPass=1,witnessHeld=1)
    index=dict(schema="usct.private-sharded-source-audit/v3",header=h,shards=[],operationalPaths=[],counts=copy.deepcopy(counts),transportLeaves=1,
      transportBytes=1,shardBytes=1,selectedFragmentQualified=False,operationalFailures=False,candidateOnly=True,publisherAcquisitionVerified=False,
      dataAccepted=False,buildCompleted=False,deploymentVerified=False,releaseAuthority=False)
    r=dict(schema="usct.private-compact-final-report-receipt/v1",reportSchema=index["schema"],indexSha256=H,logicalTransportSha256=H,
      physicalRosterCommitmentSha256=H,logicalBytes=10,logicalFiles=3,physicalBytes=10,allocatedBytes=4096,physicalFiles=2,directories=1,
      candidateOnly=True,releaseAuthority=False,independentOuterWaitRequired=True,finalReportHeld=False,operationalFailures=False,
      operationSha256=H,receiptSha256=H,recipeSha256=H,**counts)
    return s,a,w,r,index

def invoke(f,stderr=b""):
    s,a,w,r,index=f;ar=raw(a);w["attemptSha256"]=sha(ar);ir=raw(index);r["indexSha256"]=sha(ir)
    leaves=[raw(s),ar,raw(w),raw(r),stderr,ir]
    args=[v for b in leaves for v in (b,p(b))]
    return json.loads(m.terminal_candidate(*args))

class TestOwned(unittest.TestCase):
    def test_invented_shape_only(self):
        r=invoke(fixture());self.assertEqual(r["schema"],"usct.private-compact-audit-supervisor-terminal/v1")
        self.assertTrue(r["independentPostflightRequired"]);self.assertFalse(r["releaseAuthority"])
        with self.assertRaises(ValueError):m.issue_actual_terminal(r)
    def test_bad_true_wait(self):
        for k,v in (("returncode",0),("returncode",-9),("returncode",True),("reason","wall"),("observedGroupDrained",False),("cleanup","killed")):
            f=fixture();f[2][k]=v
            with self.assertRaises(ValueError):invoke(f)
    def test_cross_recipe_source_argv(self):
        for location,k,v in ((1,"argv",["wrong"]),(1,"recipeSha256","b"*64),(3,"recipeSha256","c"*64)):
            f=fixture();f[location][k]=v
            with self.assertRaises(ValueError):invoke(f)
        f=fixture();f[4]["header"]["sourceSha256"]="d"*64
        with self.assertRaises(ValueError):invoke(f)
    def test_flags_counts_and_v2_refusal(self):
        for location,k,v in ((3,"finalReportHeld",True),(3,"releaseAuthority",True),(3,"producerHeld",True),(4,"publisherAcquisitionVerified",True),(4,"schema","usct.private-sharded-source-audit/v2")):
            f=fixture();f[location][k]=v
            with self.assertRaises(ValueError):invoke(f)
        f=fixture();f[4]["counts"]["witnessPass"]=0
        with self.assertRaises(ValueError):invoke(f)
    def test_ambiguous_child_wire_coherent_pin(self):
        f=fixture();s,a,w,r,index=f;ar=raw(a);w["attemptSha256"]=sha(ar);ir=raw(index);r["indexSha256"]=sha(ir)
        normal=raw(r)
        for altered in (normal.replace(b'"releaseAuthority":false',b'"releaseAuthority":true,"releaseAuthority":false'), normal.replace(b'"canonical":3',b'"canonical":99,"canonical":3'), normal.decode("utf-8").encode("utf-16"), b"\xef\xbb\xbf"+normal):
            leaves=[raw(s),ar,raw(w),altered,b"",ir];args=[v for b in leaves for v in (b,p(b))]
            with self.assertRaises((ValueError,UnicodeError)):m.terminal_candidate(*args)
    def test_bad_stderr(self):
        with self.assertRaises(ValueError):invoke(fixture(),b"invented error")

if __name__=="__main__":
    unittest.main()
