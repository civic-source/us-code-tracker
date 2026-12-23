"""Portable invented pair controls; add --namespace for the local physical fixture.

Hosted discovery never treats missing kernel isolation as a pass. It runs the
separate in-memory packet/reader tests. A reviewed local execution boundary
must also pass the physical tests with --namespace; any physical failure fails.
"""
import hashlib
import io
import os
import pathlib
import subprocess
import sys
import tempfile
import unittest
import zipfile
from types import SimpleNamespace
from unittest.mock import patch

import private_restored_batch_runner as m

NAMES=('usc07.xml','usc08.xml') # deliberately not the former singleton target
VALUES=(b'invented first target payload',b'invented second target payload')
const_root=pathlib.Path(__file__).resolve().parent
code=(const_root/'private_restored_batch_runner.py').read_bytes()
code_sources=[(const_root/n).read_bytes() for n in ('fresh_member_measurement.py','olrc_archive_member.py','private_restored_member_registry.py')]
def source():
    return dict(zip(('fresh_member_measurement.py','olrc_archive_member.py','private_restored_member_registry.py'),
                    code_sources,strict=True))
def fixture(parent,case,order=NAMES,*,portable=False):
    root=pathlib.Path('/invented-batch') if portable else pathlib.Path(parent).resolve()
    reg,stage,out=(root/x for x in ('registry','stage','out'))
    lock=reg/'registry.lock'
    if not portable:
        for p in (reg,stage,out):p.mkdir(mode=0o700)
        lock.touch(mode=0o600)
    ar=root/'invented.zip'
    b=io.BytesIO()
    large=case=='large'
    with zipfile.ZipFile(b,'w',compression=zipfile.ZIP_DEFLATED if large else zipfile.ZIP_STORED,compresslevel=1 if large else None) as z:
        for n,value in zip(NAMES,VALUES,strict=True):
            if large and n==order[0]:
                with z.open(n,'w') as entry:
                    for _ in range(256):entry.write(b'x'*65536)
                    entry.write(b'x')
            else:z.writestr(n,value)
        z.writestr('usc02.xml',b'invented unselected')
    archive=b.getvalue()
    with zipfile.ZipFile(io.BytesIO(archive)) as z:
        rows=[dict(filename=r.filename,memberSha256=None,memberPayloadVerified=False,censusState='unknown',
                   releaseAuthority=False,uncompressedBytes=r.file_size,crc32=f'{r.CRC:08x}',flags=r.flag_bits,
                   compressionMethod=r.compress_type,compressedBytes=r.compress_size,headerOffset=r.header_offset)
              for r in z.infolist()]
    if case=='second-crc':
        # Keep local/central ZIP metadata intact and pin actual outer archive
        # bytes. First selected payload stays valid; second has incorrect CRC.
        if archive.count(VALUES[1])!=1:raise RuntimeError('bad invented fixture')
        archive=archive.replace(VALUES[1],b'X'+VALUES[1][1:],1)
    if portable:
        s=SimpleNamespace(st_dev=1,st_ino=2,st_mode=0o100600,st_nlink=1,st_uid=1000,
             st_size=len(archive),st_mtime_ns=3,st_ctime_ns=4)
    else:
        ar.write_bytes(archive)
        os.setxattr(ar,'user.library-file-id',b'libfile_invented')
        os.setxattr(ar,'user.library-file-version',b'0')
        s=ar.stat()
    aw=s.st_size;ah=m.sha(archive);h=m.sha;w=m.wire
    restored=[s.st_dev,s.st_ino,s.st_mode,s.st_nlink,s.st_uid,s.st_size,s.st_mtime_ns,s.st_ctime_ns]
    original=list(restored);original[1]+=1
    cust=w(dict(schema='usct.private-restored-archive-custody/v2',path=str(ar),libraryFileId='libfile_invented',
                backingFileId='file_invented',version=0,archiveBytes=aw,archiveSha256=ah,
                archiveEntries=len(rows),archiveStamp=restored,opaqueReceiptSha256='a'*64))
    listing=b'invented listing';gen='invented'
    inv=w(dict(schema='usct.private-fresh-generation-source-inventory-proposal/v1',generation=gen,
               publisherListing=dict(sha256=h(listing),bytes=len(listing)),candidateOnly=True,censusAuthority=False,
               releaseAuthority=False,aggregate=dict(bytes=aw,sha256=ah,centralDirectoryEntries=len(rows),stamp=original),
               members=rows))
    ip=dict(inventorySha256=h(inv),listingSha256=h(listing),measurementOnly=True)
    stops=['usc01.xml','usc05a.xml','usc25.xml','usc51.xml','usc52.xml']
    rest=w(dict(ip,schema='usct.private-fresh-generation-measurement-restrictions/v1',generation=gen,stopMembers=stops))
    raw=source()
    _,registry=m.mods(raw)
    targets=[]
    for i,n in enumerate(order):
        row=next(x for x in rows if x['filename']==n)
        key=registry.member_key(ah,n)
        p=w(dict(ip,schema='usct.private-fresh-member-measurement-plan/v1',generation=gen,member=n,
                 archiveBytes=aw,archiveSha256=ah,archiveEntries=len(rows),archiveStamp=original,
                 memberBytes=row['uncompressedBytes'],memberCrc32=row['crc32']))
        policy=w(dict(ip,schema='usct.private-fresh-member-measurement-policy/v1',planSha256=h(p),allowedMember=n,
                      stopMembers=stops,maxMemberBytes=row['uncompressedBytes'] if large else 1024,restrictionSha256=h(rest)))
        elig=w(dict(schema='usct.private-controlled-measurement-eligibility/v1',conflictKey=key,member=n,
                    history='prior-history-incomplete',proof='qualified-artifact-unavailable',knownEquivalent=False,
                    decision='controlled-validation-approved',reviewEvidenceSha256='b'*64))
        raw.update({f't{i}-plan.json':p,f't{i}-policy.json':policy,f't{i}-eligibility.json':elig})
        targets.append(dict(member=n,memberBytes=row['uncompressedBytes'],conflictKey=key,eligibilitySha256=h(elig),
                            planSha256=h(p),policySha256=h(policy)))
    intent=w(dict(schema='usct.private-restored-batch-intent/v1',codeSha256=h(code),members=list(reversed(order)) if case=='reversed-intent' else list(order),approvalSha256='e'*64))
    if case=='target-index-swap':
        # Preserve independently ordered member names, conflict keys, and
        # lengths but pin the swapped exact plan/policy/eligibility bytes.
        for kind in ('plan','policy','eligibility'):
            a,b=f't0-{kind}.json',f't1-{kind}.json'
            raw[a],raw[b]=raw[b],raw[a]
            for i in (0,1):targets[i][kind+'Sha256']=h(raw[f't{i}-{kind}.json'])
    sel=w(dict(schema=registry.LARGE_SELECTION if large else registry.SELECTION,archiveSha256=ah,intentSha256=h(intent),
               targets=targets,knownTombstones=[]))
    raw.update({'custody.json':cust,'inventory.json':inv,'listing.html':listing,'restriction.json':rest,'selection.json':sel})
    if portable:return archive,raw,s
    def put(p,v):
        p.write_bytes(v);p.chmod(0o400)
    for n,p in raw.items():put(stage/n,p)
    r=root/'runner.py';i=root/'intent.json';cfg=root/'deployment.json'
    put(r,code);put(i,intent)
    py=pathlib.Path(sys.executable).resolve();un=pathlib.Path('/usr/bin/unshare').resolve()
    deploy=dict(schema='usct.private-restored-batch-deployment/v1',
        registryPath=str(reg),registry=m.ident(reg.stat()),lock=m.stamp(lock.stat()),
        stagePath=str(stage),stage=m.ident(stage.stat()),outputPath=str(out),output=m.ident(out.stat()),
        python=str(py),pythonSha256=h(py.read_bytes()),unshare=str(un),unshareSha256=h(un.read_bytes()),
        inputPins={n:[len(v),h(v)] for n,v in raw.items()},intentSha256=h(intent))
    if case=='legacy':(reg/(targets[-1]['conflictKey']+'.claim')).touch(mode=0o400)
    def call(extra=None,*,prepare_only=False):
        if cfg.exists():cfg.unlink()
        b=w(dict(deploy,**(extra or {})));put(cfg,b)
        if prepare_only:return cfg
        return subprocess.run([str(py),'-ISBO',str(r),'parent',str(cfg),h(b),str(i)],
                    capture_output=True,timeout=35,check=False)
    return (root,reg,out,targets,call)

class PhysicalFixture:
    def test_two_member_success_order_and_both_digests(self):
        with tempfile.TemporaryDirectory() as d:
            root,reg,out,targets,call=fixture(d,'valid',tuple(reversed(NAMES)))
            run=call();self.assertEqual((run.returncode,run.stdout,run.stderr),(0,b'',b''))
            self.assertEqual(set(x.name for x in out.iterdir()),{'worker-exit.json','wrapper-exit.json','candidate.json'})
            candidate=m.obj((out/'candidate.json').read_bytes());self.assertIs(candidate['authority'],False)
            for file,k in (('worker-exit.json','workerExitSha256'),('wrapper-exit.json','wrapperExitSha256')):
                raw=(out/file).read_bytes();self.assertEqual(m.obj(raw)['returncode'],0)
                self.assertEqual(candidate[k],m.sha(raw))
            measurement=candidate['measurement'];self.assertTrue(all(measurement[k] is False for k in m.FALSES))
            self.assertEqual([(r['member'],r['memberSha256']) for r in measurement['members']],
                [(n,m.sha(v)) for n,v in reversed(tuple(zip(NAMES,VALUES,strict=True)))])
            markers=list(reg.glob('*.claim'));self.assertEqual(len(markers),1)
            tx=markers[0].read_bytes();self.assertEqual(m.obj(tx)['targets'],targets)
            self.assertEqual(candidate['transactionSha256'],m.sha(tx))
    def test_second_crc_fails_and_two_keys_consumed_no_candidate(self):
        with tempfile.TemporaryDirectory() as d:
            root,reg,out,targets,call=fixture(d,'second-crc')
            run=call();self.assertEqual((run.returncode,run.stdout,run.stderr),(31,b'',b''))
            self.assertEqual(set(x.name for x in out.iterdir()),{'worker-exit.json','wrapper-exit.json'})
            for f in out.iterdir():
                self.assertEqual(m.obj(f.read_bytes())['returncode'],31)
            markers=list(reg.glob('*.claim'));self.assertEqual(len(markers),1)
            original=markers[0].read_bytes()
            self.assertEqual(m.obj(original)['targets'],targets)
            other=root/'fresh-replay-output';other.mkdir(mode=0o700)
            self.assertEqual(call(dict(outputPath=str(other),output=m.ident(other.stat()))).returncode,31)
            self.assertFalse(list(other.iterdir()));self.assertEqual(markers[0].read_bytes(),original)
    def test_second_key_legacy_conflict_starts_no_worker(self):
        with tempfile.TemporaryDirectory() as d:
            _,reg,out,targets,call=fixture(d,'legacy')
            run=call();self.assertEqual(run.returncode,31)
            self.assertFalse(list(out.iterdir()))
            self.assertEqual([p.name for p in reg.glob('*.claim')],[targets[1]['conflictKey']+'.claim'])
    def test_rebound_index_and_reversed_intent_hold_before_claim(self):
        for case in ('target-index-swap','reversed-intent'):
            with self.subTest(case=case),tempfile.TemporaryDirectory() as d:
                _,reg,out,_,call=fixture(d,case)
                run=call()
                self.assertEqual((run.returncode,run.stdout,run.stderr),(31,b'',b''))
                self.assertEqual([p.name for p in reg.iterdir()],['registry.lock'])
                self.assertFalse(list(out.iterdir()))

    def test_generic_single_member_uses_the_same_transaction(self):
        with tempfile.TemporaryDirectory() as d:
            _,reg,out,targets,call=fixture(d,'single',('usc08.xml',))
            self.assertEqual(call().returncode,0)
            c=m.obj((out/'candidate.json').read_bytes())
            self.assertEqual(len(c['measurement']['members']),1)
            self.assertEqual(c['measurement']['members'][0]['memberSha256'],m.sha(VALUES[1]))
            self.assertEqual(m.obj(next(reg.glob('batch-*.claim')).read_bytes())['targets'],targets)

class Portable(unittest.TestCase):
    def test_real_invented_pair_order_and_second_crc_hold(self):
        for case,order in (('valid',tuple(reversed(NAMES))),('second-crc',NAMES),('large',('usc08.xml',))):
            with self.subTest(case=case):
                data,raw,st=fixture(None,case,order,portable=True)
                txn=m.transaction(raw,['net:[11]','pid:[12]'])
                args,_,_=m.bindings(raw,txn)
                mod,_=m.mods(raw)
                mod.approved_batch(*args)
                if case=='large':
                    scope=m.obj(raw['selection.json'])
                    self.assertEqual(m.obj(txn)['schema'],'usct.private-restored-large-singleton-reservation/v1')
                    small=dict(raw,**{'selection.json':m.wire(dict(scope,schema='usct.private-restored-member-selection/v1'))})
                    default_args,_,_=m.bindings(small,m.transaction(small,['net:[11]','pid:[12]']))
                    with self.assertRaises(ValueError):mod.approved_batch(*default_args)
                fd=os.memfd_create('invented-portable-zip')
                try:
                    m.writeall(fd,data);os.lseek(fd,0,os.SEEK_SET)
                    original=zipfile.ZipFile.open;opened=[]
                    def opened_entry(z,entry,*a,**kw):
                        opened.append(entry.filename);return original(z,entry,*a,**kw)
                    with patch.object(os,'open',side_effect=lambda *a,**kw:os.dup(fd)), \
                         patch.object(os,'lstat',return_value=st),patch.object(os,'fstat',return_value=st), \
                         patch.object(os.path,'realpath',side_effect=lambda p:p), \
                         patch.object(os,'getxattr',side_effect=lambda _fd,k:b'0' if k.endswith('version') else b'libfile_invented'), \
                         patch.object(zipfile.ZipFile,'open',opened_entry):
                        if case=='second-crc':
                            with self.assertRaisesRegex(ValueError,'restored-batch-held'):
                                mod.measure_restored_batch('/invented-batch/invented.zip',*args)
                        else:
                            packet=mod.measure_restored_batch('/invented-batch/invented.zip',*args)
                            m.shape(packet,raw,txn)
                            want=dict(zip(NAMES,VALUES,strict=True))
                            if case=='large':
                                h=hashlib.sha256()
                                for _ in range(256):h.update(b'x'*65536)
                                h.update(b'x')
                                expected=[(order[0],h.hexdigest())]
                                self.assertEqual(packet['members'][0]['memberBytes'],16*1024*1024+1)
                                malformed=([],)
                            else:
                                expected=[(n,m.sha(want[n])) for n in order]
                                malformed=(packet['members'][:1],packet['members'][::-1])
                            self.assertEqual([(r['member'],r['memberSha256']) for r in packet['members']],expected)
                            for bad in malformed:
                                with self.assertRaises(ValueError):m.shape(dict(packet,members=bad),raw,txn)
                    self.assertEqual(opened,list(order))
                finally:os.close(fd)

    def test_coherently_repinned_target_indices_or_reversed_intent_fail(self):
        real,raw,st=fixture(None,'target-index-swap',portable=True)
        with self.assertRaises(ValueError):m.bindings(raw,m.transaction(raw,['net:[21]','pid:[22]']))
        real,raw,st=fixture(None,'reversed-intent',portable=True)
        intent={'members':list(reversed(NAMES))}
        with self.assertRaises(ValueError):m.ordered_scope_members(raw,intent,m.obj(raw['selection.json'])['intentSha256'])

if __name__=='__main__':
    if '--namespace' in sys.argv:
        sys.argv.remove('--namespace')
        class LocalNamespace(PhysicalFixture,unittest.TestCase):
            pass
    unittest.main()
