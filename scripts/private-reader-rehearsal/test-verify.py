from pathlib import Path
from html import escape
import json
from tempfile import TemporaryDirectory
import os
import unittest

from stage import read_regular
from verify import ISLANDS, P, asset_refs, directory, verify_page


class VerifyPrivateReader(unittest.TestCase):
    def test_no_symlink_special_or_oversize_open(self):
        with TemporaryDirectory() as d:
            root = Path(d)
            regular = root / 'regular'
            regular.write_bytes(b'123')
            self.assertEqual(read_regular(regular, 3), b'123')
            with self.assertRaises(ValueError):
                read_regular(regular, 2)
            link = root / 'link'
            link.symlink_to(regular)
            with self.assertRaises(OSError):
                read_regular(link)
            with self.assertRaisesRegex(ValueError, 'symlink'):
                directory(root)
            link.unlink()
            fifo = root / 'fifo'
            os.mkfifo(fifo)
            with self.assertRaises(ValueError):
                read_regular(fifo)
            with self.assertRaisesRegex(ValueError, 'special'):
                directory(root)

    def test_reports_unsupported_resource_grammar(self):
        for name, markup in [
            ('srcset', '<img srcset="missing.jpg 2x">'),
            ('poster', '<video poster="missing.jpg"></video>'),
            ('script URI', '<script src="data:text/javascript,alert(0)"></script>'),
            ('unknown inline script', '<script>window.testOnly=1</script>'),
            ('local script src', '<script src="/private-reader/pl-119-154/_astro/known.js"></script>'),
            ('template singleton', '<template/><main>Unexpected browser topology</main>'),
            ('foreign SVG anchor', '<svg><use xlink:href="missing.svg"></use></svg>'),
        ]:
            with self.subTest(name=name), self.assertRaises(ValueError):
                asset_refs({'index.html': markup.encode()})
        with self.assertRaisesRegex(ValueError, 'CSS resource'):
            asset_refs({'_astro/mount.css': b'@import "missing.css";'})
        with self.assertRaisesRegex(ValueError, 'JS import'):
            asset_refs({'_astro/mount.js': b'import "bare-package";'})

    def page(self, route, body):
        islands = ''.join(
            f'<astro-island component-url="{P}{path}" component-export="default" '
            f'renderer-url="{P}_astro/client.svelte.3oZybGgX.js" props="{{}}" ssr client="load" '
            f'opts="{escape(json.dumps({"name": name, "value": True}, separators=(",", ":")), quote=True)}" '
            'await-children></astro-island>'
            for name, path in ISLANDS)
        return ('<html><head><title>Test | Private proposed PL119-154</title>'
            '<meta name="candidate-edition" content="pl-119-154"><meta name="robots" content="noindex,nofollow">'
            f'<link rel="canonical" href="https://candidate.invalid/private-reader/pl-119-154/{route}/">'
            '</head><body><header><p>Private proposed edition PL119-154</p>'
            '<p>Verification sample only. Not a published or accepted edition.</p></header>'
            f'{islands}'
            f'<main id="main-content">{body}</main></body></html>').encode()

    def test_owned_bytes_must_be_inside_visible_statute_wrapper(self):
        route = 'statute/title-26/section-9500'
        row = {'kind':'statute','title':'Test','id':'test-owner','owner':'/test/id','sourceSha':'a'*64,
               'route':route,'state':'chapterless','chapter':None,'html':'<p>Inert fixture only.</p>'}
        attrs = f'data-publisher-id="test-owner" data-publisher-identifier="/test/id" data-source-sha256="{row["sourceSha"]}"'
        body = ('<article data-pagefind-body><div id="current-statute-body" '+attrs+
            ' data-statute-edition="PL 119-154" data-statute-status="active" data-statute-route="title-26/section-9500"'
            ' data-candidate-route-state="chapterless">'+row['html']+'</div></article>')
        good = self.page(route,body)
        verify_page(route+'/index.html',row,good)
        mutations = [
            (good.replace(b'<div id=',b'<div hidden id=',1),'hidden statute owner'),
            (good.replace(row['html'].encode(),b'<!--'+row['html'].encode()+b'-->',1),'fragment bytes differ'),
            (good.replace(b'data-statute-status="active"',b'data-statute-status="repealed"',1),'statute metadata'),
            (good.replace(b'<header>',b'<header hidden>',1),'visible private candidate masthead'),
        ]
        for payload,reason in mutations:
            with self.subTest(reason=reason), self.assertRaisesRegex(ValueError,reason):
                verify_page(route+'/index.html',row,payload)

    def test_E_operative_credit_editorial_are_independent_visible_lanes(self):
        route = 'appendix/pl-119-154/title-28a/supplemental-admiralty/rule-e'
        row = {'kind':'appendix','title':'Test','id':'test-owner','owner':'/test/E','sourceSha':'b'*64,
               'route':route,'contextOwner':'context','appendixOwner':'appendix','html':'<p>Test body.</p>',
               'creditHtml':'<p>Test credit.</p>','editorialHtml':'<p>Test editorial.</p>'}
        body = ('<article data-pagefind-body data-appendix-edition="PL 119-154" data-publisher-id="test-owner" '
            'data-publisher-identifier="/test/E" data-appendix-context-owner="context" data-appendix-owner="appendix" '
            f'data-appendix-route="{route.removeprefix("appendix/")}" data-source-sha256="{row["sourceSha"]}">'
            '<h1>Test</h1><section data-appendix-operative>'+row['html']+'</section>'
            '<section data-appendix-credit data-pagefind-ignore>'+row['creditHtml']+'</section>'
            '<section data-appendix-editorial data-pagefind-ignore>'+row['editorialHtml']+'</section></article>')
        good = self.page(route,body)
        verify_page(route+'/index.html',row,good)
        mutations = [
            (good.replace(b'<section data-appendix-credit',b'<section hidden data-appendix-credit',1),'hidden E credit'),
            (good.replace(b'<p>Test credit.</p>',b'<!--<p>Test credit.</p>-->',1),'E credit lane'),
            (good.replace(b'data-appendix-editorial data-pagefind-ignore',b'data-appendix-editorial',1),'E editorial lane'),
            (good.replace(b'data-appendix-context-owner="context"',b'data-appendix-context-owner="other"',1),'E metadata'),
        ]
        for payload,reason in mutations:
            with self.subTest(reason=reason), self.assertRaisesRegex(ValueError,reason):
                verify_page(route+'/index.html',row,payload)

    def test_allowed_local_esm_and_css_are_checked(self):
        base = '/private-reader/pl-119-154/'
        html = f'<link rel="stylesheet" href="{base}_astro/app.css"><astro-island component-url="{base}_astro/app.js"></astro-island>'
        files = {
            'index.html': html.encode(), '_astro/app.css': b'a{background:url("./font.woff2")}',
            '_astro/app.js': b'import "./dep.js";', '_astro/dep.js': b'export const ok=true;',
            '_astro/font.woff2': b'test font',
        }
        self.assertEqual(len(asset_refs(files)), 4)
        del files['_astro/dep.js']
        with self.assertRaisesRegex(ValueError, 'missing private'):
            asset_refs(files)


if __name__ == '__main__':
    unittest.main()
