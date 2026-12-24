"""Invented-only physical regression; no corpus or original claims."""
from copy import deepcopy
import os
from pathlib import Path
import tempfile
import unittest
import zipfile

from fresh_member_measurement import wire,digest,stamp
from private_audit_input_roster import approved,observe_audit_roster

class TestRoster(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path=Path(self.temp.name)/'invented.zip'
        names=[f'usc{n:02}.xml' for n in range(1,55) if n!=53]+['usc05A.xml','usc11a.xml','usc18a.xml','usc28a.xml','usc50A.xml']
        self.data={name:('invented:'+name).encode() for name in names}
        with zipfile.ZipFile(self.path,'w',compression=zipfile.ZIP_DEFLATED) as z:
            for name,raw in self.data.items():z.writestr(name,raw)
        os.setxattr(self.path,'user.library-file-id',b'libfile_invented')
        os.setxattr(self.path,'user.library-file-version',b'0')
        os.chmod(self.path,0o400)
        self.archive=self.path.read_bytes()
        self.listing=b'Invented listing fixture.'
        self.generation='invented-generation';self.edition='Online@120-12not11'
        self.rows=[]
        with zipfile.ZipFile(self.path) as z:
            self.central=z.start_dir
            for x in z.infolist():
                n=int(x.filename[3:5]);a=x.filename[5].lower()=='a'
                self.rows.append(dict(filename=x.filename,slot=f'usc:{n}'+('A' if a else ''),
                    family='appendix' if a else 'regular',uncompressedBytes=x.file_size,
                    compressedBytes=x.compress_size,compressionMethod=x.compress_type,flags=x.flag_bits,
                    crc32=f'{x.CRC:08x}',headerOffset=x.header_offset,memberSha256=None,
                    memberPayloadVerified=False,censusState='unknown',releaseAuthority=False))
        self.inv=dict(schema='usct.private-fresh-generation-source-inventory-proposal/v1',candidateOnly=True,
            censusAuthority=False,releaseAuthority=False,generation=self.generation,edition=self.edition,
            aggregate=dict(bytes=len(self.archive),sha256=digest(self.archive),centralDirectoryEntries=58,
                centralDirectoryStart=self.central,centralDirectoryBytes=len(self.archive)-22-self.central,
                sourceLibraryFileId='libfile_invented',sourceBackingFileId='file_invented',sourceVersion=0),
            publisherListing=dict(bytes=len(self.listing),sha256=digest(self.listing),url='https://uscode.house.gov/download.html',
                resolvedURL='https://uscode.house.gov/download.html'),members=self.rows)
        self.stops=['usc01.xml','usc05a.xml','usc25.xml','usc51.xml','usc52.xml']
        self.prior=[dict(member=r['filename'],memberBytes=r['uncompressedBytes'],memberCrc32=r['crc32'],
                    state='missing',memberSha256=None,evidenceSha256=None) for r in self.rows]
        self.entry('usc03.xml').update(state='verified',memberSha256=digest(self.data['usc03.xml']),evidenceSha256='a'*64)
        self.entry('usc04.xml').update(state='conflict',evidenceSha256='b'*64)
        self.targets=['usc02.xml','usc06.xml','usc11a.xml']
    def entry(self,name):return next(x for x in self.prior if x['member']==name)
    def inputs(self):
        inv=wire(self.inv)
        restriction=wire(dict(schema='usct.private-fresh-generation-measurement-restrictions/v1',
            generation=self.generation,inventorySha256=digest(inv),listingSha256=digest(self.listing),
            stopMembers=self.stops,measurementOnly=True))
        custody=wire(dict(schema='usct.private-restored-archive-custody/v2',path=str(self.path),
            libraryFileId='libfile_invented',backingFileId='file_invented',version=0,
            archiveSha256=digest(self.archive),archiveBytes=len(self.archive),archiveEntries=58,
            archiveStamp=stamp(self.path.stat()),opaqueReceiptSha256='c'*64))
        prior=wire(dict(schema='usct.private-audit-input-prior-digests/v1',generation=self.generation,
            edition=self.edition,archiveSha256=digest(self.archive),inventorySha256=digest(inv),rows=self.prior))
        def stop(name):return name.lower() in self.stops or name.lower()[:5]+'.xml' in self.stops
        policy=dict(schema='usct.private-audit-input-roster-policy/v1',generation=self.generation,edition=self.edition,
            inventorySha256=digest(inv),listingSha256=digest(self.listing),restrictionSha256=digest(restriction),
            restoredCustodySha256=digest(custody),priorSha256=digest(prior),auditInputOnly=True,priorScopeReviewed=True,
            maxExpandedBytes=sum(r['uncompressedBytes'] for r in self.rows if not stop(r['filename'])),
            targets=[dict(member=name,reviewEvidenceSha256='d'*64,priorDisposition='reviewed-material-purpose-overlap')
                     for name in self.targets])
        return inv,self.listing,restriction,custody,prior,wire(policy),digest(wire(policy)),digest(restriction)
    def run_roster(self):
        return observe_audit_roster(self.path,*self.inputs())
    def test_exact(self):
        from unittest.mock import patch
        opened=[]
        original=zipfile.ZipFile.open
        def tracking(z,name,*args,**kwargs):
            opened.append(name.filename if isinstance(name,zipfile.ZipInfo) else name)
            return original(z,name,*args,**kwargs)
        with patch.object(zipfile.ZipFile,'open',tracking):
            result=self.run_roster()
        self.assertEqual(opened,self.targets)
        self.assertEqual(len(result['members']),58)
        self.assertEqual(result['reserved'],{'slot':'usc:53','state':'reserved','memberSha256':None})
        for row in result['members']:
            n=row['member']
            if n in self.targets:
                self.assertEqual((row['state'],row['memberSha256'],row['originalMemberEofVerified']),
                                 ('audit-observed',digest(self.data[n]),True))
            elif n=='usc03.xml':
                self.assertEqual((row['state'],row['memberSha256'],row['originalMemberEofVerified']),
                                 ('prior-verified',digest(self.data[n]),False))
            else:
                self.assertIsNone(row['memberSha256'])
        self.assertEqual(next(r for r in result['members'] if r['member']=='usc04.xml')['state'],'conflict')
        self.assertEqual(sum(r['state']=='stop' for r in result['members']),5)
        for flag in ('acquisitionAuthority','candidateAuthority','censusAuthority','roleAuthority','releaseAuthority'):
            self.assertIs(result[flag],False)
    def test_coherent_policy_negative(self):
        for target in ('usc01.xml','usc05A.xml','usc03.xml','usc04.xml','usc53.xml','usc02.xml'):
            with self.subTest(target=target):
                original=self.targets[:]
                self.targets=[target]+original
                with self.assertRaisesRegex(ValueError,'audit-input-roster-held'):
                    self.run_roster()
                self.targets=original
    def test_changed_roster(self):
        old=self.rows[1]['crc32'];old_prior=self.prior[1]['memberCrc32']
        self.rows[1]['crc32']=self.prior[1]['memberCrc32']='00000000'
        with self.assertRaisesRegex(ValueError,'audit-input-roster-held'):self.run_roster()
        self.rows[1]['crc32']=old;self.prior[1]['memberCrc32']=old_prior
        self.inv['aggregate']['centralDirectoryBytes']+=1
        with self.assertRaisesRegex(ValueError,'audit-input-roster-held'):self.run_roster()
        self.inv['aggregate']['centralDirectoryBytes']-=1
        # Alternate-case appendix is not a second permitted spelling.
        row=next(r for r in self.rows if r['filename']=='usc18a.xml')
        old_row=self.entry('usc18a.xml')
        row['filename']=old_row['member']='usc18A.xml'
        with self.assertRaises(ValueError):approved(*self.inputs())
        with self.assertRaisesRegex(ValueError,'audit-input-roster-held'):self.run_roster()
        row['filename']=old_row['member']='usc18a.xml'
        self.rows[1]['filename']=self.rows[0]['filename']
        with self.assertRaisesRegex(ValueError,'audit-input-roster-held'):self.run_roster()
    def test_malformed_prior_and_detached_pin(self):
        self.entry('usc03.xml')['memberBytes']+=1
        with self.assertRaisesRegex(ValueError,'audit-input-roster-held'):self.run_roster()
        self.entry('usc03.xml')['memberBytes']-=1
        inputs=self.inputs()
        with self.assertRaisesRegex(ValueError,'audit-input-roster-held'):
            observe_audit_roster(self.path,*inputs[:-2],'0'*64,inputs[-1])
        # A coherent new policy cannot silently override the separately pinned STOP set.
        old=inputs[-1]
        self.stops.remove('usc01.xml');self.targets.insert(0,'usc01.xml')
        changed=self.inputs()
        with self.assertRaisesRegex(ValueError,'audit-input-roster-held'):
            observe_audit_roster(self.path,*changed[:-1],old)

if __name__=='__main__':unittest.main()
