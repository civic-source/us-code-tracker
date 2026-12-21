"""Opt-in native-only regular-title census without retaining an XML tree.

The expected NDJSON reader and its size/digest must be independently reviewed,
not obtained from this observation. A separate bounded process is required for
real inputs: XML parser allocations can precede callbacks. No publication or
source-role qualification is provided by this observer.
"""
from collections import Counter
from dataclasses import dataclass
from hashlib import sha256
import codecs
import json
import re
from xml.etree import ElementTree as ET

from olrc_archive_member import read_pinned
from regular_ordered_census import (
    AUXILIARY, EDITION, HEX, LOCATOR, MAX_DEPTH, MAX_MEMBER, MAX_ROSTER, N, NS, OWNER, ROLE_SHAPES,
    STATUSES, STRUCTURAL, append, build_status_witness, domain, need, status_token, wire,
)
from regular_status_diagnostic import UnknownStatusDiagnostic

# This independent streaming profile leaves the small whole-member caps intact.
MAX_STREAM_MEMBER = 16*1024**2
MAX_STREAM_ROWS = 32768
MAX_STREAM_EVENTS = 1_500_000
MAX_ROSTER_LINE = 384
MAX_STREAM_ROSTER = MAX_STREAM_ROWS*MAX_ROSTER_LINE
CHUNK = 32768
MAX_PREAMBLE = 1024
DECLARATION = re.compile(r'<!\s*(?:DOCTYPE|ENTITY)\b', re.I)


class _Roster:
    """Read a pinned canonical roster line-by-line; no list of rows or prose."""
    def __init__(self, stream, width, pin):
        need(type(width) is int and 0<width<=MAX_STREAM_ROSTER and type(pin) is str and HEX.fullmatch(pin),
             'census-roster-pin')
        self.stream=stream;self.width=width;self.pin=pin
        self.buffer=b'';self.digest=sha256();self.bytes=0;self.eof=False
        self.previous=(-1,-1);self.count=0

    def _fill(self):
        size=min(4096,self.width-self.bytes+1)
        need(size>0,'census-roster-pin')
        data=self.stream.read(size)
        need(type(data) is bytes and len(data)<=size and self.bytes+len(data)<=self.width,'census-roster-pin')
        if not data:
            need(self.bytes==self.width and self.digest.hexdigest()==self.pin,'census-roster-pin')
            self.eof=True
        else:
            self.bytes+=len(data);self.digest.update(data);self.buffer+=data

    def next(self):
        while b'\n' not in self.buffer and not self.eof:
            need(len(self.buffer)<MAX_ROSTER_LINE,'census-roster-line')
            self._fill()
        at=self.buffer.find(b'\n')
        if at<0:
            need(not self.buffer,'census-roster-line')
            return None
        line,self.buffer=self.buffer[:at+1],self.buffer[at+1:]
        need(len(line)<=MAX_ROSTER_LINE and self.count<MAX_STREAM_ROWS,'census-roster-line')
        try:
            row=json.loads(line)
            canonical=wire(row)+b'\n'
        except (UnicodeError,ValueError,RecursionError):
            raise ValueError('census-roster-wire') from None
        need(type(row) is list and len(row)==8 and canonical==line and
             all(type(n) is int and 0<=n<=MAX_STREAM_ROWS for n in row[:2]) and tuple(row[:2])>self.previous and
             row[2]=='native' and all(type(row[i]) is str and HEX.fullmatch(row[i]) for i in (3,4,6)) and
             type(row[5]) is str and row[5] in STATUSES and type(row[7]) is str and row[7] in ROLE_SHAPES,
             'census-roster-native-order')
        self.previous=tuple(row[:2]);self.count+=1
        return row[:7]

    def finish(self):
        need(self.next() is None and self.eof,'census-independent-ordered-roster-mismatch')


class _UTF8Guard:
    """Strict incremental UTF-8 and small held prolog, before XML autodetection."""
    def __init__(self, parser):
        self.parser=parser;self.decoder=codecs.getincrementaldecoder('utf-8')('strict')
        self.tail='';self.preamble=bytearray();self.started=False

    def _declarations(self,text,final):
        # The small verifier also rejects declaration-like strings in comments.
        # Retain only a possible split token, not arbitrarily long whitespace.
        window=self.tail+text
        match=DECLARATION.search(window)
        need(match is None or (not final and match.end()==len(window)),'census-xml-declaration')
        suffix=window[window.rfind('<'):] if '<' in window else ''
        token=suffix[2:].lstrip() if suffix.startswith('<!') else None
        if token is not None and any(re.fullmatch(word[:len(token)],token,re.I) for word in ('DOCTYPE','ENTITY')):
            self.tail='<!'+token
        else:self.tail='<' if suffix=='<' else ''

    def _prolog_ready(self,final):
        data=bytes(self.preamble)
        bom=b'\xef\xbb\xbf'
        if not final and (len(data)<len(bom) and bom.startswith(data)):return False
        value=data[len(bom):] if data.startswith(bom) else data
        prefix=b'<?xml'
        if not final and (len(value)<=len(prefix) and prefix.startswith(value)):return False
        if value.startswith(prefix) and value[len(prefix):len(prefix)+1] in (b' ',b'\t',b'\r',b'\n'):
            end=value.find(b'?>')
            need((end>=0 and end+2<=MAX_PREAMBLE) or (end<0 and not final and len(value)<MAX_PREAMBLE),
                 'census-xml-preamble')
            if end<0:return False
            encoding=re.search(rb"\bencoding\s*=\s*(['\"])([^'\"]+)\1",value[:end+2])
            need(encoding is None or encoding[2].lower()==b'utf-8','census-xml-encoding')
        return True

    def feed(self,data,final=False):
        need(b'\0' not in data,'census-xml-encoding')
        self._declarations(self.decoder.decode(data,final),final)
        if self.started:
            if data:self.parser.feed(data)
            return
        self.preamble.extend(data)
        if self._prolog_ready(final):
            self.parser.feed(bytes(self.preamble));self.preamble.clear();self.started=True


@dataclass
class _Frame:
    tag:str
    lane:str
    coordinate:list|None=None
    next_slot:int=0
    text:str=''


def _shadow(attrs):
    return any(key.startswith('{') and key.rsplit('}',1)[-1] in ('id','identifier','status') for key in attrs)


def _coordinate(tag,attrs,slot,prefix):
    need(tag.startswith(N) and not _shadow(attrs),'census-shadowed-identity')
    ident=attrs.get('identifier')
    need(ident is None or not ident.startswith('/us/usc/t') or ident==prefix or ident.startswith(prefix+'/'),
         'census-foreign-title-ancestry')
    return [NS+' '+tag[len(N):],slot,ident,attrs.get('id')]


class _NativeTarget:
    """ElementTree parser target; retain only an ancestry stack and compact proof state."""
    def __init__(self,title,edition,roster,policy=None,diagnostic=None):
        self.title=title;self.edition=edition;self.prefix='/us/usc/t'+title;self.roster=roster;self.policy=policy
        self.diagnostic=diagnostic
        self.stack=[];self.events=0;self.ends=0;self.started=False;self.stylesheet=False;self.root_children=set()
        self.title_seen=False;self.title_num=False;self.meta=set();self.bucket=-1;self.ordinal=0
        self.count=0;self.seen=set();self.statuses=Counter()
        self.identity=sha256(b'usct-identity-census-v1\0');self.coordinates=sha256(b'usct-coordinates-v1\0')

    def _owner(self,tag,attrs,slot):
        pid=attrs.get('id');locator=attrs.get('identifier');declared=attrs.get('status')
        status=status_token(declared,renumbered=self.policy is not None)
        need(type(pid) is str and OWNER.fullmatch(pid) and type(locator) is str and locator.startswith(self.prefix+'/s')
             and LOCATOR.fullmatch(locator) and (status!='unknown' or self.diagnostic is not None),'census-native-owner')
        owner=domain(b'usct-native-owner-id-v1',pid);owner_key=bytes.fromhex(owner)
        need(owner_key not in self.seen and self.count<MAX_STREAM_ROWS,'census-native-owner')
        where=[x.coordinate for x in self.stack]+[_coordinate(tag,attrs,slot,self.prefix)]
        row=[self.bucket,self.ordinal,'native',owner,domain(b'usct-native-locator-v1',locator),status,
             domain(b'usct-large-coordinate-v1',where)]
        prior=self.roster.next()
        if self.diagnostic is not None:self.diagnostic.compare(row,prior,declared)
        elif self.policy is None:need(row==prior,'census-independent-ordered-roster-mismatch')
        else:self.policy.compare(row,prior)
        self.seen.add(owner_key);self.count+=1;self.ordinal+=1;self.statuses[status]+=1
        append(self.identity,row[:6]);append(self.coordinates,row[6])

    def start(self,tag,attrs):
        self.events+=1
        need(self.events<=MAX_STREAM_EVENTS and len(self.stack)<MAX_DEPTH and len(attrs)<=24 and
             sum(len(k)+len(v) for k,v in attrs.items())<=4096,'census-source-resource')
        if not self.stack:
            need(not self.started and tag==N+'uscDoc' and attrs.get('identifier')==self.prefix,'census-source-envelope')
            self.started=True;self.stack.append(_Frame(tag,'root',_coordinate(tag,attrs,0,self.prefix)));return
        parent=self.stack[-1];slot=parent.next_slot;parent.next_slot+=1
        lane=parent.lane;coord=None
        if lane=='root':
            need(tag in (N+'meta',N+'main') and tag not in self.root_children,'census-source-envelope')
            self.root_children.add(tag)
            if tag==N+'main':lane='main';coord=_coordinate(tag,attrs,slot,self.prefix)
            else:lane='meta'
        elif lane=='main':
            need(not self.title_seen and tag==N+'title' and attrs.get('identifier')==self.prefix,'census-source-envelope')
            self.title_seen=True;lane='title';coord=_coordinate(tag,attrs,slot,self.prefix)
        elif lane=='literal':raise ValueError('census-source-envelope')
        elif lane=='meta':
            if len(self.stack)==2 and tag in (N+'docNumber',N+'docPublicationName'):
                need(tag not in self.meta,'census-source-envelope');self.meta.add(tag);lane='literal'
        elif lane in ('title','structural'):
            if lane=='title':
                self.bucket=slot;self.ordinal=0
                if tag==N+'num':
                    need(not self.title_num and attrs.get('value')==self.title,'census-source-envelope');self.title_num=True
            if tag in STRUCTURAL:lane='structural';coord=_coordinate(tag,attrs,slot,self.prefix)
            elif tag==N+'section':self._owner(tag,attrs,slot);lane='ignored'
            elif tag in AUXILIARY:lane='ignored'
            else:raise ValueError('census-unclassified-structural-child')
        if lane in ('meta','literal'):
            need(not _shadow(attrs) and tag not in (N+'main',N+'title'),'census-source-envelope-shadow')
        self.stack.append(_Frame(tag,lane,coord))

    def end(self,tag):
        need(bool(self.stack) and self.stack[-1].tag==tag,'census-source-envelope')
        frame=self.stack.pop();self.ends+=1
        if frame.lane=='literal':
            expected=self.title if tag==N+'docNumber' else self.edition
            need(frame.text.strip(' \t\r\n')==expected,'census-source-envelope')

    def data(self,text):
        if self.stack and self.stack[-1].lane=='literal':
            frame=self.stack[-1]
            need(len(frame.text)+len(text)<=64,'census-source-envelope');frame.text+=text

    def pi(self,target,data):
        need(not self.started and not self.stylesheet and target=='xml-stylesheet' and
             data=='type="text/css" href="usctitle.css"','census-xml-pi')
        self.stylesheet=True

    def doctype(self,*args):raise ValueError('census-xml-declaration')

    def close(self):
        need(not self.stack and self.events==self.ends and self.root_children=={N+'meta',N+'main'} and self.title_seen and self.title_num and
             self.meta=={N+'docNumber',N+'docPublicationName'} and self.count>0,'census-source-envelope')
        self.roster.finish()
        observed=dict(nativeOwners=self.count,publisherStatuses=dict(sorted(self.statuses.items())),
                      orderedIdentitySha256=self.identity.hexdigest(),nativeCoordinatesSha256=self.coordinates.hexdigest())
        if self.diagnostic is not None:return self.diagnostic.finish(observed)
        if self.policy is not None:observed.update(self.policy.finish(observed))
        return observed


def _observe(read,title,edition,roster,policy=None,diagnostic=None):
    target=_NativeTarget(title,edition,roster,policy,diagnostic)
    parser=ET.XMLParser(target=target);guard=_UTF8Guard(parser);total=0
    try:
        while True:
            chunk=read(CHUNK)
            need(type(chunk) is bytes and len(chunk)<=CHUNK,'census-member-cap')
            if not chunk:break
            total+=len(chunk);need(total<=MAX_STREAM_MEMBER,'census-member-cap');guard.feed(chunk)
        guard.feed(b'',final=True)
        return parser.close()
    except (UnicodeError,ET.ParseError,LookupError):
        raise ValueError('census-source-xml') from None


def _verify_regular_streaming(archive_path,*,archive_bytes,archive_sha256,archive_entries,member,
                                    member_bytes,member_sha256,member_crc32,edition,expected_roster,
                                    expected_roster_bytes,expected_roster_sha256,status_witness=None,status_witness_sha256=None,
                                    diagnostic=None):
    """Compare one native-only member and one reviewed NDJSON binary reader to authenticated EOF.

    The caller owns independent expected roster provenance and holds the reader
    for this operation. Pins, canonical rows and EOF are checked here; no output
    can escape until the selected source archive's outer custody also completes.
    Optional V2 status policy requires an independently reviewed witness pin;
    exact renumbered remains nonactive metadata, not a redirect or route.
    """
    match=re.fullmatch(r'usc(0[1-9]|[1-9][0-9])\.xml',member) if type(member) is str else None
    need(match is not None and type(member_bytes) is int and 0<member_bytes<=MAX_STREAM_MEMBER and
         type(member_crc32) is str and re.fullmatch('[0-9a-f]{8}',member_crc32) and
         type(edition) is str and EDITION.fullmatch(edition),'census-scope')
    need(diagnostic is None or (status_witness is None and status_witness_sha256 is None),'diagnostic-exclusive-mode')
    roster=_Roster(expected_roster,expected_roster_bytes,expected_roster_sha256)
    policy=build_status_witness(status_witness,status_witness_sha256,archive_bytes=archive_bytes,
        archive_sha256=archive_sha256,archive_entries=archive_entries,member=member,member_bytes=member_bytes,
        member_sha256=member_sha256,member_crc32=member_crc32,edition=edition,roster_bytes=expected_roster_bytes,
        roster_sha256=expected_roster_sha256,max_rows=MAX_STREAM_ROWS)
    observed=read_pinned(archive_path,archive_bytes,archive_sha256,member,member_bytes,member_sha256,
                         archive_entries=archive_entries,member_crc32=int(member_crc32,16),verify_only=True,
                         _observer=lambda read:_observe(read,str(int(match[1])),edition,roster,policy,diagnostic))
    if diagnostic is not None:
        return dict(schema='usct.private-independent-unknown-status-diagnostic/v1',
                    edition=edition,member=member,memberSha256=member_sha256,memberBytes=member_bytes,
                    memberCrc32=member_crc32,archiveSha256=archive_sha256,comparedRosterSha256=expected_roster_sha256,
                    originalMemberEofVerified=True,diagnosticOnly=True,censusAuthority=False,statusRecognitionChanged=False,
                    independentMembershipStatusChecked=False,independentPhysicalOrderChecked=False,
                    roleAuthority=False,routeAuthority=False,searchAuthority=False,releaseEligible=False,**observed)
    return dict(schema='usct.private-independent-native-ordered-census/v2' if policy is not None else
                       'usct.private-independent-native-ordered-census/v1',edition=edition,member=member,
                memberSha256=member_sha256,memberBytes=member_bytes,memberCrc32=member_crc32,archiveSha256=archive_sha256,
                comparedRosterSha256=expected_roster_sha256,originalMemberEofVerified=True,
                independentMembershipStatusChecked=True,independentPhysicalOrderChecked=True,
                roleAuthority=False,routeAuthority=False,searchAuthority=False,releaseEligible=False,**observed)

def verify_regular_streaming_census(archive_path,*,archive_bytes,archive_sha256,archive_entries,member,
                                    member_bytes,member_sha256,member_crc32,edition,expected_roster,
                                    expected_roster_bytes,expected_roster_sha256,status_witness=None,status_witness_sha256=None):
    """Existing V1/V2 census profile; unknown statuses remain fail-closed."""
    return _verify_regular_streaming(archive_path,archive_bytes=archive_bytes,archive_sha256=archive_sha256,
        archive_entries=archive_entries,member=member,member_bytes=member_bytes,member_sha256=member_sha256,
        member_crc32=member_crc32,edition=edition,expected_roster=expected_roster,
        expected_roster_bytes=expected_roster_bytes,expected_roster_sha256=expected_roster_sha256,
        status_witness=status_witness,status_witness_sha256=status_witness_sha256)


def diagnose_regular_streaming_status(archive_path,*,archive_bytes,archive_sha256,archive_entries,member,
                                      member_bytes,member_sha256,member_crc32,edition,expected_roster,
                                      expected_roster_bytes,expected_roster_sha256,diagnostic_witness,
                                      diagnostic_witness_sha256):
    """Separate bounded diagnostic-only profile, with independently reviewed prior pins."""
    need(type(member_bytes) is int and 0<member_bytes<=MAX_MEMBER and
         type(expected_roster_bytes) is int and 0<expected_roster_bytes<=MAX_ROSTER,'diagnostic-scope')
    diagnostic=UnknownStatusDiagnostic(diagnostic_witness,diagnostic_witness_sha256,archive_bytes=archive_bytes,
        archive_sha256=archive_sha256,archive_entries=archive_entries,member=member,member_bytes=member_bytes,
        member_sha256=member_sha256,member_crc32=member_crc32,edition=edition,roster_bytes=expected_roster_bytes,
        roster_sha256=expected_roster_sha256)
    return _verify_regular_streaming(archive_path,archive_bytes=archive_bytes,archive_sha256=archive_sha256,
        archive_entries=archive_entries,member=member,member_bytes=member_bytes,member_sha256=member_sha256,
        member_crc32=member_crc32,edition=edition,expected_roster=expected_roster,
        expected_roster_bytes=expected_roster_bytes,expected_roster_sha256=expected_roster_sha256,
        diagnostic=diagnostic)
