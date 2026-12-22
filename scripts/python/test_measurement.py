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
if __name__=='__main__':unittest.main()
