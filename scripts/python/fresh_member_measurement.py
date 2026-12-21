"""Opt-in first measurement of one member, never a source/census authority.

The detached policy SHA must be supplied by an independent trust boundary,
not issued from the inventory, plan, or requested member. This is transport
only; callers are responsible for pinning the observer and enforcing one shot.
"""
import hashlib
import json
import os
import re
import stat
import struct
import zipfile
import zlib
from olrc_archive_member import MAX_BYTES, BLOCK, _hold_pinned_archive, bound_selected_directory, _selected_rows

MEMBER = re.compile(r'usc(?:0[1-9]|[1-4][0-9]|5[0-4])[Aa]?\.xml')
HEX = re.compile('[0-9a-f]{64}')
CRC = re.compile('[0-9a-f]{8}')

def need(ok):
    if not ok:raise ValueError('measurement-held')

def wire(value):
    return json.dumps(value,ensure_ascii=True,sort_keys=True,separators=(',',':'),allow_nan=False).encode('ascii')+b'\n'

def digest(raw):return hashlib.sha256(raw).hexdigest()

def pinned(raw,sha,cap):
    need(type(raw) is bytes and 0<len(raw)<=cap and type(sha) is str and HEX.fullmatch(sha) and digest(raw)==sha)
    obj=json.loads(raw);need(type(obj) is dict and wire(obj)==raw);return obj

def stamp(s):
    return [s.st_dev,s.st_ino,s.st_mode,s.st_nlink,s.st_uid,s.st_size,s.st_mtime_ns,s.st_ctime_ns]

def name_ok(n):
    return type(n) is str and MEMBER.fullmatch(n) and n.lower()!='usc53.xml' 

def approved(inventory_raw, listing_raw, plan_raw, policy_raw, reviewed_policy_sha, restriction_raw, reviewed_restriction_sha):
    restriction=pinned(restriction_raw,reviewed_restriction_sha,8192)
    need(set(restriction)=={'schema','generation','inventorySha256','listingSha256','stopMembers','measurementOnly'} and
         restriction['schema']=='usct.private-fresh-generation-measurement-restrictions/v1' and restriction['measurementOnly'] is True)
    stops=restriction['stopMembers']
    need(type(stops) is list and len(stops)<=64 and all(type(n) is str and MEMBER.fullmatch(n) and n==n.lower() for n in stops)
         and stops==sorted(set(stops)))
    policy=pinned(policy_raw,reviewed_policy_sha,8192)
    need(set(policy)=={'schema','inventorySha256','listingSha256','planSha256','allowedMember','stopMembers','maxMemberBytes','measurementOnly','restrictionSha256'} and
         policy['schema']=='usct.private-fresh-member-measurement-policy/v1' and policy['measurementOnly'] is True and
         name_ok(policy['allowedMember']) and type(policy['maxMemberBytes']) is int and 0<policy['maxMemberBytes']<=MAX_BYTES)
    chosen=policy['allowedMember'].lower()
    need(policy['restrictionSha256']==reviewed_restriction_sha and policy['stopMembers']==stops and
         policy['inventorySha256']==restriction['inventorySha256'] and policy['listingSha256']==restriction['listingSha256'] and
         chosen not in stops and chosen[:5]+'.xml' not in stops)
    inv=pinned(inventory_raw,policy['inventorySha256'],128*1024)
    need(type(listing_raw) is bytes and 0<len(listing_raw)<=1024**2 and digest(listing_raw)==policy['listingSha256']==inv['publisherListing']['sha256'] and len(listing_raw)==inv['publisherListing']['bytes'])
    plan=pinned(plan_raw,policy['planSha256'],8192)
    need(set(plan)=={'schema','generation','inventorySha256','listingSha256','member','archiveSha256','archiveBytes','archiveEntries','archiveStamp','memberBytes','memberCrc32','measurementOnly'} and
         plan['schema']=='usct.private-fresh-member-measurement-plan/v1' and plan['measurementOnly'] is True and
         inv['schema']=='usct.private-fresh-generation-source-inventory-proposal/v1' and inv['candidateOnly'] is True and
         inv['censusAuthority'] is inv['releaseAuthority'] is False and
         type(plan['generation']) is str and re.fullmatch('[A-Za-z0-9-]{1,80}',plan['generation']) and
         plan['generation']==inv['generation']==restriction['generation'] and plan['inventorySha256']==policy['inventorySha256'] and plan['listingSha256']==policy['listingSha256'] and plan['member']==policy['allowedMember'])
    agg=inv['aggregate'];rows=inv['members'];n=plan['archiveEntries']
    need(type(n) is int and 1<n<=64 and type(rows) is list and len(rows)==n==agg['centralDirectoryEntries'] and
         all(type(r) is dict and type(r['filename']) is str and MEMBER.fullmatch(r['filename']) for r in rows) and
         len({r['filename'].lower() for r in rows})==n)
    row=next((r for r in rows if r['filename']==plan['member']),None)
    need(row is not None and row['memberSha256'] is None and row['memberPayloadVerified'] is False and
         row['censusState']=='unknown' and row['releaseAuthority'] is False)
    width=plan['memberBytes'];archive_bytes=plan['archiveBytes'];archive_sha=plan['archiveSha256']
    need(type(width) is int and 0<width<=policy['maxMemberBytes'] and width==row['uncompressedBytes'] and
         type(row['uncompressedBytes']) is int and type(archive_bytes) is int and 0<archive_bytes<=MAX_BYTES and
         archive_bytes==agg['bytes'] and type(agg['bytes']) is int and type(archive_sha) is str and HEX.fullmatch(archive_sha) and archive_sha==agg['sha256'] and
         type(plan['memberCrc32']) is str and CRC.fullmatch(plan['memberCrc32']) and plan['memberCrc32']==row['crc32'])
    st=plan['archiveStamp'];need(type(st) is list and len(st)==8 and all(type(x) is int and x>=0 for x in st) and
         st==agg['stamp'] and stat.S_ISREG(st[2]) and st[3]==1 and st[5]==archive_bytes)
    need(type(row['flags']) is int and row['flags']&~0x0808==0 and type(row['compressionMethod']) is int and row['compressionMethod'] in (0,8) and
         type(row['compressedBytes']) is int and 0<row['compressedBytes']<=archive_bytes and
         type(row['headerOffset']) is int and 0<=row['headerOffset']<archive_bytes)
    return plan,row

def measure_member(path,inventory_raw,listing_raw,plan_raw,policy_raw,reviewed_policy_sha,restriction_raw,reviewed_restriction_sha):
    """Only the single selected member is streamed; result after outer postflight."""
    try:
        plan,row=approved(inventory_raw,listing_raw,plan_raw,policy_raw,reviewed_policy_sha,restriction_raw,reviewed_restriction_sha)
        width=plan['memberBytes'];crc=int(plan['memberCrc32'],16)
        need(stamp(os.lstat(path))==plan['archiveStamp'])
        with _hold_pinned_archive(path,plan['archiveBytes'],plan['archiveSha256']) as stream:
            need(stamp(os.fstat(stream.fileno()))==plan['archiveStamp'])
            bound_selected_directory(stream,plan['archiveEntries'])
            with zipfile.ZipFile(stream) as archive:
                info=_selected_rows(archive,plan['archiveEntries']).get(plan['member'])
                need(info is not None and info.orig_filename==plan['member'] and not info.is_dir() and
                     info.file_size==width and info.CRC==crc and info.flag_bits==row['flags'] and
                     info.compress_type==row['compressionMethod'] and info.compress_size==row['compressedBytes'] and
                     info.header_offset==row['headerOffset'] and info.flag_bits&~0x0808==0)
                # Compare local fixed header flags/method to the trusted central
                # row before opening only this member. No local payload read.
                header=os.pread(stream.fileno(),30,info.header_offset)
                need(len(header)==30 and header[:4]==b'PK\x03\x04')
                flags,method=struct.unpack_from('<HH',header,6)
                need(flags==info.flag_bits and method==info.compress_type)
                count=checksum=0;hasher=hashlib.sha256()
                with archive.open(info) as member:
                    while True:
                        requested=min(BLOCK,width-count+1);need(requested>0)
                        chunk=member.read(requested)
                        need(type(chunk) is bytes and len(chunk)<=requested and count+len(chunk)<=width)
                        if not chunk:break
                        count+=len(chunk);hasher.update(chunk);checksum=zlib.crc32(chunk,checksum)
                    need(count==width and checksum==crc)
            need(stamp(os.fstat(stream.fileno()))==plan['archiveStamp'])
        need(stamp(os.lstat(path))==plan['archiveStamp'])
        return dict(schema='usct.private-fresh-member-digest-measurement/v1',generation=plan['generation'],
          archiveSha256=plan['archiveSha256'],inventorySha256=plan['inventorySha256'],listingSha256=plan['listingSha256'],
          planSha256=digest(plan_raw),policySha256=reviewed_policy_sha,restrictionSha256=reviewed_restriction_sha,member=plan['member'],memberBytes=count,
          memberCrc32=f'{checksum:08x}',memberSha256=hasher.hexdigest(),originalMemberEofVerified=True,
          measurementOnly=True,candidateAuthority=False,censusAuthority=False,roleAuthority=False,releaseAuthority=False)
    except (OSError,ValueError,TypeError,KeyError,AttributeError,RuntimeError,EOFError,zipfile.BadZipFile,zlib.error,RecursionError):
        raise ValueError('measurement-held') from None
