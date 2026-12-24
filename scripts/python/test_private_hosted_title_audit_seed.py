"""Source-free hosted seed policy guard (no actor, subprocess or network)."""
import json,sys,unittest
from private_hosted_title_audit_seed import REPO,validate_policy,gate,fixed_capture,clean_env

class HostedSeedGateTest(unittest.TestCase):
    def setUp(self):
        self.raw=(REPO/"scripts/python/private_hosted_title_audit_policy.json").read_bytes()
        self.policy=validate_policy(self.raw)
    def test_exact_unissued_policy_and_invented_scope(self):
        self.assertIs(self.policy["actualRunAuthorized"],False)
        self.assertIs(self.policy["releaseAuthority"],False)
        self.assertIsNone(gate(self.policy,"invented"))
    def test_actual_title_refused(self):
        with self.assertRaises(ValueError):gate(self.policy,"t7-proposed")
    def test_title_alias_refused(self):
        with self.assertRaises(ValueError):gate(self.policy,"7")
    def test_unknown_scope_refused(self):
        with self.assertRaises(ValueError):gate(self.policy,"t42")
    def test_missing_scope_refused(self):
        with self.assertRaises(ValueError):gate(self.policy,None)
    def test_path_alias_refused(self):
        with self.assertRaises(ValueError):gate(self.policy,"../invented")
    def test_tampered_policy_exact_pin_refused(self):
        changed=json.loads(self.raw);changed["actualRunAuthorized"]=True
        with self.assertRaises(ValueError):validate_policy(json.dumps(changed,indent=2).encode()+b"\n")
    def test_caller_cannot_turn_on_actual_gate(self):
        changed={**self.policy,"actualRunAuthorized":True}
        with self.assertRaises(ValueError):gate(changed,"invented")

    def test_fixed_capture_known_small_streams(self):
        out,err=fixed_capture([sys.executable,"-ISB","-c","import sys;sys.stdout.write('invented');sys.stderr.write('ok')"],clean_env(),128,5)
        self.assertEqual(out,b"invented");self.assertEqual(err,b"ok")
    def test_fixed_capture_hard_file_size(self):
        with self.assertRaises(ValueError):
            fixed_capture([sys.executable,"-ISB","-c","import os;os.write(1,b'x'*1024); os.write(1,b'y')"],clean_env(),128,5)

if __name__=="__main__":unittest.main()
