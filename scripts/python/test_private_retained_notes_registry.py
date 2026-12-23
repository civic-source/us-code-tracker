"""Invented private retained scope ledger controls. No source paths or acquisition registry."""
import json,os,pathlib,tempfile,unittest
from private_restored_batch_runner import ident,stamp,wire,sha
from private_retained_notes_registry import reserve,record_terminal,HISTORY,AUTH,TERMINAL
def uid(n):return "id00000000-0000-0000-0000-"+str(n).zfill(12)
def row(n,coord=None):return dict(ownerOrdinal=n,owner=uid(n),coordinateSha256=coord or f"{n:064x}")
def approval(mode,owners,dep=None):
 return dict(schema=AUTH,edition="Online@120-1",member="usc99.xml",memberSha256="a"*64,mode=mode,
             owners=owners,workOrderSha256="b"*64,stageControlSha256="c"*64,rosterSha256="d"*64,
             coordinateWitnessSha256="e"*64,scopeReviewSha256="f"*64,dependency=dep)
class TestRegistry(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
  self.root=pathlib.Path(self.tmp.name);self.root.chmod(0o700)
  lock=self.root/"lock";lock.write_bytes(b"lock");lock.chmod(0o600)
  self.history=dict(schema=HISTORY,reviewSha256="9"*64,consumed=[
      dict(edition="Online@120-1",member="usc99.xml",memberSha256="a"*64,mode="independent-et",
           owners=[row(9)],evidenceSha256="8"*64)])
  hp=self.root/"history.json";hp.write_bytes(wire(self.history));hp.chmod(0o400)
  self.kw=dict(path=str(self.root),registry_id=ident(self.root.stat()),lock_stamp=stamp(lock.lstat()),
               history_sha=sha(wire(self.history)))
 def claim(self,a):
  raw=wire(a);return reserve(**self.kw,approval_raw=raw,approval_sha=sha(raw))
 def names(self):return sorted(x.name for x in self.root.iterdir())
 def finish(self,k,*,state="returned",worker=0,wrapper=0,owners=None,result="1"*64,receipt="2"*64):
  raw=wire(dict(schema=TERMINAL,claimSha256=k,state=state,workerReturncode=worker,wrapperReturncode=wrapper,
      resultSha256=result,etReceiptSha256=receipt,supportedOwners=[] if owners is None else owners))
  return record_terminal(**self.kw,claim_id=k,terminal_raw=raw)
 def dep(self,k,t):
  return dict(claimSha256=k,terminalSha256=t,expectedResultSha256="1"*64,reviewedEtReceiptSha256="2"*64,
              independentPostflightSha256="3"*64)
 def test_atomic_overlap_bootstrap_and_changed_coordinate(self):
  before=self.names()
  with self.assertRaises(ValueError):self.claim(approval("independent-et",[row(8),row(9)]))
  self.assertEqual(self.names(),before)
  k,b=self.claim(approval("independent-et",[row(1),row(2)]))
  self.assertEqual(sha(b),k)
  after=self.names()
  for x in ([row(2),row(3)],[row(1,"7"*64)],[row(1),row(2)]):
   with self.assertRaises(ValueError):self.claim(approval("independent-et",x))
   self.assertEqual(self.names(),after)
  self.claim(approval("independent-et",[row(3)]))
  self.claim(approval("frame-pins",[row(1)]))
 def test_candidate_exact_supported_subset_and_external_receipt(self):
  k,_=self.claim(approval("independent-et",[row(1),row(2),row(3)]))
  with self.assertRaises(ValueError):self.claim(approval("candidate-frame",[row(1)],self.dep(k,"4"*64)))
  before=self.names()
  for alias in (True,1.0):
   with self.assertRaises(ValueError):self.finish(k,owners=[row(1)|dict(ownerOrdinal=alias),row(3)])
   self.assertEqual(self.names(),before)
  t=self.finish(k,owners=[row(1),row(3)])
  after=self.names();dep=self.dep(k,t)
  for owners,change in (([row(1)],{}),([row(1),row(2)],{}),([row(1),row(3)],{"expectedResultSha256":"4"*64}),
                       ([row(1),row(3)],{"reviewedEtReceiptSha256":"4"*64}),([row(1),row(3,"7"*64)],{})):
   with self.assertRaises(ValueError):self.claim(approval("candidate-frame",owners,dep|change))
   self.assertEqual(self.names(),after)
  self.claim(approval("candidate-frame",[row(1),row(3)],dep))
  with self.assertRaises(ValueError):self.claim(approval("candidate-frame",[row(1),row(3)],dep))
  with self.assertRaises(ValueError):self.finish(k,owners=[row(1),row(3)])
 def test_failed_or_unknown_permanently_consumed(self):
  a=approval("independent-et",[row(1)]);k,_=self.claim(a)
  with self.assertRaises(ValueError):self.claim(a)
  t=self.finish(k,state="held",worker=31,wrapper=None,result=None,receipt=None)
  with self.assertRaises(ValueError):self.claim(approval("candidate-frame",[row(1)],self.dep(k,t)))
  with self.assertRaises(ValueError):self.claim(a)
  b=approval("independent-et",[row(2)]);self.claim(b)
  with self.assertRaises(ValueError):self.claim(b)
 def test_corrupt_history_and_invalid_order_fail_closed(self):
  before=self.names()
  for owners in ([],[row(2),row(1)],[row(1),row(1)],[row(i) for i in range(1,10)]):
   with self.assertRaises(ValueError):self.claim(approval("frame-pins",owners))
   self.assertEqual(self.names(),before)
  bad=self.root/("claim-"+"0"*64+".json");bad.write_bytes(b"{}\n");bad.chmod(0o400)
  with self.assertRaises(ValueError):self.claim(approval("frame-pins",[row(1)]))
  self.assertEqual(len(self.names()),len(before)+1)
 def test_wrong_registry_or_history_pin(self):
  a=wire(approval("frame-pins",[row(1)]));before=self.names()
  for change in ({"registry_id":[0,0,0,0,0]},{"history_sha":"0"*64},{"lock_stamp":[0]*9}):
   with self.assertRaises(ValueError):reserve(**(self.kw|change),approval_raw=a,approval_sha=sha(a))
   self.assertEqual(self.names(),before)
 @unittest.skipUnless(hasattr(os,"fork"),"POSIX lock fixture")
 def test_two_process_transaction_contention(self):
  # Independent processes both request the same second key; exactly one whole claim wins.
  pids=[]
  for first in (1,2):
   pid=os.fork()
   if pid==0:
    try:
     self.claim(approval("frame-pins",[row(first),row(3)]))
    except ValueError:os._exit(31)
    except BaseException:os._exit(99)
    os._exit(0)
   pids.append(pid)
  exits=[os.waitstatus_to_exitcode(os.waitpid(pid,0)[1]) for pid in pids]
  self.assertEqual(sorted(exits),[0,31])
  claims=[x for x in self.names() if x.startswith("claim-")]
  self.assertEqual(len(claims),1)
  v=json.loads((self.root/claims[0]).read_bytes())
  self.assertEqual(len(v["approval"]["owners"]),2)
  self.assertEqual(v["approval"]["owners"][-1],row(3))
if __name__=="__main__":unittest.main()
