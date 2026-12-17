import hashlib
import importlib.util
import io
import json
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import unittest
from unittest.mock import patch

SCRIPTS = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('appendix_candidate_archive', SCRIPTS/'verify-appendix-candidate-archive.py')
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)
from appendix_candidate_registry import ARCHIVE_SHA, BASE, EDITION, INDEX_PATH, NOTICE_PATH, SCHEMA
from appendix_owner_inventory import PINS


def id_(n):
    return f'id{n:08x}-1111-2222-3333-444444444444'


A, B, C, D = (id_(n) for n in range(1,5))
PA, PB, PC, PD = (id_(n) for n in range(11,15))
CIV = BASE+'title-28a/civil-rules/rule-1/index.html'
SOC = BASE+'title-28a/supplemental-social-security/rule-1/index.html'
GROUP = BASE+'title-18a/dispositions/index.html'
MEMBER_SHA = 'a'*64
GROUP_SHA = 'b'*64
NOTICE_SHA = 'c'*64


def owner(key, parent, role, status=None, identifier=None):
    return {'publisherId':key, 'parents':[{'publisherId':parent}], 'role':role,
            'declaredStatus':status, 'identifier':identifier}


def standalone(key, ctx):
    return (f'<html><body><main><div id="appendix-rule-owner" data-publisher-id="{key}" '
            f'data-context-owner="{ctx}" data-appendix-edition="{EDITION}" '
            f'data-member-sha256="{MEMBER_SHA}" data-publisher-identifier="/us/rule1">'
            '<h1>Scope</h1></div></main></body></html>')


def grouped():
    rows = ''.join(
        f'<section data-owner="{ctx}"><ul><li id="{pid}" data-publisher-status="{status}">Removed</li></ul></section>'
        for pid,ctx,status in [(C,PC,'repealed'),(D,PD,'omitted')]
    )
    doc_id = gate.GROUP_DOCUMENT_ID['usc18a.xml']
    return (f'<html><body><main data-source-member="usc18a.xml" data-member-sha256="{GROUP_SHA}" '
            f'data-edition="pl-119-154" data-publisher-id="{doc_id}" data-pagefind-ignore="all">'
            f'{rows}</main></body></html>')


class AppendixArchiveTests(unittest.TestCase):
    def setUp(self):
        self.registry = dict(schema=SCHEMA, edition=EDITION, sourceArchiveSha256=ARCHIVE_SHA,
                             candidateOnly=True, releaseEligible=False, indexPath=INDEX_PATH, noticePath=NOTICE_PATH,
                             owners=[[A,CIV,None],[B,SOC,None],[C,GROUP,C],[D,GROUP,D]])
        self.expected = [
            {'title':'28a','member':'usc28a.xml','memberSha256':MEMBER_SHA,'owners':[
                owner(A,PA,'courtRule',identifier='/us/rule1'), owner(B,PB,'courtRule',identifier='/us/rule1')
            ]},
            {'title':'18a','member':'usc18a.xml','memberSha256':GROUP_SHA,'owners':[
                owner(C,PC,'section','repealed'),owner(D,PD,'section','omitted')
            ]},
            {'title':'50a','member':'usc50A.xml','memberSha256':NOTICE_SHA,'owners':[],
             'notice':{'displayLabel':'Title 50','heading':'Eliminated','paragraphs':['Currency','Full source notice.']}},
        ]
        self.entries = [(CIV,standalone(A,PA)), (SOC,standalone(B,PB)), (GROUP,grouped()),
                        (INDEX_PATH,'<html><body><main>Index</main></body></html>'),
                        (NOTICE_PATH,f'<html><body><main id="main-content"><div><article data-pagefind-body><div id="appendix-document-notice" '
                         f'data-member-sha256="{NOTICE_SHA}" data-appendix-edition="{EDITION}" data-document-number="50a">'
                         '<h1>Title 50<br>Eliminated</h1><p>Currency</p><p>Full source notice.</p></div></article></div></main></body></html>')]

    def verify(self, entries, physical_pax=False):
        with tempfile.TemporaryDirectory() as directory:
            file = Path(directory)/'appendix-html.tar'
            with tarfile.open(file,'w') as tar:
                for index, (name, page) in enumerate(entries):
                    item = tarfile.TarInfo(name)
                    if physical_pax and index == 0:
                        item.pax_headers = {'comment':'extra physical header'}
                    if page is None:
                        item.type = tarfile.DIRTYPE
                        tar.addfile(item)
                    else:
                        raw = page.encode()
                        item.size = len(raw)
                        tar.addfile(item, io.BytesIO(raw))
            return gate.verify_archive(file,self.registry,self.expected)

    def test_actual_tar_two_sources_and_two_grouped_fragments(self):
        result = self.verify(self.entries)
        self.assertEqual((result['ownerCount'],result['appendixHtmlCount']), (4,5))
        self.assertFalse(result['releaseEligible'])
        self.assertFalse(result['assetClosureChecked'])

    def test_same_count_wrong_owner_wrong_page_swapped_fragments_or_notice(self):
        swaps = [
            [(CIV,self.entries[1][1]),(SOC,self.entries[0][1]),*self.entries[2:]],
            self.entries[:2]+[(GROUP,grouped().replace(C,'TOKEN').replace(D,C).replace('TOKEN',D))]+self.entries[3:],
            self.entries[:2]+[(GROUP,grouped().replace('usc18a.xml','usc28a.xml'))]+self.entries[3:],
            self.entries[:-1]+[(NOTICE_PATH,self.entries[-1][1].replace('Full source notice.','Omitted.'))],
        ]
        for n, entries in enumerate(swaps):
            with self.subTest(n=n), self.assertRaises(ValueError):
                self.verify(entries)

    def test_real_notice_wrapper_may_be_excluded_from_search(self):
        notice = self.entries[-1][1].replace(' data-pagefind-body', '')
        proof = self.verify(self.entries[:-1]+[(NOTICE_PATH, notice)])
        self.assertEqual(proof['ownerCount'], 4)

    def test_wrong_notice_wrappers_and_hidden_nesting(self):
        notice = self.entries[-1][1]
        for rendered in [
            notice.replace('id="main-content"', 'id="wrong"'),
            notice.replace('<article data-pagefind-body>', '<section>').replace('</article>', '</section>'),
            notice.replace('<article data-pagefind-body>', '<article data-pagefind-body><section>').replace('</article>', '</section></article>'),
            notice.replace('<article data-pagefind-body>', '<svg><article data-pagefind-body>').replace('</article>', '</article></svg>'),
            notice.replace('<br>', '<br hidden>'),
            notice.replace('<h1>','<h1></h1><h1>'),
            notice.replace('<p>Currency</p>', '<p><span>Currency</span></p>'),
            notice.replace('<p>Currency</p>', '<p/><p>Currency</p>'),
        ]:
            with self.subTest(rendered=rendered), self.assertRaises(ValueError):
                self.verify(self.entries[:-1]+[(NOTICE_PATH,rendered)])

    def test_grouped_document_id_and_physical_tape_header(self):
        forged = grouped().replace(gate.GROUP_DOCUMENT_ID['usc18a.xml'],id_(30))
        with self.assertRaises(ValueError):
            self.verify(self.entries[:2]+[(GROUP,forged)]+self.entries[3:])
        with self.assertRaises(ValueError):
            self.verify(self.entries,physical_pax=True)

    def test_raw_text_and_fallback_ancestors_are_not_owner_evidence(self):
        for wrapper in ('noembed', 'noframes', 'object'):
            page = self.entries[0][1].replace('<main>', f'<main><{wrapper}>').replace(
                '</main>', f'</{wrapper}></main>')
            with self.subTest(wrapper=wrapper):
                with self.assertRaises(ValueError):
                    self.verify([(CIV,page)]+self.entries[1:])
                # Some supported parsers tokenize noembed/noframes contents as normal tags.
                # Evidence ancestry must fail closed even in that parser mode.
                raw_tags = tuple(tag for tag in gate.OwnerMarkup.CDATA_CONTENT_ELEMENTS if tag != wrapper)
                with patch.object(gate.OwnerMarkup, 'CDATA_CONTENT_ELEMENTS', raw_tags), self.assertRaises(ValueError):
                    self.verify([(CIV,page)]+self.entries[1:])

    def test_hidden_duplicate_and_forbidden_tar_entries(self):
        for name,page in [
            ('publication-receipt.json','{}'),('publication-history.json','{}'),('appendix',None),
            ('./'+CIV,self.entries[0][1]),('_astro/shared.css','x'),self.entries[0]
        ]:
            with self.subTest(name=name), self.assertRaises(ValueError):
                self.verify(self.entries+[(name,page)])
        for rendered in [
            self.entries[0][1].replace('<main>','<main hidden>'),
            self.entries[0][1].replace('data-context-owner=', 'data-context-owner="fake" data-context-owner='),
        ]:
            with self.assertRaises(ValueError):
                self.verify([(CIV,rendered)]+self.entries[1:])



def sha(data):
    return hashlib.sha256(data).hexdigest()


def uid(n):
    return f'id00000000-0000-0000-0000-{n:012x}'


class RetainedMemberTest(unittest.TestCase):
    def test_real_cli_opt_in(self):
        with tempfile.TemporaryDirectory() as temp:
            d = Path(temp)
            witness, registry, tar_path = [d / name for name in ('source.json', 'routes.json', 'pages.tar')]
            rows, documents = [], []
            pages = {INDEX_PATH: '<html></html>', NOTICE_PATH: '<html></html>'}
            selected = set()
            group = BASE + 'title-18a/dispositions/index.html'
            context = uid(800)
            count = 0
            for member, (title, _, digest, roles) in PINS.items():
                doc = dict(document=member, title=title, memberSha256=digest, ownerRecords=[])
                documents.append(doc)
                if title == '50a':
                    doc['documentNotice'] = 'Separate document notice.'
                for role, amount in roles.items():
                    for i in range(amount):
                        count += 1
                        owner = uid(count)
                        grouped = title == '18a' and role == 'section' and i == 0
                        status = 'repealed' if grouped else None
                        identifier = None if grouped else '/synthetic/' + str(count)
                        doc['ownerRecords'].append(dict(role=role, publisherId=owner, parents=[dict(publisherId=context)],
                                                        identifier=identifier, declaredStatus=status))
                        route = group if grouped else BASE + f'title-{title}/s-{count}/index.html'
                        rows.append([owner, route, owner if grouped else None])
                        if title != '18a':
                            pages[route] = '<html></html>'
                            continue
                        selected.add(route)
                        if grouped:
                            pages[route] = (
                                f'<html><body><main data-pagefind-ignore="all" data-edition="pl-119-154" '
                                f'data-source-member="{member}" data-member-sha256="{digest}" '
                                'data-publisher-id="id99cb630b-f24e-11f1-841c-9e54cabf3cf6">'
                                f'<section data-owner="{context}"><ul><li id="{owner}" data-publisher-status="{status}">'
                                'Same words.</li></ul></section></main></body></html>'
                            )
                        else:
                            target = 'appendix-rule-owner' if role == 'courtRule' else 'appendix-act-owner'
                            pages[route] = (
                                f'<html><body><main><div id="{target}" data-appendix-edition="{EDITION}" '
                                f'data-member-sha256="{digest}" data-context-owner="{context}" '
                                f'data-publisher-id="{owner}" data-publisher-identifier="{identifier}">'
                                'Same words.</div></main></body></html>'
                            )
            witness.write_text(json.dumps({'scope': 'Appendix publisher ownership, not an admission or route manifest',
                                           'publisherArchiveSha256': ARCHIVE_SHA, 'documents': documents}),
                               encoding='utf-8')
            registry.write_text(json.dumps(dict(schema=SCHEMA, edition=EDITION, sourceArchiveSha256=ARCHIVE_SHA,
                                                candidateOnly=True, releaseEligible=False, owners=rows,
                                                noticePath=NOTICE_PATH, indexPath=INDEX_PATH)), encoding='utf-8')
            source_args = [
                '--source-witness', str(witness), '--source-witness-sha256', sha(witness.read_bytes()),
                '--source-member', 'usc18a.xml',
            ]
            base = [
                sys.executable, '-BO', str(SCRIPTS / 'verify-appendix-candidate-archive.py'),
                '--registry', str(registry), '--registry-sha256', sha(registry.read_bytes()),
                '--archive', str(tar_path),
            ]
            def emit(overrides):
                with tarfile.open(tar_path, mode='w', format=tarfile.USTAR_FORMAT) as archive:
                    for path, html in sorted((pages | overrides).items()):
                        raw = html.encode('utf-8')
                        item = tarfile.TarInfo(path)
                        item.size = len(raw)
                        archive.addfile(item, io.BytesIO(raw))
                return sha(tar_path.read_bytes())

            def run(args, *, synthetic_witness=True, current_base=None):
                invocation = base if current_base is None else current_base
                command = invocation
                if synthetic_witness:
                    # Named test-only launcher exercises the actual CLI with a deterministic
                    # synthetic trust root. The shipping command never accepts this override.
                    command = [
                        sys.executable, '-BO', '-c',
                        'import runpy,sys; f=sys.argv.pop(1); digest=sys.argv.pop(1); '
                        'main=runpy.run_path(f)["main"]; '
                        'main.__globals__["RETAINED_SOURCE_WITNESS_SHA256"]=digest; main()',
                        invocation[2], sha(witness.read_bytes()), *invocation[3:],
                    ]
                return subprocess.run(command + args, capture_output=True, text=True, check=False, timeout=10)

            def reject(proc, message):
                self.assertNotEqual(proc.returncode, 0)
                self.assertEqual(proc.stdout, '')
                self.assertIn(message, proc.stderr)

            original = emit({})
            green = run(source_args + ['--archive-sha256', original])
            self.assertEqual(green.returncode, 0, green.stderr)
            result = json.loads(green.stdout)
            self.assertEqual((result['ownerCount'], result['checkedMemberHtmlCount']), (104, 104))
            self.assertFalse(result['sourceXmlRead'])
            self.assertFalse(result['releaseEligible'])
            self.assertFalse(result['sharedReaderRecipeVerified'])
            # The same coordinated source roster, matching registry and matching TAR
            # just passed the synthetic test trust root. Supplying all three fresh
            # pins cannot substitute them at the unmodified shipping entry.
            reject(run(source_args + ['--archive-sha256', original], synthetic_witness=False),
                   'not the independently approved digest')
            reject(run(source_args + ['--archive-sha256', '0' * 64]), 'TAR digest mismatch')
            reject(run(source_args), 'together')
            reject(run(source_args + ['--archive-sha256', original, '--publisher-zip', str(witness)]),
                   'not allowed with argument')
            reject(run([*source_args[:3], '0' * 64, *source_args[4:], '--archive-sha256', original]),
                   'not the independently approved digest')

            a, b = sorted(selected - {group})[:2]
            grouped = pages[group]
            fragment = next(row[2] for row in rows if row[1] == group)
            for name, changes, reason in [
                ('same_count_owner_path_swap', {a: pages[b], b: pages[a]}, 'data-publisher-id'),
                ('same_count_status', {group: grouped.replace('"repealed"', '"omitted"')}, 'data-publisher-status'),
                ('same_count_member', {group: grouped.replace('"usc18a.xml"', '"usc05A.xml"')}, 'data-source-member'),
                ('same_count_context', {group: grouped.replace(context, uid(801))}, 'outside its source owner context'),
                ('same_count_fragment', {group: grouped.replace(fragment, uid(802))}, 'Unregistered grouped owner'),
            ]:
                with self.subTest(name=name):
                    reject(run(source_args + ['--archive-sha256', emit(changes)]), reason)

            # Coordinate status/context/owner/fragment in every authority and page,
            # refresh all caller-supplied pins, and prove the mutable test root would pass.
            replacement = uid(803)
            self.assertIsNotNone(fragment)
            owner_row = next(row for doc in documents for row in doc['ownerRecords']
                             if row['publisherId'] == fragment)
            owner_row.update(publisherId=replacement, declaredStatus='omitted', parents=[dict(publisherId=uid(804))])
            for row in rows:
                if row[0] == fragment:
                    row[0] = row[2] = replacement
            rows.sort()
            altered_witness = json.loads(witness.read_text(encoding='utf-8'))
            altered_witness['documents'] = documents
            witness.write_text(json.dumps(altered_witness), encoding='utf-8')
            altered_registry = json.loads(registry.read_text(encoding='utf-8'))
            altered_registry['owners'] = rows
            registry.write_text(json.dumps(altered_registry), encoding='utf-8')
            updated_base = base.copy()
            updated_base[updated_base.index('--registry-sha256') + 1] = sha(registry.read_bytes())
            updated_source = source_args.copy()
            updated_source[updated_source.index('--source-witness-sha256') + 1] = sha(witness.read_bytes())
            new_archive_pin = emit({group: grouped.replace(fragment, replacement)
                                    .replace('"repealed"', '"omitted"').replace(context, uid(804))})
            fresh = updated_source + ['--archive-sha256', new_archive_pin]
            coherent = run(fresh, current_base=updated_base)
            self.assertEqual(coherent.returncode, 0, coherent.stderr)
            reject(run(fresh, current_base=updated_base, synthetic_witness=False),
                   'not the independently approved digest')
            fresh[fresh.index('--source-witness-sha256') + 1] = gate.RETAINED_SOURCE_WITNESS_SHA256
            reject(run(fresh, current_base=updated_base, synthetic_witness=False),
                   'source witness digest mismatch')



if __name__ == '__main__':
    unittest.main()
