"""Private HTML readback for three detached source paragraphs, not a statute or complete Note."""
from html.parser import HTMLParser
from hashlib import sha256
import json
from pathlib import Path
import sys

def need(ok, message):
    if not ok:
        raise ValueError(message)

need(len(sys.argv) == 2, "wrong fragment test invocation")
with Path(sys.argv[1]).open("rb") as fixture:
    raw_oracle = fixture.read(2334)
need(len(raw_oracle) == 2333 and sha256(raw_oracle).hexdigest() ==
    "29bbcf5d2fadfc44a790f2bd78d75a59a01215d8dc34da7f9937333b88105403",
    "wrong independent paragraph oracle")
oracle = json.loads(raw_oracle)
need(oracle["scope"] == "private-source-fragment-oracle-only" and
    oracle["typedAdmission"] is False and oracle["releaseEligible"] is False and
    len(oracle["expected"]) == 3 and oracle["readback"]["activeLinks"] == 0,
    "wrong independent paragraph oracle scope")
source_slots = [[5, 1, 10], [5, 1, 29], [5, 1, 36]]
want = []
for slot, paragraph in zip(source_slots, oracle["expected"], strict=True):
    need(paragraph["paragraphSlot"] == slot and paragraph["sourceOuterTail"] == "\n",
        "wrong independent native paragraph slot")
    want.append(("start", "p", {}))
    for atom in paragraph["atoms"]:
        if atom["kind"] == "text":
            want.append(("text", atom["text"]))
        else:
            need(atom["kind"] == "inert-locator", "unexpected independent paragraph atom")
            want.extend([("start", "span", {"data-source-locator": atom["locator"]}),
                         ("text", atom["text"]), ("end", "span")])
    want.append(("end", "p"))
need(sum(row[0:2] == ("start", "span") for row in want) == 5, "wrong independent span census")

class Fragment(HTMLParser):
    # Only the fixed nonserving wrapper used by this fixture test.
    scopes = {"html": (), "head": ("html",), "meta": ("html", "head"),
              "body": ("html",), "main": ("html", "body"),
              "p": ("html", "body", "main"), "span": ("html", "body", "main", "p")}
    attrs = {"html": {"lang": "en"}, "head": {}, "body": {},
             "main": {"id": "appendix-ref-fragment"}, "p": {}}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack = []
        self.document = []
        self.events = []
        self.doctype = False

    def handle_decl(self, decl):
        need(not self.stack and not self.document and not self.doctype and decl.lower() == "doctype html",
             "unexpected fragment declaration")
        self.doctype = True

    def handle_starttag(self, tag, pairs):
        fields = dict(pairs)
        need(not any(k == "href" or k == "src" or k.startswith(("on", "data-pagefind", "data-publisher"))
                     for k in fields) and tag not in {"a", "script", "style", "link", "nav", "article"},
             "unexpected active fragment surface")
        need(self.doctype and len(fields) == len(pairs) and tag in self.scopes and
             tuple(self.stack) == self.scopes[tag], "unexpected fragment element")
        if tag == "meta":
            need(fields in ({"charset": "utf-8"}, {"name": "robots", "content": "noindex,nofollow"}),
                 "unexpected fragment metadata")
            self.document.append(("meta", fields))
            return
        if tag == "span":
            need(set(fields) == {"data-source-locator"} and type(fields["data-source-locator"]) is str,
                 "unexpected inert span attributes")
        else:
            need(fields == self.attrs[tag], "unexpected fragment attributes")
        if tag in {"p", "span"}:
            self.events.append(("start", tag, fields))
        else:
            self.document.append((tag, fields))
        self.stack.append(tag)

    def handle_startendtag(self, tag, attrs):
        need(tag == "meta", "unexpected self-closing fragment element")
        self.handle_starttag(tag, attrs)

    def handle_endtag(self, tag):
        need(self.stack and self.stack[-1] == tag, "unbalanced fragment element")
        self.stack.pop()
        if tag in {"p", "span"}:
            self.events.append(("end", tag))

    def handle_data(self, value):
        if self.stack and self.stack[-1] in {"p", "span"}:
            if self.events and self.events[-1][0] == "text":
                self.events[-1] = ("text", self.events[-1][1] + value)
            else:
                self.events.append(("text", value))
        else:
            need(not value.strip(" \t\r\n\f"), "unexpected text outside fixture paragraphs")

    def handle_comment(self, data):
        raise ValueError("unexpected fragment comment")

    def handle_pi(self, data):
        raise ValueError("unexpected fragment instruction")

    def unknown_decl(self, data):
        raise ValueError("unexpected fragment declaration")

raw = sys.stdin.buffer.read(16385)
need(0 < len(raw) <= 16384 and raw.lower().startswith(b"<!doctype html>"), "wrong raw fragment envelope")
page = Fragment()
page.feed(raw.decode("utf-8", "strict"))
page.close()
need(not page.stack and page.doctype and page.document == [
    ("html", {"lang": "en"}), ("head", {}), ("meta", {"charset": "utf-8"}),
    ("meta", {"name": "robots", "content": "noindex,nofollow"}), ("body", {}),
    ("main", {"id": "appendix-ref-fragment"}),
], "unexpected complete fixture shell")
need(page.events == want, "decoded inert fragment sequence differs")
print("three detached source paragraphs; five exact inert refs; no owner, search or release")
