"""Source-free fake publisher transport tests; no network or real actor."""
import hashlib,json,pathlib,subprocess,tempfile,unittest
from private_hosted_title_audit_runner import acquire_pinned,NoRedirect,InventedOpener,Held,phase,failure_receipt
from private_hosted_title_audit_seed import REPO,clean_env,hard_file_limit
URL="https://uscode.house.gov/download.html"
RAW=b"invented listing"
class HostedCustodyTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory(prefix="invented-hosted-custody-");self.addCleanup(self.tmp.cleanup);self.root=pathlib.Path(self.tmp.name)
        self.pin=dict(url=URL,bytes=len(RAW),sha256=hashlib.sha256(RAW).hexdigest())
    def check(self,opener):
        return acquire_pinned(self.root,"listing.html",self.pin,opener)
    def test_exact_fake_https_sink_and_readback(self):
        receipt=self.check(InventedOpener(RAW));self.assertTrue(receipt["eofVerified"]);self.assertTrue(receipt["readbackVerified"])
        self.assertEqual((self.root/"listing.html").read_bytes(),RAW)
    def test_wrong_final_url(self):
        with self.assertRaises(ValueError):self.check(InventedOpener(RAW,"https://example.invalid/"))
        self.assertFalse((self.root/"listing.html").exists())
    def test_no_redirect_handler(self):
        with self.assertRaises(ValueError):NoRedirect().redirect_request(None,None,None,None,None)
    def test_wrong_header_length(self):
        with self.assertRaises(ValueError):self.check(InventedOpener(RAW,length=len(RAW)+1))
    def test_wrong_encoding(self):
        with self.assertRaises(ValueError):self.check(InventedOpener(RAW,encoding="gzip"))
    def test_wrong_digest(self):
        with self.assertRaises(ValueError):self.check(InventedOpener(b"X"*len(RAW)))
    def test_short_stream(self):
        with self.assertRaises(ValueError):self.check(InventedOpener(RAW[:-1],length=len(RAW)))
    def test_extra_stream(self):
        with self.assertRaises(ValueError):self.check(InventedOpener(RAW+b"x",length=len(RAW)))
    def test_missing_or_foreign_opener_refuses_before_path(self):
        for op in (None,object()):
            with self.assertRaises(ValueError):acquire_pinned(self.root,"listing.html",self.pin,op)
        self.assertEqual(list(self.root.iterdir()),[])
    def test_t7_readback_root_refused(self):
        with tempfile.TemporaryDirectory(prefix="civic-hosted-title-t7-",dir="/tmp") as root, tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
            p=subprocess.run(["node","--import","tsx","scripts/verify-hosted-title-audit.ts",root,"0"*64],cwd=REPO,env=clean_env(),stdin=subprocess.DEVNULL,stdout=out,stderr=err,timeout=15,preexec_fn=hard_file_limit(4096))
            self.assertEqual(p.returncode,31);out.seek(0);err.seek(0);self.assertEqual(out.read(),b"");self.assertEqual(err.read(),b"")
    def test_preexisting_foreign_file_preserved(self):
        p=self.root/"listing.html";p.write_bytes(b"invented existing")
        with self.assertRaises(FileExistsError):self.check(InventedOpener(RAW))
        self.assertEqual(p.read_bytes(),b"invented existing")
class HostedFailureTests(unittest.TestCase):
    def tearDown(self):phase("entry")
    def test_finite_child_failure_receipt(self):
        phase("audit-child-result")
        self.assertEqual(failure_receipt(Held("child-result-held",31,17,9)),{
            "schema":"usct.private-hosted-title-diagnostic-failure/v1","inventedOnly":True,
            "phase":"audit-child-result","reason":"child-result-held","directExit":31,
            "stdoutBytes":17,"stderrBytes":9,"releaseAuthority":False})
    def test_unknown_exception_never_leaks_detail(self):
        phase("recipe")
        sentinel="invented private /path token raw"
        for error in (ValueError(sentinel),OSError(sentinel),RuntimeError(sentinel),Held(sentinel,999,99999999,99999999)):
            result=failure_receipt(error)
            self.assertNotIn(sentinel,json.dumps(result));self.assertEqual(result["phase"],"recipe")
            self.assertFalse(result["releaseAuthority"]);self.assertNotIn("directExit",result)
    def test_untrusted_phase_and_out_of_bounds_counts_refuse(self):
        phase("postflight-owned")
        with self.assertRaises(ValueError):phase("arbitrary")
        result=failure_receipt(Held("wall-cap",-9,2*1024**2+1,-1))
        self.assertEqual(result["phase"],"postflight-owned");self.assertEqual(result["directExit"],-9)
        self.assertNotIn("stdoutBytes",result);self.assertNotIn("stderrBytes",result)
if __name__=="__main__":unittest.main()
