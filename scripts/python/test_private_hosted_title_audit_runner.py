"""Source-free fake publisher transport tests; no network or real actor."""
import hashlib,pathlib,subprocess,tempfile,unittest
from private_hosted_title_audit_runner import acquire_pinned,NoRedirect,InventedOpener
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
if __name__=="__main__":unittest.main()
