"""Deterministic chapter candidate tests; generated controls are not source authority."""
import copy
import json
from pathlib import Path
import runpy
import sys
import tempfile
import unittest

F = runpy.run_path(str(Path(__file__).resolve().parents[1] / "render-private-reader-capsule.py"))
BASE = F["BASE"]
wire, sha = F["wire"], F["digest"]
START = "browse/title-9/chapter-4/"
ROUTES = [f"statute/title-9/chapter-4/section-{n}/" for n in (401, 402)]


def id_(n):
    return f"id{n:08x}-1111-2222-3333-444444444444"


def fixture():
    c = {"schema": F["CHAPTER_SCHEMA"], "contextSha256": "", "partition": "test-chapter",
         "releaseEligible": False, "bodies": {}}
    source = {"schema": "usct.private-reader-chapter-authority/v1", "edition": "pl-119-154",
              "memberSha256": "a" * 64, "titleId": id_(1), "chapterId": id_(4),
              "chapterIdentifier": "/us/usc/t9/ch4", "heading": "Scoped chapter",
              "chapterNotes": None, "owners": []}
    edition, member = source["edition"], source["memberSha256"]
    nav = {"edition": edition, "memberSha256": member, "titleLabel": "Title 9", "chapterLabel": "Chapter 4",
           "routes": {START: {"role": "browse-chapter", "links": ROUTES.copy()}}}
    owner_rows = {}
    browse = {}
    for i, r in enumerate(ROUTES, 401):
        content = [{"tag": tag, "attrs": {}, "children": [{"text": text}]}
                   for tag, text in (("h1", f"Section {i}"), ("p", "Same words."))]
        label = f"§ {i}. Scope"
        row = dict(route=r, owner=id_(i), identifier=f"/us/usc/t9/s{i}", label=label,
                   hold=None, bodySha256=sha(wire(content)), sourceStatus=None, disposition="chapter")
        source["owners"].append(row)
        selected = {k: row[k] for k in ("owner", "identifier", "label")}
        selected.update(role="statute", memberSha256=member)
        owner_rows[r] = dict(selected, externalHrefs=[])
        c["bodies"][r] = dict(base=BASE, edition=edition, route=r, selected=selected, content=content,
                              approvedRoutes=owner_rows, navigation=nav)
        browse[r] = {"role": "statute", "label": label}
    browse[START] = dict(role="browse-chapter", label="Chapter 4", heading=source["heading"], links=ROUTES.copy(),
                         notes="none", notesId=None)
    c["browse"] = dict(base=BASE, edition=edition, route=START, content=None,
                       approved=dict(edition=edition, memberSha256=member, routes=browse))
    c["contextSha256"] = sha(wire(source))
    return c, source


def parse(c, source=None, context=None):
    b = wire(c)
    return F["parse_capsule"](b, sha(b), context or c["contextSha256"], source_chapter=source)


class ChapterGate(unittest.TestCase):
    def test_exact_role_order_and_explicit_hold(self):
        c, s = fixture()
        self.assertEqual(parse(c, s), c)
        with self.assertRaises(F["Refused"]):
            parse(c)  # Chapter cannot enter through the normal numeric default.
        legacy = copy.deepcopy(c)
        del legacy["browse"]
        legacy["schema"] = F["SCHEMA"]
        self.assertEqual(parse(legacy), legacy)
        with self.assertRaises(F["Refused"]):
            parse(legacy, s)
        for action, reason in [
            (lambda c: c["bodies"].pop(ROUTES[1]), "pinned whole typed body"),
            (lambda c: c["browse"]["approved"]["routes"][START]["links"].reverse(), "ordered browse roster"),
            (lambda c: c["browse"]["approved"]["routes"][START]["links"].append(ROUTES[0]), "ordered browse roster"),
            (lambda c: c["bodies"][ROUTES[0]]["selected"].update(owner=id_(402)), "independently pinned whole typed body"),
            (lambda c: c["bodies"][ROUTES[0]]["navigation"]["routes"].update({"browse/title-9/": {}}), "reciprocal navigation"),
        ]:
            case = copy.deepcopy(c)
            action(case)
            with self.assertRaisesRegex(F["Refused"], reason):
                parse(case, s)
        s["owners"][0]["hold"] = "source Notes not yet admitted"
        with self.assertRaisesRegex(F["Refused"], "separately pinned source"):
            parse(c, s)
        c["contextSha256"] = sha(wire(s))
        with self.assertRaisesRegex(F["Refused"], "unqualified owner: .*401"):
            parse(c, s)

    def test_physical_wrong_target_and_false_title_backlink(self):
        c, _ = fixture()
        edition = '<meta name="candidate-edition" content="pl-119-154">'
        robots = '<meta name="robots" content="noindex,nofollow">'
        head = '<head>' + edition + robots + '</head>'
        template = ('<!DOCTYPE html><html>' + head
                    + '<body><main><h1>Scoped chapter</h1><nav aria-label="Sections">{}</nav></main></body></html>')
        links = [f'<a href="{BASE}{r}">{c["browse"]["approved"]["routes"][r]["label"]}</a>' for r in ROUTES]
        checker = F["check_chapter_output"]
        correct_browse = template.format(''.join(links))
        checker(correct_browse.encode(), START, c)
        for new_head in (edition.replace('119-154', '119-142'), edition + edition, ''):
            with self.assertRaisesRegex(F["Refused"], "physical candidate edition"):
                checker(correct_browse.replace(edition, new_head).encode(), START, c)
        for wrong_marker in ('', robots + robots, robots.replace('noindex,nofollow', 'index,follow')):
            with self.assertRaisesRegex(F["Refused"], "physical private robots"):
                checker(correct_browse.replace(robots, wrong_marker).encode(), START, c)
        with self.assertRaisesRegex(F["Refused"], "alternate candidate edition"):
            checker(correct_browse.replace(edition, edition + edition.replace(
                'candidate-edition', 'CANDIDATE-EDITION')).encode(), START, c)
        mislabeled = [links[0].replace('§ 401.', '§ 402.'), links[1].replace('§ 402.', '§ 401.')]
        for markup in (mislabeled, links[::-1], [links[0], links[0]], [links[0]], [links[0], links[1].replace('chapter-4', 'chapter-3')]):
            with self.assertRaisesRegex(F["Refused"], "label or ordered graph"):
                checker(template.format(''.join(markup)).encode(), START, c)
        r = ROUTES[0]
        s = c["bodies"][r]["selected"]
        template = ('<!DOCTYPE html><html>' + head
                    + '<body><header><nav aria-label="Source edition browse">{}</nav></header>'
                    '<main><article data-candidate-role="statute" data-publisher-id="' + s["owner"]
                    + '" data-source-sha256="' + s["memberSha256"] + '" data-publisher-identifier="' + s["identifier"]
                    + '" data-served-path="' + BASE + r + '"><div id="current-statute-body" data-title="9" '
                    + 'data-chapter="4" data-base="' + BASE + '"><h1>Scope</h1>'
                    '</div></article></main></body></html>')
        link = f'<a href="{BASE}{START}">Chapter 4</a>'
        correct_leaf = template.format('<span>Title 9</span>' + link)
        checker(correct_leaf.encode(), r, c)
        for before, after, reason in [
            (edition, edition + edition, "physical candidate edition"),
            (robots, robots + robots, "physical private robots"),
            (robots, robots.replace('noindex,nofollow', 'index,follow'), "physical private robots"),
            ('pl-119-154', 'pl-119-142', "physical candidate edition"),
            ('data-title="9"', 'data-title="7"', "body coordinates"),
            ('data-chapter="4"', 'data-chapter="3"', "body coordinates"),
            ('data-base="' + BASE + '"', 'data-base="/elsewhere/"', "body coordinates"),
            ('data-candidate-role="statute"', 'data-candidate-role="browse-chapter"', "wrong physical chapter owner"),
            ('data-publisher-id="' + s["owner"] + '"', 'data-publisher-id="' + id_(402) + '"', "wrong physical chapter owner"),
            ('data-source-sha256="' + s["memberSha256"] + '"', 'data-source-sha256="' + 'b' * 64 + '"', "wrong physical chapter owner"),
        ]:
            with self.subTest(after=after), self.assertRaisesRegex(F["Refused"], reason):
                checker(correct_leaf.replace(before, after).encode(), r, c)
        for wrong in [link.replace('>Chapter 4', '>Title 9'), f'<a href="{BASE}browse/title-9/">Title 9</a>' + link,
                      link.replace('chapter-4', 'chapter-3'), '', link + link]:
            with self.assertRaisesRegex(F["Refused"], "wrong chapter-only backlink"):
                checker(template.format(wrong).encode(), r, c)

    def test_v2_keeps_numbered_browse_distinct_from_article_title(self):
        c, source = fixture()
        source["schema"] = "usct.private-reader-chapter-authority/v2"
        for n, row in enumerate(source["owners"], 401):
            route = row["route"]
            expected = f"§ {n}. Original heading"
            old = " Original heading"
            row["label"], row["browseLabel"] = old, expected
            c["bodies"][route]["selected"]["label"] = old
            c["bodies"][route]["approvedRoutes"][route]["label"] = old
            c["browse"]["approved"]["routes"][route]["label"] = expected
        c["contextSha256"] = sha(wire(source))
        self.assertEqual(parse(c, source), c)
        illegal = copy.deepcopy(c)
        illegal["browse"]["approved"]["routes"][ROUTES[0]]["label"] = source["owners"][1]["browseLabel"]
        illegal["browse"]["approved"]["routes"][ROUTES[1]]["label"] = source["owners"][0]["browseLabel"]
        with self.assertRaisesRegex(F["Refused"], "ordered browse roster"):
            parse(illegal, source)
        wrong_source = copy.deepcopy(source)
        wrong_source["owners"][0]["browseLabel"] = wrong_source["owners"][0]["label"]
        illegal["contextSha256"] = sha(wire(wrong_source))
        with self.assertRaisesRegex(F["Refused"], "printed chapter link"):
            parse(illegal, wrong_source)

    def test_chapter_browse_accepts_direct_text_but_not_nested_label(self):
        c, _ = fixture()
        rows = c["browse"]["approved"]["routes"]
        links = [f'<a href="{BASE}{route}">{rows[route]["label"]}</a>' for route in ROUTES]
        document = ('<!DOCTYPE html><html><head><meta name="candidate-edition" content="pl-119-154">'
                    '<meta name="robots" content="noindex,nofollow"></head><body><main>'
                    '<h1>Scoped chapter</h1><nav aria-label="Sections">{}</nav></main></body></html>')
        checker = F["check_chapter_output"]
        checker(document.format(''.join(links)).encode(), START, c)
        label = rows[ROUTES[0]]["label"]
        for start in ("<span hidden>", "<span aria-hidden='true'>", "<span>"):
            nested = links[0].replace(label, start + label + "</span>")
            with self.subTest(start=start), self.assertRaisesRegex(F["Refused"], "direct text link label"):
                checker(document.format(nested + links[1]).encode(), START, c)
        for selector in ('<nav ', '<a '):
            for attr in ('hidden', 'aria-hidden="true"'):
                raw = document.format(''.join(links)).replace(selector, selector + attr + ' ', 1).encode()
                with self.subTest(selector=selector, attr=attr), self.assertRaises(F["Refused"]):
                    checker(raw, START, c)

    def test_ownerless_browse_refuses_detached_operative_body(self):
        c, _ = fixture()
        links = ''.join(f'<a href="{BASE}{r}">{c["browse"]["approved"]["routes"][r]["label"]}</a>' for r in ROUTES)
        raw = ('<!DOCTYPE html><html><head><meta name="candidate-edition" content="pl-119-154">'
               '<meta name="robots" content="noindex,nofollow"></head><body><main>'
               '<h1>Scoped chapter</h1><nav aria-label="Sections">' + links + '</nav></main></body></html>')
        checker = F["check_chapter_output"]
        checker(raw.encode(), START, c)
        attached = ('<article><div id="current-statute-body" data-title="9" data-chapter="4" '
                    'data-base="' + BASE + '"><p>An unowned purported statute.</p></div></article>')
        with self.assertRaisesRegex(F["Refused"], "wrong chapter browse role"):
            checker(raw.replace('</main>', attached + '</main>').encode(), START, c)

    def test_retains_original_route_factory_and_stages_browse_only_in_scope(self):
        c, s = fixture()
        self.assertEqual(parse(c, s), c)
        for chapter in (False, True):
            with tempfile.TemporaryDirectory() as p:
                path = Path(p)
                F["paths_for"](path, wire(c), chapter=chapter)
                self.assertTrue((path / "src/pages/statute/[...slug].astro").is_file())
                self.assertEqual((path / "src/pages/browse/[...slug].astro").is_file(), chapter)


if __name__ == "__main__":
    if sys.argv[1:] == ["--fixture"]:
        c, s = fixture()
        print(json.dumps([c, s]))
    else:
        unittest.main()
