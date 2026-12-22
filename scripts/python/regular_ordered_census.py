"""Independent, opt-in regular-title occurrence census for bounded members.

A detached roster is a comparator, not itself provenance. This observer uses
ElementTree traversal rather than the candidate event/role parser. It verifies
only exact native occurrence membership, publisher status and physical source
coordinates; it does not qualify text, inferred roles, routes or publication.
"""
from collections import Counter
from hashlib import sha256
import json
import re
from xml.etree import ElementTree as ET

from olrc_archive_member import read_pinned

NS = 'http://xml.house.gov/schemas/uslm/1.0'
N = '{'+NS+'}'
STRUCTURAL = {N+x for x in ('subtitle','division','subdivision','part','subpart','chapter','subchapter','article')}
AUXILIARY = {N+x for x in ('num','heading','toc','note','notes','sourceCredit')}
ROLE_SHAPES = {'ordinary-flat','ordinary-numbered','ordinary-nested','notice-only',
               'status-notice-with-notes','unsupported','ambiguous','unseen'}
STATUSES = {'active','omitted','repealed','transferred','reserved','unknown'}
HEX = re.compile('[0-9a-f]{64}')
OWNER = re.compile(r'id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}')
LOCATOR = re.compile(r'/us/usc/t[1-9][0-9]{0,2}/s[0-9][A-Za-z0-9.–-]{0,63}')
EDITION = re.compile(r'Online@[1-9][0-9]{0,2}-[1-9][0-9]{0,4}(?:not[1-9][0-9]{0,4}(?:and[1-9][0-9]{0,4})*)?')
MAX_MEMBER, MAX_ROSTER, MAX_ROWS = 8*1024**2, 1024**2, 4096
MAX_DEPTH, MAX_NODES = 40, 300_000


def need(ok, code):
    if not ok: raise ValueError(code)


def wire(value):
    return json.dumps(value, ensure_ascii=True, separators=(',', ':'), allow_nan=False).encode('ascii')


def domain(prefix, value):
    return sha256(prefix+b'\0'+wire(value)).hexdigest()


def append(digest, value):
    data=wire(value)
    digest.update(len(data).to_bytes(4,'big'));digest.update(data)


def read_roster(raw, pin):
    need(type(raw) is bytes and 0<len(raw)<=MAX_ROSTER and type(pin) is str and HEX.fullmatch(pin)
         and sha256(raw).hexdigest()==pin and raw.endswith(b'\n'),'census-roster-pin')
    lines=raw.splitlines(keepends=True)
    need(0<len(lines)<=MAX_ROWS,'census-roster-count')
    result=[]; previous=(-1,-1); owners=set()
    for line in lines:
        need(len(line)<=384,'census-roster-line')
        try: row=json.loads(line)
        except (UnicodeError,ValueError,RecursionError): raise ValueError('census-roster-wire') from None
        need(type(row) is list and len(row)==8 and wire(row)+b'\n'==line and
             all(type(n) is int and 0<=n<=MAX_ROWS for n in row[:2]) and tuple(row[:2])>previous and
             row[2]=='native' and all(type(row[i]) is str and HEX.fullmatch(row[i]) for i in (3,4,6)) and
             type(row[5]) is str and row[5] in STATUSES and type(row[7]) is str and row[7] in ROLE_SHAPES and
             row[3] not in owners,'census-roster-native-order')
        previous=tuple(row[:2]);owners.add(row[3]);result.append(row[:7])
    return result


class _Tree(ET.TreeBuilder):
    """Accept only the original pre-root publisher stylesheet instruction."""
    def __init__(self):
        super().__init__();self.started=False;self.stylesheet=False
    def start(self, tag, attrs):
        self.started=True
        return super().start(tag,attrs)
    def pi(self, target, data):
        need(not self.started and not self.stylesheet and target=='xml-stylesheet' and
             data=='type="text/css" href="usctitle.css"','census-xml-pi')
        self.stylesheet=True
    def doctype(self,*args):
        raise ValueError('census-xml-declaration')


def one(node,name):
    found=node.findall(N+name)
    need(len(found)==1,'census-source-envelope')
    return found[0]


def literal(node):
    need(len(node)==0 and len(node.text or '')<=64,'census-source-envelope')
    return (node.text or '').strip(' \t\r\n')


def has_shadow(node):
    return any(k.startswith('{') and k.rsplit('}',1)[-1] in ('id','identifier','status') for k in node.attrib)


def coordinate(node,slot,prefix):
    need(node.tag.startswith(N),'census-native-namespace')
    need(not has_shadow(node),'census-shadowed-identity')
    identifier=node.get('identifier')
    need(identifier is None or not identifier.startswith('/us/usc/t') or
         identifier==prefix or identifier.startswith(prefix+'/'),'census-foreign-title-ancestry')
    return [NS+' '+node.tag[len(N):],slot,identifier,node.get('id')]


def native_locator(locator,prefix):
    return (type(locator) is str and locator.startswith(prefix+'/s') and
            LOCATOR.fullmatch(locator) is not None and '...' not in locator)


def status_token(declared, *, renumbered=False):
    if declared is None:return 'active'
    if renumbered and declared=='renumbered':return declared
    return declared if declared in STATUSES-{'active','unknown'} else 'unknown'


def source_rows(raw,title,edition,*,_renumbered=False):
    """An independently traversed native-only profile, no source-role inference."""
    return _source_rows(raw,title,edition,_renumbered=_renumbered)


def _source_rows(raw,title,edition,*,_renumbered=False,_witness=None):
    need(type(raw) is bytes and 0<len(raw)<=MAX_MEMBER,'census-member-cap')
    try:
        text=raw.decode('utf-8')
        # NUL-interleaved inputs can decode as UTF-8 but trigger XML UTF-16 autodetection.
        need('\x00' not in text,'census-xml-encoding')
        need(not re.search(r'<!\s*(?:DOCTYPE|ENTITY)\b',text,re.I),'census-xml-declaration')
        declaration=re.match(r'\A\ufeff?<\?xml[ \t\r\n]+(.*?)\?>',text,re.S)
        if declaration:
            encoding=re.search(r"\bencoding\s*=\s*(['\"])([^'\"]+)\1",declaration[1])
            need(encoding is None or encoding[2].lower()=='utf-8','census-xml-encoding')
        root=ET.fromstring(raw,parser=ET.XMLParser(target=_Tree()))
    except (UnicodeError,ET.ParseError,LookupError): raise ValueError('census-source-xml') from None
    # This narrow observation parses at most 8 MiB of UTF-8. Genuine invocation
    # also needs a process memory/time cap because parser allocations precede checks.
    pending=[(root,1)];count=0
    while pending:
        item,depth=pending.pop();count+=1
        need(count<=MAX_NODES and depth<=MAX_DEPTH and len(item.attrib)<=24 and
             sum(len(k)+len(v) for k,v in item.attrib.items())<=4096,'census-source-resource')
        if _witness is not None:
            _witness.element(item)
        pending.extend((child,depth+1) for child in item)
    prefix='/us/usc/t'+title
    need(root.tag==N+'uscDoc' and root.get('identifier')==prefix,'census-source-envelope')
    meta,main=one(root,'meta'),one(root,'main');owner_title=one(main,'title')
    need(len(root)==2 and len(main)==1 and owner_title.get('identifier')==prefix and
         one(owner_title,'num').get('value')==title and literal(one(meta,'docNumber'))==title and
         literal(one(meta,'docPublicationName'))==edition,'census-source-envelope')
    need(all(not has_shadow(item) and item.tag not in (N+'main',N+'title') for item in meta.iter()),
         'census-source-envelope-shadow')
    top=[coordinate(root,0,prefix),coordinate(main,list(root).index(main),prefix),coordinate(owner_title,0,prefix)]
    rows=[];seen=set()

    def walk(node,slot,ancestry,bucket):
        if node.tag==N+'section':
            where=ancestry+[coordinate(node,slot,prefix)];pid=node.get('id');locator=node.get('identifier')
            status=status_token(node.get('status'),renumbered=_renumbered)
            need(type(pid) is str and OWNER.fullmatch(pid) and pid not in seen and native_locator(locator,prefix) and status!='unknown',
                 'census-native-owner')
            seen.add(pid);need(len(rows)<MAX_ROWS,'census-owner-count')
            if _witness is not None:
                _witness.owner(node, where, len(rows))
            rows.append([bucket,0,'native',domain(b'usct-native-owner-id-v1',pid),
                         domain(b'usct-native-locator-v1',locator),status,domain(b'usct-large-coordinate-v1',where)])
        elif node.tag in STRUCTURAL:
            where=ancestry+[coordinate(node,slot,prefix)]
            for i,child in enumerate(node):walk(child,i,where,bucket)
        elif node.tag not in AUXILIARY:
            raise ValueError('census-unclassified-structural-child')

    for bucket,child in enumerate(owner_title):
        start=len(rows);walk(child,bucket,top,bucket)
        for i,row in enumerate(rows[start:]):row[1]=i
    need(bool(rows),'census-empty-title')
    return rows


class _RenumberedWitness:
    """Externally pinned status-diagnostic witness, not a provenance issuer.

    A caller must independently review the named diagnostic plan, receipt,
    bundle and review before pinning this witness. Never infer authority from
    its self-assertions. Exact legacy comparison and new observation are both
    required; this class recognizes no other unknown status.
    """
    def __init__(self, raw, pin, *, archive_bytes, archive_sha256, archive_entries,
                 member, member_bytes, member_sha256, member_crc32, edition,
                 roster_bytes, roster_sha256, max_rows):
        need(type(raw) is bytes and 0<len(raw)<=8192 and type(pin) is str and
             HEX.fullmatch(pin) and sha256(raw).hexdigest()==pin,'status-witness-pin')
        try:
            w=json.loads(raw);canonical=wire(w)
        except (UnicodeError,ValueError,RecursionError):raise ValueError('status-witness-wire') from None
        scope=dict(archiveBytes=archive_bytes,archiveSha256=archive_sha256,archiveEntries=archive_entries,
                   member=member,memberBytes=member_bytes,memberSha256=member_sha256,memberCrc32=member_crc32,
                   edition=edition,rosterBytes=roster_bytes,rosterSha256=roster_sha256)
        hashes=('legacyOrderedIdentitySha256','nativeCoordinatesSha256','diagnosticReceiptSha256',
                'diagnosticBundleSha256','diagnosticPlanSha256','diagnosticReviewSha256','selectedSha256')
        need(type(w) is dict and raw==canonical and set(w)==set(scope)|set(hashes)|
             {'schema','ownerCount','selectedRows','classCounts'} and
             w['schema']=='usct.private-renumbered-status-witness/v1','status-witness-schema')
        need(all(type(w[k]) is type(v) and w[k]==v for k,v in scope.items()) and
             all(type(w[k]) is int and w[k]>0 for k in ('archiveBytes','archiveEntries','memberBytes','rosterBytes')) and
             all(type(w[k]) is str and HEX.fullmatch(w[k]) for k in (*hashes,'archiveSha256','memberSha256','rosterSha256')),
             'status-witness-scope')
        diagnostic_hashes=('diagnosticReceiptSha256','diagnosticBundleSha256','diagnosticPlanSha256','diagnosticReviewSha256')
        need(len({w[k] for k in diagnostic_hashes})==len(diagnostic_hashes),'status-witness-artifact-reused')
        need(type(w['ownerCount']) is int and type(w['selectedRows']) is int and
             0<w['selectedRows']<=w['ownerCount']<=max_rows and
             type(w['classCounts']) is dict and set(w['classCounts'])=={'exact-renumbered'} and
             type(w['classCounts']['exact-renumbered']) is int and
             w['classCounts']['exact-renumbered']==w['selectedRows'],'status-witness-count')
        self.w=w;self.pin=pin;self.count=0;self.selected=0
        self.selection=sha256();self.legacy=sha256(b'usct-identity-census-v1\0')

    def compare(self,row,expected):
        projected=row.copy()
        if row[5]=='renumbered':projected[5]='unknown'
        need(projected==expected,'census-independent-ordered-roster-mismatch')
        if row[5]=='renumbered':
            self.selection.update(wire([self.count,row[0],row[1],row[3],row[6]])+b'\n')
            self.selected+=1
        append(self.legacy,projected[:6]);self.count+=1
        need(self.count<=self.w['ownerCount'] and self.selected<=self.w['selectedRows'],'status-witness-count')

    def finish(self, observed):
        need(self.count==self.w['ownerCount']==observed['nativeOwners'] and
             self.selected==self.w['selectedRows']==observed['publisherStatuses'].get('renumbered') and
             self.selection.hexdigest()==self.w['selectedSha256'] and
             self.legacy.hexdigest()==self.w['legacyOrderedIdentitySha256'] and
             observed['nativeCoordinatesSha256']==self.w['nativeCoordinatesSha256'],'status-witness-observation')
        return dict(statusPolicy='olrc-renumbered-held/v1',statusWitnessSha256=self.pin,
                    legacyOrderedIdentitySha256=self.legacy.hexdigest(),
                    renumberedWitnessRows=self.selected,renumberedSelectionSha256=self.selection.hexdigest())


def build_status_witness(raw,pin,**scope):
    if raw is None and pin is None:return None
    return _RenumberedWitness(raw,pin,**scope)


def verify_regular_ordered_census(archive_path,*,archive_bytes,archive_sha256,archive_entries,member,
                                  member_bytes,member_sha256,member_crc32,edition,expected_roster,
                                  expected_roster_sha256,status_witness=None,status_witness_sha256=None):
    """Complete one bounded member only, return after byte and outer archive custody.

    Default V1 rejects unknown statuses. V2 requires both a witness and an
    externally reviewed witness SHA; only exact renumbered is recognized,
    as nonactive metadata at the existing locator, not a redirect or route.
    """
    match=re.fullmatch(r'usc(0[1-9]|[1-9][0-9])\.xml',member) if type(member) is str else None
    need(match is not None and type(member_bytes) is int and 0<member_bytes<=MAX_MEMBER and
         type(member_crc32) is str and re.fullmatch('[0-9a-f]{8}',member_crc32) and
         type(edition) is str and EDITION.fullmatch(edition),'census-scope')
    title=str(int(match[1]));expected=read_roster(expected_roster,expected_roster_sha256)
    policy=build_status_witness(status_witness,status_witness_sha256,archive_bytes=archive_bytes,
        archive_sha256=archive_sha256,archive_entries=archive_entries,member=member,member_bytes=member_bytes,
        member_sha256=member_sha256,member_crc32=member_crc32,edition=edition,roster_bytes=len(expected_roster),
        roster_sha256=expected_roster_sha256,max_rows=MAX_ROWS)

    def observe(read):
        raw=bytearray()
        while True:
            chunk=read(32768)
            if not chunk: break
            need(len(raw)+len(chunk)<=MAX_MEMBER,'census-member-cap');raw.extend(chunk)
        actual=source_rows(bytes(raw),title,edition,_renumbered=policy is not None)
        if policy is None:need(actual==expected,'census-independent-ordered-roster-mismatch')
        else:
            need(len(actual)==len(expected),'census-independent-ordered-roster-mismatch')
            for row,prior in zip(actual,expected):policy.compare(row,prior)
        identity=sha256(b'usct-identity-census-v1\0');coordinates=sha256(b'usct-coordinates-v1\0')
        for row in actual:
            append(identity,row[:6]);append(coordinates,row[6])
        observed=dict(nativeOwners=len(actual),publisherStatuses=dict(sorted(Counter(row[5] for row in actual).items())),
                      orderedIdentitySha256=identity.hexdigest(),nativeCoordinatesSha256=coordinates.hexdigest())
        if policy is not None:observed.update(policy.finish(observed))
        return observed

    observed=read_pinned(archive_path,archive_bytes,archive_sha256,member,member_bytes,member_sha256,
                         archive_entries=archive_entries,member_crc32=int(member_crc32,16),verify_only=True,_observer=observe)
    return dict(schema='usct.private-independent-native-ordered-census/v2' if policy is not None else
                       'usct.private-independent-native-ordered-census/v1',edition=edition,member=member,
                memberSha256=member_sha256,memberBytes=member_bytes,memberCrc32=member_crc32,archiveSha256=archive_sha256,
                comparedRosterSha256=expected_roster_sha256,originalMemberEofVerified=True,
                independentMembershipStatusChecked=True,independentPhysicalOrderChecked=True,
                roleAuthority=False,routeAuthority=False,searchAuthority=False,releaseEligible=False,**observed)
