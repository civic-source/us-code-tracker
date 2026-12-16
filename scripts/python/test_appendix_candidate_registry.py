import copy
import hashlib
import json
from pathlib import Path
import unittest

from appendix_candidate_registry import (
    ARCHIVE_SHA, BASE, EDITION, INDEX_PATH, NOTICE_PATH, SCHEMA, read_registry, unique, validate,
)

FIRST = 'id00000001-1234-1234-1234-123456789abc'
SECOND = 'id00000002-1234-1234-1234-123456789abc'
GROUPED = 'id00000003-1234-1234-1234-123456789abc'


class CandidateRegistryTests(unittest.TestCase):
    def setUp(self):
        self.registry = {
            'schema': SCHEMA, 'edition': EDITION, 'sourceArchiveSha256': ARCHIVE_SHA,
            'candidateOnly': True, 'releaseEligible': False, 'noticePath': NOTICE_PATH,
            'indexPath': INDEX_PATH, 'owners': [
                [FIRST, BASE + 'title-28a/civil-rules/rule-1/index.html', None],
                [SECOND, BASE + 'title-28a/supplemental-social-security/rule-1/index.html', None],
                [GROUPED, BASE + 'title-18a/dispositions/index.html', GROUPED],
            ],
        }
        self.source = [
            {'title':'28a', 'owners':[
                {'publisherId':i, 'role':'courtRule'} for i in (FIRST, SECOND)
            ]},
            {'title':'18a', 'owners':[
                {'publisherId':GROUPED, 'role':'section', 'identifier':None, 'declaredStatus':'repealed'}
            ]},
            {'title':'50a', 'owners':[], 'notice':{'role':'document-notice'}},
        ]

    def test_distinct_same_citation_routes_and_grouped_fragment(self):
        proof = validate(self.registry, self.source)
        self.assertEqual((proof['ownerCount'], proof['appendixHtmlCount']), (3, 5))
        self.assertFalse(proof['releaseEligible'])

    def test_same_count_duplicate_swapped_groups_and_fake_notice(self):
        for field, value in [
            ((0,1), self.registry['owners'][1][1]), ((1,0), FIRST),
            ((2,2), FIRST), ((2,1), NOTICE_PATH),
            ((0,1), BASE + 'title-28a/../rule-1/index.html'),
        ]:
            with self.subTest(field=field):
                modified = copy.deepcopy(self.registry)
                modified['owners'][field[0]][field[1]] = value
                with self.assertRaises(ValueError):
                    validate(modified, self.source)
        with self.assertRaises(ValueError):
            validate(self.registry, self.source[:-1])

    def test_exact_review_pin_and_duplicate_json_keys(self):
        root = Path(__file__).resolve().parents[1]
        path = root / 'appendix-rehearsal/pl-119-154.json'
        digest = '0709f9cbf5fc2fb34cae4b43928b64f33dfe8f9628117f53fb40f840b3fcd868'
        actual = read_registry(path, digest)
        self.assertEqual(len(actual['owners']), 698)
        by_id = {i: r for i,r,f in actual['owners']}
        self.assertNotEqual(by_id['id9f3000e6-f24e-11f1-9014-adf3bfa43731'],
                            by_id['id9fa0276e-f24e-11f1-9014-adf3bfa43731'])
        with self.assertRaises(ValueError):
            read_registry(path, hashlib.sha256(b'resealed candidate').hexdigest())
        with self.assertRaises(ValueError):
            json.loads('{"candidateOnly":true,"candidateOnly":false}', object_pairs_hook=unique)


if __name__ == '__main__':
    unittest.main()
