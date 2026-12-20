from html.parser import HTMLParser
import hashlib
import json
import os
import re
import stat
import sys

current_fixture = len(sys.argv) == 4 and sys.argv[1] == '--latest-source-tape'
current_bookmark_fixture = len(sys.argv) == 3 and sys.argv[2] == '--current-rule8-bookmarks'
bookmark_fixture = current_bookmark_fixture or (len(sys.argv) == 3 and sys.argv[2] == '--candidate-bookmarks')
if current_fixture:
    model_path = os.path.join(os.path.dirname(__file__), 'rule2_current_source_dom.py')
    model_fd = os.open(model_path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC)
    with os.fdopen(model_fd, 'rb') as model_file:
        before = os.fstat(model_file.fileno())
        model_code = model_file.read(5771)
        after = os.fstat(model_file.fileno())
        stamp_model = lambda st: (st.st_dev, st.st_ino, st.st_size, st.st_mode, st.st_nlink, st.st_ctime_ns, st.st_mtime_ns)
        if (not stat.S_ISREG(before.st_mode) or before.st_nlink != 1 or
                before.st_size != 5770 or len(model_code) != 5770 or stamp_model(before) != stamp_model(after) or
                hashlib.sha256(model_code).hexdigest() != 'caa6cb9a29d9dc16526f2aad5691dd54a5c205d64116ad0bb7a2872c3b85c397'):
            raise ValueError('wrong current Rule 2 source-readback helper')
    module = {'__name__':'_pinned_rule2_current_source_dom'}
    exec(compile(model_code, '<pinned-rule2-current-source-dom>', 'exec'), module)
    BASE, EDITION = module['BASE'], module['EDITION']
    expected = module['load'](sys.argv[2:])
else:
    if not bookmark_fixture and len(sys.argv) != 2:
        raise ValueError('invalid private appendix test invocation')
    fixture_bytes, fixture_digest = (
        (3661, 'b5f217e24cb011241db41b51721a8f949cb6fe9e96a86dbe3c07f7999dfc360b') if current_bookmark_fixture else
        (3656, 'fb6c7d9eea5a0ca1e6a15b92c092660d9f60e723a69ac6ee31279f13f51337a0') if bookmark_fixture else
        (2757, 'ecfabcf6c62ca8e7fcce4e55e0fc0db12022ee9a48384179b4a69277daf7e9d5')
    )

    fd = os.open(sys.argv[1], os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC)
    with os.fdopen(fd, 'rb') as source_file:
        before = os.fstat(source_file.fileno())
        if not stat.S_ISREG(before.st_mode) or before.st_nlink != 1 or before.st_size != fixture_bytes:
            raise ValueError('wrong Rule 2 source fixture type or size')
        source = source_file.read(fixture_bytes + 1)
        after = os.fstat(source_file.fileno())
        stamp = lambda st: (st.st_dev, st.st_ino, st.st_size, st.st_ctime_ns, st.st_mtime_ns)
        if stamp(before) != stamp(after):
            raise ValueError('Rule 2 source fixture changed')
    if len(source) != fixture_bytes or hashlib.sha256(source).hexdigest() != fixture_digest:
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
        self.ids = []
        self.shell = []
        self.title_text = ''
        self.header_text = ''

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
        if current_fixture and (any(k in attrs for k in ('inert','popover','aria-hidden','srcset','action','formaction','poster','ping','cite','xlink:href'))
                or any(k.startswith('data-pagefind') and k != 'data-pagefind-ignore' for k in attrs)):
            raise ValueError('unexpected latest Rule 2 attribute')
        if current_fixture and (not self.stack or self.stack[-1][1] is None) and tag != 'article':
            self.shell.append((tag, ancestry, attrs))
        if (bookmark_fixture or current_fixture) and 'id' in attrs:
            self.ids.append(attrs['id'])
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

    def handle_comment(self, _data):
        if current_fixture:
            raise ValueError('unexpected latest Rule 2 comment')

    def handle_pi(self, _data):
        if current_fixture:
            raise ValueError('unexpected latest Rule 2 processing instruction')

    def unknown_decl(self, _data):
        if current_fixture:
            raise ValueError('unexpected latest Rule 2 markup declaration')

    def handle_endtag(self, tag):
        if current_fixture and tag in self.void:
            raise ValueError('unexpected latest Rule 2 void ending')
        if tag not in self.void and (not self.stack or self.stack.pop()[0] != tag):
            raise ValueError('unbalanced private rule HTML')

    def handle_data(self, text):
        if current_fixture and (not self.stack or self.stack[-1][1] is None):
            path = tuple(row[0] for row in self.stack)
            if path == ('html','head','title'):
                self.title_text += text
            elif path == ('html','body','header','p'):
                self.header_text += text
            elif not re.fullmatch(r'[ \t\r\n]*', text):
                raise ValueError('unexpected text outside latest Rule 2 owner')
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
            if n['tag'] == 'h1' and not current_fixture and not current_bookmark_fixture:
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
if current_bookmark_fixture and len(re.findall(rb'<meta name="candidate-edition" content="pl-119-162not155">', raw)) != 1:
    raise ValueError('wrong current Rule 8 edition marker')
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
article = normalize(page.article['children'], 'article')
oracle = normalize(expected['content'], 'article')
if current_fixture:
    if (page.ids != ['source-notes'] or page.title_text != expected['title'] or
            page.header_text != expected['headerText'] or page.shell != [
            ('html', (), {'lang':'en'}),
            ('head', ('html',), {}),
            ('meta', ('html','head'), {'charset':'utf-8'}),
            ('meta', ('html','head'), {'name':'robots','content':'noindex,nofollow'}),
            ('meta', ('html','head'), {'name':'base-url','content':BASE}),
            ('meta', ('html','head'), {'name':'candidate-edition','content':EDITION}),
            ('title', ('html','head'), {}),
            ('body', ('html',), {'data-candidate-build':'private-proof'}),
            ('header', ('html','body'), {}),
            ('p', ('html','body','header'), {}),
            ('main', ('html','body'), {}),
    ]):
        raise ValueError('wrong exact latest Rule 2 edition shell or ID census')
if bookmark_fixture:
    if page.ids != ['subsec-a', 'subsec-b', 'source-notes']:
        raise ValueError('wrong physical candidate bookmark census')
    def direct_credit(nodes):
        return [n for n in nodes if n.get('tag') == 'p' and n['attrs'].get('class') == 'source-credit']
    if len(direct_credit(article)) != 1 or direct_credit(article) != direct_credit(oracle):
        raise ValueError('wrong physical candidate Credit lane')
if article != oracle:
    raise ValueError('physical Rule 2 operative Credit or ordered Notes differs')
if current_fixture:
    print('exact latest private Rule 2 source-derived physical readback; no search or release')
elif bookmark_fixture:
    print('exact owned Appendix candidate bookmark semantic DOM; lexical law/Credit/Notes; no search or release')
else:
    print('exact owned Appendix Rule 2 semantic DOM; lexical law/Credit/Notes; no search or release')
