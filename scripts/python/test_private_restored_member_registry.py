"""Source-free registry controls; physical cases use only invented temp dirs."""
import os,tempfile,unittest
import private_restored_member_registry as m
from pathlib import Path
from unittest.mock import patch

ART='a'*64
HOST=['net:[500]','pid:[501]']

def leaf(n):
    return dict(member=n,memberBytes=17,conflictKey=m.member_key(ART,n),eligibilitySha256='b'*64,
                planSha256='c'*64,policySha256='d'*64)
def selection(names,known=(),*,large=False,width=17):
    return m.wire(dict(schema=m.LARGE_SELECTION if large else m.SELECTION,archiveSha256=ART,
                       intentSha256='e'*64,targets=[dict(leaf(n),memberBytes=width) for n in names],
                       knownTombstones=sorted(known)))
def call(root,names,known=(),*,large=False,width=17):
    raw=selection(names,known,large=large,width=width)
    return m.reserve_targets(path=str(root),registry_id=m.identity(root.lstat()),
           lock_stamp=m.stamp((root/'registry.lock').lstat()),selection=raw,selection_sha256=m.digest(raw),host=HOST)
def invented_root(parent):
    root=Path(parent).resolve()/'invented-registry';root.mkdir(mode=0o700);(root/'registry.lock').touch(mode=0o600)
    return root
class Test(unittest.TestCase):
    def test_manifest_rejects_scope_alias_stop_duplicate_and_cap(self):
        for n in ('usc01.xml','usc05a.xml','usc53.xml','USC28.xml','usc28a.xml','usc2.xml'):
            with self.subTest(n=n),self.assertRaises(ValueError):m.member_key(ART,n)
        t=leaf('usc28.xml')
        with self.assertRaises(ValueError):m.targets([t,t],ART)
        with self.assertRaises(ValueError):m.targets([dict(t,memberBytes=m.TOTAL),leaf('usc44.xml')],ART)
        with self.assertRaises(ValueError):m.targets([dict(t,memberBytes=True)],ART)
        with self.assertRaises(ValueError):m.targets([dict(t,conflictKey='0'*64)],ART)
        self.assertEqual(m.targets([leaf('usc44.xml'),t],ART),[leaf('usc44.xml')['conflictKey'],t['conflictKey']])
    def test_large_caps_and_same_key_across_profiles(self):
        row=leaf('usc07.xml');k=row['conflictKey']
        for w in (m.TOTAL+1,m.LARGE_MAX):
            self.assertEqual(m.targets([dict(row,memberBytes=w)],ART,large=True),[k])
            with self.assertRaises(ValueError):m.targets([dict(row,memberBytes=w)],ART)
        for w in (m.TOTAL,m.LARGE_MAX+1):
            with self.assertRaises(ValueError):m.targets([dict(row,memberBytes=w)],ART,large=True)
        with self.assertRaises(ValueError):
            m.targets([dict(row,memberBytes=m.TOTAL+1),dict(leaf('usc08.xml'),memberBytes=m.TOTAL+1)],ART,large=True)

    def test_large_same_key_conflicts_with_both_old_profiles_and_known(self):
        for first in ('legacy','standard','large','known'):
            with self.subTest(first=first),tempfile.TemporaryDirectory() as d:
                root=invented_root(d);k=m.member_key(ART,'usc07.xml')
                if first=='legacy':(root/(k+'.claim')).touch(mode=0o400)
                if first in ('standard','large'):
                    wide=first=='large'
                    with call(root,('usc07.xml',),large=wide,width=m.TOTAL+1 if wide else 17) as prior:
                        tx=m.parse(prior['transaction'])
                        self.assertEqual(tx['schema'],m.LARGE_RESERVATION if wide else m.RESERVATION)
                before=sorted(root.iterdir());wide=first!='large'
                with self.assertRaises(ValueError):
                    with call(root,('usc07.xml',),[k] if first=='known' else (),large=wide,
                              width=m.TOTAL+1 if wide else 17):
                        self.fail('known or already allocated profile key yielded')
                self.assertEqual(sorted(root.iterdir()),before)

    def test_known_rejected_before_fs_open(self):
        raw=selection(('usc07.xml','usc08.xml'),[m.member_key(ART,'usc08.xml')])
        with patch.object(m.os,'open',side_effect=AssertionError('known target attempted registry access')):
            with self.assertRaises(ValueError):
                with m.reserve_targets(path='/invented',registry_id=[],lock_stamp=[],selection=raw,
                        selection_sha256=m.digest(raw),host=HOST):self.fail('known target yielded')
    def test_second_key_taken_by_legacy_or_batch(self):
        for legacy in (True,False):
            with self.subTest(legacy=legacy),tempfile.TemporaryDirectory() as d:
                root=invented_root(d);key=m.member_key(ART,'usc28.xml')
                if legacy:(root/(key+'.claim')).touch(mode=0o400) # old partial name is enough
                else:
                    with call(root,('usc28.xml','usc44.xml')) as r:r['requireLive']()
                before=sorted(root.iterdir())
                for names in (('usc07.xml','usc28.xml'),('usc28.xml','usc07.xml')):
                    with self.assertRaises(ValueError):
                        with call(root,names):self.fail('overlapping scope yielded')
                self.assertEqual(sorted(root.iterdir()),before)
    def test_order_one_transaction_and_second_worker_failure(self):
        with tempfile.TemporaryDirectory() as d:
            root=invented_root(d)
            def execution():
                with call(root,('usc44.xml','usc28.xml')) as marker:
                    tx=m.parse(marker['transaction'])
                    self.assertEqual([x['member'] for x in tx['targets']],['usc44.xml','usc28.xml'])
                    self.assertEqual(marker['registryCommitSha256'],m.digest(marker['transaction']))
                    self.assertEqual(len(list(root.glob('*.claim'))),1)
                    raise ValueError('invented second member EOF failure')
            with self.assertRaisesRegex(ValueError,'second member EOF'):execution()
            # #663 packet is withheld by its worker all-or-none gate; this
            # tests the transport's immutable consumption on worker failure.
            for n in ('usc44.xml','usc28.xml'):
                with self.assertRaises(ValueError):
                    with call(root,(n,)):self.fail('failed batch key reused')
    def test_fault_before_and_after_allocation_with_corrupt_pending(self):
        with tempfile.TemporaryDirectory() as d:
            root=invented_root(d)
            with patch.object(m,'write_claim',side_effect=OSError('before')):
                with self.assertRaisesRegex(OSError,'before'):
                    with call(root,('usc07.xml','usc08.xml')):self.fail('undurable mark yielded')
            self.assertFalse(list(root.glob('*.claim')))
            with patch.object(m.os,'write',side_effect=OSError('partial')):
                with self.assertRaisesRegex(OSError,'partial'):
                    with call(root,('usc07.xml','usc08.xml')):self.fail('partial mark yielded')
            claims=list(root.glob('*.claim'));self.assertEqual(len(claims),1);self.assertEqual(claims[0].stat().st_size,0)
            for names in (('usc07.xml','usc08.xml'),('usc28.xml',)):
                with self.assertRaises(ValueError):
                    with call(root,names):self.fail('corrupt journal permitted new source')
            self.assertEqual(list(root.glob('*.claim')),claims)
    def test_physical_concurrent_contender_and_reversed_pair(self):
        with tempfile.TemporaryDirectory() as d:
            root=invented_root(d)
            with call(root,('usc07.xml','usc28.xml')) as pick:
                read,write=os.pipe();pid=os.fork()
                if pid==0:
                    try:
                        os.close(read)
                        # Drop inherited reference to winning OFD, then contend
                        # on a newly opened copy in the same exact directory.
                        os.close(pick['registryFd']);os.close(pick['lockFd'])
                        try:
                            with call(root,('usc28.xml','usc07.xml')):result=b'bad'
                        except BlockingIOError:result=b'busy'
                        os.write(write,result);os._exit(0)
                    except BaseException:os._exit(9)
                os.close(write)
                try:answer=os.read(read,4)
                finally:os.close(read);_,rc=os.waitpid(pid,0)
                self.assertEqual((answer,rc),(b'busy',0))
                pick['requireLive']()
            with self.assertRaises(ValueError):
                with call(root,('usc28.xml','usc07.xml')):self.fail('contender replayed')
            self.assertEqual(len(list(root.glob('*.claim'))),1)

if __name__=='__main__':
    unittest.main()
