"""Physical invented-only end-to-end replacement transport fixture, opt-in."""
import base64
import fcntl
import json
import os
from pathlib import Path
import select
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import private_restored_batch_runner as actor
import private_restored_member_registry as registry
import private_restored_documentary_recovery as documentary
import private_restored_replacement_scan as scan
import private_restored_replacement_runner as runner
from test_private_restored_replacement_measurement import controls,PAYLOAD


def put(path,raw,mode=0o400):
    fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,mode)
    with os.fdopen(fd,'wb') as f:f.write(raw);f.flush();os.fsync(f.fileno())


def encoded(evidence):
    result=dict(evidence)
    for key in ('review_raw','intent_raw','approval_raw'):
        result[key]=base64.b64encode(evidence[key]).decode('ascii')
    result['inputs']={k:base64.b64encode(v).decode('ascii') for k,v in evidence['inputs'].items()}
    return runner.wire(result)


class PhysicalInvented:
    def prepare(self,root,wrong_recipe=False):
        # Independent fixture construction only. The actor, not this fixture,
        # must reserve the actual synthetic claim under the real held lock.
        for n in ('code','registry','output'):(root/n).mkdir(mode=0o700)
        src=Path(runner.__file__).resolve().parent
        for name,pin in runner.CODE_PINS.items():
            raw=(src/name).read_bytes()
            self.assertEqual((len(raw),runner.sha(raw)),pin)
            put(root/'code'/name,raw)
        runner_raw=Path(runner.__file__).read_bytes()
        put(root/'code'/'private_restored_replacement_runner.py',runner_raw)
        put(root/'registry'/'registry.lock',b'',0o600)
        args=controls(root/'invented.zip')
        evidence=args['evidence'];inputs=evidence['inputs']
        recipe=runner.recipe({'private_restored_replacement_runner.py':(runner_raw,None)})
        if wrong_recipe:
            altered=runner.obj(recipe);altered['runnerSha256']='c'*64;recipe=runner.wire(altered)
        inputs['newRecipe']=recipe
        r=registry.parse(evidence['review_raw'])
        r['pins']['newRecipe']=r['newRecipeSha256']=registry.digest(recipe)
        evidence['review_raw']=registry.wire(r);evidence['review_sha256']=registry.digest(evidence['review_raw'])
        prop=documentary.documentary_recovery(review_raw=evidence['review_raw'],review_sha256=evidence['review_sha256'],inputs=inputs)
        p=registry.parse(prop);evidence['proposalSha256']=registry.digest(prop)
        intent=dict(schema=scan.INTENT,proposalSha256=evidence['proposalSha256'],replacementKey=p['replacementKey'],
            legacyMemberKey=p['legacyMemberKey'],executableRecipeSha256=p['executableRecipeSha256'],source=p['source'],
            custodySha256=p['custodySha256'],restrictionSha256=p['restrictionSha256'],authority=False)
        evidence['intent_raw']=registry.wire(intent);evidence['intent_sha256']=registry.digest(evidence['intent_raw'])
        regid=registry.identity((root/'registry').lstat());lockstamp=registry.stamp((root/'registry'/'registry.lock').lstat())
        approval=dict(schema=scan.APPROVAL,intentSha256=evidence['intent_sha256'],proposalSha256=evidence['proposalSha256'],
            registryPath=str(root/'registry'),registryIdentity=regid,lockStamp=lockstamp,occupiedLegacyKeys=[],occupiedReplacementKeys=[],
            independentApprovalSha256='a'*64,decision='reserve-once')
        evidence['approval_raw']=registry.wire(approval);evidence['approval_sha256']=registry.digest(evidence['approval_raw'])
        ev=encoded(evidence);put(root/'evidence.json',ev)
        reviews=runner.wire({});put(root/'registry-reviews.json',reviews)
        py=runner.PYTHON;un=runner.UNSHARE
        control=dict(schema=runner.APPROVAL,profile='invented',inventedOnly=True,inventedRunAuthorized=True,actualRunAuthorized=False,
            rootPath=str(root),rootIdentity=actor.ident(root.lstat()),codeIdentity=actor.ident((root/'code').lstat()),
            registryPath=str(root/'registry'),registryIdentity=regid,lockStamp=lockstamp,archivePath=str(root/'invented.zip'),
            custodySha256=p['custodySha256'],source=p['source'],outputIdentity=actor.ident((root/'output').lstat()),
            evidencePin=[len(ev),runner.sha(ev),actor.stamp((root/'evidence.json').lstat())],
            registryReviewsPin=[len(reviews),runner.sha(reviews),actor.stamp((root/'registry-reviews.json').lstat())],
            recipeSha256=runner.sha(recipe),runnerSha256=runner.sha(runner_raw),
            python=py,pythonSha256=runner.sha(Path(py).read_bytes()),unshare=un,unshareSha256=runner.sha(Path(un).read_bytes()),
            independentReviewSha256='d'*64)
        raw=runner.wire(control);put(root/'external-approval.json',raw)
        return p,evidence,runner.sha(raw)

    def call(self,root,approval_pin):
        out,err=actor.memfd('invented-test-parent-out'),actor.memfd('invented-test-parent-err')
        try:
            result=actor.process([runner.PYTHON,'-ISBO',str(root/'code'/'private_restored_replacement_runner.py'),
                'parent-invented',str(root/'external-approval.json'),approval_pin],(),out,err,45)
            self.assertEqual((os.fstat(out).st_size,os.fstat(err).st_size),(0,0))
            return result
        finally:os.close(out);os.close(err)

    def test_invented_replacement_parent_worker_claim_and_owned_teardown(self):
        with tempfile.TemporaryDirectory(prefix='civic-restored-replacement-invented-',dir='/tmp') as d:
            root=Path(d);p,evidence,control=self.prepare(root)
            result=self.call(root,control)
            self.assertEqual(result,runner.SUCCESS)
            out=root/'output'
            names={'attempt.json','namespace-ready.json','worker-start.json','worker-exit.json','wrapper-exit.json',
                   'namespace-teardown.json','worker-receipt.json','transport-terminal.json'}
            self.assertEqual({n.name for n in out.iterdir()},names)
            raw={n:(out/n).read_bytes() for n in names}
            records={n:actor.obj(b) for n,b in raw.items()}
            claim=root/'registry'/('replacement-'+p['replacementKey']+'.claim')
            self.assertEqual({n.name for n in (root/'registry').iterdir()},{'registry.lock',claim.name})
            claim_raw=claim.read_bytes();claim_sha=runner.sha(claim_raw);record=registry.parse(claim_raw)
            expected,_=scan.reviewed_claim(evidence,record['hostNS'],str(root/'registry'),
                registry.identity((root/'registry').lstat()),registry.stamp((root/'registry'/'registry.lock').lstat()))
            self.assertEqual(claim_raw,registry.wire(expected))
            receipt=records['worker-receipt.json'];terminal=records['transport-terminal.json'];dead=records['namespace-teardown.json']
            self.assertEqual(receipt['memberSha256'],runner.sha(PAYLOAD))
            self.assertEqual(receipt['registryCommitSha256'],claim_sha)
            self.assertEqual(receipt['replacementKey'],p['replacementKey'])
            self.assertTrue(receipt['originalMemberEofVerified'])
            self.assertFalse(receipt['workerExitObserved'] or receipt['outerExitObserved'])
            self.assertEqual(terminal['transactionSha256'],claim_sha)
            self.assertEqual(terminal['workerReceiptSha256'],runner.sha(raw['worker-receipt.json']))
            self.assertEqual(terminal['workerStartSha256'],runner.sha(raw['worker-start.json']))
            self.assertEqual(records['worker-start.json']['gateTokenSha256'],records['attempt.json']['gateTokenSha256'])
            self.assertEqual(records['worker-start.json']['attemptSha256'],runner.sha(raw['attempt.json']))
            self.assertEqual(records['attempt.json']['claimName'],claim.name)
            self.assertEqual(records['attempt.json']['claimStamp'],registry.stamp(claim.lstat()))
            self.assertEqual(terminal['teardownSha256'],runner.sha(raw['namespace-teardown.json']))
            for n in ('worker-exit.json','wrapper-exit.json'):
                self.assertEqual(records[n]['returncode'],0)
            self.assertEqual(dead['workerExitSha256'],runner.sha(raw['worker-exit.json']))
            self.assertEqual(dead['wrapperExitSha256'],runner.sha(raw['wrapper-exit.json']))
            self.assertTrue(dead['leaderDead'] and dead['pid1Dead'])
            self.assertTrue(terminal['workerExitObserved'] and terminal['registryObserved'] and terminal['custodyObserved'])
            # The outer observed wait is established here, not self-issued
            # by the worker or parent terminal.
            self.assertFalse(terminal['outerExitObserved'])
            self.assertTrue(all(terminal[k] is False for k in runner.FALSES))
            self.assertFalse(terminal['authority'] or terminal['actualRunAuthorized'] or terminal['claimAuthority'] or terminal['publicationAuthority'])
            observed=runner.wire(dict(schema='usct.private-restored-invented-replacement-outer-observed/v1',
                trueOuterExit=result,parentTerminalSha256=runner.sha(raw['transport-terminal.json']),
                claimSha256=claim_sha,teardownSha256=runner.sha(raw['namespace-teardown.json']),
                outerExitObserved=True,candidateOnly=True,authority=False,**runner.FALSES))
            put(root/'invented-outer-return.json',observed)
            self.assertEqual((root/'invented-outer-return.json').read_bytes(),observed)

    def test_wrong_coherent_recipe_before_reservation(self):
        with tempfile.TemporaryDirectory(prefix='civic-restored-replacement-invented-',dir='/tmp') as d:
            root=Path(d);_,_,control=self.prepare(root,wrong_recipe=True)
            self.assertEqual(self.call(root,control),dict(returncode=31,disposition='returned'))
            self.assertEqual(list((root/'output').iterdir()),[])
            self.assertEqual([n.name for n in (root/'registry').iterdir()],['registry.lock'])


class Portable(unittest.TestCase):
    def test_inherited_lock_survives_parent_reference_close_until_child_exit(self):
        # Invented memfd; no registry or legal inputs. Reopening the fd
        # creates a separate open file description to test contention.
        fd=os.memfd_create('invented-lease',os.MFD_CLOEXEC)
        contender=os.open('/proc/self/fd/'+str(fd),os.O_RDWR|os.O_CLOEXEC)
        gr,gw=os.pipe2(os.O_CLOEXEC);rr,rw=os.pipe2(os.O_CLOEXEC)
        fds={fd,contender,gr,gw,rr,rw};child=None
        def close(x):
            if x in fds:os.close(x);fds.remove(x)
        try:
            fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
            code='import os,sys;fd,gr,rw=map(int,sys.argv[1:]);os.fstat(fd);os.write(rw,b"R");os.close(rw);os.read(gr,1);os.close(fd)'
            child=subprocess.Popen([sys.executable,'-ISB','-c',code,str(fd),str(gr),str(rw)],pass_fds=(fd,gr,rw),
                                   stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
            close(gr);close(rw)
            self.assertTrue(select.select([rr],[],[],5)[0]);self.assertEqual(os.read(rr,1),b'R')
            close(fd) # controlled equivalent of parent death: drop its reference
            with self.assertRaises(BlockingIOError):fcntl.flock(contender,fcntl.LOCK_EX|fcntl.LOCK_NB)
            close(gw);self.assertEqual(child.wait(timeout=5),0)
            fcntl.flock(contender,fcntl.LOCK_EX|fcntl.LOCK_NB)
        finally:
            if child is not None and child.poll() is None:child.kill();child.wait(timeout=5)
            for x in tuple(fds):close(x)

    def test_no_real_root_or_default_cli(self):
        # Import is pure; the source-only checkout is never an invented root.
        with self.assertRaises(ValueError):runner.root_guard()
        self.assertIn('private_restored_replacement_measurement.py',runner.CODE_PINS)
        self.assertEqual(runner.CODE_PINS['fresh_member_measurement.py'][1],actor.BLOB['fresh_member_measurement.py'])
        recipe=runner.obj(runner.recipe({runner.SCRIPT.name:(b'invented runner',None)}))
        self.assertEqual(recipe['measurementSha256'],runner.CODE_PINS['private_restored_replacement_measurement.py'][1])

    def test_real_profile_requires_distinct_actual_scope_without_touching_paths(self):
        root=runner.WORKSPACE/'civic-431-restored-replacement-v1-inventedtest'
        archive=str(runner.WORKSPACE/'civic-431-aggregate-v0-custody-inventedtest'/'fresh-source.zip')
        p=dict(schema=runner.REAL_APPROVAL,profile='replacement',inventedOnly=False,inventedRunAuthorized=False,actualRunAuthorized=True,
               rootPath=str(root),rootIdentity=[],codeIdentity=[],registryPath=str(runner.REAL_REGISTRY),registryIdentity=[],lockStamp=[],
               archivePath=archive,custodySha256='a'*64,source={},outputIdentity=[],evidencePin=[],registryReviewsPin=[],
               recipeSha256='b'*64,runnerSha256='c'*64,python=runner.PYTHON,pythonSha256='d'*64,unshare=runner.UNSHARE,
               unshareSha256='e'*64,independentReviewSha256='f'*64)
        with patch.object(runner,'ROOT',root):
            runner.scope_approval(p,'replacement') # pure shape only; no path I/O or approval
            for bad in (dict(p,actualRunAuthorized=False),dict(p,schema=runner.APPROVAL),dict(p,inventedOnly=True),
                        dict(p,registryPath='/tmp/other'),dict(p,archivePath='/tmp/invented.zip'),dict(p,rootPath='/tmp/other')):
                with self.assertRaises(ValueError):runner.scope_approval(bad,'replacement')

if __name__=='__main__':
    if '--namespace' in sys.argv:
        sys.argv.remove('--namespace')
        class LocalNamespace(PhysicalInvented,unittest.TestCase):pass
    unittest.main()
