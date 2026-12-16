"""Validate the explicitly nonpublishing appendix identity-to-reader-target registry."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import stat

from appendix_owner_inventory import ARCHIVE_SHA, EDITION, read_archive

SCHEMA = 'usct.appendix-candidate-registry/v1'
MAX_REGISTRY_BYTES = 256 * 1024
MAX_PATH_LENGTH = 256
OWNER_ID = re.compile(r'id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}')
SEGMENT = re.compile(r'[a-z0-9][a-z0-9.-]*')
BASE = 'appendix/' + EDITION.lower().replace(' ', '-') + '/'
NOTICE_PATH = BASE + 'title-50a/index.html'
INDEX_PATH = 'appendix/index.html'


def require(condition, message):
    if not condition:
        raise ValueError(message)


def unique(pairs):
    obj = dict(pairs)
    require(len(obj) == len(pairs), 'Duplicate registry field')
    return obj


def read_registry(path, digest):
    def opener(filename, _):
        return os.open(filename, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with open(path, 'rb', opener=opener) as stream:
        info = os.fstat(stream.fileno())
        require(stat.S_ISREG(info.st_mode) and 0 < info.st_size <= MAX_REGISTRY_BYTES,
                'Registry must be a bounded regular file')
        raw = stream.read(MAX_REGISTRY_BYTES + 1)
    require(len(raw) == info.st_size and hashlib.sha256(raw).hexdigest() == digest,
            'Registry does not match the independently pinned digest')
    return json.loads(raw.decode('utf-8'), object_pairs_hook=unique)


def owner_index(documents):
    owners = {}
    notice = None
    for document in documents:
        if 'notice' in document:
            require(document['title'] == '50a' and notice is None and not document['owners'],
                    '50A must remain a separate source notice without provision owners')
            notice = document['notice']
        for owner in document['owners']:
            key = owner['publisherId']
            require(key not in owners and document['title'] != '50a', 'Duplicate or invalid source owner')
            owners[key] = document['title'], owner
    require(notice is not None, 'Missing independent 50A notice')
    return owners


def validate(registry, documents):
    """Bind route identities to independent source-owned members; do not inspect a render."""
    require(type(registry) is dict and set(registry) == {
        'schema', 'edition', 'sourceArchiveSha256', 'candidateOnly', 'releaseEligible',
        'owners', 'noticePath', 'indexPath',
    }, 'Invalid registry fields')
    require(registry['schema'] == SCHEMA and registry['edition'] == EDITION
            and registry['sourceArchiveSha256'] == ARCHIVE_SHA
            and registry['candidateOnly'] is True and registry['releaseEligible'] is False,
            'Invalid scope, edition or source archive')
    require(registry['noticePath'] == NOTICE_PATH and registry['indexPath'] == INDEX_PATH,
            'Independent 50A notice and reader index require distinct non-owner paths')
    owners = owner_index(documents)
    rows = registry['owners']
    require(type(rows) is list and len(rows) == len(owners), 'Owner count differs from source')
    seen = set()
    standalone = set()
    grouped = set()
    previous = ''
    for row in rows:
        require(type(row) is list and len(row) == 3, 'Malformed registry entry')
        owner_id, route, fragment = row
        require(type(owner_id) is str and OWNER_ID.fullmatch(owner_id) and owner_id in owners
                and previous < owner_id, 'Unexpected, unordered or duplicate source identity')
        previous = owner_id
        title, owner = owners[owner_id]
        prefix = BASE + 'title-' + title + '/'
        require(type(route) is str and len(route) <= MAX_PATH_LENGTH and route.startswith(prefix)
                and route.endswith('/index.html'), 'Wrong owner page or source title')
        components = route[len(prefix):].removesuffix('/index.html').split('/')
        require(all(SEGMENT.fullmatch(part) and not part.endswith('.') for part in components),
                'Unsafe or noncanonical owner page')
        is_grouped = components == ['dispositions']
        if is_grouped:
            require(title in {'5a', '18a'} and owner['role'] == 'section'
                    and owner['identifier'] is None and owner['declaredStatus']
                    and fragment == owner_id, 'Grouped fragment does not match source disposition owner')
            grouped.add(route)
        else:
            require(fragment is None and route not in standalone, 'Duplicate page or unexpected fragment')
            standalone.add(route)
        seen.add(owner_id)
    require(seen == set(owners) and standalone.isdisjoint(grouped), 'Source coverage mismatch')
    return {'scope':'private-appendix-target-registry', 'releaseEligible':False, 'ownerCount':len(seen),
            'standalonePageCount':len(standalone), 'groupedPageCount':len(grouped),
            'appendixHtmlCount':len(standalone) + len(grouped) + 2}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--archive', type=Path, required=True)
    parser.add_argument('--registry', type=Path, required=True)
    parser.add_argument('--registry-sha256', required=True)
    args = parser.parse_args()
    try:
        registry = read_registry(args.registry, args.registry_sha256)
        print(json.dumps(validate(registry, read_archive(args.archive)), sort_keys=True))
    except (ValueError, OSError) as exc:
        parser.exit(1, f'Candidate appendix registry refused: {exc}\n')


if __name__ == '__main__':
    main()
