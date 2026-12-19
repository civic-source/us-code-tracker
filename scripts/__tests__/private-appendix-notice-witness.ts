export const check = `import json, runpy, sys
from html.parser import HTMLParser
from pathlib import Path
gate = runpy.run_path(str(Path('scripts/verify-appendix-candidate-archive.py')))
latest_receipt = sys.argv[1:] == ['--latest-50a-receipt']
if latest_receipt:
    raw = sys.stdin.buffer.read(16385)
    if len(raw) > 16384:
        raise ValueError('notice receipt input exceeds bound')
    p = json.loads(raw)
else:
    p = json.load(sys.stdin)
latest = latest_receipt or sys.argv[1:] == ['--latest-50a']
expected_path = 'appendix/pl-119-162not155/title-50a/index.html' if latest else gate['NOTICE_PATH']
if p['path'] != expected_path:
    raise ValueError('wrong notice path')
if not latest:
    gate['check_page'](p['html'].encode(), p['path'], [], p['expected'])
class Literal(gate['OwnerMarkup']):
    pagefind_ignore = 0
    robots_noindex = 0
    def start(self, tag, attrs, push):
        if tag in {'a','script','link','base','iframe','form'} or any(
            k in {'href','src','data-publisher-id','data-publisher-identifier','data-pagefind-body','data-pagefind-meta','data-reader-body'}
            or k.startswith('on') or k == 'class' and 'operative' in (v or '').split() for k,v in attrs):
            raise ValueError('notice has unauthorized markup')
        if latest:
            fields = dict(attrs)
            if fields.get('id') == 'appendix-document-notice' and (
                    not self.stack or self.stack[-1][1].get('data-pagefind-ignore') != 'all'):
                raise ValueError('notice is not inside its Pagefind exclusion')
            if 'data-pagefind-ignore' in fields:
                if tag != 'article' or fields['data-pagefind-ignore'] != 'all':
                    raise ValueError('wrong Pagefind exclusion')
                self.pagefind_ignore += 1
            if tag == 'meta' and fields.get('name') == 'robots':
                if fields.get('content') != 'noindex,nofollow':
                    raise ValueError('wrong robots exclusion')
                self.robots_noindex += 1
        super().start(tag, attrs, push)
doc = Literal({})
doc.feed(p['html'])
doc.finish()
if latest:
    if p['expected']['memberSha256'] != '4afb2ab12164c7a94a446142a9df56a2911c06f6c0f3cb84902bdbec84b78806':
        raise ValueError('wrong independent current notice member')
    gate['check_notice_markup'](doc, [], p['expected'], 'PL 119-162not155')
    if doc.pagefind_ignore != 1 or doc.robots_noindex != 1:
        raise ValueError('notice is not excluded from search')
s = p['expected']['notice']
if ''.join(doc.notice_h1) != s['displayLabel'] + ' ' + s['heading'] or [''.join(x) for x in doc.notice_paragraphs] != s['paragraphs']:
    raise ValueError('literal decoded notice differs')
if latest_receipt:
    import hashlib
    original = p['html'].encode()
    html_sha = hashlib.sha256(original).hexdigest()
    dto_sha = hashlib.sha256(p['sourceDtoJson'].encode()).hexdigest()
    if len(original) != 1136 or html_sha != '8788591508f20871ed458ed7923dede8d8a7ff57e74721aab9db5ae661b5ccc7':
        raise ValueError('current notice HTML bytes differ from independent pin')
    if dto_sha != '580a11a5b0f094a7f14cc1f3998187a38341164d7212bf1066de39cbc9d02a1c':
        raise ValueError('current notice source DTO differs from independent pin')
    print(json.dumps({
        'schema': 'usct.private-notice-render-receipt/v1',
        'edition': 'Online@119-162not155', 'memberName': 'usc50A.xml',
        'memberSha256': p['expected']['memberSha256'], 'sourceDtoSha256': dto_sha,
        'path': expected_path, 'htmlBytes': len(original), 'htmlSha256': html_sha,
        'candidateOnly': True, 'releaseEligible': False, 'wholeArchiveVerified': False,
    }, sort_keys=True, separators=(',', ':')))
elif sys.argv[1:] == ['--fresh-static-verified']:
    import hashlib
    original = p['html'].encode()
    print(json.dumps({p['path']: {'bytes': len(original), 'sha256': hashlib.sha256(original).hexdigest()}},
                     sort_keys=True, separators=(',', ':')))
elif sys.argv[1:] and not latest:
    raise ValueError('unexpected notice checker mode')
`;
export const expected = { number: 'Title 50—APPENDIX',
        heading: 'WAR AND NATIONAL DEFENSE [ELIMINATED] Current\u2000through\u2000114–86u1',
        paragraphs: [
          'Current\u2000through\u2000115–442',
          'Title 50, Appendix, War and National Defense, has been eliminated. For disposition of provisions of former Title 50, Appendix, in Title 50, War and National Defense, and other titles, see Table II and editorial notes set out preceding section 1 of Title 50. Provisions that appeared under the heading “Proclamations, Executive Orders, Joint Resolutions and Treaties Respecting War, Neutrality and Peace” in material preceding section 1 of Title 50, Appendix, can be found under the same heading in material preceding section 1 of Title 50.',
        ] };
export const path = 'appendix/pl-119-154/title-50a/index.html';
