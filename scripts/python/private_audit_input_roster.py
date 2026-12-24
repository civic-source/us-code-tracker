"""Opt-in audit-input identity roster; never an acquisition or release receipt.

An independently issued policy must expressly review every exact target's
prior digest-read history for this distinct diagnostic purpose. This helper
does not reserve, replay or revise any acquisition claim. No XML is retained.
"""
import os
import json
import re
import stat
import zipfile
import zlib

from fresh_member_measurement import _measure_selected, digest, name_ok, need, pinned, stamp
from olrc_archive_member import MAX_BYTES, _hold_pinned_archive, _selected_rows, bound_selected_directory

POLICY = 'usct.private-audit-input-roster-policy/v1'
PRIOR = 'usct.private-audit-input-prior-digests/v1'
RESULT = 'usct.private-audit-input-roster/v1'
MAX_TOTAL = 768 * 1024**2
HEX = re.compile('[0-9a-f]{64}')
CRC = re.compile('[0-9a-f]{8}')
SOURCE_KEYS = ('filename', 'uncompressedBytes', 'crc32')
ROW_KEYS = set(SOURCE_KEYS) | {'slot', 'family', 'compressedBytes', 'compressionMethod', 'flags', 'headerOffset'}

def hash_ok(value):
    return type(value) is str and HEX.fullmatch(value) is not None

def integer(value, lo, hi):
    return type(value) is int and lo <= value <= hi

def stopped(name, stops):
    name = name.lower()
    return name in stops or name[:5] + '.xml' in stops

def row_geometry(row, archive_bytes):
    need(type(row) is dict and ROW_KEYS <= row.keys() and name_ok(row['filename']))
    match = re.fullmatch(r'usc([0-9]{2})([Aa]?)\.xml', row['filename'])
    number = int(match[1])
    append = bool(match[2])
    need(row['slot'] == f'usc:{number}' + ('A' if append else '') and
         row['family'] == ('appendix' if append else 'regular') and
         integer(row['uncompressedBytes'], 1, MAX_BYTES) and
         type(row['crc32']) is str and CRC.fullmatch(row['crc32']) and
         integer(row['compressedBytes'], 1, archive_bytes) and
         integer(row['compressionMethod'], 0, 8) and row['compressionMethod'] in (0, 8) and
         integer(row['flags'], 0, 0xffff) and not row['flags'] & ~0x0808 and
         integer(row['headerOffset'], 0, archive_bytes - 30) and
         row.get('memberSha256') is None and row.get('memberPayloadVerified') is False and
         row.get('censusState')=='unknown' and row.get('releaseAuthority') is False)
    return row

def approved(inventory_raw, listing_raw, restriction_raw, custody_raw, prior_raw, policy_raw, reviewed_policy_sha, reviewed_restriction_sha):
    policy = pinned(policy_raw, reviewed_policy_sha, 128*1024)
    need(set(policy) == {'schema', 'generation', 'edition', 'inventorySha256', 'listingSha256',
                         'restrictionSha256', 'restoredCustodySha256', 'priorSha256',
                         'targets', 'maxExpandedBytes', 'auditInputOnly', 'priorScopeReviewed'} and
         policy['schema'] == POLICY and policy['auditInputOnly'] is True and
         policy['priorScopeReviewed'] is True and integer(policy['maxExpandedBytes'], 1, MAX_TOTAL))
    inv = pinned(inventory_raw, policy['inventorySha256'], 128*1024)
    need(policy['restrictionSha256']==reviewed_restriction_sha)
    restriction = pinned(restriction_raw, reviewed_restriction_sha, 8192)
    custody = pinned(custody_raw, policy['restoredCustodySha256'], 8192)
    prior = pinned(prior_raw, policy['priorSha256'], 128*1024)
    need(inv['schema'] == 'usct.private-fresh-generation-source-inventory-proposal/v1' and
         inv['candidateOnly'] is True and inv['censusAuthority'] is inv['releaseAuthority'] is False and
         type(policy['generation']) is str and re.fullmatch('[A-Za-z0-9-]{1,80}', policy['generation']) and
         type(policy['edition']) is str and re.fullmatch(r'Online@[0-9]+-[0-9]+(?:not[0-9]+)*', policy['edition']) and
         policy['generation'] == inv['generation'] == restriction['generation'] == prior['generation'] and
         policy['edition'] == inv['edition'] == prior['edition'])
    listing = inv['publisherListing']
    need(type(listing_raw) is bytes and 0 < len(listing_raw) <= 1024**2 and
         digest(listing_raw) == policy['listingSha256'] == listing['sha256'] and
         len(listing_raw) == listing['bytes'] and listing['url'] == listing['resolvedURL'] ==
         'https://uscode.house.gov/download.html')
    need(set(restriction) == {'schema','generation','inventorySha256','listingSha256','stopMembers','measurementOnly'} and
         restriction['schema'] == 'usct.private-fresh-generation-measurement-restrictions/v1' and
         restriction['measurementOnly'] is True and restriction['inventorySha256'] == policy['inventorySha256'] and
         restriction['listingSha256'] == policy['listingSha256'])
    stops = restriction['stopMembers']
    need(type(stops) is list and len(stops) <= 64 and all(name_ok(n) and n == n.lower() for n in stops)
         and stops == sorted(set(stops)))
    a = inv['aggregate']
    need(set(custody) == {'schema','path','libraryFileId','backingFileId','version','archiveSha256',
                         'archiveBytes','archiveEntries','archiveStamp','opaqueReceiptSha256'} and
         custody['schema'] == 'usct.private-restored-archive-custody/v2' and
         hash_ok(custody['archiveSha256']) and hash_ok(custody['opaqueReceiptSha256']) and
         integer(custody['archiveBytes'],1,MAX_BYTES) and integer(custody['archiveEntries'],2,64) and
         type(custody['version']) is int and custody['version'] == 0 and
         type(custody['path']) is str and custody['path'].startswith('/') and
         custody['archiveSha256'] == a['sha256'] and custody['archiveBytes'] == a['bytes'] and
         custody['archiveEntries'] == a['centralDirectoryEntries'] and
         custody['libraryFileId'] == a['sourceLibraryFileId'] and custody['backingFileId'] == a['sourceBackingFileId'] and
         custody['version'] == a['sourceVersion'] and
         re.fullmatch(r'libfile[_-][A-Za-z0-9_-]{1,200}',custody['libraryFileId']) and
         re.fullmatch(r'file[_-][A-Za-z0-9_-]{1,200}',custody['backingFileId']))
    st = custody['archiveStamp']
    need(type(st) is list and len(st)==8 and all(integer(x,0,2**64-1) for x in st) and
         stat.S_ISREG(st[2]) and not st[2]&0o022 and st[3]==1 and st[5]==custody['archiveBytes'])
    rows = inv['members']
    need(type(rows) is list and len(rows)==custody['archiveEntries'])
    rows = [row_geometry(r, custody['archiveBytes']) for r in rows]
    names = [r['filename'] for r in rows]
    need(len({n.lower() for n in names}) == len(names) == len({r['slot'] for r in rows}) ==
         len({r['headerOffset'] for r in rows}) and
         all(n in {x.lower() for x in names} for n in stops))
    # Complete inventory partition includes reserved Title 53 separately;
    # a reserved member must never be fabricated or selected.
    expected_names={f'usc{n:02}.xml' for n in range(1,55) if n!=53} | {
        'usc05A.xml','usc11a.xml','usc18a.xml','usc28a.xml','usc50A.xml'}
    need(set(names)==expected_names and custody['archiveEntries']==58 and
         policy['maxExpandedBytes']==sum(r['uncompressedBytes'] for r in rows if not stopped(r['filename'],stops)))
    central=a['centralDirectoryStart']
    need(integer(central,1,custody['archiveBytes']-22) and
         integer(a['centralDirectoryBytes'],1,256*1024))
    ordered=sorted(rows,key=lambda r:r['headerOffset'])
    for index,row in enumerate(ordered):
        limit=ordered[index+1]['headerOffset'] if index+1<len(ordered) else central
        need(row['headerOffset']+30+row['compressedBytes']<=limit)
    need(set(prior) == {'schema','generation','edition','archiveSha256','inventorySha256','rows'} and
         prior['schema']==PRIOR and prior['archiveSha256']==a['sha256'] and
         prior['inventorySha256']==policy['inventorySha256'] and type(prior['rows']) is list and
         len(prior['rows'])==len(rows))
    targets=policy['targets']
    need(type(targets) is list and len(targets)<=len(rows) and
         all(type(x) is dict and set(x)=={'member','reviewEvidenceSha256','priorDisposition'} and
             x['priorDisposition'] in ('reviewed-missing-diagnostic-input','reviewed-material-purpose-overlap') and
             hash_ok(x['reviewEvidenceSha256']) and name_ok(x['member']) for x in targets))
    target_names=[x['member'] for x in targets]; need(len(set(target_names))==len(target_names))
    target_map={x['member']:x for x in targets}
    need(target_names==[n for n in names if n in target_map])
    out=[]; chosen=[]
    for row, old in zip(rows,prior['rows'],strict=True):
        name=row['filename']
        need(type(old) is dict and set(old)=={'member','memberBytes','memberCrc32','state','memberSha256','evidenceSha256'} and
             old['member']==name and type(old['memberBytes']) is int and old['memberBytes']==row['uncompressedBytes'] and
             old['memberCrc32']==row['crc32'] and old['state'] in ('verified','missing','held','conflict'))
        verified=old['state']=='verified'
        need((verified and hash_ok(old['memberSha256']) and hash_ok(old['evidenceSha256'])) or
             (not verified and old['memberSha256'] is None and
              (old['evidenceSha256'] is None if old['state']=='missing' else hash_ok(old['evidenceSha256']))))
        stop=stopped(name,stops)
        target=target_map.get(name)
        if target:
            need(not stop and not verified and old['state']=='missing')
            chosen.append(row)
        out.append(dict(member=name,slot=row['slot'],memberBytes=row['uncompressedBytes'],
             memberCrc32=row['crc32'],memberSha256=old['memberSha256'] if verified and not stop else None,
             state='stop' if stop else ('prior-verified' if verified else ('pending' if target else old['state'])),
             priorEvidenceSha256=old['evidenceSha256'],originalMemberEofVerified=False))
    need(len(chosen)==len(targets) and sum(r['uncompressedBytes'] for r in chosen)<=policy['maxExpandedBytes'])
    return policy,custody,rows,chosen,out

def observe_audit_roster(path, inventory_raw, listing_raw, restriction_raw, custody_raw,
                         prior_raw, policy_raw, reviewed_policy_sha, reviewed_restriction_sha):
    try:
        policy,custody,rows,chosen,out=approved(inventory_raw,listing_raw,restriction_raw,custody_raw,
                                               prior_raw,policy_raw,reviewed_policy_sha,reviewed_restriction_sha)
        path=os.fspath(path)
        need(path==custody['path']==os.path.realpath(path))
        def held(stream):
            fd=stream.fileno()
            need(stamp(os.lstat(path))==stamp(os.fstat(fd))==custody['archiveStamp'] and
                 os.getxattr(fd,'user.library-file-id')==custody['libraryFileId'].encode('ascii') and
                 os.getxattr(fd,'user.library-file-version')==b'0')
        observed={}
        with _hold_pinned_archive(path,custody['archiveBytes'],custody['archiveSha256'],_preflight=held) as stream:
            bound_selected_directory(stream,custody['archiveEntries'])
            with zipfile.ZipFile(stream) as archive:
                members=_selected_rows(archive,custody['archiveEntries'])
                central=json.loads(inventory_raw)['aggregate']
                need(members.keys()=={r['filename'] for r in rows} and
                     archive.start_dir==central['centralDirectoryStart'] and
                     custody['archiveBytes']-archive.start_dir-22-len(archive.comment)==central['centralDirectoryBytes'])
                for row in rows:
                    info=members[row['filename']]
                    need(info.orig_filename==row['filename'] and not info.is_dir() and
                         info.file_size==row['uncompressedBytes'] and info.CRC==int(row['crc32'],16) and
                         info.flag_bits==row['flags'] and info.compress_type==row['compressionMethod'] and
                         info.compress_size==row['compressedBytes'] and info.header_offset==row['headerOffset'])
                for row in chosen:
                    name=row['filename']
                    plan={'member':name,'memberBytes':row['uncompressedBytes'],'memberCrc32':row['crc32']}
                    width,crc,sha=_measure_selected(archive,members[name],stream,plan,row)
                    observed[name]=(width,crc,sha)
            held(stream)
        for row in out:
            if row['member'] in observed:
                width,crc,sha=observed[row['member']]
                need(width==row['memberBytes'] and f'{crc:08x}'==row['memberCrc32'])
                row.update(state='audit-observed',memberSha256=sha,originalMemberEofVerified=True)
        return dict(schema=RESULT,generation=policy['generation'],edition=policy['edition'],
                    archiveSha256=custody['archiveSha256'],policySha256=reviewed_policy_sha,
                    inventorySha256=policy['inventorySha256'],listingSha256=policy['listingSha256'],
                    priorSha256=policy['priorSha256'],restoredCustodySha256=policy['restoredCustodySha256'],
                    restrictionSha256=policy['restrictionSha256'],members=out,
                    reserved={'slot':'usc:53','state':'reserved','memberSha256':None},
                    candidateAuthority=False,censusAuthority=False,roleAuthority=False,releaseAuthority=False,
                    acquisitionAuthority=False,auditInputOnly=True)
    except (OSError,ValueError,TypeError,KeyError,AttributeError,RuntimeError,EOFError,
            zipfile.BadZipFile,zlib.error,RecursionError):
        raise ValueError('audit-input-roster-held') from None
