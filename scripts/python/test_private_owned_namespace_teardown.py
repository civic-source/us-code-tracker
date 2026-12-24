"""Invented-only process evidence; optional real namespace fixture, no source."""
import contextlib
import json
import os
import select
import subprocess
import sys
import time
import unittest
from unittest.mock import patch
import private_owned_namespace_teardown as m
from private_restored_batch_runner import exclusive, isolated, leaf, memfd, ns, obj, process, sha, wire
from private_derived_collector import bounded

HOST=['net:[100]','pid:[101]'];INNER=['net:[102]','pid:[103]']
TX='a'*64;NONCE='b'*64
OBS=dict(hostPid=102,starttime='12345',hostParentPid=101,innerNS=INNER)
def ready(tx=TX,nonce=NONCE):
    return wire(dict(schema=m.READY,transactionSha256=tx,nonce=nonce,innerNS=INNER))
def exits(tx=TX):
    return (wire(dict(m.SUCCESS,transactionSha256=tx,wrapperNS=INNER)),
            wire(dict(m.SUCCESS,transactionSha256=tx,hostNS=HOST)))

@contextlib.contextmanager
def invented_owner():
    records={};dead_fds=set();closed=[];counter=[0]
    real_close=os.close
    def fake_close(fd):
        if fd in (900,901):closed.append(fd)
        else:real_close(fd)
    def write(_d,name,raw):
        if name in records:raise ValueError('already exists')
        counter[0]+=1;records[name]=(raw,[counter[0]]);return records[name][1]
    def read(_d,name,_cap):return records[name]
    with contextlib.ExitStack() as stack:
        stack.enter_context(patch.object(m,'ns',return_value=HOST))
        stack.enter_context(patch.object(m,'observation',return_value=OBS.copy()))
        stack.enter_context(patch.object(m,'starttime',return_value='54321'))
        stack.enter_context(patch.object(m.os,'pidfd_open',side_effect=[900,901]))
        stack.enter_context(patch.object(m.os,'get_inheritable',return_value=False))
        stack.enter_context(patch.object(m.os,'close',side_effect=fake_close))
        stack.enter_context(patch.object(m,'dead',side_effect=lambda fd:fd in dead_fds))
        stack.enter_context(patch.object(m,'exclusive',side_effect=write))
        stack.enter_context(patch.object(m,'leaf',side_effect=read))
        r,w=os.pipe2(os.O_CLOEXEC);os.set_blocking(w,False);os.set_blocking(r,False)
        try:
            owner=m.ReadyOwner(101,ready(),TX,NONCE,HOST,-1)
            try:yield owner,records,dead_fds,r,w,closed
            finally:owner.close()
        finally:os.close(r);os.close(w)


def ack(owner,r,w):
    owner.ack(w,time.monotonic()+1,lambda:False)
    return obj(os.read(r,8192))


def named_exits(records):
    worker,wrapper=exits()
    records['worker-exit.json']=(worker,[99]);records['wrapper-exit.json']=(wrapper,[100])
    return worker,wrapper


class Portable(unittest.TestCase):
    def test_live_ready_then_ack_and_exact_success_only(self):
        with invented_owner() as (owner,records,dead,r,w,closed):
            self.assertEqual(set(records),{'namespace-ready.json'})
            self.assertEqual(ack(owner,r,w),dict(nonce=NONCE,readySha256=sha(records['namespace-ready.json'][0])))
            worker,wrapper=named_exits(records);dead.update((900,901))
            receipt=obj(owner.success(m.SUCCESS,worker,wrapper))
            self.assertEqual(receipt['readySha256'],sha(records['namespace-ready.json'][0]))
            self.assertEqual(receipt['workerExitSha256'],sha(worker))
            self.assertEqual(receipt['wrapperExitSha256'],sha(wrapper))
            self.assertTrue(receipt['leaderDead'] and receipt['pid1Dead'])
            self.assertFalse(receipt['authority'])
            with self.assertRaises(ValueError):owner.success(m.SUCCESS,worker,wrapper)
        self.assertEqual(closed,[900,901])

    def test_wrong_nonce_or_transaction_before_pidfd_open(self):
        with patch.object(m,'ns',return_value=HOST),patch.object(m.os,'pidfd_open') as openfd:
            for data in (ready(tx='c'*64),ready(nonce='d'*64)):
                with self.assertRaises(ValueError):m.ReadyOwner(101,data,TX,NONCE,HOST,-1)
            openfd.assert_not_called()

    def test_pidfd_unsupported_no_ready_or_ack(self):
        with patch.object(m,'ns',return_value=HOST),patch.object(m,'observation',return_value=OBS.copy()),patch.object(m,'starttime',return_value='54321'),patch.object(m.os,'pidfd_open',side_effect=OSError),patch.object(m,'exclusive') as write:
            with self.assertRaises(OSError):m.ReadyOwner(101,ready(),TX,NONCE,HOST,-1)
            write.assert_not_called()

    def test_leader_identity_change_or_dead_before_ack_no_retry(self):
        for fault in ('starttime','pidfd'):
            with invented_owner() as (owner,records,dead,r,w,_):
                if fault=='pidfd':dead.add(901)
                with patch.object(m,'starttime',return_value='99999' if fault=='starttime' else '54321'):
                    with self.assertRaises(ValueError):owner.ack(w,time.monotonic()+1,lambda:False)
                with self.assertRaises(BlockingIOError):os.read(r,8192)
                with self.assertRaises(ValueError):owner.ack(w,time.monotonic()+1,lambda:False)
                self.assertNotIn('namespace-teardown.json',records)

    def test_wrong_host_or_malformed_ack_cannot_authorize_or_retry(self):
        with patch.object(m,'ns',return_value=['net:[999]','pid:[998]']),patch.object(m.os,'pidfd_open') as openfd:
            with self.assertRaises(ValueError):m.ReadyOwner(101,ready(),TX,NONCE,HOST,-1)
            openfd.assert_not_called()
        with invented_owner() as (owner,records,_dead,r,w,_):
            os.set_blocking(w,True)
            with self.assertRaises(ValueError):owner.ack(w,time.monotonic()+1,lambda:False)
            os.set_blocking(w,False)
            with self.assertRaises(ValueError):owner.ack(w,time.monotonic()+1,lambda:False)
            with self.assertRaises(BlockingIOError):os.read(r,8192)
            self.assertNotIn('namespace-teardown.json',records)

    def test_paired_exact_success_not_any_nonzero_or_timeout(self):
        for result in (dict(returncode=31,disposition='returned'),dict(returncode=-9,disposition='deadline-held'),
                       dict(returncode=None,disposition='ownership-held'),dict(returncode=False,disposition='returned')):
            with self.subTest(result=result),invented_owner() as (owner,records,dead,r,w,_):
                ack(owner,r,w);worker,wrapper=named_exits(records);dead.update((900,901))
                with self.assertRaises(ValueError):owner.success(result,worker,wrapper)
                self.assertNotIn('namespace-teardown.json',records)

    def test_both_observed_pidfds_must_show_death(self):
        with invented_owner() as (owner,records,dead,r,w,_):
            ack(owner,r,w);worker,wrapper=named_exits(records);dead.add(900)
            with patch.object(m.time,'monotonic',side_effect=[0,0.01,3]),patch.object(m.time,'sleep'):
                with self.assertRaises(ValueError):owner.success(m.SUCCESS,worker,wrapper)
            self.assertNotIn('namespace-teardown.json',records)

    def test_named_ready_worker_wrapper_replacement_and_crossed_exit_refused(self):
        for name in ('namespace-ready.json','worker-exit.json','wrapper-exit.json','crossed-exit'):
            with self.subTest(name=name),invented_owner() as (owner,records,dead,r,w,_):
                ack(owner,r,w);worker,wrapper=named_exits(records);dead.update((900,901))
                if name=='crossed-exit':worker=exits('c'*64)[0]
                else:records[name]=(b'changed',[999])
                with self.assertRaises(ValueError):owner.success(m.SUCCESS,worker,wrapper)
                self.assertNotIn('namespace-teardown.json',records)

    def test_real_inert_child_pidfd_death_not_numeric_pid_guess(self):
        # This is a real owned host child wait, not a namespace claim.
        p=subprocess.Popen([sys.executable,'-ISB','-c','import sys;sys.stdin.buffer.read(1)'],
                           stdin=subprocess.PIPE,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        fd=None
        try:
            fd=os.pidfd_open(p.pid,0)
            self.assertFalse(m.dead(fd))
            p.stdin.close()
            self.assertEqual(p.wait(timeout=2),0)
            self.assertTrue(m.dead(fd))
        finally:
            if p.poll() is None:p.kill();p.wait(timeout=2)
            if fd is not None:os.close(fd)

    def test_invalid_pidfd_poll_is_not_death(self):
        r,w=os.pipe2(os.O_CLOEXEC)
        os.close(r)
        try:
            with self.assertRaises(ValueError):m.dead(r)
        finally:os.close(w)


# Local-only physical proof. Ordinary CI never requires namespaces.
CHILD_SOURCE = """
import json,os,sys,time
sys.path.insert(0,sys.argv[1])
from private_restored_batch_runner import isolated,obj,wire,leaf,sha,exclusive,process,memfd
from private_derived_collector import bounded
from private_owned_namespace_teardown import READY
rw,ar,out=map(int,sys.argv[2:5]);host=json.loads(sys.argv[5]);txn,nonce=sys.argv[6:8]
inner=isolated(host)
ready=wire(dict(schema=READY,transactionSha256=txn,nonce=nonce,innerNS=inner))
if os.write(rw,ready)!=len(ready):raise SystemExit(31)
os.close(rw)
ack=obj(bounded(ar,time.monotonic()+2));os.close(ar)
receipt,_=leaf(out,'namespace-ready.json',8192)
if ack!=dict(nonce=nonce,readySha256=sha(receipt)):raise SystemExit(31)
a,b=memfd('invented-worker-out'),memfd('invented-worker-err')
try:
 r=process([sys.executable,'-ISBO','-c','raise SystemExit(0)'],(),a,b,2)
 exclusive(out,'worker-exit.json',wire(dict(r,transactionSha256=txn,wrapperNS=inner)))
 if r!=dict(returncode=0,disposition='returned') or os.fstat(a).st_size or os.fstat(b).st_size:raise SystemExit(31)
finally:os.close(a);os.close(b)
"""
class Physical:
    def test_local_owned_namespace_ready_ack_and_both_pidfds_dead(self):
        import shutil
        import tempfile
        from pathlib import Path
        unshare=shutil.which('unshare');self.assertIsNotNone(unshare)
        root=str(Path(__file__).resolve().parent);host=ns()
        with tempfile.TemporaryDirectory() as d:
            os.chmod(d,0o700);out=os.open(d,os.O_RDONLY|os.O_DIRECTORY)
            rr,rw=os.pipe2(os.O_CLOEXEC);ar,aw=os.pipe2(os.O_CLOEXEC)
            os.set_blocking(rr,False);os.set_blocking(aw,False)
            a,b=memfd('invented-wrapper-out'),memfd('invented-wrapper-err')
            fds={out,rr,rw,ar,aw,a,b};buf=bytearray();owner=None;started=False
            def close(fd):
                if fd in fds:os.close(fd);fds.remove(fd)
            def poll(leader,until,stopped):
                nonlocal owner,started
                if owner is not None:return
                if not started:close(rw);close(ar);started=True
                try:data=os.read(rr,8193-len(buf))
                except BlockingIOError:return
                if not data:raise ValueError('missing invented ready')
                buf.extend(data)
                if len(buf)>8192:raise ValueError('invented ready overflow')
                if b'\n' not in buf:return
                if not buf.endswith(b'\n') or buf.count(b'\n')!=1:raise ValueError('invented ready malformed')
                owner=m.ReadyOwner(leader,bytes(buf),TX,NONCE,host,out)
                owner.ack(aw,until,stopped);close(aw)
            try:
                result=process([unshare,'--map-current-user','--net','--pid','--fork','--kill-child=SIGKILL','--mount-proc',
                    sys.executable,'-ISBO','-c',CHILD_SOURCE,root,str(rw),str(ar),str(out),json.dumps(host),TX,NONCE],
                    (rw,ar,out),a,b,8,_ready_poll=poll)
                self.assertEqual(result,m.SUCCESS)
                self.assertEqual((os.fstat(a).st_size,os.fstat(b).st_size),(0,0))
                self.assertIsNotNone(owner)
                worker,_=leaf(out,'worker-exit.json',8192)
                wrapper=wire(dict(result,transactionSha256=TX,hostNS=host));exclusive(out,'wrapper-exit.json',wrapper)
                receipt=obj(owner.success(result,worker,wrapper))
                self.assertEqual(receipt['scope'],'observed-namespace-only')
                self.assertTrue(receipt['leaderDead'] and receipt['pid1Dead'])
                self.assertFalse(receipt['authority'])
                self.assertEqual(set(os.listdir(out)),{'namespace-ready.json','worker-exit.json','wrapper-exit.json','namespace-teardown.json'})
            finally:
                if owner is not None:owner.close()
                for fd in tuple(fds):close(fd)

if __name__=='__main__':
    if '--namespace' in sys.argv:
        sys.argv.remove('--namespace')
        class LocalNamespace(Physical,unittest.TestCase):pass
    unittest.main()
