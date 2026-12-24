"""Hosted source-free full runner integration. Genuine T7 remains unissued.

Only --invented may run; no publisher network request in this mode. Future
reviewed activation requires immutable hosted runtime/policy/one-use admission.
"""
import hashlib,io,json,os,pathlib,re,selectors,shutil,signal,stat,subprocess,sys,tempfile,time,unicodedata,urllib.request,zipfile,zlib
from private_hosted_title_audit_seed import clean_env, fixed_capture, capacity, validate_policy, REPO, POLICY_SHA
from private_hosted_title_custody import checked_stream
P=pathlib.Path
OFFICIAL={"https://uscode.house.gov/download.html","https://uscode.house.gov/download/releasepoints/us/pl/119/162not155/xml_uscAll@119-162not155.zip"}
PHASES=frozenset(("entry","policy","scope","fixture-root","fixture-xml-zip","fixture-archive","fixture-listing","fixture-git-init","fixture-git-write","fixture-git-commit","fixture-git-ref","recipe","capacity","inventory","audit-owned","audit-child-result","audit-summary","index-readback","postflight-control","postflight-owned","postflight-child-result","postflight-proof","fixture-counts","fixture-cleanup","receipt"))
POSTFLIGHT_PHASES=frozenset(("control-file","control-digest","control-schema","directory-verify","control-readback","directory-gate","directory-index","source-recipe","source-inventory","accepted-inventory","materialization","worker-receipt","header","transport-roster","transport-readback","signed-directory","final-join"))
REASONS=frozenset(("wall-cap","rss-cap","disk-reserve","stream-cap","residual-group","final-resource-cap","ownership-or-sampling-held","child-result-held","process-spawn-held","pipe-registration-held","owner-pgid-held","owner-sid-held","sampling-command-held","sampling-stderr-held","sampling-row-held","sampling-owner-missing","disk-sampling-held","pipe-read-held","wait-observation-held","sampling-final-owner-missing","direct-wait-held","cleanup-drain-held","capture-interrupted-held","audit-inventory-wire-held","audit-inventory-schema-held","audit-source-inventory-held")) | frozenset("postflight-"+p+"-held" for p in POSTFLIGHT_PHASES)
_phase="entry"
def phase(name):
    global _phase
    if name not in PHASES:raise ValueError("hosted phase held")
    _phase=name
class Held(ValueError):
    def __init__(self,reason,rc=None,stdout_bytes=None,stderr_bytes=None,*,cleanup=None):
        super().__init__("hosted private title held")
        self.reason=reason
        self.rc=rc
        self.stdout_bytes=stdout_bytes
        self.stderr_bytes=stderr_bytes
        self.cleanup=cleanup
def failure_receipt(error):
    # No exception strings, argv, paths, raw streams, traceback, or credentials.
    reason="validation-held"
    detail={}
    if type(error) is Held and error.reason in REASONS:
        reason=error.reason
        if type(error.rc) is int and -255<=error.rc<=255:detail["directExit"]=error.rc
        for key,value in (("stdoutBytes",error.stdout_bytes),("stderrBytes",error.stderr_bytes)):
            if type(value) is int and 0<=value<=2*1024**2:detail[key]=value
    elif isinstance(error,subprocess.TimeoutExpired):reason="fixed-command-timeout"
    elif isinstance(error,OSError):reason="os-held"
    elif isinstance(error,(KeyError,TypeError,AttributeError)):reason="schema-held"
    elif isinstance(error,ValueError):reason="validation-held"
    else:reason="unexpected-held"
    return {"schema":"usct.private-hosted-title-diagnostic-failure/v1","inventedOnly":True,"phase":_phase if _phase in PHASES else "entry","reason":reason,**detail,"releaseAuthority":False}
def need(ok):
    if not ok:raise ValueError("hosted private title held")
def sha(raw):return hashlib.sha256(raw).hexdigest()
def wire(value):return (json.dumps(value,indent=2,ensure_ascii=False,allow_nan=False)+"\n").encode()
def inventory_wire(value):
    # The signed aggregate V2 auditInventory accepts compact unique JSON
    # (optionally one LF); the independent postflight control keeps wire().
    return (json.dumps(value,separators=(",",":"),ensure_ascii=False,allow_nan=False)+"\n").encode()
def audit_child_failure(rc,stderr):
    # Exact reviewed static literals only, never substring or raw output.
    if rc==2:
        if stderr==b"Aggregate audit inventory must use compact unique JSON\n":return "audit-inventory-wire-held"
        if stderr in (
            b"Invalid aggregate audit inventory\n",b"Invalid aggregate audit edition\n",
            b"Invalid aggregate audit edition exclusions\n",b"Invalid aggregate audit archive pin or provenance URL\n",
            b"Invalid selected regular audit member\n",b"Invalid aggregate current-listing pin\n",
            b"Invalid aggregate member selection pins\n"):return "audit-inventory-schema-held"
        if stderr==b"Full-source inventory failed; retained its diagnostics\n":return "audit-source-inventory-held"
    return "child-result-held"
def postflight_child_failure(rc,stderr):
    # No decoding or substring propagation from unknown captured bytes.
    if rc==31:
        for p in POSTFLIGHT_PHASES:
            if stderr==("hosted-readback-held:"+p+"\n").encode("ascii"):return "postflight-"+p+"-held"
    return "child-result-held"
def stamp(s):return [str(x) for x in (s.st_dev,s.st_ino,s.st_mode,s.st_uid,s.st_gid,s.st_nlink,s.st_size,s.st_mtime_ns,s.st_ctime_ns)]
def emit(path,raw):
    fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o400)
    try:
        with os.fdopen(fd,"wb",closefd=False) as f:
            need(f.write(raw)==len(raw));f.flush();os.fsync(fd)
        s=os.fstat(fd);need(stamp(s)==stamp(path.lstat()) and s.st_nlink==1 and s.st_size==len(raw))
    finally:os.close(fd)
    d=os.open(path.parent,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:os.fsync(d)
    finally:os.close(d)
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        raise ValueError("publisher redirect held")
class InventedResponse(io.BytesIO):
    def __init__(self,raw,url,status=200,length=None,encoding=None):
        super().__init__(raw);self.url=url;self.status=status
        self.headers={"Content-Length":str(len(raw) if length is None else length)}
        if encoding is not None:self.headers["Content-Encoding"]=encoding
    def geturl(self):return self.url
class InventedOpener:
    """Only byte-backed invented transport; no real network constructor."""
    def __init__(self,raw,final_url=None,status=200,length=None,encoding=None):
        self.raw=raw;self.final_url=final_url;self.status=status;self.length=length;self.encoding=encoding
    def open(self,request,timeout):
        need(timeout==15);return InventedResponse(self.raw,self.final_url or request.full_url,self.status,self.length,self.encoding)
def acquire_pinned(root,name,pin,opener=None):
    """Preactivation fixture-only transport. No real opener exists here.
    Require exact local invented transport before any path or acquisition."""
    need(type(opener) is InventedOpener)
    need(name in {"listing.html","aggregate.zip"} and pin["url"] in OFFICIAL)
    need((name=="listing.html")==pin["url"].endswith("/download.html"))
    need(root.resolve()==root and stat.S_IMODE(root.lstat().st_mode)==0o700 and root.lstat().st_uid==os.geteuid())
    cap=1024**2 if name=="listing.html" else 128*1024**2
    dest=root/name;fd=os.open(dest,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o400)
    owned=os.fstat(fd)
    try:
        deadline=time.monotonic()+120
        response=opener.open(urllib.request.Request(pin["url"],headers={"Accept-Encoding":"identity"},method="GET"),timeout=15)
        with response:
            need(response.geturl()==pin["url"] and response.status==200 and response.headers.get("Content-Encoding","identity")=="identity")
            declared=response.headers.get("Content-Length")
            need(declared is None or (re.fullmatch("[0-9]+",declared) and int(declared)==pin["bytes"]))
            with os.fdopen(fd,"wb",closefd=False) as f:
                class DeadlineReader:
                    def read(self,n):
                        need(time.monotonic()<=deadline);b=response.read(n);need(time.monotonic()<=deadline);return b
                receipt=checked_stream(DeadlineReader(),f,pin["bytes"],pin["sha256"],cap);f.flush();os.fsync(fd)
        now=os.fstat(fd);need(now.st_dev==owned.st_dev and now.st_ino==owned.st_ino and now.st_nlink==1 and now.st_size==pin["bytes"] and stamp(now)==stamp(dest.lstat()))
        rd=os.open(dest,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
        try:
            need(stamp(os.fstat(rd))==stamp(now));h=hashlib.sha256();width=0
            while True:
                b=os.read(rd,65536)
                if not b:break
                width+=len(b);need(width<=pin['bytes']);h.update(b)
            need(width==pin['bytes'] and h.hexdigest()==pin['sha256'] and stamp(os.fstat(rd))==stamp(now)==stamp(dest.lstat()))
        finally:os.close(rd)
        d=os.open(root,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
        try:os.fsync(d)
        finally:os.close(d)
        return {**receipt,"namedStamp":stamp(now),"resolvedUrl":pin["url"],"readbackVerified":True}
    except Exception:
        # Remove only the positively owned partial acquisition. No retry.
        try:
            n=dest.lstat()
            if (n.st_dev,n.st_ino)==(owned.st_dev,owned.st_ino):dest.unlink()
        except FileNotFoundError:pass
        raise
    finally:os.close(fd)
def parse_groups(raw):
    # ps can report PGID 0 for processes outside a userspace owned session
    # (e.g. kernel tasks). Retain that numeric group, never treat it as owned:
    # our session leader has a strictly positive PID and exact PGID/SID.
    result={};seen=set()
    try:
        for line in raw.decode("ascii").splitlines():
            fields=line.split()
            if len(fields)!=3 or any(re.fullmatch("[0-9]+",v) is None for v in fields):raise Held("sampling-row-held")
            pid,pgid,rss=map(int,fields)
            if pid<=0 or pid in seen:raise Held("sampling-row-held")
            seen.add(pid);result.setdefault(pgid,{})[pid]=rss
        if not seen:raise Held("sampling-row-held")
    except (UnicodeError,ValueError) as error:
        raise Held("sampling-row-held") from error
    return result
def groups(env,timeout=3):
    need(type(timeout) in (int,float) and 0<timeout<=3)
    try:raw,err=fixed_capture(["ps","-o","pid=,pgid=,rss=","-e"],env,2*1024**2,timeout)
    except Exception as error:raise Held("sampling-command-held") from error
    if err:raise Held("sampling-stderr-held")
    return parse_groups(raw)
def cleanup_owned_before_reap(p,env):
    """The unreaped, directly owned child keeps its PID stable. Never signal
    a group after reaping, never infer descendant drain from direct wait.
    Only the exact verified session/group is signaled as a group; uncertain
    ownership is a hold even if the direct PID is killed.
    """
    try:
        if p.pid<=0 or os.getpgid(p.pid)!=p.pid or os.getsid(p.pid)!=p.pid:
            if p.pid>0:os.kill(p.pid,signal.SIGKILL)
            return False
        os.killpg(p.pid,signal.SIGKILL)
    except OSError:
        return False
    deadline=time.monotonic()+5
    try:
        while True:
            left=deadline-time.monotonic()
            if left<=0:return False
            done=os.waitid(os.P_PID,p.pid,os.WEXITED|os.WNOHANG|os.WNOWAIT)
            if done is not None and done.si_pid==p.pid:
                final=groups(env,min(3,left)).get(p.pid,{})
                if set(final)=={p.pid} and time.monotonic()<=deadline:
                    return True
            time.sleep(min(.05,max(0,deadline-time.monotonic())))
    except Exception:
        return False

def owned_capture(argv,root,env,limits):
    """Fixed caller commands only. Parent reads bounded pipes, never spills
    unbounded raw logs or uses RLIMIT_FSIZE on large legal artifacts."""
    # Prepare capture state before spawn: allocation/schema failure must not
    # leave a child outside the owned cleanup try/finally.
    buffers={"stdout":bytearray(),"stderr":bytearray()}
    caps={"stdout":limits["stdoutBytes"],"stderr":limits["stderrBytes"]}
    sel=selectors.DefaultSelector();start=time.monotonic()
    try:p=subprocess.Popen(argv,cwd=REPO,env=env,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,start_new_session=True)
    except Exception as error:
        sel.close();raise Held("process-spawn-held") from error
    peak=0;reason=None;drained=False;cleanup=None;check="pipe-registration-held"
    try:
        try:
            need(p.stdout is not None and p.stderr is not None)
            for name,stream in (("stdout",p.stdout),("stderr",p.stderr)):
                os.set_blocking(stream.fileno(),False);sel.register(stream,selectors.EVENT_READ,name)
            while True:
                if time.monotonic()-start>limits["wallSeconds"]:reason="wall-cap";break
                check="owner-pgid-held";need(p.pid>0 and os.getpgid(p.pid)==p.pid)
                check="owner-sid-held";need(os.getsid(p.pid)==p.pid)
                check="sampling-owner-missing";members=groups(env).get(p.pid,{});need(p.pid in members)
                peak=max(peak,sum(members.values()))
                if peak>limits["sampledRssKiB"]:reason="rss-cap";break
                check="disk-sampling-held"
                if shutil.disk_usage(root).free<limits["reserveBytes"]:reason="disk-reserve";break
                check="pipe-read-held"
                for key,_ in sel.select(.05):
                    try:b=os.read(key.fileobj.fileno(),65536)
                    except BlockingIOError:continue
                    if not b:sel.unregister(key.fileobj);continue
                    name=key.data
                    if len(buffers[name])+len(b)>caps[name]:reason="stream-cap";break
                    buffers[name].extend(b)
                if reason:break
                check="wait-observation-held";done=os.waitid(os.P_PID,p.pid,os.WEXITED|os.WNOHANG|os.WNOWAIT)
                if done is not None and done.si_pid==p.pid and not sel.get_map():
                    check="sampling-final-owner-missing";final=groups(env).get(p.pid,{});need(p.pid in final);peak=max(peak,sum(final.values()))
                    if set(final)!={p.pid}:reason="residual-group";break
                    if peak>limits["sampledRssKiB"] or time.monotonic()-start>limits["wallSeconds"] or shutil.disk_usage(root).free<limits["reserveBytes"]:reason="final-resource-cap";break
                    drained=True;break
        except Held as error:reason=error.reason if error.reason in REASONS else "ownership-or-sampling-held"
        except Exception:reason=check
        except BaseException:reason="capture-interrupted-held"
        finally:
            if not drained:
                try:cleanup="owned-group-drained" if cleanup_owned_before_reap(p,env) else "owned-group-drain-held"
                except BaseException:
                    cleanup="owned-group-drain-held";reason="capture-interrupted-held"
            # Closing a pipe/selector must not prevent the sole direct wait.
            for stream in (sel,p.stdout,p.stderr):
                try:
                    if stream is not None:stream.close()
                except Exception:
                    if reason is None:reason="pipe-read-held"
                except BaseException:reason="capture-interrupted-held"
    finally:
        # This is the sole direct reap attempt. Even a BaseException during
        # sampling, teardown or pipe close must not skip it. No signal after.
        try:rc=p.wait(timeout=5)
        except BaseException as error:
            raise Held("direct-wait-held",None,len(buffers["stdout"]),len(buffers["stderr"]),cleanup=cleanup) from error
    # No receipt on failure; external hosted job teardown remains separate.
    if not drained:
        outcome=reason if reason=="capture-interrupted-held" else ((reason or "ownership-or-sampling-held") if cleanup=="owned-group-drained" else "cleanup-drain-held")
        raise Held(outcome,rc,len(buffers["stdout"]),len(buffers["stderr"]),cleanup=cleanup)
    elapsed=round((time.monotonic()-start)*1000)
    if reason is not None or elapsed>limits["wallSeconds"]*1000 or shutil.disk_usage(root).free<limits["reserveBytes"]:
        raise Held(reason or "final-resource-cap",rc,len(buffers["stdout"]),len(buffers["stderr"]),cleanup="owned-group-drained")
    return rc,bytes(buffers["stdout"]),bytes(buffers["stderr"]),elapsed,peak
WHEN="2026-12-24T00:00:00.000Z"
def current_recipe(env):
    js='import {sourceAuditRecipe} from "./scripts/lib/source-audit-recipe.ts";const i=JSON.parse(process.argv[1]);console.log(JSON.stringify(await sourceAuditRecipe(i,true,true,true,"selected-stream-file/v1","prepared-source-title/v1","sharded-title-report/v2")));'
    raw,err=fixed_capture(["node","--import","tsx","--input-type=module","-e",js,json.dumps(dict(pythonRuntimeVersion=".".join(map(str,sys.version_info[:3])),normalizationUnicodeVersion=unicodedata.unidata_version))],env,65536,30)
    need(not err);return json.loads(raw)
def run_scope(root,source,archive,repo,ref,paths_pin,policy,recipe,env):
    # Only called by invented-only entry until independent actual hosted issue.
    phase("capacity");limits=policy["limits"];capacity(root,policy)
    phase("inventory");inv=root/"inventory.json";emit(inv,inventory_wire(source));s=archive.lstat()
    need(stat.S_ISREG(s.st_mode) and s.st_nlink==1 and archive.resolve()==archive and s.st_size==source["archive"]["byteLength"])
    astamp=stamp(s);title=source["title"];output=root/"output"
    argv=["node","--import","tsx","scripts/audit-source-correction.ts","--inventory",str(inv),"--archive",str(archive),"--data-repo",str(repo),"--accepted-ref",ref,"--generated-at",WHEN,"--all","--title-producer","--literal-candidate-tables","--literal-candidate-ordinary","--accepted-git-batch","--stream-archive-stamp",json.dumps(astamp,separators=(",",":")),"--parse-once-title-witness","--sharded-report","--output",str(output)]
    phase("audit-owned");rc,out,err,elapsed,peak=owned_capture(argv,root,env,limits)
    phase("audit-child-result")
    if rc not in (0,1) or err:raise Held(audit_child_failure(rc,err),rc,len(out),len(err))
    need(stamp(archive.lstat())==astamp)
    phase("audit-summary");summary=json.loads(out)
    need(set(summary)=={"selectedFragmentQualified","operationalFailures","indexSha256","reportSchema"} and type(summary["selectedFragmentQualified"]) is bool and summary["selectedFragmentQualified"]==(rc==0) and summary["operationalFailures"] is False and summary["reportSchema"]=="usct.private-sharded-source-audit/v2")
    phase("index-readback");index=output/"audit-report-v2-index.json";st=index.lstat();need(stat.S_ISREG(st.st_mode) and st.st_nlink==1 and 0<st.st_size<=1024**2)
    raw=index.read_bytes();need(len(raw)==st.st_size and sha(raw)==summary["indexSha256"] and stamp(st)==stamp(index.lstat()))
    expected=dict(root=str(output),indexPin=dict(byteLength=len(raw),sha256=sha(raw)),source=source,recipe=recipe,
       member=dict(**source["member"],crc32=source["selection"]["memberCrc32"]),title=title,edition=source["releaseLabel"],acceptedRef=ref,generatedAt=WHEN,
       acceptedPathCount=paths_pin[0],acceptedPathsSha256=paths_pin[1],archiveStamp=astamp,directExit=rc,ownedGroupDrained=True,wallMs=elapsed,sampledGroupRssKiB=peak)
    phase("postflight-control");control=wire(expected);emit(root/"postflight-control.json",control)
    phase("postflight-owned");rc2,out2,err2,elapsed2,peak2=owned_capture(["node","--import","tsx","scripts/verify-hosted-title-audit.ts",str(root),sha(control)],root,env,limits)
    phase("postflight-child-result")
    if rc2!=0 or err2:raise Held(postflight_child_failure(rc2,err2),rc2,len(out2),len(err2))
    need(stamp(archive.lstat())==astamp)
    phase("postflight-proof");proof=json.loads(out2)
    need(proof["schema"]=="usct.private-hosted-title-diagnostic-readback/v1" and proof["indexPin"]==expected["indexPin"] and proof["directExit"]==rc and proof["ownedGroupDrained"] is True and proof["outerExitObserved"] is False and proof["candidateOnly"] is True and proof["releaseAuthority"] is False)
    # No body, paths, logs or artifacts. The outer workflow conclusion must be
    # independently joined before interpreting this finite public receipt.
    return dict(schema="usct.private-hosted-title-diagnostic-run/v1",inventedOnly=True,recipeSha256=recipe["sha256"],sourceSha256=source["member"]["sha256"],
        acceptedRef=ref,runExit=rc,runWallMs=elapsed,runPeakKiB=peak,postflightExit=rc2,postflightWallMs=elapsed2,postflightPeakKiB=peak2,runStdoutSha256=sha(out),postflightStdoutSha256=sha(out2),proof=proof,outerExitObserved=False,releaseAuthority=False)
def invented(policy):
    phase("fixture-root");root=P(tempfile.mkdtemp(prefix="civic-hosted-title-invented-",dir="/tmp"));env=clean_env()
    try:
        phase("fixture-xml-zip");title="18";sections="".join(f'<section identifier="/us/usc/t18/s{i}"><num>{i}.</num><heading>Invented heading</heading><content>Invented body.</content></section>' for i in range(1,102))
        xml=('<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"><meta><docPublicationName>Online@120-1</docPublicationName></meta><main><title identifier="/us/usc/t18"><num>18</num><chapter identifier="/us/usc/t18/ch1"><num>1</num>'+sections+'<section identifier="/us/usc/t18/s102-103"><num>102-103.</num><content>Invented grouped held.</content></section></chapter></title></main></uscDoc>').encode()
        buf=io.BytesIO()
        with zipfile.ZipFile(buf,"w",compression=zipfile.ZIP_DEFLATED) as z:
            z.writestr("usc18.xml",xml);z.writestr("usc54.xml",b"invented control")
        z=buf.getvalue()
        # Exact same acquisition sink, injected invented bytes, never network.
        archive=root/"aggregate.zip"
        phase("fixture-archive");archive_capture=acquire_pinned(root,"aggregate.zip",dict(url=policy["archive"]["url"],bytes=len(z),sha256=sha(z)),InventedOpener(z))
        listing=b"invented listing"
        phase("fixture-listing");listing_capture=acquire_pinned(root,"listing.html",dict(url=policy["listing"]["url"],bytes=len(listing),sha256=sha(listing)),InventedOpener(listing))
        need(archive_capture["readbackVerified"] and listing_capture["readbackVerified"])
        source=dict(schemaVersion="usct.retained-source-inventory/v2",title=title,releaseLabel="PL 120-1",
           archive=dict(url="https://uscode.house.gov/download/releasepoints/us/pl/120/1/xml_uscAll@120-1.zip",sha256=sha(z),byteLength=len(z)),
           member=dict(name="usc18.xml",sha256=sha(xml),byteLength=len(xml)),listing=dict(url="https://uscode.house.gov/download.html",sha256=sha(b"invented listing"),byteLength=16),selection=dict(archiveEntries=2,memberCrc32=f"{zlib.crc32(xml):08x}"))
        repo=root/"data";repo.mkdir(mode=0o700)
        def git(*args):return fixed_capture(["git","-C",str(repo),*args],env,65536,10)[0]
        phase("fixture-git-init");git("init","--quiet")
        phase("fixture-git-write")
        paths=["statutes/title-18/chapter-1/section-1.md","statutes/title-18/chapter-1/section-101.md"]
        for p in paths:
            dst=repo/p;dst.parent.mkdir(parents=True,exist_ok=True);dst.write_text("---\ncurrent_through: PL 120-1\n---\n# Invented heading\n\nInvented body.\n")
        phase("fixture-git-commit");git("add",".");git("-c","user.name=Fixture","-c","user.email=fixture@example.invalid","-c","commit.gpgsign=false","commit","--quiet","-m","invented")
        phase("fixture-git-ref");ref=git("rev-parse","HEAD").decode().strip()
        phase("recipe");recipe=current_recipe(env)
        result=run_scope(root,source,archive,repo,ref,(len(paths),sha(json.dumps(sorted(paths),separators=(",",":")).encode())),policy,recipe,env)
        phase("fixture-counts");need(result["proof"]["counts"]["canonical"]==101 and result["proof"]["counts"]["identityHeld"]==1)
    except Exception:
        # Preserve the primary finite phase even if cleanup also fails.
        prior_phase=_phase
        try:shutil.rmtree(root)
        except Exception:pass
        phase(prior_phase)
        raise
    phase("fixture-cleanup")
    shutil.rmtree(root)
    phase("receipt");print(json.dumps(result,separators=(",",":")))
def main():
    phase("policy");policy=validate_policy((REPO/"scripts/python/private_hosted_title_audit_policy.json").read_bytes())
    phase("scope");need(sys.argv[1:]==["--invented"] and policy["actualRunAuthorized"] is False)
    invented(policy)
if __name__=="__main__":
    try:main()
    except Exception as error:
        print(json.dumps(failure_receipt(error),separators=(",",":"),sort_keys=True),file=sys.stderr)
        sys.exit(1)
