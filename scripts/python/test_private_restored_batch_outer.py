"""Source-free outer collector controls: no real stage, metadata or archive."""
import os,sys,unittest
import private_restored_batch_outer as m
import private_restored_batch_runner as actor
from unittest.mock import patch
class Fixture(unittest.TestCase):
    def test_review_schema_pins_exact_runner_before_file_access(self):
        v2='usct.private-restored-batch-outer-review/v2'
        v3='usct.private-restored-batch-outer-review/v3'
        self.assertEqual(m.reviewed_runner(v2),m.RUNNER)
        self.assertEqual(m.reviewed_runner(v3),m.RUNNER_CURRENT)
        self.assertNotEqual(m.RUNNER,m.RUNNER_CURRENT)
        for unknown in (None,True,'usct.private-restored-batch-outer-review/v4'):
            with self.assertRaises(ValueError):m.reviewed_runner(unknown)
        for schema,wrong in ((v2,m.RUNNER_CURRENT),(v3,m.RUNNER)):
            pins=dict.fromkeys(m.LAUNCH_FILES,[1,'a'*64]);pins['runner.py']=list(wrong)
            with patch.object(m.os,'open') as read:
                with self.assertRaises(ValueError):m.launch_files(-1,pins,m.reviewed_runner(schema))
                read.assert_not_called()
        pins=dict.fromkeys(m.LAUNCH_FILES,[1,'a'*64]);pins['runner.py']=list(m.RUNNER)
        with patch.object(m.os,'open') as read:
            with self.assertRaises(ValueError):m.launch_files(-1,pins,(1,'a'*64))
            read.assert_not_called()

    def test_runtime_pin_requires_both_detached_approval_and_deployment(self):
        good=dict(python=sys.executable,pythonSha256='a'*64)
        with patch.object(actor,'runtime_pin',return_value='held') as verify:
            self.assertEqual(m.approved_runtime(actor,good,good),(sys.executable,'a'*64,'held'))
            for app,dep in ((dict(good,python='/invented/python'),good),
                            (good,dict(good,pythonSha256='b'*64)),
                            (dict(good,pythonSha256='b'*64),good)):
                with self.assertRaises(ValueError):m.approved_runtime(actor,app,dep)
            verify.assert_called_once_with(sys.executable,'a'*64)

    def bundle(self):
        h,w=m.sha,m.wire
        host=['net:[888]','pid:[999]'];inner=['net:[889]','pid:[1000]']
        archive='a'*64;intent='b'*64
        raw={n:b'invented' for n in actor.NAMES}
        targets=[]
        for i,n in enumerate(('usc08.xml','usc07.xml')):
            now=w(dict(member=n,memberBytes=i+3,archiveSha256=archive,memberCrc32='1'*8))
            raw.update({f't{i}-plan.json':now,f't{i}-policy.json':b'policy',f't{i}-eligibility.json':b'review'})
            k=h(w(dict(archiveSha256=archive,member=n,purpose='digest-only')))
            targets.append(dict(member=n,memberBytes=i+3,conflictKey=k,eligibilitySha256=h(b'review'),
                                planSha256=h(now),policySha256=h(b'policy')))
        raw['selection.json']=w(dict(schema='usct.private-restored-member-selection/v1',archiveSha256=archive,
              intentSha256=intent,targets=targets,knownTombstones=[]))
        tx=actor.transaction(raw,host)
        args,plans,specs=actor.bindings(raw,tx)
        attempt=w(dict(hostNS=host,selectionSha256=h(raw['selection.json']),intentSha256=intent,members=[p['member'] for p in plans]))
        rc=dict(returncode=0,disposition='returned')
        record=w(dict(attemptSha256=h(attempt),exit=rc))
        worker=w(dict(rc,wrapperNS=inner,transactionSha256=h(tx)));wrapper=w(dict(rc,hostNS=host,transactionSha256=h(tx)))
        rows=[dict(member=p['member'],memberBytes=p['memberBytes'],memberCrc32=p['memberCrc32'],
                  memberSha256=('c' if i==0 else 'd')*64,conflictKey=t['conflictKey'],
                  eligibilitySha256=t['eligibilitySha256'],claimSha256=s['claimSha256'],originalMemberEofVerified=True)
              for i,(p,t,s) in enumerate(zip(plans,targets,specs,strict=True))]
        measurement=dict(schema='usct.private-restored-member-digest-batch-receipt/v2',
            archiveSha256=archive,batchSha256=args[5],restoredCustodySha256=h(args[6]),
            inventorySha256=h(args[0]),listingSha256=h(args[1]),restrictionSha256=args[3],
            historicalNeverIssuedProven=False,measurementOnly=True,members=rows,**{k:False for k in actor.FALSES})
        candidate=w(dict(schema='usct.private-restored-batch-candidate-terminal/v1',candidateOnly=True,authority=False,
            hostNS=host,wrapperNS=inner,transactionSha256=h(tx),intentSha256=intent,
            workerExitSha256=h(worker),wrapperExitSha256=h(wrapper),packetSha256=h(w(measurement)),measurement=measurement))
        return (host,attempt,record,raw,tx,worker,wrapper,candidate)
    def test_exact_pair_join_blocks_coherent_reorder_host_and_exit(self):
        x=self.bundle();h,w=m.sha,m.wire
        out=m.joined(actor,*x)
        self.assertIs(out['authority'],False);self.assertEqual(out['hostNS'],x[0])
        for case in ('order','partial','worker','wrapper','parent','transaction'):
            bad=list(x);c=actor.obj(bad[7])
            if case in ('order','partial'):
                rs=c['measurement']['members']
                c['measurement']['members']=rs[:1] if case=='partial' else rs[::-1]
                c['packetSha256']=h(w(c['measurement']))
            elif case in ('worker','wrapper'):
                i=5 if case=='worker' else 6;r=actor.obj(bad[i])
                r['returncode']=7 if case=='worker' else 0
                if case=='wrapper':r['hostNS']=['net:[777]','pid:[888]']
                bad[i]=w(r);c['workerExitSha256' if i==5 else 'wrapperExitSha256']=h(bad[i])
            elif case=='parent':
                e=actor.obj(bad[2]);e['exit']['returncode']=31;bad[2]=w(e)
            else:
                q=actor.obj(bad[4]);q['targets'].reverse();bad[4]=w(q)
                c['transactionSha256']=h(bad[4])
                for i,key in ((5,'workerExitSha256'),(6,'wrapperExitSha256')):
                    r=actor.obj(bad[i]);r['transactionSha256']=h(bad[4]);bad[i]=w(r);c[key]=h(bad[i])
            bad[7]=w(c)
            with self.subTest(case=case),self.assertRaises(ValueError):m.joined(actor,*bad)
    def test_true_exit_and_capture_precede_validation_or_failure(self):
        a=actor.memfd('invented-out');b=actor.memfd('invented-err')
        try:
            for rc in (0,31):
                names=[]
                def output(d,n,raw):names.append(n)
                def validate(record):
                    self.assertEqual(names,['parent-exit.json','stdout','stderr','capture.json'])
                    self.assertEqual(actor.obj(record)['exit']['returncode'],0)
                    return {'candidateOnly':True}
                with patch.object(m,'write_new',side_effect=output):
                    if not rc:
                        m.finish(-1,b'invented attempt',dict(returncode=rc,disposition='returned'),a,b,validate)
                        self.assertEqual(names[-1],'namespace-join.json')
                    else:
                        with self.assertRaises(ValueError):
                            m.finish(-1,b'invented attempt',dict(returncode=rc,disposition='returned'),a,b,validate)
                        self.assertEqual(names,['parent-exit.json','stdout','stderr','capture.json'])
            names=[]
            os.ftruncate(a,m.CAP+1)
            with patch.object(m,'write_new',side_effect=lambda d,n,raw:names.append(n)):
                with self.assertRaises(ValueError):
                    m.finish(-1,b'invented attempt',dict(returncode=7,disposition='returned'),a,b,validate)
            self.assertEqual(names,['parent-exit.json'])
        finally:os.close(a);os.close(b)
class PhysicalOuterFixture:
    """Local-only complete subprocess test. Any actual isolation failure is red."""
    def prepare(self,d,runtime_fault=False,*,approval_schema='usct.private-restored-batch-outer-review/v3',runner_pin_override=None):
        import pathlib,subprocess
        from test_private_restored_batch_runner import fixture,NAMES
        root,reg,out,targets,setup=fixture(d,'valid',tuple(reversed(NAMES)))
        setup({'pythonSha256':'f'*64} if runtime_fault else None,prepare_only=True)
        policy=actor.obj((root/'deployment.json').read_bytes())
        files={n:(root/n).read_bytes() for n in ('runner.py','deployment.json','intent.json')}
        approval=dict(schema=approval_schema,rootPath=str(root),
            root=actor.ident(root.stat()),pins={n:[len(b),m.sha(b)] for n,b in files.items()},
            reviewSha256='a'*64,python=policy['python'],pythonSha256=policy['pythonSha256'])
        if runner_pin_override is not None:approval['pins']['runner.py']=list(runner_pin_override)
        app=root/'external-approval.json';b=m.wire(approval);app.write_bytes(b);app.chmod(0o400)
        executable=pathlib.Path(m.__file__).resolve()
        def call(pin=None):
            cmd=[policy['python'],'-ISBO',str(executable),str(app),pin or m.sha(b)]
            return subprocess.run(cmd,capture_output=True,timeout=52,check=False)
        return root,reg,out,targets,call

    def test_outer_full_pair_parent_worker_wrapper_and_no_replay(self):
        import tempfile
        from test_private_restored_batch_runner import NAMES,VALUES
        with tempfile.TemporaryDirectory() as d:
            root,reg,out,targets,call=self.prepare(d)
            result=call()
            self.assertEqual((result.returncode,result.stdout,result.stderr),(0,b'',b''))
            control=root/'outer-control'
            controls={p.name:p.read_bytes() for p in control.iterdir()}
            self.assertEqual(set(controls),{'attempt.json','parent-exit.json','stdout','stderr','capture.json','namespace-join.json'})
            attempt=m.sha(controls['attempt.json']);parent=m.sha(controls['parent-exit.json'])
            parent_exit=actor.obj(controls['parent-exit.json'])
            self.assertEqual(parent_exit['attemptSha256'],attempt)
            self.assertEqual(parent_exit['exit'],dict(returncode=0,disposition='returned'))
            capture=actor.obj(controls['capture.json']);self.assertEqual(capture['parentExitSha256'],parent)
            self.assertEqual(capture['output'],{n:dict(bytes=0,sha256=m.sha(b'')) for n in ('stdout','stderr')})
            private={p.name:p.read_bytes() for p in out.iterdir()}
            self.assertEqual(set(private),{'worker-exit.json','wrapper-exit.json','candidate.json'})
            for n in ('worker-exit.json','wrapper-exit.json'):
                self.assertEqual(actor.obj(private[n])['returncode'],0)
            joined=actor.obj(controls['namespace-join.json'])
            self.assertEqual(joined['parentExitSha256'],parent);self.assertEqual(joined['candidateSha256'],m.sha(private['candidate.json']))
            self.assertEqual(joined['workerExitSha256'],m.sha(private['worker-exit.json']))
            self.assertEqual(joined['wrapperExitSha256'],m.sha(private['wrapper-exit.json']))
            candidate=actor.obj(private['candidate.json'])
            self.assertIs(joined['candidateOnly'],True);self.assertIs(joined['authority'],False)
            self.assertEqual(joined['hostNS'],actor.obj(controls['attempt.json'])['hostNS'])
            self.assertTrue(actor.separated(joined['wrapperNS'],joined['hostNS']))
            want=dict(zip(NAMES,VALUES,strict=True))
            self.assertEqual([(r['member'],r['memberSha256']) for r in candidate['measurement']['members']],
                             [(r['member'],m.sha(want[r['member']])) for r in targets])
            marks=list(reg.glob('*.claim'));self.assertEqual(len(marks),1);mark=marks[0].read_bytes()
            self.assertEqual(joined['transactionSha256'],m.sha(mark))
            self.assertEqual(actor.obj(mark)['targets'],targets)
            # Existing output/attempt forbid another parent before touching any
            # invented archive. Removing it makes accidental reread impossible.
            (root/'invented.zip').unlink()
            replay=call();self.assertEqual((replay.returncode,replay.stdout,replay.stderr),(31,b'',b''))
            self.assertEqual({p.name:p.read_bytes() for p in control.iterdir()},controls)
            self.assertEqual({p.name:p.read_bytes() for p in out.iterdir()},private)
            self.assertEqual(list(reg.glob('*.claim')),marks);self.assertEqual(marks[0].read_bytes(),mark)

    def test_cross_review_schema_runner_pin_stops_before_attempt(self):
        import tempfile
        for schema,override in (('usct.private-restored-batch-outer-review/v2',None),
                                ('usct.private-restored-batch-outer-review/v3',m.RUNNER)):
            with self.subTest(schema=schema),tempfile.TemporaryDirectory() as d:
                root,reg,out,_,call=self.prepare(d,approval_schema=schema,runner_pin_override=override)
                result=call()
                self.assertEqual((result.returncode,result.stdout,result.stderr),(31,b'',b''))
                self.assertFalse((root/'outer-control').exists())
                self.assertEqual([p.name for p in reg.iterdir()],['registry.lock'])
                self.assertFalse(list(out.iterdir()))

    def test_wrong_approval_and_matching_wrong_runtime_pin_stop_before_attempt(self):
        import tempfile
        for wrong_digest,wrong_runtime in ((True,False),(False,True)):
            with self.subTest(wrong_digest=wrong_digest,wrong_runtime=wrong_runtime):
                with tempfile.TemporaryDirectory() as d:
                    root,reg,out,_,call=self.prepare(d,wrong_runtime)
                    result=call('0'*64 if wrong_digest else None)
                    self.assertEqual((result.returncode,result.stdout,result.stderr),(31,b'',b''))
                    self.assertFalse((root/'outer-control').exists())
                    self.assertEqual([p.name for p in reg.iterdir()],['registry.lock'])
                    self.assertFalse(list(out.iterdir()))

if __name__=='__main__':
    if '--namespace' in sys.argv:
        sys.argv.remove('--namespace')
        class LocalNamespace(PhysicalOuterFixture,unittest.TestCase):
            pass
    unittest.main()
