"""Candidate-only bounded regular-member roster, using the Expat source guard.

Independent ET verification is a separate operation; even a clean candidate
is not a census, role, route, search, or release grant. Shapes remain unseen.
"""
from collections import Counter
import codecs
from hashlib import sha256
import json
import re
from xml.parsers import expat

from olrc_archive_member import read_pinned
from scripts.private_grouped_repeal import NS, SourceGuard

MAX_MEMBER = 8*1024**2
MAX_ROWS = 4096
MAX_ROSTER = 1024**2
STRUCTURAL = frozenset('subtitle division subdivision part subpart chapter subchapter article'.split())
AUXILIARY = frozenset('num heading toc note notes sourceCredit'.split())
STATES = frozenset('omitted repealed transferred reserved'.split())
OWNER = re.compile(r'id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}')
LOCATOR = re.compile(r'/us/usc/t[1-9][0-9]{0,2}/s[0-9][A-Za-z0-9.–-]{0,63}')
EDITION = re.compile(r'Online@[1-9][0-9]{0,2}-[1-9][0-9]{0,4}(?:not[1-9][0-9]{0,4}(?:and[1-9][0-9]{0,4})*)?')


def require(ok,code):
    if not ok:raise ValueError(code)


def wire(value):
    return json.dumps(value,ensure_ascii=True,separators=(',',':'),allow_nan=False).encode('ascii')


def digest(domain,value):
    return sha256(domain+b'\0'+wire(value)).hexdigest()


def q(name):return NS+' '+name


class _Candidate(SourceGuard):
    def __init__(self,title,edition):
        self.prefix='/us/usc/t'+title;self.edition=edition
        self.stack=[];self.meta={};self.root_children=set();self.title_seen=False;self.title_num=False
        self.bucket=-1;self.ordinal=0;self.count=0;self.seen=set();self.locators=Counter()
        self.statuses=Counter();self.held=0;self.roster=bytearray()
        super().__init__(title)
        self.p.CharacterDataHandler=self.text
        self.p.XmlDeclHandler=lambda version,encoding,standalone:require(
            encoding is None or encoding.lower()=='utf-8','candidate-xml-encoding')

    def coord(self,tag,attrs,slot):
        require(tag.startswith(NS+' '),'candidate-native-namespace')
        require(not any(' ' in k and k.rsplit(' ',1)[-1] in ('id','identifier','status')
                        for k in attrs),'candidate-qualified-metadata')
        ident=attrs.get('identifier')
        require(ident is None or not ident.startswith('/us/usc/t') or ident==self.prefix or
                ident.startswith(self.prefix+'/'),'candidate-foreign-title')
        return [tag,slot,ident,attrs.get('id')]

    def owner(self,tag,attrs,slot):
        require(0<=self.bucket<=MAX_ROWS and 0<=self.ordinal<=MAX_ROWS,'candidate-coordinate-bound')
        coord=self.coord(tag,attrs,slot);pid=attrs.get('id');locator=attrs.get('identifier')
        state=attrs.get('status');status='active' if state is None else state if state in STATES else 'unknown'
        native_id=type(pid) is str and OWNER.fullmatch(pid)
        native_loc=type(locator) is str and locator.startswith(self.prefix+'/s') and LOCATOR.fullmatch(locator) and '...' not in locator
        require(not native_id or pid not in self.seen,'candidate-duplicate-owner')
        if native_id:self.seen.add(pid)
        if native_id and native_loc:
            identity='native';self.locators[locator]+=1
        else:identity='identity-held';self.held+=1
        row=[self.bucket,self.ordinal,identity,digest(b'usct-native-owner-id-v1',pid) if native_id else None,
             digest(b'usct-native-locator-v1',locator) if native_id and native_loc else None,status,
             digest(b'usct-large-coordinate-v1',[f['coord'] for f in self.stack]+[coord]),'unseen']
        line=wire(row)+b'\n'
        require(self.count<MAX_ROWS and len(line)<=384 and len(self.roster)+len(line)<=MAX_ROSTER,'candidate-roster-bound')
        self.roster.extend(line);self.count+=1;self.ordinal+=1;self.statuses[status]+=1

    def start(self,tag,attrs):
        super().start(tag,attrs)
        require(self.depth<=40 and self.elements<=300_000 and len(attrs)<=24 and
                sum(len(k)+len(v)+(1 if ' ' in k else 0) for k,v in attrs.items())<=4096,'candidate-resource')
        parent=self.stack[-1] if self.stack else None
        slot=parent['children'] if parent else 0
        if parent:parent['children']+=1
        lane=parent['lane'] if parent else 'root';coord=None
        if parent is None:coord=self.coord(tag,attrs,slot)
        elif lane=='root':
            require(tag in (q('meta'),q('main')) and tag not in self.root_children,'candidate-envelope')
            self.root_children.add(tag);lane='meta' if tag==q('meta') else 'main'
            if lane=='main':coord=self.coord(tag,attrs,slot)
        elif lane=='main':
            require(not self.title_seen and tag==q('title') and attrs.get('identifier')==self.prefix,'candidate-envelope')
            self.title_seen=True;lane='title';coord=self.coord(tag,attrs,slot)
        elif lane=='literal':raise ValueError('candidate-metadata-leaf')
        elif lane=='meta':
            if len(self.stack)==2 and tag in (q('docNumber'),q('docPublicationName')):
                require(tag not in self.meta,'candidate-duplicate-metadata');self.meta[tag]='';lane='literal'
        elif lane in ('title','structural'):
            if lane=='title':
                self.bucket=slot;self.ordinal=0
                if tag==q('num'):
                    require(not self.title_num and attrs.get('value')==self.title,'candidate-title-number')
                    self.title_num=True
            role=tag.removeprefix(NS+' ')
            require(tag.startswith(NS+' '),'candidate-structural-namespace')
            if role in STRUCTURAL:lane='structural';coord=self.coord(tag,attrs,slot)
            elif role=='section':self.owner(tag,attrs,slot);lane='ignored'
            elif role in AUXILIARY:lane='ignored'
            else:raise ValueError('candidate-unclassified-structure')
        if lane in ('meta','literal'):
            require(tag not in (q('main'),q('title')) and
                    not any(' ' in k and k.rsplit(' ',1)[-1] in ('id','identifier','status') for k in attrs),
                    'candidate-metadata-shadow')
        self.stack.append(dict(tag=tag,lane=lane,coord=coord,children=0))

    def text(self,value):
        if self.stack and self.stack[-1]['lane']=='literal':
            tag=self.stack[-1]['tag']
            require(len(self.meta[tag])+len(value)<=64,'candidate-metadata-width')
            self.meta[tag]+=value

    def end(self,tag):
        require(self.stack and self.stack[-1]['tag']==tag,'candidate-stack')
        self.stack.pop()
        super().end(tag)

    def result(self):
        require(not self.stack and self.root_children=={q('meta'),q('main')} and self.title_seen and self.title_num
                and {k:v.strip(' \t\r\n') for k,v in self.meta.items()}==
                {q('docNumber'):self.title,q('docPublicationName'):self.edition} and self.count>0,'candidate-envelope')
        collisions=sum(n for n in self.locators.values() if n>1)
        unknown=self.statuses['unknown']
        raw=bytes(self.roster)
        return dict(candidateOnly=True,independentMembershipStatusChecked=False,independentPhysicalOrderChecked=False,
                    nativeComparatorEligible=not (self.held or collisions or unknown),
                    observedRows=self.count,identityHeldRows=self.held,unknownStatusRows=unknown,
                    locatorCollisionRows=collisions,publisherStatuses=dict(sorted(self.statuses.items())),
                    rosterSha256=sha256(raw).hexdigest(),rosterBytes=len(raw),
                    roleAuthority=False,routeAuthority=False,searchAuthority=False,releaseEligible=False),raw


def produce_regular_candidate_roster(archive_path,*,archive_bytes,archive_sha256,archive_entries,member,
                                     member_bytes,member_sha256,member_crc32,edition):
    """Return candidate metadata and bounded NDJSON only after exact source custody."""
    match=re.fullmatch(r'usc(0[1-9]|[1-9][0-9])\.xml',member) if type(member) is str else None
    require(match is not None and type(member_bytes) is int and 0<member_bytes<=MAX_MEMBER and
            type(edition) is str and EDITION.fullmatch(edition) and type(member_crc32) is str and
            re.fullmatch('[0-9a-f]{8}',member_crc32),'candidate-scope')

    def observe(read):
        observer=_Candidate(str(int(match[1])),edition)
        decoder=codecs.getincrementaldecoder('utf-8')('strict')
        try:
            while chunk:=read(32768):
                require(b'\0' not in chunk,'candidate-xml-encoding')
                decoder.decode(chunk);observer.feed(chunk)
            decoder.decode(b'',final=True);observer.feed(b'',True)
        except (UnicodeError,expat.ExpatError):raise ValueError('candidate-source-xml') from None
        return observer.result()

    report,roster=read_pinned(archive_path,archive_bytes,archive_sha256,member,member_bytes,member_sha256,
                            archive_entries=archive_entries,member_crc32=int(member_crc32,16),
                            verify_only=True,_observer=observe)
    return dict(schema='usct.private-regular-candidate-roster/v1',edition=edition,member=member,
                memberBytes=member_bytes,memberSha256=member_sha256,memberCrc32=member_crc32,
                archiveSha256=archive_sha256,originalMemberEofVerified=True,**report),roster
