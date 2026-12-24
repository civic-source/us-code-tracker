"""Source-free fake publisher transport tests; no network or real actor."""
import hashlib,json,pathlib,subprocess,sys,tempfile,unittest
from unittest.mock import patch
import private_hosted_title_audit_runner as hosted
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
class HostedOwnershipTests(unittest.TestCase):
    def test_unrelated_zero_group_and_exact_positive_owner(self):
        snapshot=b"2 0 0\n17 17 40\n18 17 60\n"
        self.assertEqual(hosted.parse_groups(snapshot),{0:{2:0},17:{17:40,18:60}})
    def test_malformed_and_duplicate_sampling_rows_refused(self):
        for raw in (b"",b"0 0 0",b"2 -1 0",b"17 17 -1",b"17 17",b"17 17 1\n17 0 0",b"17 17 1\n17 17 2"):
            with self.assertRaisesRegex(Held,"hosted private title held") as caught:hosted.parse_groups(raw)
            self.assertEqual(caught.exception.reason,"sampling-row-held")
    def test_sampling_command_and_stderr_finite_reasons(self):
        with patch.object(hosted,"fixed_capture",side_effect=ValueError("invented hidden")):
            with self.assertRaises(Held) as caught:hosted.groups({})
            self.assertEqual(caught.exception.reason,"sampling-command-held")
        with patch.object(hosted,"fixed_capture",return_value=(b"2 0 0",b"invented hidden")):
            with self.assertRaises(Held) as caught:hosted.groups({})
            self.assertEqual(caught.exception.reason,"sampling-stderr-held")
    def test_real_owned_child_with_unrelated_zero_group(self):
        original=hosted.fixed_capture
        def sample(argv,env,cap,timeout):
            raw,err=original(argv,env,cap,timeout)
            # A synthetic unrelated PID outside Linux's positive pid_max,
            # solely to avoid colliding with any real sampled process.
            return raw+b"2147483647 0 0\n",err
        limits=dict(stdoutBytes=4096,stderrBytes=4096,wallSeconds=5,sampledRssKiB=1280*1024,reserveBytes=0)
        with patch.object(hosted,"fixed_capture",side_effect=sample):
            rc,out,err,elapsed,peak=hosted.owned_capture(
                [sys.executable,"-ISB","-c","import time;time.sleep(.15);print('invented')"],
                pathlib.Path("/tmp"),clean_env(),limits)
        self.assertEqual(rc,0);self.assertEqual(out,b"invented\n");self.assertEqual(err,b"")
        self.assertGreater(peak,0);self.assertLessEqual(peak,limits["sampledRssKiB"])
class HostedInventoryWireTests(unittest.TestCase):
    def test_exact_finite_allowlist_no_raw_or_substring(self):
        raw=b"Aggregate audit inventory must use compact unique JSON\n"
        self.assertEqual(len(raw),55)
        self.assertEqual(hosted.audit_child_failure(2,raw),"audit-inventory-wire-held")
        self.assertEqual(hosted.audit_child_failure(2,b"Invalid aggregate audit edition\n"),"audit-inventory-schema-held")
        self.assertEqual(hosted.audit_child_failure(2,b"Full-source inventory failed; retained its diagnostics\n"),"audit-source-inventory-held")
        for rc,err in ((1,raw),(2,b"prefix "+raw),(2,raw+b"extra"),(2,b"private arbitrary invented path")):
            self.assertEqual(hosted.audit_child_failure(rc,err),"child-result-held")
    def test_signed_inventory_reader_rejects_old_pretty_accepts_compact(self):
        z="0"*64
        source=dict(schemaVersion="usct.retained-source-inventory/v2",title="18",releaseLabel="PL 120-1",
            archive=dict(url="https://uscode.house.gov/download/releasepoints/us/pl/120/1/xml_uscAll@120-1.zip",sha256=z,byteLength=20),
            member=dict(name="usc18.xml",sha256=z,byteLength=12),
            listing=dict(url="https://uscode.house.gov/download.html",sha256=z,byteLength=16),
            selection=dict(archiveEntries=2,memberCrc32="00000000"))
        js='import {auditInventory} from "./scripts/lib/source-audit-input.ts";try{console.log(JSON.stringify(await auditInventory(process.argv[1])));}catch(e){console.error(e.message);process.exitCode=2;}'
        with tempfile.TemporaryDirectory(prefix="invented-hosted-inventory-") as root:
            for name,raw,expected in (("pretty",hosted.wire(source),2),("compact",hosted.inventory_wire(source),0)):
                path=pathlib.Path(root)/(name+".json");hosted.emit(path,raw)
                with tempfile.TemporaryFile() as out,tempfile.TemporaryFile() as err:
                    p=subprocess.run(["node","--import","tsx","--input-type=module","-e",js,str(path)],cwd=REPO,env=clean_env(),stdin=subprocess.DEVNULL,stdout=out,stderr=err,timeout=15,preexec_fn=hard_file_limit(65536))
                    out.seek(0);err.seek(0);stdout=out.read();stderr=err.read()
                self.assertEqual(p.returncode,expected)
                if expected==2:
                    self.assertEqual(stdout,b"");self.assertEqual(stderr,b"Aggregate audit inventory must use compact unique JSON\n")
                else:
                    self.assertEqual(stderr,b"");self.assertEqual(json.loads(stdout),source)
                    self.assertEqual(raw,stdout)
class HostedPostflightFailureTests(unittest.TestCase):
    def test_exact_finite_postflight_code_only(self):
        raw=b"hosted-readback-held:control-schema\n"
        self.assertEqual(hosted.postflight_child_failure(31,raw),"postflight-control-schema-held")
        self.assertEqual(hosted.postflight_child_failure(31,b"hosted-readback-held:transport-readback\n"),"postflight-transport-readback-held")
        for rc,err in ((2,raw),(31,raw+b"extra"),(31,b"hosted-readback-held:invented/private"),(31,b"")):
            self.assertEqual(hosted.postflight_child_failure(rc,err),"child-result-held")
        self.assertEqual(failure_receipt(Held("postflight-control-schema-held",31,0,len(raw)))["reason"],"postflight-control-schema-held")
if __name__=="__main__":unittest.main()
