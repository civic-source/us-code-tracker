"""Opt-in independent grouped-list occurrence census comparator.

The existing Expat candidate roster stays unchanged. Every physical owner
must match the entire ordered comparator, including identity-held rows. Only
one exact two-locator publisher list shape is recognized; other shapes hold
the whole proof. No role, route, search or publication inference.
"""
from collections import Counter
from hashlib import sha256
import json
import re
from xml.etree import ElementTree as ET
from zlib import crc32

from regular_ordered_census import (N, NS, STRUCTURAL, AUXILIARY, OWNER, HEX, EDITION,
    MAX_MEMBER, MAX_ROWS, MAX_ROSTER, MAX_DEPTH, MAX_NODES, STATUSES,
    _Tree, one, literal, coordinate, native_locator, status_token, wire, domain, append, need)
from owned_title_inventory import disposition
from olrc_archive_member import read_pinned

SCHEMA='usct.private-independent-grouped-ordered-census/v1'
FLAGS=dict(censusAuthority=False,roleAuthority=False,routeAuthority=False,searchAuthority=False,releaseEligible=False)


def _candidate_rows(raw,pin):
    need(type(raw) is bytes and 0<len(raw)<=MAX_ROSTER and type(pin) is str and HEX.fullmatch(pin) and
         sha256(raw).hexdigest()==pin and raw.endswith(b'\n'),'grouped-roster-pin')
    lines=raw.splitlines(keepends=True)
    need(0<len(lines)<=MAX_ROWS,'grouped-roster-count')
    rows=[];owners=set();previous=(-1,-1)
    for line in lines:
        need(len(line)<=384,'grouped-roster-line')
        row=json.loads(line)
        need(type(row) is list and len(row)==8 and wire(row)+b'\n'==line and
             all(type(n) is int and 0<=n<=MAX_ROWS for n in row[:2]) and tuple(row[:2])>previous and
             row[2] in ('native','identity-held') and all(type(row[i]) is str and HEX.fullmatch(row[i]) for i in (3,6)) and
             ((row[2]=='native' and type(row[4]) is str and HEX.fullmatch(row[4])) or
              (row[2]=='identity-held' and row[4] is None)) and
             type(row[5]) is str and row[5] in STATUSES-{'unknown'} and row[7]=='unseen' and row[3] not in owners,
             'grouped-roster-shape')
        rows.append(row);owners.add(row[3]);previous=tuple(row[:2])
    return rows


def _parse(raw,title,edition):
    need(type(raw) is bytes and 0<len(raw)<=MAX_MEMBER,'grouped-member-cap')
    try:
        text=raw.decode('utf-8')
        need('\x00' not in text and not re.search(r'<!\s*(?:DOCTYPE|ENTITY)\b',text,re.I),'grouped-xml-declaration')
        decl=re.match(r'\A\ufeff?<\?xml[ \t\r\n]+(.*?)\?>',text,re.S)
        if decl:
            encoding=re.search(r"\bencoding\s*=\s*(['\"])([^'\"]+)\1",decl[1])
            need(encoding is None or encoding[2].lower()=='utf-8','grouped-xml-declaration')
        root=ET.fromstring(raw,parser=ET.XMLParser(target=_Tree()))
    except (UnicodeError,ET.ParseError,LookupError):
        raise ValueError('grouped-source-xml') from None
    pending=[(root,1)];count=0;ids=set()
    while pending:
        node,depth=pending.pop();count+=1
        need(count<=MAX_NODES and depth<=MAX_DEPTH and len(node.attrib)<=24 and
             sum(len(k)+len(v) for k,v in node.attrib.items())<=4096,'grouped-resource')
        # No shadow aliases or globally repeated identities, including in text
        # and auxiliary children. This deliberately holds ambiguous publishers.
        for k,v in node.attrib.items():
            local=k.rsplit('}',1)[-1]
            need(local not in ('id','identifier','status','value') or k==local,'grouped-shadow')
            if k=='id':
                norm=v.strip().lower()
                need(bool(norm) and norm not in ids,'grouped-global-id')
                ids.add(norm)
        pending.extend((child,depth+1) for child in node)
    prefix='/us/usc/t'+title
    need(root.tag==N+'uscDoc' and root.get('identifier')==prefix,'grouped-envelope')
    meta,main=one(root,'meta'),one(root,'main');owner_title=one(main,'title')
    need(len(root)==2 and len(main)==1 and owner_title.get('identifier')==prefix and
         one(owner_title,'num').get('value')==title and literal(one(meta,'docNumber'))==title and
         literal(one(meta,'docPublicationName'))==edition and
         all(x.tag not in (N+'main',N+'title') for x in meta.iter()),'grouped-envelope')
    return root,main,owner_title,prefix


def _compare(raw,*,member,member_bytes,member_sha256,member_crc32,edition,
             expected_roster,expected_roster_sha256):
    """Pure exact member bytes/roster comparison (not outer archive custody)."""
    match=re.fullmatch(r'usc(0[1-9]|[1-9][0-9])\.xml',member) if type(member) is str else None
    need(match is not None and type(member_bytes) is int and 0<member_bytes<=MAX_MEMBER and
         type(member_sha256) is str and HEX.fullmatch(member_sha256) and
         type(member_crc32) is str and re.fullmatch('[0-9a-f]{8}',member_crc32) and
         type(edition) is str and EDITION.fullmatch(edition) and type(raw) is bytes and len(raw)==member_bytes and
         sha256(raw).hexdigest()==member_sha256 and f'{crc32(raw):08x}'==member_crc32,'grouped-source-pin')
    expected=_candidate_rows(expected_roster,expected_roster_sha256)
    title=str(int(match[1]));root,main,owner_title,prefix=_parse(raw,title,edition)
    top=[coordinate(root,0,prefix),coordinate(main,list(root).index(main),prefix),coordinate(owner_title,0,prefix)]
    rows=[];groups=[];used_locators=set();used_owners=set();statuses=Counter()
    all_identity=sha256(b'usct-grouped-ordered-occurrences-v1\0')
    all_coordinates=sha256(b'usct-grouped-ordered-coordinates-v1\0')
    grouped_identity=sha256(b'usct-grouped-list-occurrences-v1\0')

    def walk(node,slot,ancestry,bucket,chapter,ordinal):
        if node.tag in STRUCTURAL:
            where=ancestry+[coordinate(node,slot,prefix)]
            for i,child in enumerate(node):
                walk(child,i,where,bucket,node if node.tag==N+'chapter' else chapter,ordinal)
            return
        if node.tag in AUXILIARY:return
        need(node.tag==N+'section','grouped-unclassified-structure')
        where=ancestry+[coordinate(node,slot,prefix)]
        pid=node.get('id');locator=node.get('identifier');declared=node.get('status')
        status=status_token(declared)
        need(type(pid) is str and OWNER.fullmatch(pid) and pid not in used_owners and
             type(locator) is str and 0<len(locator)<=256 and status!='unknown','grouped-native-owner')
        used_owners.add(pid)
        label=one(node,'num').get('value')
        need(type(label) is str and 0<len(label)<=256,'grouped-label')
        kind,_,members=disposition(locator,label,declared,prefix+'/s',chapter,title)
        owner=domain(b'usct-native-owner-id-v1',pid)
        where_sha=domain(b'usct-large-coordinate-v1',where)
        if native_locator(locator,prefix):
            need(kind in ('chapter','chapterless') and members is None,'grouped-native-shape')
            targets=[locator];locator_sha=domain(b'usct-native-locator-v1',locator)
            row=[bucket,ordinal[0],'native',owner,locator_sha,status,where_sha,'unseen']
            accepted=[*row[:2],'native',owner,locator_sha,status,where_sha]
        else:
            # Only a literal ordered two-member list. Ranges and any opaque
            # condition are held, never split or accepted as a partial census.
            need(kind=='list' and type(members) is list and len(members)==2 and
                 declared in ('omitted','repealed','transferred','reserved'),'grouped-list-shape')
            targets=[prefix+'/s'+m for m in members]
            need(all(native_locator(x,prefix) for x in targets) and len(set(targets))==2,'grouped-list-member')
            ordered=[domain(b'usct-native-locator-v1',x) for x in targets]
            row=[bucket,ordinal[0],'identity-held',owner,None,status,where_sha,'unseen']
            accepted=[*row[:2],'grouped-list',owner,domain(b'usct-grouped-literal-locator-v1',locator),
                      status,where_sha,ordered]
            groups.append(accepted);append(grouped_identity,accepted)
        # A repeated group, reversed peer, or overlap with a native locator is
        # ambiguous. No winner, deduplication or route is selected.
        need(not (used_locators&set(targets)),'grouped-locator-alias')
        used_locators.update(targets)
        need(len(rows)<MAX_ROWS,'grouped-owner-cap')
        rows.append(row);ordinal[0]+=1;statuses[status]+=1
        append(all_identity,accepted);append(all_coordinates,where_sha)

    for bucket,child in enumerate(owner_title):walk(child,bucket,top,bucket,None,[0])
    need(bool(groups) and rows==expected,'grouped-independent-ordered-roster-mismatch')
    return dict(schema=SCHEMA,edition=edition,member=member,memberBytes=member_bytes,
        memberSha256=member_sha256,memberCrc32=member_crc32,comparedRosterSha256=expected_roster_sha256,
        observedOwners=len(rows),nativeOwners=len(rows)-len(groups),groupedListOwners=len(groups),
        publisherStatuses=dict(sorted(statuses.items())),orderedOccurrenceSha256=all_identity.hexdigest(),
        nativeCoordinatesSha256=all_coordinates.hexdigest(),groupedOccurrenceSha256=grouped_identity.hexdigest(),
        independentMembershipStatusChecked=True,independentPhysicalOrderChecked=True,
        candidateOnly=True,**FLAGS)


def compare_grouped_occurrences(raw,*,member,member_bytes,member_sha256,member_crc32,edition,
                                expected_roster,expected_roster_sha256):
    try:
        return _compare(raw,member=member,member_bytes=member_bytes,member_sha256=member_sha256,
            member_crc32=member_crc32,edition=edition,expected_roster=expected_roster,
            expected_roster_sha256=expected_roster_sha256)
    except (ValueError,TypeError,KeyError,AttributeError,RecursionError,OverflowError):
        # disposition() can include a literal locator in its own exception.
        # Keep this independent comparator's failure finite and data-free.
        raise ValueError('grouped-census-held') from None


def verify_grouped_ordered_census(archive_path,*,archive_bytes,archive_sha256,archive_entries,member,
                                  member_bytes,member_sha256,member_crc32,edition,
                                  expected_roster,expected_roster_sha256):
    """Explicit future caller only; publish no result before authenticated EOF."""
    need(type(member) is str and re.fullmatch(r'usc(0[1-9]|[1-9][0-9])\.xml',member) and
         type(member_bytes) is int and 0<member_bytes<=MAX_MEMBER and type(member_crc32) is str and
         re.fullmatch('[0-9a-f]{8}',member_crc32) and type(member_sha256) is str and HEX.fullmatch(member_sha256) and
         type(edition) is str and EDITION.fullmatch(edition),'grouped-member-scope')
    _candidate_rows(expected_roster,expected_roster_sha256)
    def observe(read):
        raw=bytearray()
        while chunk:=read(32768):
            need(len(raw)+len(chunk)<=member_bytes,'grouped-member-cap');raw.extend(chunk)
        return compare_grouped_occurrences(bytes(raw),member=member,member_bytes=member_bytes,
            member_sha256=member_sha256,member_crc32=member_crc32,edition=edition,
            expected_roster=expected_roster,expected_roster_sha256=expected_roster_sha256)
    result=read_pinned(archive_path,archive_bytes,archive_sha256,member,member_bytes,member_sha256,
                       archive_entries=archive_entries,member_crc32=int(member_crc32,16),verify_only=True,_observer=observe)
    return dict(result,archiveSha256=archive_sha256,originalMemberEofVerified=True)
