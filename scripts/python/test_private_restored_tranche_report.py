"""Invented subprocess exits and externally reviewed metadata; no actor/source."""
import sys
import subprocess
import unittest
from private_restored_tranche_report import wire,digest,classify_tranche

class TrancheReport(unittest.TestCase):
    def fixture(self):
        return dict(schema="usct.private-restored-tranche-report-scope/v1",
                    members=["usc07.xml","usc08.xml","usc09.xml","usc10.xml"],
                    conflictKeys=[str(i)*64 for i in (1,2,3,4)])
    def row(self,m,i,rc,disposition="returned",verdict="verified-success",safe=True):
        p=lambda role:digest(wire([i,role]))
        return dict(member=m["members"][i],conflictKey=m["conflictKeys"][i],
                    outerExit=dict(returncode=rc,disposition=disposition),attemptSha256=p("attempt"),
                    parentExitSha256=p("parent"),namespaceJoinSha256=p("join") if verdict=="verified-success" else None,
                    candidateSha256=p("candidate") if verdict=="verified-success" else None,
                    memberHeldEvidenceSha256=p("held") if verdict=="verified-member-held" else None,teardownVerified=safe,
                    custodyVerified=safe,registryVerified=safe,reviewDisposition=verdict)
    def run_report(self,m,rows):
        raw=wire(m);r=wire(dict(schema="usct.private-restored-tranche-postflight-review/v1",
                              manifestSha256=digest(raw),rows=rows,authority=False))
        return classify_tranche(raw,digest(raw),r,digest(r))
    def exit(self,n):
        return subprocess.run([sys.executable,"-ISB","-c",f"raise SystemExit({n})"],
                              timeout=2,check=False,stdin=subprocess.DEVNULL,
                              stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode
    def test_member_hold_does_not_stop_next_reviewed_success(self):
        m=self.fixture()
        rows=[self.row(m,0,self.exit(0)),self.row(m,1,self.exit(31),verdict="verified-member-held"),
              self.row(m,2,self.exit(0))]
        out=self.run_report(m,rows)
        self.assertEqual([r["state"] for r in out["rows"]],
                         ["candidate-observed","member-held","candidate-observed","not-started"])
        self.assertEqual(out["rows"][1]["outerExit"]["returncode"],31)
        self.assertTrue(all(v is False for k,v in out.items() if k.endswith(("Authorized","Authority"))))
    def test_unknown_or_timeout_stops(self):
        m=self.fixture()
        for rc,disposition in ((None,"ownership-held"),(-9,"deadline-held"),(31,"returned")):
            row=self.row(m,1,rc,disposition,verdict="global-or-unknown-held",safe=False)
            out=self.run_report(m,[self.row(m,0,0),row])
            self.assertEqual([r["state"] for r in out["rows"]],
                             ["candidate-observed","tranche-held","not-started","not-started"])
            with self.assertRaises(ValueError):
                self.run_report(m,[self.row(m,0,0),row,self.row(m,2,0)])
    def test_refuses_unbound_hold_reused_proof_and_impossible_exit(self):
        m=self.fixture()
        for key in ("parentExitSha256","memberHeldEvidenceSha256"):
            r=self.row(m,0,31,verdict="verified-member-held");r[key]=None
            with self.assertRaises(ValueError):self.run_report(m,[r])
        for key in ("attemptSha256","parentExitSha256","namespaceJoinSha256","candidateSha256"):
            a,b=self.row(m,0,0),self.row(m,1,0);b[key]=a[key]
            with self.assertRaises(ValueError):self.run_report(m,[a,b])
        a,b=self.row(m,0,31,verdict="verified-member-held"),self.row(m,1,31,verdict="verified-member-held")
        b["memberHeldEvidenceSha256"]=a["memberHeldEvidenceSha256"]
        with self.assertRaises(ValueError):self.run_report(m,[a,b])
        for rc,disp in ((None,"returned"),(0,"spawn-held"),(31,"ownership-held")):
            r=self.row(m,0,rc,disp,verdict="global-or-unknown-held",safe=False)
            with self.assertRaises(ValueError):self.run_report(m,[r])
    def test_refuses_unsafe_member_hold_or_wrong_order(self):
        m=self.fixture()
        for k in ("teardownVerified","custodyVerified","registryVerified"):
            r=self.row(m,0,31,verdict="verified-member-held");r[k]=False
            with self.assertRaises(ValueError):self.run_report(m,[r])
        with self.assertRaises(ValueError):self.run_report(m,[self.row(m,1,0)])
        r=self.row(m,0,0);r["candidateSha256"]=None
        with self.assertRaises(ValueError):self.run_report(m,[r])
        r=self.row(m,0,31,verdict="verified-member-held");r["namespaceJoinSha256"]="e"*64
        with self.assertRaises(ValueError):self.run_report(m,[r])
        m["conflictKeys"][1]=m["conflictKeys"][0]
        with self.assertRaises(ValueError):self.run_report(m,[])

if __name__=="__main__":unittest.main()
