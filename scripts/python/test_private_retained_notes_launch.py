"""Invented launch-contract tests. No publisher or actual namespace invocation."""
import os
import json
from pathlib import Path
import sys
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from private_restored_batch_runner import exact_dir, ident, leaf, sha, wire, memfd, ns, obj
from private_retained_notes_launch import CODE, capture_exit, scope_join, check_claim, reserve_once, code_snapshot, unpack, parent_attempt, consume_live, child
from private_retained_notes_registry import reserve
import test_private_neutral_notes_batch as fixtures
import test_private_retained_notes_registry as ledger
from test_private_retained_notes_registry import approval
from regular_ordered_census import read_roster
from private_restored_batch_runner import stamp
import test_private_retained_frame_pins as frame_fixture


class Launch(unittest.TestCase):
    def fixture(self, root):
        c, _, stage, _, _ = fixtures.Batch().prepare(root,"independent-et",fixtures.mixed_fixture)
        raw = (stage/"roster.ndjson").read_bytes()
        rows = read_roster(raw,sha(raw))
        import json
        scopes=json.loads((stage/"scopes.json").read_bytes())["scopes"]
        owners=[dict(ownerOrdinal=s["ownerOrdinal"],owner=s["owner"],coordinateSha256=rows[s["ownerOrdinal"]][6])
                for s,_ in scopes]
        a=approval("independent-et",owners) | dict(memberSha256=scopes[0][0]["memberSha256"],
             stageControlSha256=sha(wire(c)),rosterSha256=sha(raw))
        return c,a

    def test_join_and_reserved_once(self):
        with tempfile.TemporaryDirectory() as tmp:
            c,a=self.fixture(Path(tmp))
            scope_join(wire(c),sha(wire(c)),wire(a),sha(wire(a)))
            for changed in (a|{"owners":a["owners"][:-1]}, a|{"stageControlSha256":"f"*64},
                            a|{"owners":[a["owners"][0]|{"coordinateSha256":"9"*64}]+a["owners"][1:]}):
                with self.assertRaises(ValueError):scope_join(wire(c),sha(wire(c)),wire(changed),sha(wire(changed)))
            reg=ledger.TestRegistry();reg.setUp();self.addCleanup(reg.doCleanups)
            cid,body=reserve_once(wire(c),sha(wire(c)),wire(a),sha(wire(a)),reg.kw)
            self.assertEqual(sha(body),cid)
            self.assertEqual(check_claim(reg.kw,cid,body)[0],body)
            with self.assertRaises(ValueError):reserve_once(wire(c),sha(wire(c)),wire(a),sha(wire(a)),reg.kw)

    def orphan_packet(self, root, reg):
        c,a=self.fixture(root)
        cid,body=reserve_once(wire(c),sha(wire(c)),wire(a),sha(wire(a)),reg.kw)
        capture=root/"capture";capture.mkdir(mode=0o700)
        deployment=dict(schema="usct.private-retained-notes-launch/v1",controlSha256=sha(wire(c)),
            approvalSha256=sha(wire(a)),registry=reg.kw,code={},capture=[str(capture),ident(capture.lstat())],
            python=sys.executable,pythonSha256="1"*64,unshare="/invented/unshare",unshareSha256="2"*64,
            runtimeReviewSha256="3"*64)
        packet=dict(deployment=deployment,deploymentSha256=sha(wire(deployment)),control=c,approval=a,
                    claim=obj(body),claimSha256=cid,hostNS=ns())
        return capture,packet

    def test_orphan_claim_cannot_adopt_empty_stage(self):
        with tempfile.TemporaryDirectory() as tmp:
            reg=ledger.TestRegistry();reg.setUp();self.addCleanup(reg.doCleanups)
            capture,packet=self.orphan_packet(Path(tmp),reg)
            packet.update(parentAttemptSha256="a"*64,continuations={"wrapper":"b"*64,"worker":"c"*64})
            fd=memfd("invented-orphan",wire(packet))
            try:
                with self.assertRaises(ValueError):unpack(fd)
                self.assertEqual(list(capture.iterdir()),[])
            finally:os.close(fd)

    def test_live_commitment_wrong_token_dead_writer_and_one_shot(self):
        with tempfile.TemporaryDirectory() as tmp:
            reg=ledger.TestRegistry();reg.setUp();self.addCleanup(reg.doCleanups)
            capture,packet=self.orphan_packet(Path(tmp),reg)
            tokens={k:os.urandom(32) for k in ("wrapper","worker")}
            attempt=wire(parent_attempt(packet["deploymentSha256"],packet["claimSha256"],packet["hostNS"],
                                        {k:sha(v) for k,v in tokens.items()}))
            path=capture/"attempt.json";path.write_bytes(attempt);path.chmod(0o400)
            packet.update(parentAttemptSha256=sha(attempt),continuations={k:v.hex() for k,v in tokens.items()})
            altered=packet|{"continuations":packet["continuations"]|{"worker":os.urandom(32).hex()}}
            fd=memfd("invented-reconstructed",wire(altered))
            try:
                with self.assertRaises(ValueError):unpack(fd)
            finally:os.close(fd)
            fd=memfd("invented-original",wire(packet))
            try:unpack(fd)
            finally:os.close(fd)
            for defect in ("wrong","dead","repeated","paired"):
                rd,wr=os.pipe2(os.O_CLOEXEC)
                try:
                    os.write(wr,tokens["worker"] if defect=="wrong" else tokens["wrapper"])
                    if defect=="dead":os.close(wr);wr=-1
                    if defect in ("wrong","dead"):
                        with self.assertRaises(ValueError):consume_live(rd,tokens["wrapper"])
                        rd=-1
                    else:
                        duplicate=os.dup(rd)
                        consume_live(rd,tokens["wrapper"]);rd=-1
                        with self.assertRaises(BlockingIOError):consume_live(duplicate,tokens["wrapper"])
                finally:
                    if rd>=0:os.close(rd)
                    if wr>=0:os.close(wr)

    def test_worker_direct_reconstruction_refused_before_observer(self):
        # Namespace/closure checks are replaced only in this narrow negative;
        # the actual immutable claim, parent attempt and FIFO checks are real.
        for defect in ("wrong","dead","consumed"):
            with self.subTest(defect=defect),tempfile.TemporaryDirectory() as tmp:
                reg=ledger.TestRegistry();reg.setUp();self.addCleanup(reg.doCleanups)
                capture,packet=self.orphan_packet(Path(tmp),reg)
                code=Path(__file__).resolve().parent
                packet["deployment"]["code"]={"directory":[str(code),ident(code.lstat())]}
                packet["deploymentSha256"]=sha(wire(packet["deployment"]))
                tokens={k:os.urandom(32) for k in ("wrapper","worker")}
                attempt=wire(parent_attempt(packet["deploymentSha256"],packet["claimSha256"],packet["hostNS"],
                                            {k:sha(v) for k,v in tokens.items()}))
                path=capture/"attempt.json";path.write_bytes(attempt);path.chmod(0o400)
                inner=["net:[1]","pid:[2]"]
                path=capture/"namespace.json"
                path.write_bytes(wire(dict(hostNS=packet["hostNS"],innerNS=inner,claimSha256=packet["claimSha256"])))
                path.chmod(0o400)
                packet.update(parentAttemptSha256=sha(attempt),continuations={k:v.hex() for k,v in tokens.items()})
                fd=memfd("invented-direct",wire(packet));rd,wr=os.pipe2(os.O_CLOEXEC)
                try:
                    os.write(wr,os.urandom(32) if defect=="wrong" else tokens["worker"])
                    if defect=="dead":os.close(wr);wr=-1
                    if defect=="consumed":consume_live(os.dup(rd),tokens["worker"])
                    with patch("private_retained_notes_launch.code_snapshot",return_value={}), \
                         patch("private_retained_notes_launch.runtime",return_value=[]), \
                         patch("private_retained_notes_launch.ns",return_value=inner), \
                         patch("private_retained_notes_launch.os.getpid",return_value=3), \
                         patch("private_retained_notes_launch.run_batch") as observer:
                        with self.assertRaises((ValueError,BlockingIOError)):child("worker",fd,rd)
                        rd=-1
                        observer.assert_not_called()
                    self.assertEqual(list(Path(packet["control"]["output"][0]).iterdir()),[])
                finally:
                    if rd>=0:os.close(rd)
                    if wr>=0:os.close(wr)
                    os.close(fd)

    def test_candidate_only_supported_scope_and_prior_dependency(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            c,_,stage,_,_=fixtures.Batch().prepare(root,"candidate-frame",fixtures.mixed_fixture)
            raw=(stage/"roster.ndjson").read_bytes();rows=read_roster(raw,sha(raw))
            scopes=json.loads((stage/"scopes.json").read_bytes())["scopes"]
            owners=[dict(ownerOrdinal=x["ownerOrdinal"],owner=x["owner"],coordinateSha256=rows[x["ownerOrdinal"]][6])
                    for x,_ in scopes]
            expected=(stage/"expected.json").read_bytes();receipt=(stage/"et-receipt.json").read_bytes()
            prior=approval("independent-et",owners) | dict(memberSha256=scopes[0][0]["memberSha256"],
                 stageControlSha256=json.loads(receipt)["controlSha256"],rosterSha256=sha(raw))
            reg=ledger.TestRegistry();reg.setUp();self.addCleanup(reg.doCleanups)
            k,_=reg.claim(prior)
            t=reg.finish(k,owners=owners[:2],result=sha(expected),receipt=sha(receipt))
            dep=reg.dep(k,t)|dict(expectedResultSha256=sha(expected),reviewedEtReceiptSha256=sha(receipt))
            a=approval("candidate-frame",owners[:2],dep) | dict(memberSha256=prior["memberSha256"],
                  stageControlSha256=sha(wire(c)),rosterSha256=sha(raw))
            scope_join(wire(c),sha(wire(c)),wire(a),sha(wire(a)))
            for bad in (a|{"owners":owners},a|{"owners":owners[1:2]},
                        a|{"dependency":dep|{"expectedResultSha256":"9"*64}}):
                with self.assertRaises(ValueError):scope_join(wire(c),sha(wire(c)),wire(bad),sha(wire(bad)))
            cid,body=reserve_once(wire(c),sha(wire(c)),wire(a),sha(wire(a)),reg.kw)
            self.assertEqual(check_claim(reg.kw,cid,body)[0],body)

    def test_exact_code_closure(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);pins={}
            for n in CODE:
                raw=Path(__file__).with_name(n).read_bytes()
                path=root/n;path.write_bytes(raw);path.chmod(0o400)
                pins[n]=[len(raw),sha(raw)]
            control=dict(directory=[str(root),ident(root.lstat())],files=pins)
            self.assertEqual(set(code_snapshot(control)),CODE)
            (root/"extra.py").write_text("invented")
            with self.assertRaises(ValueError):code_snapshot(control)
            (root/"extra.py").unlink()
            path=root/"private_neutral_notes_batch.py";path.chmod(0o600);path.write_bytes(b"changed");path.chmod(0o400)
            with self.assertRaises(ValueError):code_snapshot(control)

    def test_fixed_child_cli_rejects_missing_sealed_packet(self):
        import subprocess
        script=str(Path(__file__).with_name("private_retained_notes_launch.py"))
        for args in (("worker","9999","9998"),("wrapper","9999","9998","9997"),("arbitrary","0","1")):
            result=subprocess.run([sys.executable,"-ISBO",script,*args],capture_output=True,timeout=2)
            self.assertEqual((result.returncode,result.stdout,result.stderr),(31,b"",b""))

    def test_owned_process_exit_before_stream_check(self):
        for program, success in (("raise SystemExit(0)", True),("raise SystemExit(7)",False),
                                 ("print('invented opaque failure')",False),("import sys;sys.stderr.write('invented opaque failure')",False)):
            with self.subTest(program=program),tempfile.TemporaryDirectory() as tmp:
                path=Path(tmp);fd=exact_dir(tmp,ident(path.lstat()))
                try:
                    result=capture_exit(fd,"worker",[sys.executable,"-ISBO","-c",program],(),2)
                    self.assertEqual(result["success"],success)
                    raw,_=leaf(fd,"worker-exit.json",4096)
                    self.assertNotIn(b"invented opaque failure",raw)
                    self.assertTrue((path/"worker-streams.json").is_file())
                    self.assertNotIn(b"invented opaque failure",(path/"worker-streams.json").read_bytes())
                finally:os.close(fd)

    def test_owned_process_deadline(self):
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp);fd=exact_dir(tmp,ident(path.lstat()))
            try:
                result=capture_exit(fd,"worker",[sys.executable,"-ISBO","-c","import time;time.sleep(5)"],(),0.05)
                self.assertFalse(result["success"])
                self.assertEqual(result["exit"]["disposition"],"deadline-held")
                raw,_=leaf(fd,"worker-exit.json",4096)
                self.assertEqual(json.loads(raw),result["exit"])
            finally:os.close(fd)


    def test_optional_ready_poll_keeps_owned_true_exit(self):
        # Portable invented pipe checkpoint only. Actual independent
        # PID1/net observation is an opt-in managed fixture, not CI proof.
        from private_restored_batch_runner import process
        for reject in (False, True):
            with self.subTest(reject=reject):
                rd,wr=os.pipe2(os.O_CLOEXEC)
                out,err=memfd("ready-test-out"),memfd("ready-test-err")
                observed=[]
                def poll(pid,until,stopped):
                    self.assertGreater(pid,0)
                    self.assertFalse(stopped())
                    if not observed:
                        observed.append(pid)
                        if reject:raise ValueError("invented readiness held")
                        self.assertEqual(os.write(wr,b"R"),1)
                try:
                    program="import os,sys;raise SystemExit(0 if os.read(int(sys.argv[1]),1)==b'R' else 31)"
                    result=process([sys.executable,"-ISBO","-c",program,str(rd)],(rd,),out,err,2,_ready_poll=poll)
                    self.assertEqual(len(observed),1)
                    self.assertEqual(result,{"returncode":-9,"disposition":"readiness-held"} if reject else
                                     {"returncode":0,"disposition":"returned"})
                    self.assertEqual((os.fstat(out).st_size,os.fstat(err).st_size),(0,0))
                    with self.assertRaises(ChildProcessError):os.waitpid(observed[0],os.WNOHANG)
                finally:
                    for fd in (rd,wr,out,err):os.close(fd)

def frame_controls(root,defect=None):
    source,kw,rows,want=frame_fixture.fixture()
    if defect in ("tree-or-roster","selected-frame"):
        import zlib
        source=source.replace(b"Invented 1",b"<broken>" if defect=="tree-or-roster" else b"x"*66000,1)
        member=sha(source);crc=f"{zlib.crc32(source):08x}"
        c=json.loads(kw["census_raw"]);c.update(memberSha256=member,memberBytes=len(source),memberCrc32=crc)
        kw["census_raw"]=frame_fixture.canon(c)
        w=json.loads(kw["witness_raw"]);w.update(memberSha256=member,censusSha256=sha(kw["census_raw"]))
        kw["witness_raw"]=frame_fixture.canon(w)
        p=json.loads(kw["selection_raw"]);p.update(memberSha256=member,memberBytes=len(source),memberCrc32=crc)
        kw["selection_raw"]=frame_fixture.canon(p)
    path=root/"invented.xml";path.write_bytes(source);path.chmod(0o400)
    stage=root/"inputs";stage.mkdir(mode=0o700)
    out=root/"output";out.mkdir(mode=0o700)
    files={}
    for n,b in (("selection.json",kw["selection_raw"]),("roster.ndjson",kw["roster_raw"]),
                ("census.json",kw["census_raw"]),("coordinate-witness.json",kw["witness_raw"])):
        v=stage/n;v.write_bytes(b);v.chmod(0o400);files[n]=[len(b),sha(b)]
    c=dict(schema="usct.private-retained-frame-pins-control/v1",mode="frame-pins",
           source=[str(path),stamp(path.lstat())],inputs=[str(stage),ident(stage.lstat())],
           output=[str(out),ident(out.lstat())],files=files)
    owners=[dict(ownerOrdinal=r["ordinal"],owner=r["owner"],coordinateSha256=r["coordinateSha256"]) for r in rows]
    a=approval("frame-pins",owners)|dict(member="usc54.xml",memberSha256=sha(source),
          stageControlSha256=sha(wire(c)),rosterSha256=sha(kw["roster_raw"]),coordinateWitnessSha256=sha(kw["witness_raw"]))
    return c,a,want


class FrameLaunch(unittest.TestCase):
    def test_join_and_conflict(self):
        with tempfile.TemporaryDirectory() as tmp:
            c,a,_=frame_controls(Path(tmp));reg=ledger.TestRegistry();reg.setUp()
            try:
                scope_join(wire(c),sha(wire(c)),wire(a),sha(wire(a)))
                for key in ("coordinateWitnessSha256","rosterSha256"):
                    changed=a|{key:"0"*64}
                    with self.assertRaises(ValueError):scope_join(wire(c),sha(wire(c)),wire(changed),sha(wire(changed)))
                reserve_once(wire(c),sha(wire(c)),wire(a),sha(wire(a)),reg.kw)
                with self.assertRaises(ValueError):reserve_once(wire(c),sha(wire(c)),wire(a),sha(wire(a)),reg.kw)
            finally:reg.doCleanups()

    def test_invented_finite_held_receipt(self):
        import private_retained_notes_launch as launch
        for phase in ("tree-or-roster","selected-frame","scope-bridge"):
            with self.subTest(phase=phase),tempfile.TemporaryDirectory() as tmp:
                c,a,_=frame_controls(Path(tmp),phase)
                ctx=patch.object(launch,"frame_output",side_effect=ValueError("private synthetic message")) if phase=="scope-bridge" else patch.object(launch,"frame_output",wraps=launch.frame_output)
                with ctx,self.assertRaises(ValueError):launch.frame_worker(c,a,sha(wire(c)))
                out=Path(c["output"][0]);attempt=(out/"attempt.json").read_bytes()
                self.assertEqual(set(x.name for x in out.iterdir()),{"attempt.json","held.json"})
                expected=dict(schema="usct.private-retained-frame-pins-held/v1",mode="frame-pins",
                              controlSha256=sha(wire(c)),attemptSha256=sha(attempt),phase=phase,
                              candidateOnly=True,**launch.FLAGS)
                self.assertEqual((out/"held.json").read_bytes(),wire(expected))
    def test_invented_success_has_unchanged_scope_and_receipt(self):
        import private_retained_notes_launch as launch
        with tempfile.TemporaryDirectory() as tmp:
            c,a,want=frame_controls(Path(tmp))
            launch.frame_worker(c,a,sha(wire(c)))
            out=Path(c["output"][0])
            self.assertEqual(set(x.name for x in out.iterdir()),{"attempt.json","receipt.json","scopes.json"})
            self.assertEqual((out/"scopes.json").read_bytes(),want)


def physical_invented_namespace(mode="independent-et"):
    """Explicit opt-in namespace fixture, not a portable hosted CI test."""
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp);reg=ledger.TestRegistry();reg.setUp()
        try:
            if mode=="independent-et":
                c,a=Launch().fixture(root)
            elif mode=="candidate-frame":
                c,_,stage,_,_=fixtures.Batch().prepare(root,mode,fixtures.mixed_fixture)
                roster=(stage/"roster.ndjson").read_bytes();rows=read_roster(roster,sha(roster))
                scopes=json.loads((stage/"scopes.json").read_bytes())["scopes"]
                owners=[dict(ownerOrdinal=x["ownerOrdinal"],owner=x["owner"],coordinateSha256=rows[x["ownerOrdinal"]][6])
                        for x,_ in scopes]
                expected=(stage/"expected.json").read_bytes();receipt=(stage/"et-receipt.json").read_bytes()
                prior=approval("independent-et",owners)|dict(memberSha256=scopes[0][0]["memberSha256"],
                        stageControlSha256=json.loads(receipt)["controlSha256"],rosterSha256=sha(roster))
                k,_=reg.claim(prior)
                t=reg.finish(k,owners=owners[:2],result=sha(expected),receipt=sha(receipt))
                dependency=reg.dep(k,t)|dict(expectedResultSha256=sha(expected),reviewedEtReceiptSha256=sha(receipt))
                a=approval(mode,owners[:2],dependency)|dict(memberSha256=prior["memberSha256"],
                      stageControlSha256=sha(wire(c)),rosterSha256=sha(roster))
            elif mode in ("frame-pins","frame-pins-held"):
                c,a,want=frame_controls(root,"selected-frame" if mode=="frame-pins-held" else None)
            else:raise ValueError("invented mode held")
            code=root/"code";code.mkdir(mode=0o700);pins={}
            for n in CODE:
                raw=Path(__file__).with_name(n).read_bytes()
                path=code/n;path.write_bytes(raw);path.chmod(0o400)
                pins[n]=[len(raw),sha(raw)]
            capture=root/"capture";capture.mkdir(mode=0o700);request=root/"request";request.mkdir(mode=0o700)
            python=os.path.realpath(sys.executable);unshare="/usr/bin/unshare"
            p=dict(schema="usct.private-retained-notes-launch/v1",controlSha256=sha(wire(c)),
                   approvalSha256=sha(wire(a)),registry=reg.kw,code=dict(directory=[str(code),ident(code.lstat())],files=pins),
                   capture=[str(capture),ident(capture.lstat())],python=python,pythonSha256=sha(Path(python).read_bytes()),
                   unshare=unshare,unshareSha256=sha(Path(unshare).read_bytes()),runtimeReviewSha256="3"*64)
            for n,raw in (("deployment",wire(p)),("control",wire(c)),("approval",wire(a))):
                path=request/n;path.write_bytes(raw);path.chmod(0o400)
            # Test-only fixed parent entry. The maintained launch() has no test/fallback mode.
            program=("import sys;from pathlib import Path;sys.path.insert(0,sys.argv[1]);"
                     "from private_retained_notes_launch import launch;"
                     "r=Path(sys.argv[2]);launch((r/'deployment').read_bytes(),sys.argv[3],"
                     "(r/'control').read_bytes(),(r/'approval').read_bytes())")
            result=subprocess.run([python,"-ISBO","-c",program,str(code),str(request),sha(wire(p))],
                                  capture_output=True,timeout=35)
            if mode=="frame-pins-held":
                payload=Path(c["output"][0])
                if result.returncode==0 or set(x.name for x in payload.iterdir())!={"attempt.json","held.json"} or (capture/"candidate.json").exists():
                    raise ValueError("invented physical failure not held")
                if json.loads((payload/"held.json").read_bytes())["phase"]!="selected-frame":raise ValueError("invented phase held")
                empty=sha(b"")
                for role in ("worker","wrapper"):
                    if json.loads((capture/(role+"-exit.json")).read_bytes())!={"returncode":31,"disposition":"returned"}:raise ValueError("invented true exit held")
                    if json.loads((capture/(role+"-streams.json")).read_bytes())!={k:dict(bytes=0,sha256=empty) for k in ("stdout","stderr")}:raise ValueError("invented stream held")
                before={str(x):sha(x.read_bytes()) for d in (capture,payload) for x in d.iterdir()}
                names_before=reg.names()
                repeated=subprocess.run([python,"-ISBO","-c",program,str(code),str(request),sha(wire(p))],
                                        capture_output=True,timeout=35)
                after={str(x):sha(x.read_bytes()) for d in (capture,payload) for x in d.iterdir()}
                if repeated.returncode==0 or before!=after or names_before!=reg.names():raise ValueError("invented replay held")
                print(json.dumps(dict(mode=mode,workerExit=31,wrapperExit=31,outerExit=result.returncode,repeatHeld=True,phase="selected-frame")))
                return
            if result.returncode!=0 or result.stdout or result.stderr:
                # No raw stdout/stderr or private payload disclosure on failure.
                raise RuntimeError("invented namespace launch held: returncode="+str(result.returncode)+
                                   " stdoutBytes="+str(len(result.stdout))+" stderrBytes="+str(len(result.stderr))+
                                   " capture="+str(sorted(x.name for x in capture.iterdir())))
            terminal=json.loads((capture/"candidate.json").read_bytes())
            if terminal["candidateOnly"] is not True:raise ValueError("invented candidate held")
            for role in ("worker","wrapper"):
                if json.loads((capture/(role+"-exit.json")).read_bytes())!={"returncode":0,"disposition":"returned"}:raise ValueError("invented exit held")
                if not all(v["bytes"]==0 for v in json.loads((capture/(role+"-streams.json")).read_bytes()).values()):raise ValueError("invented stream held")
            attempt=json.loads((capture/"attempt.json").read_bytes())
            if set(attempt["continuationSha256"])!={"worker","wrapper"}:raise ValueError("invented attempt held")
            if not all(len(x)==64 for x in attempt["continuationSha256"].values()):raise ValueError("invented commitment held")
            # Attempting the same invented deployment again must not adopt its
            # durable claim or change any of the first launch's outputs.
            payload=Path(c["output"][0])
            if mode=="frame-pins" and ((payload/"scopes.json").read_bytes()!=want or
                    set(x.name for x in payload.iterdir())!={"attempt.json","receipt.json","scopes.json"}):
                raise ValueError("invented scope bytes held")
            before={str(x):sha(x.read_bytes()) for d in (capture,payload) for x in d.iterdir()}
            names_before=reg.names()
            repeated=subprocess.run([python,"-ISBO","-c",program,str(code),str(request),sha(wire(p))],
                                    capture_output=True,timeout=35)
            after={str(x):sha(x.read_bytes()) for d in (capture,payload) for x in d.iterdir()}
            if repeated.returncode==0 or before!=after or names_before!=reg.names():
                raise ValueError("invented repeat not held")
            print(json.dumps(dict(mode=mode,candidateOnly=True,workerExit=0,wrapperExit=0,stdoutBytes=0,stderrBytes=0,repeatHeld=True,
                                  terminalSha256=sha((capture/"candidate.json").read_bytes()))))
        finally:reg.doCleanups()


if __name__=="__main__":unittest.main()
