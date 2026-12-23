"""Proposed maintained Chapter2 prepare regression; synthetic and unstaged.

Run using the existing test bridge: python3 -I -BO fixture.py scripts/render-private-reader-capsule.py.
The old authenticated v3 fixture must admit. The paired new schema is intended to
fail baseline at the canonical capsule/authority admission, before any staging.
"""
import copy
import runpy
import sys

g=runpy.run_path(sys.argv[1])
W,H=g["wire"],g["digest"]
# Add beside the verified ordinary bridge; its inputs use the same 128 KiB
# bounded read, exact canonical envelope and all-eight roster gate.
def assert_search_root(g, raw, expect_owner):
    class SearchPage(g["ChapterGraphPage"]):
        def __init__(self, data):
            self.marker_contexts = []
            super().__init__(data)

        def handle_starttag(self, tag, attrs):
            a = dict(attrs)
            if "data-pagefind-body" in a:
                scope = tuple(name for name, _ in self.stack)
                ignored = any("data-pagefind-ignore" in prev or "hidden" in prev
                              or prev.get("aria-hidden") == "true" for _, prev in self.stack)
                if ("data-pagefind-ignore" in a or "hidden" in a or a.get("aria-hidden") == "true"):
                    ignored = True
                self.marker_contexts.append((tag, scope, a, ignored))
            super().handle_starttag(tag, attrs)
    page = SearchPage(raw)
    if not expect_owner:
        if page.index or page.marker_contexts or page.owners:
            raise ValueError("ownerless route carries search or owner markers")
        return
    if len(page.index) != 1 or len(page.marker_contexts) != 1 or len(page.owners) != 1:
        raise ValueError("expected one operative-search owner marker")
    tag, path, attrs, ignored = page.marker_contexts[0]
    if (tag != "article" or path != ("html","body","main")
            or attrs != page.owners[0] or ignored or attrs["data-pagefind-body"] not in ("", None)):
        raise ValueError("search marker outside exact visible owner article")

def assert_fresh_operative(g, raw, body):
    """Compare fresh renderer DOM to the pre-pinned source body, not itself."""
    import re

    class OperativePage(g["ChapterGraphPage"]):
        def __init__(self, value):
            self.body_depth = self.editorial_depth = None
            self.operative = []
            super().__init__(value)

        def handle_starttag(self, tag, pairs):
            depth = len(self.stack)
            attrs = dict(pairs)
            if attrs.get("id") == "current-statute-body":
                self.body_depth = depth + 1
            elif self.body_depth is not None and self.editorial_depth is None:
                if depth == self.body_depth and attrs.get("data-editorial-lane") in ("credit", "notes"):
                    self.editorial_depth = depth + 1
                else:
                    self.operative.append(("start", tag, attrs))
            super().handle_starttag(tag, pairs)

        def handle_endtag(self, tag):
            depth = len(self.stack)
            if self.editorial_depth is not None:
                if depth == self.editorial_depth:
                    self.editorial_depth = None
            elif self.body_depth is not None:
                if depth == self.body_depth:
                    self.body_depth = None
                else:
                    self.operative.append(("end", tag))
            super().handle_endtag(tag)

        def handle_data(self, value):
            if self.body_depth is not None and self.editorial_depth is None:
                self.operative.append(("text", value))
            super().handle_data(value)

    def comparing(events):
        # Only HTML ASCII whitespace is collapsible. Allow indentation beside
        # a block edge, but retain inline word separators and all Unicode space.
        # The original raw HTML and the independently checked §305 post-heading
        # line break are untouched.
        blocks = {"h1", "p", "ul", "ol", "li", "div"}
        tape = g["credit_events"](events)
        for i, item in enumerate(tape):
            if item[0] != "text":
                yield item
                continue
            value = re.sub(r"[ \t\r\n\f]+", " ", item[1])
            if i == 0 or (tape[i - 1][0] != "text" and tape[i - 1][1] in blocks):
                value = value.lstrip(" ")
            if i == len(tape) - 1 or (tape[i + 1][0] != "text" and tape[i + 1][1] in blocks):
                value = value.rstrip(" ")
            if value:
                yield ("text", value)

    want = [event for node in body
            if node.get("attrs", {}).get("data-editorial-lane") not in ("credit", "notes")
            for event in g["typed_dom_events"](node)]
    if list(comparing(OperativePage(raw).operative)) != list(comparing(want)):
        raise ValueError("fresh static operative DOM differs from pinned source body")


# This mode is intentionally test-only; all wire strings are independently fixed
# public OLRC expectations, not an operational receipt or a grant file.

# Narrow Chapter 4 branch beside the existing Chapter 3 test mode.
def public_ch4_container(g, mode, raw, frame=b""):
    import json
    W, H = g["wire"], g["digest"]
    g["title_input_pin"](raw, "c26556d7f27d4aee1fabbce1a5b275c462c8088d6b54b5b3f53aef81ac6b0b69",
                         24 * 1024, "Chapter 4 test-only fixture")
    v = g["title_input_object"](raw, "capsule context models receipt roster source", "Chapter 4 test-only fixture")
    if (v["source"].get("candidateOnly") is not True or v["source"].get("releaseEligible") is not False
            or v["source"]["member"] != "usc09.xml" or v["source"]["edition"] != "PL 119-162not155"):
        raise ValueError("unexpected Chapter 4 source scope")
    cp = "d7c08d37fe1109855dd312f579506b3ba260e49175e57a19c7ec4e8e091162ff"
    caps = g["parse_capsule"](W(v["capsule"]), "d22a1851a91d21d0f4955c24e6172c2ea8e6120d64b7fd43062f6fcfbe8ec3dd",
                             cp, source_chapter=v["context"])
    envelope = g["_paired_notes_installation"](
        caps, v["context"], v["receipt"].encode(), "211b4728cee6f7fbd0307616adecc2887de94772ac2ae2b5b9e0fc2db8dc0a55",
        W(v["roster"]), "11a49c5e550bc8cae8c0f302778f5860202400daaf3c718f90b58b0829a67586",
        [(route, model.encode()) for route, model in v["models"].items()])
    if H(W(envelope)) != "53fbe210428da720f7b8e0527c7398af71de0fc4207c461193be4c86ba3786ab":
        raise ValueError("Chapter 4 derived test installation differs")
    if mode == "--public-ch4-container-inputs":
        staged = g["prepare_payloads"](W(caps), envelope, ordinary_context_sha256=cp)
        return W({"capsule": caps, "installation": envelope,
                  "selectedSource": staged["src/pages/statute/[...slug].astro"].decode()}).decode()

    if not 0 < len(frame) <= 24 * 1024:
        raise ValueError("Chapter 4 readback exceeds bound")
    result = json.loads(frame)
    pages, negatives = result["got"], result["negatives"]
    if set(result) != {"got", "negatives"} or negatives != [
        "Required independent ordinary paired Notes roster differs",
        "Required independent ordinary paired Notes roster differs",
        "Required independent ordinary paired Notes proof differs",
        "Required independent ordinary paired Notes proof differs",
    ]:
        raise ValueError("wrong Chapter 4 route negative outcomes")
    paths = ["statute/title-9/chapter-4/section-401/", "statute/title-9/chapter-4/section-402/", "browse/title-9/chapter-4/"]
    # Expected raw witness pins are from the independently verified private render,
    # not rehashed from the submitted output. The ordinary CI lock must match.
    expected = [
        (4354, "49f3102104383363de1d6dc275dcb8f130b510e15d8b4ac272b06a7848f63ebf"),
        (3849, "af9f67e0d8d21d4a37b7ea27ea535d0195b3e8c50a97e8e61cb783db93f4f4e5"),
        (787, "a3b5c24b18025c788d2e0c5007f9cce9a68b7b030a4fa8c9b7c81dd1d5e58538"),
    ]
    if type(pages) is not dict or pages.keys() != set(paths):
        raise ValueError("wrong Chapter 4 physical route roster")
    for r, (size, pin) in zip(paths, expected, strict=True):
        html = pages[r].encode()
        if (len(html), H(html)) != (size, pin):
            raise ValueError("exact independently verified Chapter 4 output differs")
        own = envelope["grants"].get(r)
        g["check_chapter_output"](html, r, caps, paired_grant=own, check_credit=own is not None,
                                  require_no_search_body=True)
    # Change only the §402 Credit locator's attribute value (not its display).
    # The three positive pages already passed exact whole-page pins. Send the
    # mutation directly to the semantic checker so a raw hash cannot mask it.
    import re

    route = paths[1]
    locator = b"/us/pl/117/90/s2/a"
    token = rb"(?<=\s)data-source-locator=(?P<quote>[\"']?)" + re.escape(locator) + rb"(?P=quote)(?=[\s>])"
    altered, replacements = re.subn(
        token, lambda match: match[0].replace(locator, b"/us/pl/117/90/s2/b"), pages[route].encode())
    if replacements != 1:
        raise ValueError("expected one exact Section 402 Credit locator attribute")
    try:
        g["check_chapter_output"](altered, route, caps, paired_grant=envelope["grants"][route],
                                  check_credit=True, require_no_search_body=True)
    except g["Refused"] as exc:
        if str(exc) != "physical source Credit tree differs":
            raise
    else:
        raise ValueError("Section 402 same-visible Credit locator unexpectedly admitted")
    return "three private Chapter 4 Container pages; four exact route refusals; no release"

if len(sys.argv) == 4 and sys.argv[2] in ("--public-ch4-container-inputs", "--public-ch4-container-readback"):
    from pathlib import Path
    with Path(sys.argv[3]).open("rb") as stream:
        raw = stream.read(24 * 1024 + 1)
    readback = sys.argv[2] == "--public-ch4-container-readback"
    frame = sys.stdin.buffer.read(24 * 1024 + 1) if readback else b""
    print(public_ch4_container(g, sys.argv[2], raw, frame))
    raise SystemExit(0)


# Current public Chapter 3 uses a compact source-parity witness, never an old
# installed map or raw HTML. The original Chapter 3 test modes remain unchanged.
if len(sys.argv) == 4 and sys.argv[2] in ("--current-ch3-container-inputs", "--current-ch3-container-readback"):
    import json
    from pathlib import Path

    fixture = Path(sys.argv[3])
    with fixture.open('rb') as f:
        raw = f.read(12 * 1024 + 1)
    g["title_input_pin"](raw, "c9d73b4cc34772827f6776f457ac3e8cfb41c3b44bf861bd8cea8e10973f8263",
                         12 * 1024, "current Chapter 3 source parity")
    c = g["title_input_object"](raw, "schema candidateOnly stageEligible releaseEligible physicalTestOnly provenance currentPreparedPins testEnvelopeSha256 owners output reciprocalEdgeCount",
                               "current Chapter 3 test fixture")
    need = g["need"]
    need(c["schema"] == "usct.test-only.title9-ch3-current-source-parity/v1" and c["candidateOnly"] is True
         and c["physicalTestOnly"] is True and c["stageEligible"] is False and c["releaseEligible"] is False,
         "wrong current Chapter 3 test-only scope")
    p = c["provenance"]
    current, member = p["currentRelease"], p["currentMemberSha256"]
    previous, old_member = p["oldRelease"], p["oldMemberSha256"]
    need(current == "pl-119-162not155" and p["sourceTitle"] == "9" and p["chapterIdentifier"] == "/us/usc/t9/ch3"
         and p["currentMemberBytes"] == 109544 and p["currentMemberCRC32"] == "2a2c9e20"
         and p["tocCaptionOrderExact"] is True and all(v is True for v in p["chapterAuxiliary"].values())
         and len(c["owners"]) == 7 and c["reciprocalEdgeCount"] == 14,
         "wrong independently observed current Chapter 3 source")
    old_path = Path(__file__).resolve().parent / "fixtures/genuine-olrc/title9-ch3-paired-public-test-only.json"
    with old_path.open("rb") as stream:
        old_raw = stream.read(80 * 1024 + 1)
    g["title_input_pin"](old_raw, p["oldFixtureSha256"], 80 * 1024, "unchanged historic Chapter 3 fixture")
    old = json.loads(old_raw)
    ctx, capsule, roster, previous_receipt = (json.loads(old[k]) for k in ("context", "capsule", "roster", "receipt"))
    S = g["source_notes_model_wire"]

    def rebind(d, source_model=False):
        before, after = ("PL " + previous[3:], "PL " + current[3:]) if source_model else (previous, current)
        need(d["edition"] == before and d["memberSha256"] == old_member, "incorrect historic Chapter 3 preimage")
        d["edition"], d["memberSha256"] = after, member

    def assert_current_model(model):
        need(model["edition"] == "PL " + current[3:] and model["memberSha256"] == member,
             "not the independently observed current Notes edition/member")

    a = p["chapterAncestry"]
    need(ctx["chapterId"] == a[-1]["id"] and ctx["chapterIdentifier"] == a[-1]["identifier"]
         and ctx["titleId"] == a[-2]["id"] and capsule["releaseEligible"] is False,
         "wrong compared Chapter 3 context")
    model_entries, receipt_owners = [], []
    model_shas = {}
    for i, (owner, proof, detached, permit) in enumerate(zip(ctx["owners"], c["owners"], roster["rows"], previous_receipt["owners"], strict=True)):
        route = proof["route"]
        prior_raw = old["models"][route].encode()
        model = json.loads(prior_raw)
        body = capsule["bodies"][route]
        need(proof["chapterChildOrdinal"] == 4 + i and owner["route"] == detached["route"] == route
             and owner["identifier"] == proof["identifier"] == model["identifier"] == detached["identifier"]
             and owner["owner"] == model["owner"] == proof["publisherId"] == permit["owner"]
             and proof["wrapperId"] == model["wrapper"] == detached["wrapper"]
             and proof["wrapperSlot"] == model["wrapperSlot"] == detached["sourceWrapperSlot"]
             and model["titleId"] == ctx["titleId"] and model["chapterId"] == ctx["chapterId"]
             and S(model) == prior_raw and H(prior_raw) == detached["sourceModelSha256"] == permit["projectionSha256"]
             and H(W(body["content"])) == detached["bodySha256"] == owner["bodySha256"]
             and all(v["externalHrefs"] == [] for v in body["approvedRoutes"].values()),
             "current Chapter 3 owner or native parity preimage differs")
        rebind(model, source_model=True)
        assert_current_model(model)
        projected = S(model)
        new_sha = H(projected)
        need(new_sha == proof["currentNotesModelSha256"], "exact current source Notes raw model differs")
        detached["sourceModelSha256"] = new_sha
        model_entries.append((route, projected))
        model_shas[route] = new_sha
        receipt_owners.append({"owner": model["owner"], "projectionSha256": new_sha})
    # Receipt is a new test-only wire pinned separately, never a historic grant.
    receipt = S({"schema": "usct.owned-complete-ordered-notes/v1", "memberSha256": member,
                 "inventorySha256": p["inventorySha256"], "title": "9", "edition": "PL " + current[3:], "owners": receipt_owners})
    for d in roster["datedHeadings"].values():
        rebind(d)
    mixed_route = ctx["mixedOwnedNotes"]["route"]
    ctx["mixedOwnedNotes"]["sourceNotesModelSha256"] = model_shas[mixed_route]
    ctx["mixedOwnedNotes"]["sourceNotesReceiptSha256"] = H(receipt)
    rebind(ctx)
    context = W(ctx)
    capsule["contextSha256"] = H(context)
    capsule["mixedOwnedNotes"]["sourceNotesModelSha256"] = model_shas[mixed_route]
    for body in capsule["bodies"].values():
        need(body["edition"] == previous and body["selected"]["memberSha256"] == old_member,
             "incorrect historic Chapter 3 body preimage")
        body["edition"] = current
        body["selected"]["memberSha256"] = member
        for v in body["approvedRoutes"].values():
            need(v["memberSha256"] == old_member, "incorrect historic Chapter 3 route preimage")
            v["memberSha256"] = member
        rebind(body["navigation"])
    need(capsule["browse"]["edition"] == previous, "incorrect historic Chapter 3 browse preimage")
    capsule["browse"]["edition"] = current
    rebind(capsule["browse"]["approved"])
    cap_raw, roster_raw = W(capsule), W(roster)
    pins = c["currentPreparedPins"]
    need({k: H(v) for k, v in (("context", context), ("receipt", receipt), ("roster", roster_raw), ("capsule", cap_raw))} == pins,
         "current Chapter 3 detached test-only envelope pins differ")
    caps = g["parse_capsule"](cap_raw, pins["capsule"], pins["context"], source_chapter=ctx)
    try:
        # Old receipt with valid old bytes and the independently pinned new scope must never attest new owners.
        g["_paired_notes_installation"](caps, ctx, old["receipt"].encode(), H(old["receipt"].encode()),
                                       roster_raw, pins["roster"], model_entries)
    except g["Refused"] as e:
        need(str(e) == "source Notes model is not uniquely bound to independent receipt", "wrong historic receipt refusal")
    else:
        raise AssertionError("historic Chapter 3 receipt was accepted for current models")
    for key, value in (("edition", "PL " + previous[3:]), ("memberSha256", old_member)):
        bad = json.loads(model_entries[0][1])
        bad[key] = value
        try:
            assert_current_model(bad)
        except g["Refused"] as e:
            need(str(e) == "not the independently observed current Notes edition/member", "wrong rebinding refusal")
        else:
            raise AssertionError("wrong current metadata accepted")
    envelope = g["_paired_notes_installation"](caps, ctx, receipt, pins["receipt"], roster_raw, pins["roster"], model_entries)
    need(H(W(envelope)) == c["testEnvelopeSha256"] and len(envelope["grants"]) == 7,
         "current test-only Chapter 3 installation differs")
    if sys.argv[2] == "--current-ch3-container-inputs":
        print(W({"capsule": caps, "envelope": envelope, "datedRoute": next(iter(envelope["datedHeadings"]))}).decode())
        raise SystemExit(0)

    out = sys.stdin.buffer.read(64 * 1024 + 1)
    need(0 < len(out) <= 64 * 1024, "current Chapter 3 physical test exceeds bound")
    pages = json.loads(out)
    need(type(pages) is list and len(pages) == len(c["output"]) == 8, "current eight-page physical test roster differs")
    browse = caps["browse"]["route"]
    routes = list(caps["bodies"])
    edges = []
    for route, page, expected in zip([*routes, browse], pages, c["output"], strict=True):
        need(set(page) == {"html"} and expected["route"] == route, "unexpected physical Chapter 3 route refusal")
        html = page["html"].encode()
        need((len(html), H(html)) == (expected["bytes"], expected["sha256"]), "independently verified raw current Chapter 3 HTML differs")
        owned = envelope["grants"].get(route)
        g["check_chapter_output"](html, route, caps, paired_grant=owned, check_credit=owned is not None,
                                  dated_heading=envelope["datedHeadings"].get(route), require_no_search_body=True)
        parsed = g["ChapterGraphPage"](html)
        need(all(is_nav and href.startswith(caps["browse"]["base"]) for is_nav, href in parsed.links),
             "unexpected active legal reference")
        edges.extend((route, href.removeprefix(caps["browse"]["base"])) for _, href in parsed.links)
    need(edges == [(r, browse) for r in routes] + [(browse, r) for r in routes],
         "wrong actual current Chapter 3 reciprocal graph")
    print("eight current private Chapter 3 pages; fourteen reciprocal links; no unapproved search roots; no release")
    raise SystemExit(0)

if len(sys.argv) == 4 and sys.argv[2] in ("--public-ch3-container-inputs", "--public-ch3-container-readback",
                                    "--public-ch3-container-search-readback",
                                    "--public-ch3-fresh-static-search-readback"):
    import json
    from pathlib import Path

    with Path(sys.argv[3]).open("rb") as stream:
        fixture = stream.read(80 * 1024 + 1)
    if len(fixture) > 80 * 1024:
        raise ValueError("public Chapter 3 fixture too large")
    data = json.loads(fixture)
    capsule_raw, context_raw, receipt_raw, roster_raw = (
        data[k].encode() for k in ("capsule", "context", "receipt", "roster"))
    context_pin = "ee160429f1388e19137e8a57220a88a9b6d87acc47c97aaa85237fc872fff9b2"
    receipt_pin = "d4d481264211c0aea6de525b69b1a0f7d6be1eab86b4987fa903c543db3ac5be"
    roster_pin = "be2511a1df4f707a7e8a1babeb32e52b1051ca816d56ead50e440dc777542c92"
    if H(context_raw) != context_pin:
        raise ValueError("public Chapter 3 fixture context differs")
    context = json.loads(context_raw)
    caps = g["parse_capsule"](capsule_raw,
        "eb9df94df7da8e25bc1894b1e204ea5207fb6e915b73c66953f9bdc917560ee8",
        context_pin, source_chapter=context)
    dated_route = "statute/title-9/chapter-3/section-305/"
    if sys.argv[2] == "--public-ch3-container-inputs":
        envelope = g["_paired_notes_installation"](caps, context, receipt_raw, receipt_pin,
            roster_raw, roster_pin, [(route, model.encode()) for route, model in data["models"].items()])
        print(json.dumps(dict(capsule=caps, envelope=envelope, datedRoute=dated_route)))
        raise SystemExit(0)

    # The envelope comes directly from the first fixture process. This second
    # process verifies the renderer output only and never invokes admission again.
    raw = sys.stdin.buffer.read(128 * 1024 + 1)
    if len(raw) > 128 * 1024:
        raise ValueError("public Chapter 3 container output too large")
    result = json.loads(raw)
    envelope, pages = result["envelope"], result["pages"]
    browse = caps["browse"]
    browse_route = browse["route"]
    if (H(W(envelope)) != "99a358a66c8258d8c090392b8f4ad15580cce1f707678bf0e83b009b506af806"
            or list(pages) != [*caps["bodies"], browse_route]):
        raise ValueError("public Chapter 3 eight-route output roster differs")
    fresh_static = sys.argv[2] == "--public-ch3-fresh-static-search-readback"
    positive_search = fresh_static or sys.argv[2] == "--public-ch3-container-search-readback"
    raw_pages = {route: html.encode() for route, html in pages.items()}
    observed_owner_edges = []
    for position, route in enumerate(caps["bodies"]):
        html = raw_pages[route]
        options = dict(check_credit=True, require_no_search_body=not positive_search,
                       paired_grant=envelope["grants"][route],
                       dated_heading=envelope["datedHeadings"].get(route))
        g["check_chapter_output"](html, route, caps, **options)
        if positive_search:
            assert_search_root(g, html, True)
        if fresh_static:
            body = caps["bodies"][route]["content"]
            assert_fresh_operative(g, html, body)
            if position == 0:
                old = b"shall be enforced in United States courts in accordance with this chapter."
                if html.count(old) != 1:
                    raise ValueError("expected exactly one independently authored operative mutation anchor")
                changed = html.replace(old, b"shall be enforced in United States courts in accordance with this section.", 1)
                try:
                    assert_fresh_operative(g, changed, body)
                except ValueError as error:
                    if str(error) != "fresh static operative DOM differs from pinned source body":
                        raise
                else:
                    raise ValueError("fresh static source witness accepted changed operative text")
        if position == 0 and not positive_search:
            if html.count(b"<article ") != 1:
                raise ValueError("expected one real owner article for the search-marker negative")
            invalid = html.replace(b"<article ", b'<article data-pagefind-body="" ', 1)
            try:
                g["check_chapter_output"](invalid, route, caps, **options)
            except g["Refused"] as error:
                if str(error) != "private paired chapter output carried an unapproved Pagefind root":
                    raise
            else:
                raise ValueError("physical readback admitted an unapproved Pagefind root")
        page = g["ChapterGraphPage"](html)
        if page.links != [(True, browse["base"] + browse_route)]:
            raise ValueError("unexpected public Chapter 3 owner link")
        observed_owner_edges.extend((route, href) for _, href in page.links)

    browse_bytes = raw_pages[browse_route]
    g["check_chapter_output"](browse_bytes, browse_route, caps)
    if positive_search:
        assert_search_root(g, browse_bytes, False)
    browse_page = g["ChapterGraphPage"](browse_bytes, plain_nav_labels=True,
                                       chapter_note_id=browse["content"]["id"])
    ordered_routes = browse["approved"]["routes"][browse_route]["links"]
    if (observed_owner_edges != [(route, browse["base"] + browse_route) for route in ordered_routes]
            or browse_page.links != [(True, browse["base"] + route) for route in ordered_routes]
            or len(observed_owner_edges) != 7 or len(browse_page.links) != 7):
        raise ValueError("public Chapter 3 physical reciprocal edge graph differs")
    result_label = "exact seven owned search roots" if positive_search else "unapproved search marker rejected"
    print(f"eight public Chapter 3 Astro Container routes; 7 owner backlinks and 7 ordered browse links; {result_label}; no release")
    if fresh_static:
        # A checker result about the exact raw bytes it read, not a permit.
        print(json.dumps({route + "index.html": {"bytes": len(raw), "sha256": H(raw)}
                          for route, raw in raw_pages.items()}, sort_keys=True, separators=(",", ":")))
    raise SystemExit(0)

BASE="/us-code-tracker/"
MEMBER="a"*64
TITLE,CHAPTER,BROWSE="/us/usc/t3","/us/usc/t3/ch2","browse/title-3/chapter-2/"
def uid(n):return f"id{n:08x}-0000-0000-0000-000000000000"
def node(tag,attrs,*children):return dict(tag=tag,attrs=attrs,children=list(children))
def txt(v):return {"text":v}
def need(ok,msg):
    if not ok:raise ValueError(msg)
roles=("editorialNotes","amendments","statutoryNotes","effectiveDateOfAmendment","effectiveDate")
names=("Editorial Notes","Amendments","Statutory Notes and Related Subsidiaries","Effective Date of 2026 Amendment","Effective Date")
wrap=uid(30)
rows=[]
for i,(topic,label) in enumerate(zip(roles,names,strict=True)):
    attrs={"id":uid(i+31),"data-note-topic":topic}
    if i in (0,2):
        attrs["data-note-role"]="crossHeading"
        rows.append(node("div",attrs,node("h3",{},node("b",{},txt(label)))))
    else:
        rows.append(node("div",attrs,node("h4",{},txt(label)),node("p",{},txt("Synthetic editorial prose."))))
mixed_lane=node("div",{"data-editorial-lane":"notes","data-pagefind-ignore":"all"},
    node("h2",{"id":"notes"},txt("Notes")),
    node("div",{"id":wrap,"data-editorial-notes":"","data-pagefind-ignore":""},*rows))
aux={"id":uid(40),"notes":[
    {"id":uid(41),"heading":"Editorial Notes","topic":"editorialNotes","role":"crossHeading"},
    {"id":uid(42),"heading":"Amendments","topic":"amendments","role":None,
     "paragraphs":[[{"kind":"ref","href":"/us/pl/120/2/s2/b/2/A","text":"Synthetic auxiliary citation"}]]},
]}
routes=[f"statute/title-3/chapter-2/section-{n}/" for n in (1,2)]
selectors={r:dict(role="statute",owner=uid(i+3),identifier=f"{TITLE}/s{i+1}",memberSha256=MEMBER,label=f"Fixture {i+1}")
           for i,r in enumerate(routes)}
nav={"edition":"pl-120-2","memberSha256":MEMBER,"titleLabel":"Title 3","chapterLabel":"Chapter 2",
     "routes":{BROWSE:{"role":"browse-chapter","links":routes}}}
bodies={r:dict(base=BASE,edition="pl-120-2",route=r,selected=selectors[r],navigation=nav,
              approvedRoutes={k:{**v,"externalHrefs":[]} for k,v in selectors.items()},
              content=[node("h1",{},txt(selectors[r]["label"])),node("p",{},txt("Synthetic operative text."))]) for r in routes}
owner_rows=[{"route":r,"owner":selectors[r]["owner"],"identifier":selectors[r]["identifier"],
             "label":selectors[r]["label"],"browseLabel":f"§ {i+1}. {selectors[r]['label']}",
             "bodySha256":H(W(bodies[r]["content"])),"hold":None,"sourceStatus":None,"disposition":"chapter"}
            for i,r in enumerate(routes)]
context={"schema":"usct.private-reader-chapter-authority/v3","edition":"pl-120-2","memberSha256":MEMBER,
         "titleId":uid(1),"chapterId":uid(2),"chapterIdentifier":CHAPTER,"heading":"Chapter two",
         "chapterNotes":{"role":"chapter-amendments","id":aux["id"],"notesIds":[r["id"] for r in aux["notes"]],
                         "contentSha256":H(W(aux))},"owners":owner_rows}
browse_rows={r:{"role":"statute","label":owner_rows[i]["browseLabel"]} for i,r in enumerate(routes)}
browse_rows[BROWSE]={"role":"browse-chapter","label":"Chapter 2","heading":"Chapter two","links":routes,
                     "notes":"chapter-amendments","notesId":aux["id"]}
capsule={"schema":"usct.private-reader-chapter-capsule/v1","partition":"synthetic-chapter",
         "releaseEligible":False,"bodies":bodies,"browse":{"base":BASE,"edition":"pl-120-2","route":BROWSE,
         "content":aux,"approved":{"edition":"pl-120-2","memberSha256":MEMBER,"routes":browse_rows}}}
def parse(c,a):
    raw=W({**c,"contextSha256":H(W(a))})
    return g["parse_capsule"](raw,H(raw),H(W(a)),source_chapter=a)
need(parse(capsule,context)["browse"]["content"]==aux,"legacy complete chapter changed")
new=copy.deepcopy(capsule); authority=copy.deepcopy(context)
new["schema"]="usct.private-reader-chapter-capsule/v2"
authority["schema"]="usct.private-reader-chapter-authority/v4"
r=routes[1]
new["bodies"][r]["content"].append(mixed_lane)
authority["owners"][1]["bodySha256"]=H(W(new["bodies"][r]["content"]))
declaration={"profile":"chapter-owned-mixed-notes-v1","route":r,"owner":selectors[r]["owner"],
             "wrapper":wrap,"position":2,"sourceWrapperSlot":4,"sourceNotesModelSha256":"b"*64,
             "expectedNotesLaneSha256":H(W(mixed_lane))}
authority["mixedOwnedNotes"]={**declaration,"sourceNotesReceiptSha256":"c"*64}
new["mixedOwnedNotes"]=declaration
# First red: paired schema and separately pinned authority stay mandatory. This test never calls
# prepare_payloads/build/CLI and carries synthetic digest literals, not a genuine role grant.
accepted=parse(new,authority)
need(accepted["mixedOwnedNotes"]==declaration and accepted["browse"]["content"]==aux,
     "versioned chapter declaration detached from graph")
def reject(c,a):
    try:parse(c,a)
    except ValueError:return
    raise ValueError("accepted synthetic declaration downgrade or removal")
reduced=copy.deepcopy(new);del reduced["mixedOwnedNotes"];reject(reduced,authority)
legacy=copy.deepcopy(reduced);legacy["schema"]=capsule["schema"];reject(legacy,authority)
def refused(fn, phrase):
    try:fn()
    except ValueError as e:need(phrase in str(e),"wrong refusal: "+str(e))
    else:raise ValueError("synthetic mixed authority mutation admitted")
# A pinned direct native H1/TIME may already carry its own prefix. Ordinary
# headings even beginning with a section citation still follow the old rule.
def framed_label(selected_label, browse_label, *, native=False, pin_body=True, tail="\n"):
    framed = copy.deepcopy(new)
    source = copy.deepcopy(authority)
    route = routes[0]
    source["owners"][0].update(label=selected_label, browseLabel=browse_label)
    body = framed["bodies"][route]
    body["selected"]["label"] = selected_label
    for other in framed["bodies"].values():
        other["approvedRoutes"][route]["label"] = selected_label
    framed["browse"]["approved"]["routes"][route]["label"] = browse_label
    if native:
        lead = selected_label.removesuffix("June 10, 1958")
        body["content"][:1] = [node("h1", {"id":"fixture"},
            txt(lead), node("time", {"datetime":"1958-06-10"}, txt("June 10, 1958"))), txt(tail)]
    else:
        body["content"][0]["children"] = [txt(selected_label)]
    if pin_body:
        source["owners"][0]["bodySha256"] = H(W(body["content"]))
    return parse(framed, source)

chosen = "§ 1. Dated fixture of June 10, 1958"
need(framed_label(chosen, chosen, native=True)["bodies"][routes[1]]["selected"]["label"] == "Fixture 2",
     "ordinary bare selected label changed")
for ordinary_label in ("§ 553 procedures", "§ 1. Fixture 1"):
    framed_label(ordinary_label, "§ 1. " + ordinary_label)
for bad in ("§ 2. Dated fixture of June 10, 1958", "§ 1. " + chosen,
            "§ 1. <b>Dated fixture</b> of June 10, 1958"):
    refused(lambda: framed_label(bad, bad, native=True), "wrong printed chapter link label")
refused(lambda: framed_label(chosen, "§ 1. " + chosen, native=True), "wrong printed chapter link label")
refused(lambda: framed_label(chosen, chosen, native=True, tail=" "), "wrong printed chapter link label")
refused(lambda: framed_label(chosen, chosen, native=True, pin_body=False), "whole typed body differs")

g["require_chapter_role_grant"](parse(capsule,context),None)
refused(lambda:g["require_chapter_role_grant"](accepted,None),"requires its independent mixed Notes grant")
grant={"profile":declaration["profile"],"route":r,"owner":declaration["owner"],"identifier":selectors[r]["identifier"],
       "edition":nav["edition"],"memberSha256":MEMBER,"position":declaration["position"],"wrapper":wrap,
       "notesLaneSha256":declaration["expectedNotesLaneSha256"]}
g["require_chapter_role_grant"](accepted,grant)
for k,v in (("position",4),("wrapper",uid(80)),("route",routes[0]),("notesLaneSha256","d"*64)):
    refused(lambda:g["require_chapter_role_grant"](accepted,{**grant,k:v}),"requires its independent mixed Notes grant")
wrong=copy.deepcopy(authority)
wrong["mixedOwnedNotes"]["sourceWrapperSlot"]=2
raw=W({**new,"contextSha256":H(W(wrong))})
refused(lambda:g["parse_capsule"](raw,H(raw),H(W(wrong)),source_chapter=wrong),"declaration mismatch")
raw=W({**new,"contextSha256":H(W(authority))})
refused(lambda:g["parse_capsule"](raw,H(raw),H(W(authority)),source_chapter=wrong),"separately pinned source authority")
print("synthetic paired chapter scope, legacy, original-pin and grant negatives; no stage")

# Synthetic physical-only replay through the same checker as read_dist. No stage.
from html import escape

def markup(n):
    if "text" in n:
        return escape(n["text"])
    attrs="".join(f' {k}="{escape(v, quote=True)}"' for k,v in n["attrs"].items())
    return f'<{n["tag"]}{attrs}>'+''.join(map(markup,n["children"]))+f'</{n["tag"]}>'

prefix=(
    '<!doctype html><html><head><meta name="candidate-edition" content="pl-120-2">'
    '<meta name="robots" content="noindex,nofollow"></head><body>'
    f'<header><nav aria-label="Source edition browse"><a href="{BASE+BROWSE}">Chapter 2</a></nav></header>'
    f'<main><article data-publisher-id="{selectors[r]["owner"]}" data-candidate-role="statute" '
    f'data-source-sha256="{MEMBER}" data-publisher-identifier="{selectors[r]["identifier"]}" '
    f'data-served-path="{BASE+r}"><div id="current-statute-body" data-title="3" '
    f'data-chapter="2" data-base="{BASE}"><h1>Fixture 2</h1><p>Synthetic operative text.</p>'
)
suffix='</div></article></main></body></html>'
quoted=markup(mixed_lane)
empty='data-editorial-notes="" data-pagefind-ignore=""'
bare='data-editorial-notes data-pagefind-ignore'
need(quoted.count(empty)==1,"fixture omitted the unique inner marker pair")
minimized=quoted.replace(empty,bare)
def physical(html):
    return g["check_chapter_output"](html.encode("utf-8"),r,accepted)
physical(prefix+quoted+suffix)
for label,body,phrase in (
    ("wrong-wrapper", minimized.replace(wrap,uid(80)), "physical mixed Notes tree differs"),
    ("out-of-lane", minimized+'<div '+bare+'></div>', "mixed Notes marker outside exact lane"),
    ("nonempty", minimized.replace(bare,'data-editorial-notes="all" data-pagefind-ignore'),
     "physical mixed Notes tree differs"),
    ("duplicate", minimized.replace(bare,bare+' data-pagefind-ignore'), "unexpected chapter output markup"),
    ("outer-minimized", minimized.replace('data-pagefind-ignore="all"','data-pagefind-ignore'),
     "physical mixed Notes tree differs"),
):
    refused(lambda:physical(prefix+body+suffix),phrase)
    print("synthetic physical refused "+label)
print("synthetic physical quoted-empty accepted")
physical(prefix+minimized+suffix)
print("synthetic physical minimized accepted")

# Ordinary statutory Notes preserve both native dates in one paragraph. This
# test uses no source receipt, authority, or HTML stage; it calls the same
# pure projection used after those checks in the maintained prepare path.
statutory_label="Statutory Notes and Related Subsidiaries"
def statutory_model(atoms):
    return {"wrapper":uid(90),"notes":[
        {"id":uid(91),"topic":"statutoryNotes","publisherRole":"crossHeading",
         "heading":{"level":3,"text":statutory_label,"strong":True},"paragraph":None},
        {"id":uid(92),"topic":"effectiveDate","publisherRole":None,
         "heading":{"level":4,"text":"Effective Date","strong":False},"paragraph":atoms},
    ]}
def expected_statutory_lane(leaves):
    return node("div",{"data-editorial-lane":"notes","data-pagefind-ignore":"all"},
        node("section",{"id":uid(90),"aria-label":statutory_label},
             node("div",{"id":uid(91),"data-note-role":"statutoryNotes"},
                  node("h3",{},node("b",{},txt(statutory_label)))),
             node("div",{"id":uid(92),"data-note-role":"effectiveDate"},
                  node("h4",{},txt("Effective Date")),node("p",{},*leaves))))
one_date=[
    {"kind":"text","text":"On "},{"kind":"date","iso":"2026-03-05","text":"March 5"},
    {"kind":"text","text":", see "},{"kind":"locator","locator":"/us/pl/120/2/s3","text":"Synthetic Act"},
    {"kind":"text","text":", noted under "},
    {"kind":"locator","locator":"/us/usc/t3/s8","text":"section 8"},{"kind":"text","text":"."},
]
one_expected=[txt("On "),node("time",{"datetime":"2026-03-05"},txt("March 5")),txt(", see "),
              node("span",{"data-source-locator":"/us/pl/120/2/s3"},txt("Synthetic Act")),
              txt(", noted under "),node("span",{"data-source-locator":"/us/usc/t3/s8"},txt("section 8")),
              txt(".")]
two_dates=[{"kind":"text","text":"Published "},{"kind":"date","iso":"2025-08-04","text":"August 4"},
           {"kind":"text","text":", effective "},*one_date[1:]]
two_expected=[txt("Published "),node("time",{"datetime":"2025-08-04"},txt("August 4")),
              txt(", effective "),*one_expected[1:]]
project=g["source_notes_lane"]
need(project(statutory_model(one_date))==expected_statutory_lane(one_expected),"ordinary single date changed")
need(project(statutory_model(two_dates))==expected_statutory_lane(two_expected),"ordinary two-date Notes differ")

bad_order=copy.deepcopy(two_dates)
bad_order[3],bad_order[5]=bad_order[5],bad_order[3]
refused(lambda:project(statutory_model(bad_order)),"unsupported statutory Effective Date atom order")
bad_scalar=copy.deepcopy(two_dates)
bad_scalar[3]["iso"]=20260305
refused(lambda:project(statutory_model(bad_scalar)),"invalid Effective Date ISO")
wrong_family=copy.deepcopy(two_dates)
wrong_family[5]["locator"],wrong_family[7]["locator"]=wrong_family[7]["locator"],wrong_family[5]["locator"]
refused(lambda:project(statutory_model(wrong_family)),"invalid Effective Date locator")
wrong_role=statutory_model(two_dates)
wrong_role["notes"][0]["publisherRole"]=None
refused(lambda:project(wrong_role),"unsupported statutory Effective Date headings")

# Quoted effective dates keep source reference type, inner punctuation/date,
# and the exact outside tail. These are synthetic facts, not publisher evidence.
quote_origin="/us/pl/120/2/s3"
quote_core=[
    {"kind":"locator","locator":quote_origin,"text":"Synthetic Act"},
    {"kind":"text","text":", dated "},
    {"kind":"date","iso":"2026-03-05","text":"March 5"},
    {"kind":"text","text":", "},
    {"kind":"locator","locator":"/us/stat/140/22","text":"140 Stat. 22"},
    {"kind":"text","text":", provides: "},
]
quote_start=[
    node("span",{"data-source-locator":quote_origin},txt("Synthetic Act")),txt(", dated "),
    node("time",{"datetime":"2026-03-05"},txt("March 5")),txt(", "),
    node("span",{"data-source-locator":"/us/stat/140/22"},txt("140 Stat. 22")),txt(", provides: "),
]
inner_ref={"kind":"locator","locator":"/us/usc/t3/s8","text":"section 8"}
inner_date={"kind":"date","iso":"2026-04-07","text":"April 7"}
inside_five=[{"kind":"text","text":"‘See "},inner_ref,{"kind":"text","text":" on "},inner_date,{"kind":"text","text":".’"}]
inside_three=[{"kind":"text","text":"‘On "},inner_date,{"kind":"text","text":".’"}]
def quote(atoms):
    return {"kind":"quote","origin":quote_origin,"children":atoms}
def expected_quote(*children):
    return node("span",{"class":"editorial-quote","data-source-quote-origin":quote_origin},*children)
eight=[*quote_core,quote(inside_five),{"kind":"text","text":"\n"}]
five=expected_quote(txt("‘See "),node("span",{"data-source-locator":"/us/usc/t3/s8"},txt("section 8")),
                    txt(" on "),node("time",{"datetime":"2026-04-07"},txt("April 7")),txt(".’"))
need(project(statutory_model(eight))==expected_statutory_lane([*quote_start,five,txt("\n")]),
     "quoted eight-run date or reference changed")
tail=[{"kind":"text","text":" Effective from "},{"kind":"date","iso":"2026-05-09","text":"May 9"},
      {"kind":"text","text":"."}]
ten=[*quote_core,quote(inside_three),*tail]
three=expected_quote(txt("‘On "),node("time",{"datetime":"2026-04-07"},txt("April 7")),txt(".’"))
time_tail=[txt(" Effective from "),node("time",{"datetime":"2026-05-09"},txt("May 9")),txt(".")]
need(project(statutory_model(ten))==expected_statutory_lane([*quote_start,three,*time_tail]),
     "quoted ten-run inner and outside dates changed")
for bad_quote, reason in (
    ([*eight[:-1],{"kind":"text","text":" "}],"outside newline"),
    ([*eight[:6],{**eight[6],"origin":"/us/pl/120/2/s4"},eight[-1]],"invalid Effective Date quote"),
    ([*quote_core, quote(inside_three),eight[-1]],"invalid Effective Date quote"),
    ([*quote_core, quote(inside_five),*tail],"invalid Effective Date quote"),
):
    refused(lambda:project(statutory_model(bad_quote)),reason)

# Pure source admission for an explicit paired row; these witnesses are synthetic.
# Pin the selected row separately from the receipt supplied to the existing admission gate.
def source_model(route, content):
    return {**content, "owner":selectors[route]["owner"], "identifier":selectors[route]["identifier"],
            "edition":"PL 120-2", "memberSha256":MEMBER, "chapterIdentifier":CHAPTER,
            "chapterId":uid(2), "titleId":uid(1), "wrapperSlot":4}

def source_receipt(*models):
    return g["source_notes_model_wire"]({
        "schema":"usct.owned-complete-ordered-notes/v1", "edition":"PL 120-2",
        "memberSha256":MEMBER, "inventorySha256":"e"*64, "title":"3",
        "owners":[{"owner":m["owner"], "projectionSha256":H(g["source_notes_model_wire"](m))} for m in models],
    })

def paired_row(scope, route, model, mode):
    return {"mode":mode, "route":route, "owner":model["owner"], "identifier":model["identifier"],
            "wrapper":model["wrapper"], "sourceWrapperSlot":model["wrapperSlot"],
            "sourceModelSha256":H(g["source_notes_model_wire"](model)),
            "bodySha256":next(row["bodySha256"] for row in scope["owners"] if row["route"]==route)}

tx=lambda text:{"kind":"text","text":text}
loc=lambda locator:{"kind":"locator","text":"Synthetic citation","locator":locator}
d={"kind":"date","text":"March 5","iso":"2026-03-05"}
mixed_atoms=(None,[tx("See "),loc("/us/pl/120/2"),tx(".")],None,
             [tx("See "),loc("/us/pl/120/2"),tx(", "),d,tx(", "),loc("/us/pl/120/2/s3"),
              tx(", "),loc("/us/usc/t3/s8"),tx(".")],one_date)
mixed=source_model(r,{"wrapper":wrap,"notes":[
    {"id":uid(i+31),"topic":topic,"publisherRole":"crossHeading" if i in (0,2) else None,
     "heading":{"level":3 if i in (0,2) else 4,"text":names[i],"strong":i in (0,2)},
     "paragraph":mixed_atoms[i]} for i,topic in enumerate(roles)]})
ordinary=source_model(routes[0],statutory_model(one_date))
pc,pa=copy.deepcopy(new),copy.deepcopy(authority)
mixed_body=pc["bodies"][r]["content"]
mixed_body[2]=g["mixed_chapter_projection"](mixed)
pc["bodies"][routes[0]]["content"].append(expected_statutory_lane(one_expected))
for row in pa["owners"]:
    row["bodySha256"]=H(W(pc["bodies"][row["route"]]["content"]))
receipt=source_receipt(ordinary,mixed)
pc["mixedOwnedNotes"].update(sourceNotesModelSha256=H(g["source_notes_model_wire"](mixed)),
                             expectedNotesLaneSha256=H(W(mixed_body[2])))
pa["mixedOwnedNotes"]={**pc["mixedOwnedNotes"],"sourceNotesReceiptSha256":H(receipt)}
pc=parse(pc,pa)
mp=paired_row(pa,r,mixed,"mixed")
op=paired_row(pa,routes[0],ordinary,"ordinary")
def admit(model, row, raw_receipt=receipt):
    return g["_admitted_source_notes"](pc,pa,raw_receipt,H(raw_receipt),
                                       g["source_notes_model_wire"](model),paired_row=row)
need(admit(mixed,mp)==g["admitted_source_notes"](pc,pa,receipt,H(receipt),g["source_notes_model_wire"](mixed)),
     "legacy mixed grant changed")
need(admit(ordinary,op)=={"route":routes[0],"edition":nav["edition"],"owner":ordinary["owner"],
     "memberSha256":MEMBER,"identifier":ordinary["identifier"],"position":2,"wrapper":ordinary["wrapper"]},
     "wrong ordinary paired owner or placement")
foreign={**mixed,"owner":ordinary["owner"],"identifier":ordinary["identifier"]}
# Same entire Notes subtree; even a coherently repinned foreign model/receipt cannot borrow the held mixed row.
refused(lambda:admit(foreign,mp,source_receipt(foreign,mixed)),"wrong independent paired Notes row")
refused(lambda:admit(mixed,{**mp,"mode":"ordinary"}),"wrong independent paired Notes mode")
refused(lambda:admit(mixed,{**mp,"mode":True}),"wrong independent paired Notes mode")
refused(lambda:admit(mixed,{**mp,"sourceModelSha256":"0"*64}),"wrong independent paired Notes row")
refused(lambda:admit(mixed,{**mp,"bodySha256":"0"*64}),"wrong independent paired Notes row")
refused(lambda:admit(mixed,{**mp,"sourceWrapperSlot":True}),"wrong independent paired Notes row")
refused(lambda:admit(mixed,mp,source_receipt(mixed,mixed)),"not uniquely bound")
refused(lambda:admit(mixed,mp,source_receipt(ordinary)),"not uniquely bound")

# Independently supplied expected synthetic roster, never issued from the entries under test.
roster_value={"schema":"usct.private-chapter-paired-notes-roster/v1","rows":[op,mp]}
roster_raw=W(roster_value)
expected_roster=H(roster_raw)
entries=[(routes[0],g["source_notes_model_wire"](ordinary)),(r,g["source_notes_model_wire"](mixed))]
def admit_set(es, raw=roster_raw, pin=expected_roster):
    return g["_admitted_paired_chapter_notes"](pc,pa,receipt,H(receipt),raw,pin,es)
need(list(admit_set(entries).items())==[(routes[0],admit(ordinary,op)),(r,admit(mixed,mp))],
     "paired collection changed existing placements")
refused(lambda:admit_set(entries[:1]),"incomplete paired Notes collection")
refused(lambda:admit_set([entries[0],entries[0]]),"duplicate paired Notes model route")
refused(lambda:admit_set([entries[0],(r.rstrip("/"),entries[1][1])]),"invalid or duplicate")
refused(lambda:admit_set([entries[0],(r.replace("section-2","section-3"),entries[1][1])]),
        "foreign or missing paired Notes model route")
refused(lambda:admit_set([(routes[0],entries[1][1]),(r,entries[0][1])]),"wrong independent paired Notes row")
refused(lambda:admit_set(entries,roster_raw+b" "), "roster byte envelope")
refused(lambda:admit_set(entries,roster_raw+b" ",H(roster_raw+b" ")), "invalid canonical paired Notes roster")
for rows in ([mp,op],[op,op],[op,{**mp,"owner":op["owner"]}],[op,{**mp,"owner ":mp["owner"]}]):
    changed=W({**roster_value,"rows":rows})
    refused(lambda:admit_set(entries,changed,H(changed)),"wrong ordered independent paired Notes roster row")

# The direct verifier must reject malformed grants before using the root at all.
for bad in (None, {**admit(ordinary,op),"route":r}):
    wrong={**admit_set(entries),routes[0]:bad}
    refused(lambda:g["read_dist"](object(),pc,paired_grants=wrong),"exact physical owner grants")

# Ordinary ignore is nonempty: only the mixed inner wrapper may minimize empty markers.
ordinary_route=routes[0]
ordinary_prefix=(prefix.replace(selectors[r]["owner"],selectors[ordinary_route]["owner"])
                 .replace(selectors[r]["identifier"],selectors[ordinary_route]["identifier"])
                 .replace(BASE+r,BASE+ordinary_route).replace("Fixture 2","Fixture 1"))
ordinary_html=markup(pc["bodies"][ordinary_route]["content"][2])
def physical_ordinary(lane):
    return g["check_chapter_output"]((ordinary_prefix+lane+suffix).encode("utf-8"),ordinary_route,pc,
                                     paired_grant=admit(ordinary,op))
physical_ordinary(ordinary_html)
refused(lambda:physical_ordinary(ordinary_html.replace('data-pagefind-ignore="all"','data-pagefind-ignore')),
        "physical ordinary paired Notes tree differs")

# Separately pinned synthetic expected role; never derived from a mutated candidate body.
date_route=routes[0]
dated_scope={"route":date_route,"edition":nav["edition"],"owner":ordinary["owner"],
             "identifier":ordinary["identifier"],"memberSha256":MEMBER,"bookmark":"fixture-date",
             "lead":"Fixture ","iso":"2026-03-05","literal":"1","followingTail":"\n"}
native_heading=node("h1",{"id":"fixture-date"},txt("Fixture "),
                    node("time",{"datetime":"2026-03-05"},txt("1")))
def install_dated(head, tail, roles, correct_pin=True, *, include_capsule=False):
    candidate, scope=copy.deepcopy(pc),copy.deepcopy(pa)
    candidate["bodies"][date_route]["content"][:1]=[head,txt(tail)]
    scope["owners"][0]["bodySha256"]=H(W(candidate["bodies"][date_route]["content"]))
    roster=W({"schema":"usct.private-chapter-paired-notes-roster/v2",
              "rows":[{**op,"bodySha256":scope["owners"][0]["bodySha256"]},mp],"datedHeadings":roles})
    parsed=parse(candidate,scope)
    envelope=g["_paired_notes_installation"](parsed,scope,receipt,H(receipt),
        roster,H(roster) if correct_pin else "0"*64,entries)
    return (parsed,envelope) if include_capsule else envelope
dated_roles={date_route:dated_scope}
installed_dated=install_dated(native_heading,"\n",dated_roles)
need(installed_dated["datedHeadings"]==dated_roles and installed_dated["grants"][date_route]["position"]==3,
     "wrong independently installed dated role or Notes position")
# Updated test-only enclosing body/context hashes cannot replace the fixed expected heading.
for bad in (node("h1",{"id":"fixture-date"},txt("Fixture "),node("time",{"datetime":"2026-03-06"},txt("1"))),
            {**native_heading,"attrs":{"id":"not-the-bookmark"}}):
    refused(lambda:install_dated(bad,"\n",dated_roles),"exact native dated heading or following tail differs")
refused(lambda:install_dated(native_heading," ",dated_roles),"exact native dated heading or following tail differs")
refused(lambda:install_dated(native_heading,"\n",{date_route:{**dated_scope,"owner":mixed["owner"]}}),
        "unproved independent native dated heading")
refused(lambda:install_dated(native_heading,"\n",{}),"invalid independent dated heading roster")
refused(lambda:install_dated(native_heading,"\n",dated_roles,False),"roster byte envelope")


# Existing CLI transport's pure schema-selection edge, then the same parser used by read_dist.
v1=g["_paired_notes_installation"](pc,pa,receipt,H(receipt),roster_raw,expected_roster,entries)
need(W(v1)==W({"schema":"usct.private-chapter-paired-notes-grants/v1","grants":admit_set(entries)}),
     "old paired Notes installation bytes changed")
dated_capsule,dated_installation=install_dated(native_heading,"\n",dated_roles,include_capsule=True)
dated_prefix=(prefix.replace(selectors[r]["owner"],selectors[date_route]["owner"])
              .replace(selectors[r]["identifier"],selectors[date_route]["identifier"]).replace(BASE+r, BASE+date_route)
              .split("<h1>")[0])
dated_page=dated_prefix+''.join(map(markup,dated_capsule["bodies"][date_route]["content"]))+suffix
def dated_physical(page):
    g["check_chapter_output"](page.encode("utf-8"),date_route,dated_capsule,
        paired_grant=dated_installation["grants"][date_route],
        dated_heading=dated_installation["datedHeadings"][date_route])
dated_physical(dated_page)
for before,after in (('<time datetime="2026-03-05">1</time>',"1"),
                     ('datetime="2026-03-05"','datetime="2026-03-06"'),
                     ('id="fixture-date"','id="wrong"'),("</h1>\n<p>","</h1> <p>")):
    need(before in dated_page,"wrong raw mutation fixture")
    refused(lambda:dated_physical(dated_page.replace(before,after,1)),"physical native dated heading")
for marker in ("<?invisible?>", "<!DOCTYPE hidden>", "<![CDATA[hidden]]>", "<!--hidden-->"):
    refused(lambda:dated_physical(dated_page.replace("</time>",marker+"</time>",1)),
            "unexpected markup in or immediately after native dated heading")
for marker in ("<!--extra-->", "<?extra?>"):
    refused(lambda:dated_physical(dated_page.replace("</h1>\n","</h1>\n"+marker,1)),
            "unexpected markup in or immediately after native dated heading")
refused(lambda:dated_physical(dated_page.replace("</h1>\n<p>","</h1>\n\n<p>",1)),
        "following body token differs")
refused(lambda:dated_physical(dated_page.replace("</h1>\n<p>Synthetic operative text.</p>",
                                              "</h1>\n<div>Synthetic operative text.</div>",1)),
        "following body token differs")
wrong=dict(dated_installation)
without=dict(wrong);del without["datedHeadings"]
refused(lambda:g["read_dist"](object(),dated_capsule,paired_installation=without),"missing exact installed")
wrong["datedHeadings"]={date_route:{**dated_scope,"iso":"2026-03-06"}}
refused(lambda:g["read_dist"](object(),dated_capsule,paired_installation=wrong),"exact native dated heading")
refused(lambda:g["read_dist"](object(),dated_capsule,paired_installation=v1),"missing physical dated heading")


# Public-source §307 Credit subtree as expected input in a synthetic physical owner.
# Independently observed two groups, t9/s307 Credit slot 3 / owner id7ca58237…;
# verified separately from this synthetic HTML serializer and not a stage grant.
credit_307=g["json"].loads("{\"tag\":\"div\",\"attrs\":{\"data-editorial-lane\":\"credit\",\"data-pagefind-ignore\":\"all\"},\"children\":[{\"tag\":\"section\",\"attrs\":{\"aria-label\":\"Source Credit\"},\"children\":[{\"tag\":\"p\",\"attrs\":{\"class\":\"source-credit\"},\"children\":[{\"text\":\"(Added \"},{\"tag\":\"span\",\"attrs\":{\"data-source-locator\":\"/us/pl/101/369/s1\"},\"children\":[{\"text\":\"Pub. L. 101–369, § 1\"}]},{\"text\":\", \"},{\"tag\":\"time\",\"attrs\":{\"datetime\":\"1990-08-15\"},\"children\":[{\"text\":\"Aug. 15, 1990\"}]},{\"text\":\", \"},{\"tag\":\"span\",\"attrs\":{\"data-source-locator\":\"/us/stat/104/449\"},\"children\":[{\"text\":\"104 Stat. 449\"}]},{\"text\":\"; amended \"},{\"tag\":\"span\",\"attrs\":{\"data-source-locator\":\"/us/pl/117/90/s2/b/1/C\"},\"children\":[{\"text\":\"Pub. L. 117–90, § 2(b)(1)(C)\"}]},{\"text\":\", \"},{\"tag\":\"time\",\"attrs\":{\"datetime\":\"2022-03-03\"},\"children\":[{\"text\":\"Mar. 3, 2022\"}]},{\"text\":\", \"},{\"tag\":\"span\",\"attrs\":{\"data-source-locator\":\"/us/stat/136/27\"},\"children\":[{\"text\":\"136 Stat. 27\"}]},{\"text\":\".)\"}]}]}]}")
need(H(W(credit_307))=="1ce3b3160cda2bd9be9748c40c9125878d2ca6f3457bac429a8fbb5f27e7c9a7",
     "independent §307 Credit body witness")
credit_capsule=copy.deepcopy(dated_capsule)
credit_content=credit_capsule["bodies"][date_route]["content"]
credit_content.insert(3,credit_307)
with_credit=dated_prefix+''.join(map(markup,credit_content))+suffix
credit_html=markup(credit_307)
role_args={"paired_grant":dated_installation["grants"][date_route],
           "dated_heading":dated_installation["datedHeadings"][date_route],"check_credit":True}
def check_credit(page, expected=credit_capsule):
    args={**role_args,"paired_grant":{**role_args["paired_grant"],
          "position":4 if expected is not dated_capsule else 3}}
    g["check_chapter_output"](page.encode("utf-8"),date_route,expected,**args)

check_credit(with_credit)
check_credit(dated_page,dated_capsule)
# Same parent and intact lane identities remain unchanged, but Credit cannot move ahead of law.
undated=copy.deepcopy(pc)
undated_body=undated["bodies"][date_route]["content"]
undated_body.insert(2,credit_307)
undated_grant={**admit(ordinary,op),"position":3}
undated_html=dated_prefix+''.join(map(markup,undated_body))+suffix
undated_law=markup(undated_body[1])
def check_undated_credit(html):
    g["check_chapter_output"](html.encode("utf-8"),date_route,undated,paired_grant=undated_grant,
                              check_credit=True)
check_undated_credit(undated_html)
need(undated_html.count(undated_law+credit_html)==1,"wrong undated intact legal/Credit order fixture")
refused(lambda:check_undated_credit(undated_html.replace(undated_law+credit_html,credit_html+undated_law,1)),
        "physical paired Credit and Notes lane order or direct position differs")
notes_html=markup(credit_content[4])
need(with_credit.count(credit_html+notes_html)==1,"wrong intact lane order fixture")
refused(lambda:check_credit(with_credit.replace(credit_html+notes_html,notes_html+credit_html,1)),
        "physical paired Credit and Notes lane order or direct position differs")
refused(lambda:check_credit(with_credit,dated_capsule),"physical source Credit tree differs")
refused(lambda:check_credit(with_credit.replace(credit_html,"")),"physical source Credit tree differs")
for before,after in (('datetime="1990-08-15"','datetime="1990-08-16"'),
                     ('data-source-locator="/us/pl/117/90/s2/b/1/C"','data-source-locator="/us/pl/117/90/s2/b/1/c"'),
                     ('; amended ',''),
                     ('<time datetime="2022-03-03">Mar. 3, 2022</time>','Mar. 3, 2022'),
                     ('<span data-source-locator="/us/stat/136/27">136 Stat. 27</span>',
                      '<a href="https://example.invalid/credit">136 Stat. 27</a>')):
    need(before in credit_html,"wrong raw Credit mutation fixture")
    refused(lambda:check_credit(with_credit.replace(credit_html,credit_html.replace(before,after,1))),
            "physical source Credit tree differs")
swapped=copy.deepcopy(credit_307)
atoms=swapped["children"][0]["children"][0]["children"]
atoms[1],atoms[7]=atoms[7],atoms[1]
refused(lambda:check_credit(with_credit.replace(credit_html,markup(swapped))),"physical source Credit tree differs")
refused(lambda:check_credit(with_credit.replace(credit_html,'<div>'+credit_html+'</div>')),
        "wrong physical source Credit or Notes lane or owner")
refused(lambda:check_credit(with_credit.replace(credit_html,credit_html+credit_html)),
        "wrong physical source Credit lane or owner")
for bad_owner in ("",uid(99)):
    refused(lambda:check_credit(with_credit.replace(selectors[date_route]["owner"],bad_owner)),
            "wrong physical chapter owner")

# Exact approved active links are neither globally allowed nor banned by Credit readback.
approved_credit=copy.deepcopy(credit_307)
approved_credit["children"][0]["children"][0]["children"][11]=node("a",{"href":"https://www.govinfo.gov/app/details/STATUTE-136/STATUTE-136-Pg27"},txt("136 Stat. 27"))
approved_capsule=copy.deepcopy(credit_capsule)
approved_row=approved_capsule["bodies"][date_route]
approved_row["content"][3]=approved_credit
approved_row["approvedRoutes"][date_route]["externalHrefs"]=["https://www.govinfo.gov/app/details/STATUTE-136/STATUTE-136-Pg27"]
approved_html=with_credit.replace(credit_html,markup(approved_credit))
check_credit(approved_html,approved_capsule)
approved_row["approvedRoutes"][date_route]["externalHrefs"]=[]
refused(lambda:check_credit(approved_html,approved_capsule),"unclosed chapter content link")

# Test-only in-memory transport for the exact route Astro container.
if sys.argv[2:] == ["--container-inputs"]:
    print(W({"capsule":pc,"grants":admit_set(entries)}).decode("utf-8"))

if sys.argv[2:] == ["--container-dated-inputs"]:
    dated_capsule,dated_envelope=install_dated(native_heading,"\n",dated_roles,include_capsule=True)
    print(W({"capsule":dated_capsule,"envelope":dated_envelope,"datedRoute":date_route}).decode("utf-8"))

# Explicit maintainer integration only; ordinary pnpm test does not require namespaces.
# python3 -I -S -BO <this fixture> <absolute maintained collector> --actual-private-astro
if sys.argv[2:] == ["--actual-private-astro"]:
    import json
    from pathlib import Path
    import subprocess
    import tempfile

    with tempfile.TemporaryDirectory(prefix="paired-chapter-astro-") as tmp:
        root=Path(tmp)
        inputs={"context":W(pa),"receipt":receipt,"roster":roster_raw,
                "models":W({"schema":"usct.private-chapter-paired-notes-models/v1",
                            "entries":[{"route":route,"model":raw.decode("utf-8")} for route,raw in entries]})}
        for name, raw in inputs.items():
            (root/name).write_bytes(raw)
        scratch=root/"scratch"
        scratch.mkdir(mode=0o700)
        argv=[sys.executable,"-I","-S","-BO",str(Path(sys.argv[1]).resolve()),
              "--capsule-sha256",H(W(pc)),"--context-sha256",H(inputs["context"]),
              "--chapter-context",str(root/"context"),"--scratch-dir",str(scratch),
              "--source-notes-receipt",str(root/"receipt"),"--source-notes-receipt-sha256",H(receipt),
              "--paired-notes-roster",str(root/"roster"),"--paired-notes-models",str(root/"models"),
              "--paired-notes-roster-sha256"]
        wrong=subprocess.run([*argv,"0"*64],input=W(pc),capture_output=True,timeout=55)
        need(wrong.returncode==1 and not wrong.stdout and not list(scratch.iterdir())
             and b"roster byte envelope" in wrong.stderr,"wrong detached pin reached staging")
        result=subprocess.run([*argv,expected_roster],input=W(pc),capture_output=True,timeout=55)
        need(result.returncode==0,result.stderr.decode("utf-8",errors="replace"))
        physical=json.loads(result.stdout)
        need(physical["privateDryOnly"] is True and physical["releaseEligible"] is False
             and physical["completeSite"] is False
             and set(physical["files"])=={path+"index.html" for path in (*routes,BROWSE)},
             "exact private three-page physical Astro readback differs")
