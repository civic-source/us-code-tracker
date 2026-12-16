import importlib.util
import io
from pathlib import Path
import tarfile
import tempfile
import unittest
from unittest.mock import patch

SCRIPTS = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('appendix_candidate_archive', SCRIPTS/'verify-appendix-candidate-archive.py')
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)
from appendix_candidate_registry import ARCHIVE_SHA, BASE, EDITION, INDEX_PATH, NOTICE_PATH, SCHEMA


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


if __name__ == '__main__':
    unittest.main()
