#!/usr/bin/env python3
"""Verify a receipt-free, HTML-only private appendix candidate TAR. No publication evidence."""
import argparse
from collections import defaultdict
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
from appendix_candidate_registry import INDEX_PATH, NOTICE_PATH, read_registry, validate
from appendix_owner_inventory import EDITION, read_archive

GATE = runpy.run_path(str(HERE / 'verify-reader-archive.py'))
LIMIT = 64 * 1024 * 1024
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
                    and self.stack[-3][1].get('id') == 'main-content'
                    and self.stack[-1][0] == 'article' and 'data-pagefind-body' in self.stack[-1][1],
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


def check_page(raw, path, rows, notice):
    by_target = {(fragment if fragment else STANDALONE[owner['role']]): (doc,owner,fragment)
                 for doc,owner,fragment in rows}
    require(len(by_target) == len(rows), 'Conflicting expected owner targets')
    parser = OwnerMarkup(by_target)
    parser.feed(raw.decode('utf-8'))
    parser.finish()
    if path == NOTICE_PATH:
        require(not rows and not parser.publisher_markers and parser.title_notice is not None,
                'Title 50A must be a separate non-provision document notice')
        check_attributes(parser.title_notice, {'data-appendix-edition':EDITION, 'data-document-number':'50a',
                                               'data-member-sha256':notice['memberSha256']})
        src = notice['notice']
        require(parser.notice_children == ['h1', *(['p'] * len(src['paragraphs']))]
                and parser.notice_breaks == 1
                and norm(''.join(parser.notice_h1)) == norm(src['displayLabel'] + ' ' + src['heading'])
                and [norm(''.join(p)) for p in parser.notice_paragraphs] == [norm(p) for p in src['paragraphs']],
                'Title 50A visible notice differs from the independent source')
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


def verify_archive(path, registry, docs):
    summary, pages, notice = expected_pages(registry, docs)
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
                with tar.extractfile(m) as file:
                    check_page(file.read(), route, pages[route], notice)
            require(tar.offset == physical_end, 'Nonregular physical TAR header found')
        require(seen == set(pages), 'Missing appendix TAR pages')
        while stream.read(1024 * 1024):
            pass
        GATE['verify_trailer'](source, physical_end, before.st_size)
        after = os.fstat(source.fileno())
        require(stream.count == before.st_size and before.st_ctime_ns == after.st_ctime_ns
                and before.st_mtime_ns == after.st_mtime_ns, 'TAR changed during readback')
    return {**summary, 'scope':'private-appendix-html-only', 'releaseEligible':False,
            'assetClosureChecked':False, 'archiveSha256':stream.digest.hexdigest()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--publisher-zip', type=Path, required=True)
    parser.add_argument('--registry', type=Path, required=True)
    parser.add_argument('--registry-sha256', required=True)
    parser.add_argument('--archive', type=Path, required=True)
    args = parser.parse_args()
    try:
        registry = read_registry(args.registry, args.registry_sha256)
        print(json.dumps(verify_archive(args.archive, registry, read_archive(args.publisher_zip)),
                         sort_keys=True))
    except (OSError, ValueError, tarfile.TarError) as exc:
        parser.exit(1, f'Appendix candidate archive refused: {exc}\n')


if __name__ == '__main__':
    main()
