"""Opt-in owned namespace evidence helper. No executor, source or issuance.

A reviewed caller uses only inside its owned process() _ready_poll callback,
then passes that process's true waited return and exact worker/wrapper exits.
This proves death of the two observed pidfds for the trusted namespace
profile, not universal host descendant absence or release authority.
"""
import os
import re
import select
import signal
import stat
import time

# Import exact existing live namespace observation implementation. Its
# isolated loader pins the maintained runner; do not add a broad import path.
from private_derived_collector import observation, starttime
from private_restored_batch_runner import exclusive, leaf, ns, obj, separated, sha, wire

READY='usct.private-restored-owned-namespace-ready/v1'
OBSERVED='usct.private-restored-owned-namespace-observed/v1'
TEARDOWN='usct.private-restored-owned-namespace-teardown/v1'
STOP_SIGNALS={signal.SIGINT,signal.SIGTERM}
HEX=re.compile(r'[0-9a-f]{64}')
SUCCESS={'returncode':0,'disposition':'returned'}


def need(v):
    if not v:raise ValueError('owned-namespace-evidence-held')


def hexpin(v):
    return type(v) is str and HEX.fullmatch(v) is not None


def dead(fd):
    """Linux pidfd POLLIN means the referred process has died.

    POLLHUP may accompany POLLIN after reaping; error/invalid FD is not death.
    Never substitute numeric PID existence when pidfd is unavailable.
    """
    poll=select.poll();poll.register(fd,select.POLLIN)
    events=poll.poll(0)
    if not events:return False
    need(len(events)==1 and events[0][0]==fd and not events[0][1]&
         (select.POLLERR|select.POLLNVAL) and bool(events[0][1]&select.POLLIN))
    return True


def positive_starttime(value):
    return type(value) is str and re.fullmatch(r'[1-9][0-9]*',value) is not None


class ReadyOwner:
    """One ready/ACK and one success-only teardown attempt; owns two pidfds."""
    def __init__(self,leader,ready_raw,transaction,nonce,host,directory):
        self.leader_fd=None;self.pid1_fd=None
        self.acknowledged=False;self.finished=False
        try:
            need(type(leader) is int and leader>1 and hexpin(transaction) and hexpin(nonce) and
                 type(ready_raw) is bytes and 0<len(ready_raw)<=8192 and ns()==host)
            ready=obj(ready_raw)
            need(type(ready) is dict and set(ready)=={'schema','transactionSha256','nonce','innerNS'} and
                 ready['schema']==READY and ready['transactionSha256']==transaction and ready['nonce']==nonce and
                 separated(ready['innerNS'],host))
            self.leader=leader;self.host=host[:];self.inner=ready['innerNS'][:]
            self.transaction=transaction;self.nonce=nonce;self.directory=directory
            self.leader_start=starttime(leader)
            self.observed=observation(leader,self.inner,self.host)
            need(type(self.observed) is dict and set(self.observed)=={'hostPid','starttime','hostParentPid','innerNS'})
            pid=self.observed['hostPid']
            need(type(pid) is int and pid>1 and pid!=leader and
                 self.observed['hostParentPid']==leader and self.observed['innerNS']==self.inner and
                 positive_starttime(self.observed['starttime']) and positive_starttime(self.leader_start))
            # Both live pidfds before ACK, then re-observe actual identities.
            self.leader_fd=os.pidfd_open(leader,0)
            self.pid1_fd=os.pidfd_open(pid,0)
            need(self.leader_fd!=self.pid1_fd and not os.get_inheritable(self.leader_fd) and not os.get_inheritable(self.pid1_fd))
            self.live()
            self.ready=wire(dict(schema=OBSERVED,transactionSha256=transaction,nonceSha256=sha(bytes.fromhex(nonce)),
                leaderHostPid=leader,leaderStarttime=self.leader_start,hostNS=self.host,**self.observed,
                candidateOnly=True,authority=False))
            self.ready_stamp=exclusive(directory,'namespace-ready.json',self.ready)
        except BaseException:
            self.close();raise

    def live(self):
        need(ns()==self.host and self.leader_fd is not None and self.pid1_fd is not None and not dead(self.leader_fd) and not dead(self.pid1_fd))
        need(starttime(self.leader)==self.leader_start and observation(self.leader,self.inner,self.host)==self.observed)

    def ready_unchanged(self):
        need(leaf(self.directory,'namespace-ready.json',8192)==(self.ready,self.ready_stamp))

    def ack(self,fd,until,stopped):
        need(not self.acknowledged and not self.finished)
        # A single ACK only; even malformed FD consumes this attempt.
        self.finished=True
        need(callable(stopped) and type(fd) is int and stat.S_ISFIFO(os.fstat(fd).st_mode) and not os.get_blocking(fd))
        limit=signal.pthread_sigmask(signal.SIG_BLOCK,STOP_SIGNALS)
        try:
            need(time.monotonic()<until and not stopped() and not signal.sigpending()&STOP_SIGNALS)
            self.ready_unchanged();self.live()
            need(time.monotonic()<until and not stopped() and not signal.sigpending()&STOP_SIGNALS)
            packet=wire(dict(nonce=self.nonce,readySha256=sha(self.ready)))
            need(os.write(fd,packet)==len(packet))
            self.acknowledged=True;self.finished=False
        finally:signal.pthread_sigmask(signal.SIG_SETMASK,limit)

    def success(self,result,worker_exit,wrapper_exit):
        """After true owned return only; no receipt on timeout/unknown/failure."""
        need(not self.finished)
        self.finished=True
        need(self.acknowledged and ns()==self.host and type(result) is dict and wire(result)==wire(SUCCESS) and
             type(worker_exit) is bytes and type(wrapper_exit) is bytes and
             worker_exit==wire(dict(SUCCESS,transactionSha256=self.transaction,wrapperNS=self.inner)) and
             wrapper_exit==wire(dict(SUCCESS,transactionSha256=self.transaction,hostNS=self.host)))
        self.ready_unchanged()
        named_worker=leaf(self.directory,'worker-exit.json',8192)
        named_wrapper=leaf(self.directory,'wrapper-exit.json',8192)
        need(named_worker[0]==worker_exit and named_wrapper[0]==wrapper_exit)
        deadline=time.monotonic()+2
        while True:
            need(time.monotonic()<deadline and not signal.sigpending()&STOP_SIGNALS)
            if dead(self.leader_fd) and dead(self.pid1_fd):break
            time.sleep(.01)
        self.ready_unchanged()
        need(ns()==self.host and leaf(self.directory,'worker-exit.json',8192)==named_worker and leaf(self.directory,'wrapper-exit.json',8192)==named_wrapper)
        raw=wire(dict(schema=TEARDOWN,transactionSha256=self.transaction,readySha256=sha(self.ready),
                      workerExitSha256=sha(worker_exit),wrapperExitSha256=sha(wrapper_exit),ownedReturn=SUCCESS,
                      leaderDead=True,pid1Dead=True,scope='observed-namespace-only',candidateOnly=True,authority=False))
        exclusive(self.directory,'namespace-teardown.json',raw)
        return raw

    def close(self):
        for name in ('leader_fd','pid1_fd'):
            fd=getattr(self,name,None)
            if fd is not None:
                os.close(fd);setattr(self,name,None)

    def __enter__(self):return self
    def __exit__(self,*_exc):self.close()
