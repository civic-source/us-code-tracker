"""Internal, candidate-only native roster observation from a held selected OLRC member."""
from collections import Counter
from io import StringIO
import hashlib
import json
import re
from xml.etree.ElementTree import Element
from zipfile import ZipFile

from current_owner_frame_fold import MAX_EVENTS, MAX_FRAME, validate_frame

from olrc_archive_member import (
    BLOCK, MAX_BYTES, _hold_pinned_archive, _read_archive_row, _selected_rows,
    bound_selected_directory, read_pinned,
)
from owned_title_inventory import disposition
from scripts.private_grouped_repeal import MAX_ELEMENTS, NS, SourceGuard

XHTML = 'http://www.w3.org/1999/xhtml'
DC = 'http://purl.org/dc/elements/1.1/'
TERMS = 'http://purl.org/dc/terms/'
TITLE = (NS + ' uscDoc', NS + ' main', NS + ' title')
META = (NS + ' uscDoc', NS + ' meta')
EDITORIAL = {'notes', 'note', 'sourceCredit', 'toc', 'heading', 'num'}
PROSE = EDITORIAL | set('content subheading p chapeau subsection paragraph subparagraph clause subclause item subitem continuation quotedContent'.split())
HTML = set('table thead tbody tfoot colgroup col tr th td caption p div span b i strong em sup sub br u small ol ul li dl dt dd a pre blockquote s'.split())
OWNER_KEYS = set('publisherId identifier slot sourceStatus label directRoles disposition path groupMembers'.split())


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def wire(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode()


def pinned(raw, digest, limit):
    require(type(raw) is bytes and 0 < len(raw) <= limit
            and isinstance(digest, str) and sha(raw) == digest, 'Unbound private structural input')
    doc = json.loads(raw)
    require(isinstance(doc, dict) and wire(doc) == raw, 'Expected bounded canonical structural input')
    return doc


def bounds(row):
    return (isinstance(row, dict) and type(row.get('start')) is int and type(row.get('end')) is int
            and type(row.get('upper')) is int and 0 < row['start'] == row['end'] == row['upper'])


def admit_candidate_scope(quota_raw, quota_sha256, roster_raw, roster_sha256):
    q = pinned(quota_raw, quota_sha256, 64 * 1024)
    r = pinned(roster_raw, roster_sha256, 32 * 1024)
    require(q.get('schema') == 'usct.detached-native-structural-meter/v1'
            and q.get('profile') == 'title-direct-or-minimal-native-recursive-split'
            and q.get('rosterSha256') == roster_sha256
            and all(x.get('candidateOnly') is True and x.get('releaseEligible') is False for x in (q, r))
            and r.get('completeDirectCohort') is True
            and all(q.get(key) == r.get(key) for key in ('member','memberBytes','memberSha256','edition')),
            'Structural quota and owner authority disagree')
    require(isinstance(q.get('member'), str) and re.fullmatch(r'usc(?:0[1-9]|[1-9][0-9])\.xml', q['member'])
            and isinstance(q.get('edition'), str) and re.fullmatch(r'PL [1-9]\d{0,2}-[1-9]\d{0,4}(?:not[1-9]\d{0,4}(?:and[1-9]\d{0,4})*)?', q['edition'])
            and isinstance(q.get('memberCrc32'), str) and re.fullmatch(r'[a-f0-9]{8}', q['memberCrc32']),
            'Unsupported pinned regular-title identity')
    title = str(int(q['member'][3:5]))
    root = '/us/usc/t' + title
    scope, rows, subtrees = r.get('scope'), r.get('records'), q.get('subtrees')
    require(isinstance(scope, list) and len(scope) == 3
            and all(isinstance(x, list) and len(x) == 3 and all(isinstance(s,str) and s for s in x) for x in scope)
            and [x[0] for x in scope] == ['title','chapter','subchapter'] and scope[0][1] == root
            and re.fullmatch(re.escape(root) + r'/ch[0-9]+[A-Za-z]*', scope[1][1])
            and re.fullmatch(re.escape(scope[1][1]) + r'/sch[0-9A-Za-z]+',scope[2][1])
            and type(r.get('excludedEditorialOwnerlike')) is int and 0 <= r['excludedEditorialOwnerlike'] <= 128
            and isinstance(rows,list) and 0 < len(rows) <= 128
            and all(isinstance(row,dict) and set(row) == OWNER_KEYS for row in rows), 'Unsupported direct owner cohort')
    ids, paths = [row['publisherId'] for row in rows], [row['path'] for row in rows if row['path'] is not None]
    require(all(type(x) is str and x for x in ids+paths) and len(set(ids))==len(ids) and len(set(paths))==len(paths),
            'Duplicate or invalid pinned owner identity or path')
    require(isinstance(subtrees,list) and 0 < len(subtrees) <= 256 and bounds(q.get('envelope'))
            and q['envelope']['upper'] < MAX_ELEMENTS and bounds(q.get('aggregate'))
            and all(bounds(row) and row['kind'] == 'whole-subtree' and row['ordinalPath'] == [i]
                    and isinstance(row['qname'],str) and row['qname'].startswith('{' + NS + '}')
                    and row['upper'] < MAX_ELEMENTS for i,row in enumerate(subtrees))
            and q['aggregate']['start'] == q['envelope']['start'] + sum(row['start'] for row in subtrees),
            'Incomplete exact structural quotas')
    namespaces = q.get('namespaces')
    require(isinstance(namespaces,dict) and NS in namespaces and set(namespaces) <= {NS,XHTML,DC,TERMS}
            and all(type(n) is int and n > 0 for n in namespaces.values())
            and sum(namespaces.values()) == q['aggregate']['start']
            and all(type(q.get(k)) is int and q[k] >= 0 for k in ('maxDepth','maxAttrs','maxAttributeChars')),
            'Invalid pinned namespace or lexical totals')
    return q, r, title


def foreign_ok(uri, role, ancestors):
    if uri == NS:
        return not (ancestors and ancestors[-1].startswith((DC + ' ',TERMS + ' ')))
    if uri in (DC,TERMS):
        return tuple(ancestors) == META and (role in {'title','type','publisher','creator'} if uri == DC else role == 'created')
    return uri == XHTML and role in HTML and bool(ancestors and (
        ancestors[-1].startswith(XHTML + ' ') or ancestors[-1].removeprefix(NS + ' ') in PROSE
    ))


class _CandidateSource(SourceGuard):
    """One fixed native scope; never returns XML or an unqualified title inventory."""

    def __init__(self, quota, roster, title):
        self.quota, self.roster = quota, roster
        self.expected_scope = roster['scope']
        self.root = '/us/usc/t' + title
        self.stack, self.rows = [], []
        self.namespaces = Counter()
        self.aggregate, self.envelope, self.local = Counter(), Counter(), Counter()
        self.index = self.scopes = self.excluded = 0
        self.bucket = self.chapter = self.title_label = None
        self.metadata = {}
        self.maxima = [0, 0, 0]
        super().__init__(title)

    def charge(self,event):
        self.aggregate[event] += 1
        require(self.aggregate[event] <= self.quota['aggregate']['upper'], 'Aggregate structural quota')
        target = self.envelope if self.bucket is None else self.local
        target[event] += 1
        ceiling = self.quota['envelope']['upper'] if self.bucket is None else self.bucket['upper']
        require(target[event] <= ceiling, 'Envelope or subtree structural quota')
        return target[event]

    def start(self, tag, attrs):
        uri, _, role = tag.rpartition(' ')
        parents = tuple(x['tag'] for x in self.stack)
        require(uri in self.quota['namespaces'] and foreign_ok(uri,role,parents), 'Unreviewed namespace or presentation role')
        require(not self.stack or 'text' not in self.stack[-1], 'Native metadata must be a leaf')
        if parents == TITLE:
            require(self.bucket is None and self.index < len(self.quota['subtrees']), 'Unexpected title subtree')
            self.bucket = self.quota['subtrees'][self.index]
            require((f'{{{uri}}}{role}',attrs.get('identifier'),attrs.get('id'))
                    == (self.bucket['qname'],self.bucket['identifier'],self.bucket['publisherId']),
                    'Pinned title subtree identity or order differs')
            self.local = Counter()
        used = self.charge('start')
        self.namespaces[uri] += 1
        require(self.namespaces[uri] <= self.quota['namespaces'][uri], 'Pinned namespace quota')
        lengths = [len(self.stack)+1,len(attrs),
                   sum(len(k)+len(v)+(1 if ' ' in k else 0) for k,v in attrs.items())]
        for i,(n,k) in enumerate(zip(lengths,('maxDepth','maxAttrs','maxAttributeChars'))):
            require(n <= self.quota[k], 'Pinned lexical quota')
            self.maxima[i] = max(self.maxima[i],n)
        # Reset only the private event budget. Legacy recognizes its root at event 1;
        # use a transient nonroot sentinel for a bucket's first event, then restore exact count.
        self.elements = max(1, used-1) if self.stack else 0
        super().start(tag,attrs)
        self.elements = used
        self.start_owner(tag,attrs,parents)

    def start_owner(self,tag,a,parents):
        native = tag.startswith(NS + ' ')
        role = tag.removeprefix(NS + ' ')
        parent = self.stack[-1] if self.stack else {}
        slot = parent.get('children',0)
        if parent:
            parent['children'] = slot + 1
        shadow = any(' ' in key and key.rsplit(' ',1)[-1] in {'id','identifier','status'} for key in a)
        frame = dict(tag=tag, ident=a.get('identifier'), pid=a.get('id'), children=0,
                     status=a.get('status'), coh=parent.get('coh',False), shadow=shadow)
        if frame['ident'] == self.expected_scope[2][1]:
            scope = [[x['tag'].removeprefix(NS+' '),x['ident'],x['pid']] for x in self.stack[2:]]
            scope.append([role,frame['ident'],frame['pid']])
            require(parents == (*TITLE,NS+' chapter') and scope == self.expected_scope and self.scopes == 0
                    and all(not x['shadow'] and x['status'] is None for x in [*self.stack[2:],frame])
                    and self.chapter is not None and self.title_label == self.title,
                    'Wrong or repeated pinned native subchapter')
            self.scopes += 1
            frame.update(coh=True, root=True)
        elif parent.get('root'):
            require(native and role in EDITORIAL | {'section'}, 'Unclassified direct cohort child')
            require(not shadow, 'Qualified direct owner identity')
            if role == 'section':
                require(len(self.rows)<len(self.roster['records']) and frame['pid'] and frame['ident'],
                        'Unplanned direct owner')
                frame.update(owner=True,slot=slot,roles=[],labels=[])
        elif frame['coh'] and role == 'section':
            require(any(x['tag'] in {NS+' '+name for name in EDITORIAL} for x in self.stack[5:]),
                    'Unclassified nested source owner')
            self.excluded += 1
            require(self.excluded <= self.roster['excludedEditorialOwnerlike'], 'Unplanned editorial owner-like node')
        if parent.get('owner'):
            require(native and len(parent['roles'])<64, 'Foreign or oversized direct owner roles')
            parent['roles'].append(role)
            if role == 'num':
                parent['labels'].append(a.get('value'))
        if role == 'num' and parents == TITLE:
            require(self.title_label is None and parent['ident'] == self.root and a.get('value') == self.title,
                    'Wrong or duplicate native title label')
            self.title_label=a['value']
        if role == 'num' and parents == (*TITLE,NS+' chapter') and parent['ident']==self.expected_scope[1][1]:
            require(self.chapter is None and parent['pid']==self.expected_scope[1][2]
                    and a.get('value')==parent['ident'].split('/ch')[-1], 'Wrong pinned native chapter label')
            self.chapter=Element('{'+NS+'}chapter',identifier=parent['ident'])
            self.chapter.append(Element('{'+NS+'}num',value=a['value']))
        if parents==META and role in {'docPublicationName','docNumber'}:
            frame['text'] = ''
        self.stack.append(frame)

    def text(self,text):
        if self.stack and 'text' in self.stack[-1]:
            frame=self.stack[-1]
            require(len(frame['text'])+len(text)<=64, 'Native metadata text cap')
            frame['text'] += text

    def end(self,tag):
        f=self.stack.pop()
        require(f['tag']==tag,'Native source stack differs')
        self.charge('end')
        if tuple(x['tag'] for x in self.stack)==TITLE:
            require(self.bucket is not None and all(self.local[k]==self.bucket[k] for k in ('start','end')),
                    'Incomplete native subtree totals')
            self.index += 1
            self.bucket = None
        if 'text' in f:
            require(tag not in self.metadata, 'Duplicate native metadata')
            self.metadata[tag] = f['text']
        if f.get('owner'):
            require(len(f['labels'])==1 and isinstance(f['labels'][0],str)
                    and f['status'] in {None,'omitted','repealed'}, 'Unsupported section label or status')
            label=f['labels'][0]
            kind,path,members=disposition(f['ident'],label,f['status'],self.root+'/s',self.chapter,self.title)
            row=dict(slot=f['slot'],publisherId=f['pid'],identifier=f['ident'],sourceStatus=f['status'],
                     label=label,directRoles=f['roles'],disposition=kind,path=None if f['status'] else path,groupMembers=members)
            require(row==self.roster['records'][len(self.rows)], 'Pinned owner identity, path or disposition differs')
            self.rows.append(row)
        super().end(tag)

    def result(self):
        bounds_match=all(self.aggregate[k]==self.quota['aggregate'][k] and self.envelope[k]==self.quota['envelope'][k]
                         for k in ('start','end'))
        require(not self.stack and self.bucket is None and self.index==len(self.quota['subtrees']) and bounds_match
                and dict(self.namespaces)==self.quota['namespaces']
                and self.maxima==[self.quota[k] for k in ('maxDepth','maxAttrs','maxAttributeChars')]
                and self.metadata=={NS+' docPublicationName':'Online@'+self.quota['edition'][3:],NS+' docNumber':self.title}
                and self.scopes==1 and self.excluded==self.roster['excludedEditorialOwnerlike']
                and self.rows==self.roster['records'], 'Incomplete exact candidate comparison')
        return self.rows


def observe_pinned_roster(archive, *, quota_raw, quota_sha256, roster_raw, roster_sha256):
    """Verify an independently pinned direct cohort, returning no legal text or acceptance authority."""
    q,r,title=admit_candidate_scope(quota_raw,quota_sha256,roster_raw,roster_sha256)

    def observe(read):
        return _observe_scope(read, q, r, title)

    rows=read_pinned(archive,q['archiveBytes'],q['archiveSha256'],q['member'],q['memberBytes'],q['memberSha256'],
                     archive_entries=q['archiveEntries'],member_crc32=int(q['memberCrc32'],16),
                     verify_only=True,_observer=observe)
    return dict(candidateOnly=True,releaseEligible=False,scope=r['scope'],records=rows,
                quotaSha256=quota_sha256,rosterSha256=roster_sha256)


def _observe_scope(read, q, r, title):
    return _feed_scope(read, _CandidateSource(q, r, title))


def _feed_scope(read, g):
    g.p.CharacterDataHandler = g.text
    while chunk := read(BLOCK):
        g.feed(chunk)
    g.feed(b'', True)
    return g.result()


def observe_pinned_roster_pair(archive_path, *, scope_wires, expected_pins):
    """Internal two-member candidate transaction; pins are supplied outside the wires.

    scope_wires and expected_pins are ordered tuples of (quota, roster) pairs.
    The caller must independently bind the pins and run within a supervised
    CPU/wall budget. Widths and native event counts are work limits, not a deadline.
    No legal body, public receipt, callback parameter, or partial result escapes.
    """
    require(type(scope_wires) is tuple and type(expected_pins) is tuple
            and len(scope_wires) == len(expected_pins) == 2
            and all(type(row) is tuple and len(row) == 2 for row in (*scope_wires, *expected_pins)),
            'Expected exactly two separately pinned cohort scopes')
    plans = []
    for (qraw, rraw), (qsha, rsha) in zip(scope_wires, expected_pins, strict=True):
        q, r, title = admit_candidate_scope(qraw, qsha, rraw, rsha)
        require(q['member'] != 'usc53.xml' and type(q.get('memberBytes')) is int
                and q['memberBytes'] > 0 and type(q.get('memberSha256')) is str
                and re.fullmatch(r'[a-f0-9]{64}', q['memberSha256']), 'Unsupported selected regular member')
        plans.append((q, r, title, qsha, rsha))
    q1, q2 = (plan[0] for plan in plans)
    require(q1['member'] != q2['member']
            and all(q1.get(key) == q2.get(key)
                    for key in ('edition', 'archiveBytes', 'archiveSha256', 'archiveEntries'))
            and type(q1.get('archiveBytes')) is int and 0 < q1['archiveBytes'] <= MAX_BYTES
            and type(q1.get('archiveSha256')) is str and re.fullmatch(r'[a-f0-9]{64}', q1['archiveSha256'])
            and type(q1.get('archiveEntries')) is int and 1 < q1['archiveEntries'] <= 64,
            'Inconsistent held archive or duplicate member')
    require(sum(q['memberBytes'] for q in (q1, q2)) <= MAX_BYTES
            and sum(q['aggregate']['upper'] for q in (q1, q2)) <= 2_000_000,
            'Selected pair exceeds aggregate work limits')
    reports = []
    with _hold_pinned_archive(archive_path, q1['archiveBytes'], q1['archiveSha256']) as stream:
        bound_selected_directory(stream, q1['archiveEntries'])
        with ZipFile(stream) as archive:
            rows = _selected_rows(archive, q1['archiveEntries'])
            for q, r, title, qsha, rsha in plans:
                info = rows.get(q['member'])
                require(info is not None, 'Missing selected cohort member')
                owners = _read_archive_row(
                    archive, info, q['member'], q['memberBytes'], q['memberSha256'],
                    int(q['memberCrc32'], 16), verify_only=True,
                    _observer=lambda read: _observe_scope(read, q, r, title),
                )
                reports.append(dict(candidateOnly=True, releaseEligible=False, scope=r['scope'],
                                    records=owners, quotaSha256=qsha, rosterSha256=rsha))
    return tuple(reports)


def _expanded(name):
    uri, _, local = name.rpartition(' ')
    return '{' + uri + '}' + local if uri else local


class _CandidateOwnerFrame(_CandidateSource):
    """Provisional in-memory frame for one independently pinned ordinary owner."""

    def __init__(self, quota, roster, title, ordinal):
        self.ordinal = ordinal
        self.events = None
        self.modes = []
        self.text_count = 0
        self.frame = None
        self.base_frame = dict(context=[[_expanded(NS + ' ' + kind), i, p]
                                        for kind, i, p in roster['scope']],
                               events=[], outcome='ordinary', ownerOrdinal=ordinal)
        self.encoded_bytes = len(wire(self.base_frame))
        self.pending_mode = None
        self.pending_text = None
        super().__init__(quota, roster, title)

    def _charge(self, width):
        require(width <= MAX_FRAME - self.encoded_bytes, 'Detached frame exceeds byte bound')
        self.encoded_bytes += width

    def _flush_text(self):
        if self.pending_text is not None:
            self.events.append([self.pending_mode, self.pending_text.getvalue()])
            self.pending_mode = self.pending_text = None

    def _append(self, event):
        self._flush_text()
        require(len(self.events) < MAX_EVENTS, 'Detached frame exceeds event bound')
        self._charge(len(wire(event)) + 1)  # One conservative byte per event separator.
        self.events.append(event)

    def start(self, tag, attrs):
        super().start(tag, attrs)
        native = self.stack[-1]
        if native.get('owner') and len(self.rows) == self.ordinal:
            require(self.events is None and self.frame is None and native['status'] is None,
                    'Unsupported selected native owner')
            self.events = []
        if self.events is not None:
            if self.modes:
                self.modes[-1] = 'tail'
            self.modes.append('text')
            self._append(['open', _expanded(tag),
                          sorted([_expanded(k), v] for k, v in attrs.items())])

    def text(self, value):
        super().text(value)
        if self.events is not None:
            self.text_count += len(value)
            require(self.text_count <= 128 * 1024, 'Detached frame exceeds text bound')
            mode = self.modes[-1]
            if not value:
                return
            if self.pending_mode != mode:
                self._flush_text()
                require(len(self.events) < MAX_EVENTS, 'Detached frame exceeds event bound')
                self._charge(len(wire([mode, ''])) + 1)
                self.pending_mode, self.pending_text = mode, StringIO()
            self._charge(len(wire(value)) - 2)  # Quotes already charged with the event.
            self.pending_text.write(value)

    def end(self, tag):
        super().end(tag)  # Check the completed exact roster row before sealing the frame.
        if self.events is not None:
            self._append(['close', _expanded(tag)])
            self.modes.pop()
            if not self.modes:
                row = self.roster['records'][self.ordinal]
                require(len(self.rows) == self.ordinal + 1 and self.rows[-1] == row,
                        'Detached frame has no exact roster row')
                raw = wire({**self.base_frame, "events": self.events})
                require(len(raw) <= self.encoded_bytes, 'Detached frame exceeded accounted size')
                validate_frame(raw)
                self.frame = raw
                self.events = None


def capture_pinned_owner_frame(archive, *, quota_raw, quota_sha256, roster_raw, roster_sha256,
                               owner_ordinal, expected_frame_sha256):
    """Return candidate metadata and one detached frame after full archive custody.

    The frame pin must come from an independent reviewed witness, not the
    observed frame. This interface cannot authorize stages, routes, or search.
    """
    q, r, title = admit_candidate_scope(quota_raw, quota_sha256, roster_raw, roster_sha256)
    require(type(owner_ordinal) is int and 0 <= owner_ordinal < len(r['records'])
            and r['records'][owner_ordinal]['sourceStatus'] is None
            and isinstance(expected_frame_sha256, str) and re.fullmatch(r'[a-f0-9]{64}', expected_frame_sha256),
            'Invalid detached source frame request')

    def observe(read):
        source = _CandidateOwnerFrame(q, r, title, owner_ordinal)
        rows = _feed_scope(read, source)
        require(source.frame is not None and sha(source.frame) == expected_frame_sha256,
                'Detached source frame differs from the independent pin')
        return rows, source.frame

    rows, frame = read_pinned(
        archive, q['archiveBytes'], q['archiveSha256'], q['member'], q['memberBytes'], q['memberSha256'],
        archive_entries=q['archiveEntries'], member_crc32=int(q['memberCrc32'], 16),
        verify_only=True, _observer=observe)
    return (dict(candidateOnly=True, releaseEligible=False, scope=r['scope'], records=rows,
                 quotaSha256=quota_sha256, rosterSha256=roster_sha256), frame)
