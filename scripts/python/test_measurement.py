import hashlib,json,tempfile,unittest,zipfile,zlib,os,struct,io
from pathlib import Path
from unittest.mock import patch
import fresh_member_measurement as M
H=M.digest; J=M.wire
class Test(unittest.TestCase):
    def fixture(self,root,name='usc97.xml',duplicate=False,compression=zipfile.ZIP_DEFLATED,descriptor=False):
        path=root/'invented.zip';raw=b'invented payload only'*4000
        class Nonseek(io.BytesIO):
            def seekable(self):return False
            def seek(self,*a):raise OSError('nonseek')
        target=Nonseek() if descriptor else path
        with zipfile.ZipFile(target,'w' if descriptor else 'x',compression=compression) as z:
            z.writestr(name,raw);z.writestr('usc02.xml',b'other invented')
            if duplicate:z.writestr(name.upper(),b'alias')
        if descriptor:path.write_bytes(target.getvalue())
        path.chmod(0o600);data=path.read_bytes()
        with zipfile.ZipFile(path) as z:
            rows=[dict(filename=r.filename,memberSha256=None,memberPayloadVerified=False,censusState='unknown',releaseAuthority=False,uncompressedBytes=r.file_size,crc32=f'{r.CRC:08x}',flags=r.flag_bits,compressionMethod=r.compress_type,compressedBytes=r.compress_size,headerOffset=r.header_offset) for r in z.infolist()]
        row=rows[0];listing=b'invented listing'
        inv=dict(schema='usct.private-fresh-generation-source-inventory-proposal/v1',generation='invented-only',publisherListing=dict(sha256=H(listing),bytes=len(listing)),candidateOnly=True,censusAuthority=False,releaseAuthority=False,aggregate=dict(bytes=len(data),sha256=H(data),centralDirectoryEntries=len(rows),stamp=M.stamp(path.lstat())),members=rows)
        plan=dict(schema='usct.private-fresh-member-measurement-plan/v1',generation='invented-only',inventorySha256=H(J(inv)),listingSha256=H(listing),member=name,archiveSha256=H(data),archiveBytes=len(data),archiveEntries=len(rows),archiveStamp=M.stamp(path.lstat()),memberBytes=len(raw),memberCrc32=row['crc32'],measurementOnly=True)
        policy=dict(schema='usct.private-fresh-member-measurement-policy/v1',inventorySha256=H(J(inv)),listingSha256=H(listing),planSha256=H(J(plan)),allowedMember=name,stopMembers=['usc01.xml','usc25.xml','usc51.xml','usc52.xml'],maxMemberBytes=M.MAX_BYTES,measurementOnly=True)
        return path,raw,listing,inv,plan,policy
    def run_case(self,name='usc07.xml',mut=None,duplicate=False,late=False,wrong_pin=False,truncate=False,flags=None,local_flags=None,method=None,wrong_restriction=False,compression=zipfile.ZIP_DEFLATED,descriptor=False):
        with tempfile.TemporaryDirectory() as d:
            p,raw,l,i,q,y=self.fixture(Path(d),name,duplicate,compression,descriptor)
            if flags is not None or local_flags is not None or method is not None:
                b=bytearray(p.read_bytes());a=b.find(b'PK\x03\x04');c=b.find(b'PK\x01\x02')
                if flags is not None:
                    struct.pack_into('<H',b,c+8,flags);i['members'][0]['flags']=flags
                    struct.pack_into('<H',b,a+6,flags)
                if local_flags is not None:struct.pack_into('<H',b,a+6,local_flags)
                if method is not None:struct.pack_into('<H',b,a+8,method)
                p.write_bytes(b);q['archiveStamp']=i['aggregate']['stamp']=M.stamp(p.lstat());q['archiveSha256']=i['aggregate']['sha256']=H(b)
            if truncate:
                p.write_bytes(p.read_bytes()[:-1]);q['archiveStamp']=i['aggregate']['stamp']=M.stamp(p.lstat());q['archiveBytes']=i['aggregate']['bytes']=p.stat().st_size;q['archiveSha256']=i['aggregate']['sha256']=H(p.read_bytes())
            # Independent restriction stays fixed across caller repins.
            restrictions=dict(schema='usct.private-fresh-generation-measurement-restrictions/v1',
               generation=i['generation'],inventorySha256=H(J(i)),listingSha256=H(l),
               stopMembers=list(y['stopMembers']),measurementOnly=True)
            y['restrictionSha256']=H(J(restrictions))
            if mut:mut(i,q,y)
            y['inventorySha256']=q['inventorySha256']=H(J(i));y['planSha256']=H(J(q))
            seen=[];original=zipfile.ZipFile.open
            def open_one(z,entry,*args,**kwargs):
                seen.append(entry.filename)
                ret=original(z,entry,*args,**kwargs)
                if late:
                    old=ret.read
                    def read(n):
                        b=old(n)
                        if not b:
                            with p.open('ab') as f:f.write(b'invented mutation')
                        return b
                    ret.read=read
                return ret
            with patch.object(zipfile.ZipFile,'open',open_one):
                out=M.measure_member(p,J(i),l,J(q),J(y),'0'*64 if wrong_pin else H(J(y)),J(restrictions),'0'*64 if wrong_restriction else H(J(restrictions)))
            self.assertEqual(seen,[name]);self.assertEqual(out['memberSha256'],H(raw))
            self.assertEqual(out['memberBytes'],len(raw));self.assertTrue(out['originalMemberEofVerified'])
            self.assertNotIn('invented payload',str(out));self.assertFalse(out['releaseAuthority']);self.assertFalse(out['censusAuthority'])
            return out
    def test_positive(self):
        self.run_case()
        self.run_case(compression=zipfile.ZIP_STORED)
        self.run_case(descriptor=True,flags=0x0808)
        self.run_case(compression=zipfile.ZIP_STORED,descriptor=True,flags=0x0808)
    def test_stop_and_alias(self):
        for name in ('usc01.xml','usc25.xml','usc51.xml','usc52.xml','usc25A.xml','usc51a.xml','usc53.xml','usc7.xml'):
            with self.subTest(name=name),self.assertRaisesRegex(ValueError,'^measurement-held$'):self.run_case(name=name)
        for mut in (lambda i,q,y:y.update(stopMembers=['usc07.xml','usc25.xml','usc51.xml']),
                    lambda i,q,y:y.update(stopMembers=[]),lambda i,q,y:y.update(stopMembers=['usc25.xml','usc51.xml']),lambda i,q,y:y.update(stopMembers=['usc01.xml','usc25.xml','usc51.xml','USC52.xml']),lambda i,q,y:q.update(member='usc07A.xml'),
                    lambda i,q,y:q.update(member='USC07.xml')):
            with self.assertRaises(ValueError):self.run_case(mut=mut)
    def test_coherent_repinned_negatives(self):
        for mut in (lambda i,q,y:q.update(memberBytes=q['memberBytes']-1),
           lambda i,q,y:(q.update(memberBytes=1),i['members'][0].update(uncompressedBytes=1)),
           lambda i,q,y:(q.update(memberCrc32='00000000'),i['members'][0].update(crc32='00000000')),
           lambda i,q,y:(q.update(archiveSha256='0'*64),i['aggregate'].update(sha256='0'*64)),
           lambda i,q,y:y.update(maxMemberBytes=1),
           lambda i,q,y:i['members'][0].update(memberSha256='0'*64),
           lambda i,q,y:i['members'][0].update(memberPayloadVerified=True),
           lambda i,q,y:q.update(archiveEntries=1),
           lambda i,q,y:q.update(archiveStamp=[0]*8),
           lambda i,q,y:i['members'][0].update(flags=1),
           lambda i,q,y:i['members'][0].update(compressedBytes=1),
           lambda i,q,y:i['members'][0].update(headerOffset=1),
           lambda i,q,y:q.update(generation='foreign'),
           lambda i,q,y:q.update(memberBytes=True),
           lambda i,q,y:y.update(listingSha256='0'*64)):
            with self.assertRaisesRegex(ValueError,'^measurement-held$'):self.run_case(mut=mut)
        for options in (dict(duplicate=True),dict(late=True),dict(wrong_pin=True),dict(truncate=True),dict(wrong_restriction=True),dict(flags=16),dict(flags=1),dict(flags=4),dict(flags=0x1000),dict(local_flags=8),dict(method=0)):
            with self.assertRaisesRegex(ValueError,'^measurement-held$'):self.run_case(**options)

class RestoredBatch(unittest.TestCase):
    def controls(self,root,count=2,change=None,*,large=False,width=None,physical=False):
        original,_,listing,inv,base,_=Test().fixture(root,'usc07.xml')
        if physical:
            actual=width-1 if change=='large-short' else width
            block=b'x'*65536
            with zipfile.ZipFile(original,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=1) as z:
                with z.open('usc07.xml','w') as stream:
                    while actual:
                        size=min(len(block),actual);stream.write(block[:size]);actual-=size
                z.writestr('usc02.xml',b'other invented')
            if change in ('large-short','large-crc'):
                with zipfile.ZipFile(original) as z:
                    first=z.infolist()[0];central=z.start_dir
                # Coherently update outer byte pins while the invented
                # expanded stream stays one byte short / CRC-disagrees.
                with original.open('r+b') as stream:
                    for offset in ((22,central+24) if change=='large-short' else (14,central+16)):
                        stream.seek(offset)
                        stream.write(struct.pack('<I',width if change=='large-short' else first.CRC^1))
            with zipfile.ZipFile(original) as z:
                for row,entry in zip(inv['members'],z.infolist(),strict=True):
                    row.update(uncompressedBytes=entry.file_size,crc32=f'{entry.CRC:08x}',
                               compressedBytes=entry.compress_size,headerOffset=entry.header_offset,
                               flags=entry.flag_bits,compressionMethod=entry.compress_type)
            archive=original.read_bytes() # compressed invented fixture only
            sp=dict(bytes=len(archive),sha256=H(archive),stamp=M.stamp(original.lstat()))
            inv['aggregate'].update(sp)
            base.update(archiveBytes=sp['bytes'],archiveSha256=sp['sha256'],archiveStamp=sp['stamp'])
        if width is not None:inv['members'][0]['uncompressedBytes']=width
        restored=root/'restored.zip'
        restored.write_bytes(original.read_bytes())
        restored.chmod(0o600)
        os.setxattr(restored,'user.library-file-id',b'libfile_invented')
        os.setxattr(restored,'user.library-file-version',b'0')
        stops=['usc01.xml','usc25.xml','usc51.xml','usc52.xml']
        if change=='stop':stops.insert(1,'usc07.xml')
        if change=='total-cap':
            for row in inv['members']:row['uncompressedBytes']=9*1024*1024
        raw=J(inv)
        restriction=J(dict(schema='usct.private-fresh-generation-measurement-restrictions/v1',
            generation=base['generation'],inventorySha256=H(raw),listingSha256=H(listing),
            stopMembers=stops,measurementOnly=True))
        custody=J(dict(schema='usct.private-restored-archive-custody/v2',path=str(restored),
            libraryFileId='libfile_invented',backingFileId='file_invented',version=0,
            archiveBytes=base['archiveBytes'],archiveSha256=base['archiveSha256'],
            archiveEntries=base['archiveEntries'],
            archiveStamp=M.stamp(original.lstat() if change=='original-stamp' else restored.lstat()),
            opaqueReceiptSha256='a'*64))
        controls=[];targets=[]
        for i,row in enumerate(inv['members'][:count]):
            member=row['filename']; key=M.measurement_conflict_key(base['archiveSha256'],member)
            plan=J(dict(base,inventorySha256=H(raw),member=member,
                       memberBytes=row['uncompressedBytes'],memberCrc32=row['crc32']))
            policy=J(dict(schema='usct.private-fresh-member-measurement-policy/v1',
                inventorySha256=H(raw),listingSha256=H(listing),planSha256=H(plan),allowedMember=member,
                stopMembers=stops,maxMemberBytes=(row['uncompressedBytes'] if large and change!='widened-policy' else M.MAX_BYTES),
                measurementOnly=True,restrictionSha256=H(restriction)))
            e=J(dict(schema='usct.private-controlled-measurement-eligibility/v1',conflictKey=key,
                member=member,history='never-issued' if change=='never-issued' else 'prior-history-incomplete',
                proof='qualified-artifact-unavailable' if change!='unknown' else 'unknown',
                knownEquivalent=change=='known',decision='controlled-validation-approved',
                reviewEvidenceSha256='b'*64))
            c=J(dict(schema='usct.private-controlled-measurement-claim/v1',
                conflictKey='c'*64 if change=='crossed' else key,member=member,eligibilitySha256=H(e),
                state='consumed' if change=='consumed' else 'exclusive-claimed',registryCommitSha256='e'*64 if change=='mixed-commits' and i else 'd'*64))
            targets.append(dict(member=member,planSha256=H(plan),policySha256=H(policy),
                                eligibilitySha256=H(e),claimSha256=H(c)))
            controls.append((plan,policy,e,c))
        if change=='missing':controls.pop()
        if change=='duplicate':targets[-1]=targets[0];controls[-1]=controls[0]
        batch=J(dict(schema=M.RESTORED_LARGE_SINGLETON if large else 'usct.private-restored-member-batch/v2',inventorySha256=H(raw),
            listingSha256=H(listing),restrictionSha256=H(restriction),restoredCustodySha256=H(custody),
            targets=targets,measurementOnly=True))
        return restored,(raw,listing,restriction,H(restriction),batch,H(batch),custody,tuple(controls))

    def test_large_profile_exact_singleton_boundaries_before_io(self):
        cap=16*1024*1024
        for width,large,n,change,ok in ((cap,False,1,None,True),(cap+1,False,1,None,False),
                (cap,True,1,None,False),(cap+1,True,1,None,True),(M.MAX_BYTES,True,1,None,True),
                (M.MAX_BYTES+1,True,1,None,False),(cap+1,True,2,None,False),
                (cap+1,True,1,'widened-policy',False),(cap+1,True,1,'known',False),(cap+1,True,1,'stop',False)):
            with self.subTest(width=width,large=large,count=n,change=change),tempfile.TemporaryDirectory() as d:
                p,a=self.controls(Path(d),n,change,large=large,width=width)
                with patch.object(M,'_hold_pinned_archive',side_effect=AssertionError('unexpected archive access')):
                    if ok:
                        _,rows=M.approved_batch(*a)
                        self.assertEqual([x[0]['memberBytes'] for x in rows],[width])
                    else:
                        with self.assertRaises(ValueError):M.measure_restored_batch(p,*a)

    def test_large_stream_and_corrupt_or_short_invented_member(self):
        width=16*1024*1024+1
        for change in (None,'large-crc','large-short'):
            with self.subTest(change=change),tempfile.TemporaryDirectory() as d:
                p,a=self.controls(Path(d),1,change,large=True,width=width,physical=True)
                if change:
                    with self.assertRaisesRegex(ValueError,'^restored-batch-held$'):M.measure_restored_batch(p,*a)
                else:
                    r=M.measure_restored_batch(p,*a)
                    h=hashlib.sha256()
                    for _ in range(width//65536):h.update(b'x'*65536)
                    h.update(b'x'*(width%65536))
                    self.assertEqual(r['members'][0]['memberSha256'],h.hexdigest())
                    self.assertEqual(r['members'][0]['memberBytes'],width)
                    self.assertIs(r['members'][0]['originalMemberEofVerified'],True)
                    self.assertTrue(all(r[k] is False for k in
                                         ('candidateAuthority','censusAuthority','roleAuthority','releaseAuthority')))

    def test_restored_single_and_pair_one_outer_and_directory(self):
        for n in (1,2):
            with self.subTest(n=n),tempfile.TemporaryDirectory() as d:
                path,args=self.controls(Path(d),n)
                opened=[];real_open=zipfile.ZipFile.open
                def selected(z,entry,*args,**kw):
                    opened.append(entry.filename);return real_open(z,entry,*args,**kw)
                with patch.object(M,'_hold_pinned_archive',wraps=M._hold_pinned_archive) as hold, \
                     patch.object(M,'bound_selected_directory',wraps=M.bound_selected_directory) as directory, \
                     patch.object(zipfile.ZipFile,'open',selected):
                    out=M.measure_restored_batch(path,*args)
                hold.assert_called_once();directory.assert_called_once()
                self.assertEqual(opened,['usc07.xml','usc02.xml'][:n])
                self.assertEqual([r['memberSha256'] for r in out['members']],
                                 [H(b'invented payload only'*4000),H(b'other invented')][:n])
                self.assertFalse(out['historicalNeverIssuedProven'])
                self.assertFalse(out['releaseAuthority'])

    def test_control_width_and_type_rejected_before_any_digest(self):
        with tempfile.TemporaryDirectory() as d:
            path,args=self.controls(Path(d))
            for index,cap in ((0,128*1024),(1,1024**2),(2,8192),(4,8192),(6,8192),
                              (8,8192),(9,8192),(10,8192),(11,8192)):
                for invalid in (b'x'*(cap+1),bytearray(b'x'),b''):
                    with self.subTest(index=index,kind=type(invalid),width=len(invalid)):
                        bad=list(args)
                        if index<8:bad[index]=invalid
                        else:
                            target=list(bad[7][1]);target[index-8]=invalid
                            bad[7]=(bad[7][0],tuple(target))
                        with patch.object(M,'digest',side_effect=AssertionError('digest before width guard')), \
                             patch.object(M,'approved',side_effect=AssertionError('legacy join before width guard')), \
                             patch.object(M,'_hold_pinned_archive',side_effect=AssertionError('archive opened')):
                            with self.assertRaisesRegex(ValueError,'restored-batch-held'):
                                M.measure_restored_batch(path,*bad)

    def test_rejects_unapproved_before_outer(self):
        for change in ('stop','missing','duplicate','unknown','known','consumed','crossed','total-cap','never-issued','mixed-commits'):
            with self.subTest(change=change),tempfile.TemporaryDirectory() as d:
                path,args=self.controls(Path(d),change=change)
                with patch.object(M,'_hold_pinned_archive',side_effect=AssertionError('no open')):
                    with self.assertRaisesRegex(ValueError,'^restored-batch-held$'):
                        M.measure_restored_batch(path,*args)

    def test_restored_stamp_mismatch_rejected_before_archive_view(self):
        with tempfile.TemporaryDirectory() as d:
            path,args=self.controls(Path(d),change='original-stamp')
            with patch.object(M,'bound_selected_directory',side_effect=AssertionError('no directory')):
                with self.assertRaisesRegex(ValueError,'^restored-batch-held$'):
                    M.measure_restored_batch(path,*args)

    def test_second_member_or_late_xattr_change_never_returns_partial(self):
        for change in ('second','late-version'):
            with self.subTest(change=change),tempfile.TemporaryDirectory() as d:
                path,args=self.controls(Path(d))
                consumed=[];real=M._measure_selected;real_getxattr=os.getxattr;version_checks=[]
                def selected(archive,info,stream,plan,row):
                    consumed.append(plan['member'])
                    if change=='second' and len(consumed)==2:raise ValueError('invented late member CRC')
                    return real(archive,info,stream,plan,row)
                def xattr(fd,name):
                    if name=='user.library-file-version':
                        version_checks.append(name)
                        if change=='late-version' and len(version_checks)>1:return b'1'
                    return real_getxattr(fd,name)
                with patch.object(M,'_measure_selected',selected),patch.object(os,'getxattr',xattr):
                    with self.assertRaisesRegex(ValueError,'^restored-batch-held$'):
                        M.measure_restored_batch(path,*args)
                self.assertEqual(consumed,['usc07.xml','usc02.xml'])

if __name__=='__main__':unittest.main()

