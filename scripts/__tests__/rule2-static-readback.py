from html.parser import HTMLParser
import hashlib
import json
import os
import re
import stat
import sys

fd = os.open(sys.argv[1], os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC)
with os.fdopen(fd, 'rb') as source_file:
    before = os.fstat(source_file.fileno())
    if not stat.S_ISREG(before.st_mode) or before.st_nlink != 1 or before.st_size != 2757:
        raise ValueError('wrong Rule 2 source fixture type or size')
    source = source_file.read(2758)
    after = os.fstat(source_file.fileno())
    stamp = lambda st: (st.st_dev, st.st_ino, st.st_size, st.st_ctime_ns, st.st_mtime_ns)
    if stamp(before) != stamp(after):
        raise ValueError('Rule 2 source fixture changed')
if len(source) != 2757 or hashlib.sha256(source).hexdigest() != 'ecfabcf6c62ca8e7fcce4e55e0fc0db12022ee9a48384179b4a69277daf7e9d5':
    raise ValueError('wrong independent Rule 2 typed witness')
expected = json.loads(source)
raw = sys.stdin.buffer.read(16385)
if not 0 < len(raw) <= 16384 or not raw.lower().startswith(b'<!doctype html>'):
    raise ValueError('invalid Rule 2 physical output envelope')


class RulePage(HTMLParser):
    void = {'meta', 'br', 'hr', 'img', 'input', 'link'}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack = []
        self.article = None
        self.doctype = 0
        self.robots = []
        self.document_elements = []

    def handle_decl(self, decl):
        if self.stack or self.document_elements or self.doctype or decl.lower() != 'doctype html':
            raise ValueError('unexpected full-document declaration')
        self.doctype += 1

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs) if len(dict(attrs)) == len(attrs) else None
        if attrs is None or tag in {'a', 'script', 'style', 'base', 'template', 'form', 'iframe', 'link', 'img'} or any(
            k.startswith('on') or k in {'href','src','data-pagefind-body','data-pagefind-meta','data-reader-body','hidden','style'}
            or k == 'aria-hidden' and v == 'true' for k,v in attrs.items()
        ):
            raise ValueError('unapproved physical search/link/visibility surface')
        ancestry = tuple(row[0] for row in self.stack)
        if tag in {'html', 'head', 'body', 'main'}:
            if tag in {'html', 'body', 'main'} and any(k in attrs for k in ('hidden','aria-hidden','inert','popover')):
                raise ValueError('hidden or inert Rule 2 reader ancestor')
            self.document_elements.append((tag, ancestry))
        if tag == 'meta' and (attrs.get('name') or '').lower() == 'robots':
            if ancestry != ('html', 'head') or attrs != {'name':'robots','content':'noindex,nofollow'}:
                raise ValueError('unexpected Rule 2 robots directive')
            self.robots.append(attrs['content'])
        is_article = tag == 'article'
        if any(k in attrs for k in ('data-publisher-id','data-publisher-identifier','data-candidate-role')) and not is_article:
            raise ValueError('stray physical owner marker')
        active = bool(self.stack and self.stack[-1][1] is not None)
        entry = {'tag':tag,'attrs':attrs,'children':[]}
        if is_article:
            if self.article is not None or [row[0] for row in self.stack] != ['html','body','main']:
                raise ValueError('unexpected physical owner position')
            self.article = entry
        if active:
            self.stack[-1][1]['children'].append(entry)
        if tag not in self.void:
            self.stack.append((tag, entry if is_article or active else None))

    def handle_startendtag(self, tag, attrs):
        if tag not in self.void:
            raise ValueError('unexpected self-closing element')
        self.handle_starttag(tag, attrs)

    def handle_endtag(self, tag):
        if tag not in self.void and (not self.stack or self.stack.pop()[0] != tag):
            raise ValueError('unbalanced private rule HTML')

    def handle_data(self, text):
        if self.stack and (entry := self.stack[-1][1]) is not None:
            children = entry['children']
            if children and 'text' in children[-1]:
                children[-1]['text'] += text
            else:
                children.append({'text': text})


def normalize(nodes, parent):
    # Ignore only formatting whitespace directly inside structural containers.
    # In paragraphs, times, and Notes headings all authored data stays exact.
    structural = parent in {'article', 'div', 'aside', 'section'}
    result = []
    for n in nodes:
        if 'text' in n:
            text = n['text']
            if structural and re.fullmatch(r'[ \t\r\n]*', text):
                continue
            if result and 'text' in result[-1]:
                result[-1]['text'] += text
            else:
                result.append({'text':text})
        else:
            attrs = dict(n['attrs'])
            if attrs.get('data-pagefind-ignore', False) is None:
                attrs['data-pagefind-ignore'] = ''
            children = normalize(n['children'], n['tag'])
            if n['tag'] == 'h1':
                # The existing compressed shell may join the num/heading
                # separator. Restrict comparison normalization to this H1.
                if not all('text' in a for a in children):
                    raise ValueError('unexpected Rule 2 heading inline element')
                children = [{'text': re.sub(r' +', ' ', ''.join(a['text'] for a in children)).strip(' ')}]
            result.append({'tag':n['tag'],'attrs':attrs,'children':children})
    return result


page = RulePage()
page.feed(raw.decode('utf-8','strict'))
page.close()
props = expected['selected']
if expected['sourceContext']['requiresSeparateShellAside'] is not False:
    raise ValueError('wrong source shell context')
if (page.doctype != 1 or page.robots != ['noindex,nofollow']
        or page.document_elements != [('html', ()), ('head', ('html',)), ('body', ('html',)),
                                      ('main', ('html','body'))]):
    raise ValueError('wrong exact private full-document shape or robots directive')
if page.stack or page.article is None or page.article['attrs'] != {
    'data-candidate-role':'appendix-rule','data-publisher-id':props['owner'],
    'data-publisher-identifier':props['identifier'],'data-source-sha256':props['memberSha256'],
    'data-served-path':'/us-code-tracker/'+expected['route'],'data-pagefind-ignore':'all',
}:
    raise ValueError('wrong physical Rule 2 owner or ignored context')
if normalize(page.article['children'], 'article') != normalize(expected['content'], 'article'):
    raise ValueError('physical Rule 2 operative Credit or ordered Notes differs')
print('exact owned Appendix Rule 2 semantic DOM; lexical law/Credit/Notes; no search or release')
