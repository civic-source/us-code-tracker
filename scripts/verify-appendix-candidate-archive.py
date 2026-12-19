#!/usr/bin/env python3
"""Verify a receipt-free, HTML-only private appendix candidate TAR. No publication evidence."""
import argparse
from collections import Counter, defaultdict
import hashlib
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import runpy
import stat
import sys
import tarfile

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / 'python'))
from appendix_candidate_registry import INDEX_PATH, NOTICE_PATH, read_registry, unique, validate
from appendix_owner_inventory import ARCHIVE_SHA, EDITION, PINS, read_archive

GATE = runpy.run_path(str(HERE / 'verify-reader-archive.py'))
LIMIT = 64 * 1024 * 1024
# Independently retained publisher owner inventory, not a caller-issued trust root.
RETAINED_SOURCE_WITNESS_SHA256 = '3bbc700aaec9a51dca6115262087789e8773f38f849306b2fbb08c31cde2c777'
META_ID = 'data-publisher-id'
FOREIGN_OR_INERT = frozenset({'svg','math','select','textarea','iframe','template','noscript','xmp',
                              'plaintext','script','style','title','noembed','noframes','object'})
# Direct USLM appendix @id read from these two exact members of the pinned publisher ZIP.
GROUP_DOCUMENT_ID = {'usc05A.xml':'id60cc7263-f339-11ed-984b-a59ba06d886c',
                     'usc18a.xml':'id99cb630b-f24e-11f1-841c-9e54cabf3cf6'}
STANDALONE = {'section':'appendix-act-owner', 'courtRule':'appendix-rule-owner',
              'reorganizationPlan':'appendix-plan-owner'}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def norm(text):
    return ' '.join(text.split())


class OwnerMarkup(HTMLParser):
    """Strictly recognize generated DOM identity markers, not CSS or script visibility."""
    def __init__(self, rows):
        super().__init__(convert_charrefs=True)
        self.rows = rows
        self.stack = []
        self.targets = {}
        self.publisher_markers = []
        self.title_notice = None
        self.notice_h1 = []
        self.notice_children = []
        self.notice_breaks = 0
        self.notice_paragraphs = []

    def handle_starttag(self, tag, attrs):
        self.start(tag, attrs, tag not in GATE['VOID'])

    def handle_startendtag(self, tag, attrs):
        require(tag in GATE['VOID'], 'Non-void self-closing tag is outside generated HTML contract')
        self.start(tag, attrs, False)

    def start(self, tag, attrs, push):
        fields = dict(attrs)
        require(len(fields) == len(attrs) and tag != 'base', 'Ambiguous HTML markup')
        hidden = (GATE['hidden'](tag, fields) or (fields.get('aria-hidden') or '').lower() == 'true'
                  or (bool(self.stack) and self.stack[-1][2]))
        id_ = fields.get('id')
        row = self.rows.get(id_)
        if tag == 'li' and 'data-publisher-status' in fields:
            require(row is not None, 'Unregistered grouped owner')
        if row:
            require(push and not hidden and id_ not in self.targets, 'Hidden or duplicate owner target')
            self.targets[id_] = (tag, fields, [(a,b) for a,b,_ in self.stack])
        elif id_ in {*STANDALONE.values(), 'appendix-document-notice'}:
            require(id_ == 'appendix-document-notice' and self.title_notice is None and not hidden
                    and push and tag == 'div' and self.reader_ancestors()
                    and [t for t,_,_ in self.stack[-3:]] == ['main','div','article']
                    and self.stack[-3][1].get('id') == 'main-content',
                    'Unexpected, hidden or duplicate notice target or wrong main reader wrapper')
            self.title_notice = fields
        depth = self.notice_depth()
        if depth is not None:
            require(not hidden, 'Hidden notice content')
            if depth == 0:
                require(push and tag in {'h1','p'}, 'Unexpected direct notice child')
                self.notice_children.append(tag)
                if tag == 'p':
                    self.notice_paragraphs.append([])
            else:
                require(depth == 1 and self.stack[-1][0] == 'h1' and tag == 'br' and not push,
                        'Unexpected nested notice element')
                self.notice_breaks += 1
                self.notice_h1.append(' ')
        if META_ID in fields:
            self.publisher_markers.append((tag, fields))
        if push:
            self.stack.append((tag, fields, hidden))

    def handle_endtag(self, tag):
        if tag not in GATE['VOID']:
            require(self.stack and self.stack[-1][0] == tag, f'Unexpected closing HTML tag: {tag}')
            self.stack.pop()

    def notice_depth(self):
        for i, (_,fields,_) in enumerate(self.stack):
            if fields.get('id') == 'appendix-document-notice':
                return len(self.stack) - i - 1
        return None

    def reader_ancestors(self):
        tags = [tag for tag,_,_ in self.stack]
        return tags[:2] == ['html','body'] and tags.count('main') == 1 and not FOREIGN_OR_INERT.intersection(tags)

    def handle_data(self, data):
        depth = self.notice_depth()
        if depth is not None:
            if depth == 0:
                require(not data.strip(), 'Unwrapped notice text')
            elif self.stack[-1][0] == 'h1':
                self.notice_h1.append(data)
            else:
                self.notice_paragraphs[-1].append(data)

    def finish(self):
        self.close()
        require(not self.stack and set(self.targets) == set(self.rows), 'Incomplete HTML or owner targets')


def check_attributes(fields, expected):
    for key, val in expected.items():
        require((key not in fields) if val is None else fields.get(key) == val,
                f'Incorrect owner metadata: {key}')


def check_notice_markup(parser, rows, notice, edition):
    """Verify a notice's generated DOM using a separately bound edition."""
    require(not rows and not parser.publisher_markers and parser.title_notice is not None,
            'Title 50A must be a separate non-provision document notice')
    check_attributes(parser.title_notice, {'data-appendix-edition':edition, 'data-document-number':'50a',
                                           'data-member-sha256':notice['memberSha256']})
    src = notice['notice']
    require(parser.notice_children == ['h1', *(['p'] * len(src['paragraphs']))]
            and parser.notice_breaks == 1
            and norm(''.join(parser.notice_h1)) == norm(src['displayLabel'] + ' ' + src['heading'])
            and [norm(''.join(p)) for p in parser.notice_paragraphs] == [norm(p) for p in src['paragraphs']],
            'Title 50A visible notice differs from the independent source')


def check_page(raw, path, rows, notice, *, require_owned_context=False):
    by_target = {(fragment if fragment else STANDALONE[owner['role']]): (doc,owner,fragment)
                 for doc,owner,fragment in rows}
    require(len(by_target) == len(rows), 'Conflicting expected owner targets')
    parser = OwnerMarkup(by_target)
    parser.feed(raw.decode('utf-8'))
    parser.finish()
    if path == NOTICE_PATH:
        check_notice_markup(parser, rows, notice, EDITION)
        return
    require(parser.title_notice is None, 'Misplaced Title 50A notice')
    if path == INDEX_PATH:
        require(not rows and not parser.publisher_markers, 'Appendix index cannot claim an owner')
        return
    require(rows and len(parser.publisher_markers) == 1, 'Missing or conflicting publisher metadata')
    _, marker = parser.publisher_markers[0]
    for target, (doc, owner, fragment) in by_target.items():
        tag, fields, ancestors = parser.targets[target]
        context = {p['publisherId'] for p in owner['parents']}
        if require_owned_context:
            context = {identity for identity in context if identity}
        tags = [t for t,_ in ancestors]
        require(tags[:2] == ['html','body'] and tags.count('main') == 1
                and not FOREIGN_OR_INERT.intersection(tags),
                'Owner target is outside the generated HTML main reader')
        if fragment is None:
            require(tag == 'div' and fields is marker and fields.get('data-context-owner') in context,
                    'Standalone target is not the expected source owner')
            check_attributes(fields, {META_ID:owner['publisherId'], 'data-appendix-edition':EDITION,
                'data-member-sha256':doc['memberSha256'], 'data-publisher-identifier':owner['identifier'],
                'data-publisher-status':owner['declaredStatus']})
        else:
            sections = [a for t,a in ancestors if t == 'section']
            require(tag == 'li' and sections and sections[-1].get('data-owner') in context
                    and any(t == 'main' and a is marker for t,a in ancestors),
                    'Grouped fragment is outside its source owner context')
            check_attributes(marker, {'data-edition':EDITION.lower().replace(' ', '-'),
                'data-source-member':doc['member'], 'data-member-sha256':doc['memberSha256'],
                META_ID:GROUP_DOCUMENT_ID[doc['member']],
                'data-pagefind-ignore':'all'})
            check_attributes(fields, {'data-publisher-status':owner['declaredStatus']})


def expected_pages(registry, docs):
    summary = validate(registry, docs)
    by_owner = {row['publisherId']:(doc,row) for doc in docs for row in doc['owners']}
    pages = defaultdict(list)
    pages[NOTICE_PATH] = []
    pages[INDEX_PATH] = []
    for owner_id, path, fragment in registry['owners']:
        doc, owner = by_owner[owner_id]
        pages[path].append((doc, owner, fragment))
    notice, = [doc for doc in docs if 'notice' in doc]
    return summary, pages, notice


class BoundedHashingStream(GATE['HashingStream']):
    def __init__(self, source, size):
        super().__init__(source)
        self.size = size

    def read(self, amount):
        return super().read(min(amount, self.size - self.count))


def retained_documents(path, digest):
    """Read an independently pinned ownership witness, never a renderer export."""
    require(digest == RETAINED_SOURCE_WITNESS_SHA256,
            'Retained appendix source witness pin is not the independently approved digest')
    fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW)
    with os.fdopen(fd, 'rb') as source:
        info = os.fstat(source.fileno())
        require(stat.S_ISREG(info.st_mode) and 0 < info.st_size <= 1024 * 1024,
                'Expected bounded regular appendix source witness')
        raw = source.read(1024 * 1024 + 1)
    require(len(raw) == info.st_size and hashlib.sha256(raw).hexdigest() == digest,
            'Appendix source witness digest mismatch')
    try:
        payload = json.loads(raw.decode('utf-8'), object_pairs_hook=unique)
    except RecursionError as exc:
        raise ValueError('Appendix source witness nesting exceeds JSON parser limit') from exc
    require(type(payload) is dict and set(payload) == {'scope', 'publisherArchiveSha256', 'documents'}
            and payload['scope'] == 'Appendix publisher ownership, not an admission or route manifest'
            and payload['publisherArchiveSha256'] == ARCHIVE_SHA
            and type(payload['documents']) is list and len(payload['documents']) == len(PINS),
            'Invalid retained source witness envelope')
    docs = {}
    for row in payload['documents']:
        require(type(row) is dict and type(row.get('document')) is str
                and row['document'] in PINS and row['document'] not in docs,
                'Unexpected, duplicate, or missing appendix source member')
        member = row['document']
        title, _, sha, expected = PINS[member]
        owners = row.get('ownerRecords')
        require(row.get('title') == title and row.get('memberSha256') == sha
                and type(owners) is list and len(owners) == sum(expected.values()),
                'Appendix member/title/digest or complete owner count differs from pins')
        roles = Counter()
        for owner in owners:
            require(type(owner) is dict and type(owner.get('role')) is str
                    and owner['role'] in expected and type(owner.get('publisherId')) is str
                    and type(owner.get('parents')) is list and bool(owner['parents'])
                    and all(type(parent) is dict and 'publisherId' in parent
                            and (parent['publisherId'] is None or type(parent['publisherId']) is str)
                            for parent in owner['parents'])
                    and 'identifier' in owner and 'declaredStatus' in owner
                    and all(owner[key] is None or type(owner[key]) is str
                            for key in ('identifier', 'declaredStatus')),
                    'Invalid retained appendix source owner record')
            roles[owner['role']] += 1
        require(roles == expected, 'Retained appendix source roles differ from pins')
        doc = {'member': member, 'title': title, 'memberSha256': sha, 'owners': owners}
        require(('documentNotice' in row) == (title == '50a'), 'Incorrect source notice role')
        if title == '50a':
            require(type(row['documentNotice']) is str and bool(row['documentNotice']), 'Invalid separate source notice')
            doc['notice'] = row['documentNotice']
        docs[member] = doc
    return list(docs.values())


def verify_archive(path, registry, docs, *, member=None, archive_sha256=None):
    summary, pages, notice = expected_pages(registry, docs)
    selected = pages
    unit = None
    if member is not None:
        unit, = [doc for doc in docs if doc['member'] == member]
        expected_ids = {owner['publisherId'] for owner in unit['owners']}
        selected = {route: rows for route, rows in pages.items() if rows and rows[0][0] is unit}
        require(expected_ids and all(doc is unit for rows in selected.values() for doc, _, _ in rows)
                and {owner['publisherId'] for rows in selected.values() for _, owner, _ in rows} == expected_ids,
                'Appendix unit has no owners or is not a complete physically distinct placement')
    seen = set()
    fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW)
    with os.fdopen(fd, 'rb') as source:
        before = os.fstat(source.fileno())
        require(stat.S_ISREG(before.st_mode) and 0 < before.st_size <= LIMIT,
                'Expected bounded regular uncompressed TAR')
        stream = BoundedHashingStream(source, before.st_size)
        physical_end = 0
        with tarfile.open(fileobj=stream, mode='r|') as tar:
            for m in tar:
                route = GATE['archive_path'](m.name)
                require(m.type in {tarfile.REGTYPE, tarfile.AREGTYPE} and not m.pax_headers and not m.sparse
                        and m.offset == physical_end and m.offset_data == physical_end + 512
                        and os.pread(source.fileno(), 1, physical_end + 156) in {b'0', b'\0'}
                        and m.name == route and route in pages and route not in seen,
                        f'Unexpected TAR entry (including assets or publication receipts): {m.name!r}')
                require(0 < m.size <= GATE['PAGE_LIMIT'], 'Archive page exceeds limit')
                physical_end = m.offset_data + ((m.size + 511) // 512) * 512
                seen.add(route)
                if route in selected:
                    with tar.extractfile(m) as file:
                        check_page(file.read(), route, selected[route], notice,
                                   require_owned_context=member is not None)
            require(tar.offset == physical_end, 'Nonregular physical TAR header found')
        require(seen == set(pages), 'Missing appendix TAR pages')
        while stream.read(1024 * 1024):
            pass
        GATE['verify_trailer'](source, physical_end, before.st_size)
        after = os.fstat(source.fileno())
        require(stream.count == before.st_size and before.st_ctime_ns == after.st_ctime_ns
                and before.st_mtime_ns == after.st_mtime_ns, 'TAR changed during readback')
    if unit is not None:
        require(stream.digest.hexdigest() == archive_sha256, 'Retained appendix TAR digest mismatch')
        return {'scope': 'private-retained-appendix-member-placement', 'edition': EDITION,
                'sourceMember': member, 'sourceMemberSha256': unit['memberSha256'],
                'ownerCount': len(unit['owners']), 'checkedMemberHtmlCount': len(selected),
                'containerHtmlCount': len(pages), 'archiveSha256': stream.digest.hexdigest(),
                'assetClosureChecked': False, 'sharedReaderRecipeVerified': False,
                'legalTextChecked': False, 'sourceXmlRead': False, 'releaseEligible': False}
    return {**summary, 'scope':'private-appendix-html-only', 'releaseEligible':False,
            'assetClosureChecked':False, 'archiveSha256':stream.digest.hexdigest()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    inputs = parser.add_mutually_exclusive_group(required=True)
    inputs.add_argument('--publisher-zip', type=Path)
    inputs.add_argument('--source-witness', type=Path)
    parser.add_argument('--source-witness-sha256')
    parser.add_argument('--source-member', choices=[name for name, pin in PINS.items() if pin[3]])
    parser.add_argument('--archive-sha256')
    parser.add_argument('--registry', type=Path, required=True)
    parser.add_argument('--registry-sha256', required=True)
    parser.add_argument('--archive', type=Path, required=True)
    args = parser.parse_args()
    extra = (args.source_witness_sha256, args.source_member, args.archive_sha256)
    if (args.source_witness and not all(extra)) or (args.publisher_zip and any(extra)):
        parser.error('Retained mode requires --source-witness-sha256, --source-member and --archive-sha256 together')
    try:
        registry = read_registry(args.registry, args.registry_sha256)
        if args.source_witness:
            docs = retained_documents(args.source_witness, args.source_witness_sha256)
            result = verify_archive(args.archive, registry, docs, member=args.source_member,
                                    archive_sha256=args.archive_sha256)
        else:
            result = verify_archive(args.archive, registry, read_archive(args.publisher_zip))
        print(json.dumps(result, sort_keys=True))
    except (OSError, ValueError, tarfile.TarError) as exc:
        parser.exit(1, f'Appendix candidate archive refused: {exc}\n')


if __name__ == '__main__':
    main()
