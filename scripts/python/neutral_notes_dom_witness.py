"""Independent private neutral Notes AST to parsed HTML witness; no data or publication authority."""
from datetime import date
from hashlib import sha256
from html.parser import HTMLParser
import json
import re

AST_CAP = 32 * 1024
HTML_CAP = 256 * 1024
XML_SPACE = " \t\r\n"
ID = re.compile(r"id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")
HEX = re.compile(r"[0-9a-f]{64}")
SCHEMA = "usct.private-neutral-notes-ast/v1"
ROOT_ID = "private-neutral-notes-root"
TITLE = "Private neutral Notes witness"
FLAGS = dict(censusAuthority=False, roleAuthority=False, routeAuthority=False,
             searchAuthority=False, releaseAuthority=False)
BINDING = {"member","edition","memberSha256","owner","identifier","ownerOrdinal",
           "frameSha256","scopeSha256","wrapperSlot"}


def need(ok):
    if not ok:
        raise ValueError("private-neutral-notes-dom-held")


def digest(raw):
    return sha256(raw).hexdigest()


def canon(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",",":"), allow_nan=False).encode()


def exact(value, keys):
    need(type(value) is dict and set(value) == set(keys))


def string(value, cap=AST_CAP, nonblank=False):
    need(type(value) is str and len(value) <= cap and
         all(c in XML_SPACE or 0x20 <= ord(c) <= 0xd7ff or 0xe000 <= ord(c) <= 0xfffd
             or 0x10000 <= ord(c) <= 0x10ffff for c in value) and
         len(value.encode("utf-8")) <= cap and (not nonblank or bool(value.strip(XML_SPACE))))
    return value


def whitespace(value):
    value = string(value)
    need(not value.strip(XML_SPACE))
    return value


def node(tag, attrs=None, children=()):
    return [tag, dict(attrs or {}), list(children)]


def add(children, value):
    # HTML parsers may coalesce adjacent character data; preserve exact joined text.
    if type(value) is str:
        if value:
            if children and type(children[-1]) is str:
                children[-1] += value
            else:
                children.append(value)
    else:
        children.append(value)


def native_id(value, used):
    need(type(value) is str and ID.fullmatch(value) and value not in used)
    used.add(value)
    return value


def expected_root(ast_raw, ast_bytes, ast_sha256, binding):
    need(type(ast_bytes) is int and 0 < ast_bytes <= AST_CAP and type(ast_raw) is bytes
         and len(ast_raw) == ast_bytes and type(ast_sha256) is str and HEX.fullmatch(ast_sha256)
         and digest(ast_raw) == ast_sha256)
    exact(binding, BINDING)
    ast = json.loads(ast_raw)
    exact(ast, BINDING | {"schema", "wrapper"})
    need(ast["schema"] == SCHEMA and canon(ast) == ast_raw and all(ast[k] == binding[k] for k in BINDING))
    need(type(ast["member"]) is str and re.fullmatch(r"usc(?:0[1-9]|[1-9][0-9])\.xml",ast["member"])
         and type(ast["edition"]) is str and re.fullmatch(r"Online@[1-9][0-9]{0,2}-[1-9][0-9]{0,4}(?:not[1-9][0-9]{0,4})?",ast["edition"])
         and all(type(ast[k]) is str and HEX.fullmatch(ast[k]) for k in ("memberSha256","frameSha256","scopeSha256"))
         and type(ast["ownerOrdinal"]) is int and 0 <= ast["ownerOrdinal"] < 250000
         and type(ast["wrapperSlot"]) is int and 0 <= ast["wrapperSlot"] < 64
         and type(binding["ownerOrdinal"]) is int and type(binding["wrapperSlot"]) is int)
    title = str(int(ast["member"][3:5]))
    need(type(ast["identifier"]) is str and len(ast["identifier"]) <= 240
         and re.fullmatch(r"/us/usc/t"+title+r"/s[1-9][0-9]*[a-z]?",ast["identifier"]))
    ids = set()
    native_id(ast["owner"], ids)
    wrapper = ast["wrapper"]
    exact(wrapper, {"id","type","leadingWhitespace","notes","followingWhitespace"})
    wid = native_id(wrapper["id"], ids)
    need(wrapper["type"] == "uscNote" and type(wrapper["notes"]) is list and 1 <= len(wrapper["notes"]) <= 32)
    whole = []
    add(whole, whitespace(wrapper["leadingWhitespace"]))
    count = 1
    for item in wrapper["notes"]:
        exact(item, {"id","topic","style","role","leadingWhitespace","heading","paragraphs","followingWhitespace"})
        uid = native_id(item["id"], ids)
        topic = string(item["topic"],512,True)
        need(len(topic) <= 128 and item["style"] in ("-uslm-lc:I74","-uslm-lc:I86")
             and item["role"] in (None,"crossHeading"))
        cross = item["role"] == "crossHeading"
        need(not cross or item["style"] == "-uslm-lc:I74")
        h = item["heading"]
        exact(h, {"class","body","leadingWhitespace","innerTrailingWhitespace","followingWhitespace"})
        exact(h["body"], {"kind","text"})
        hs = []
        if cross:
            need(h["class"] == "centered" and h["body"]["kind"] == "strong")
            add(hs, whitespace(h["leadingWhitespace"]))
            add(hs, node("strong",children=[string(h["body"]["text"],nonblank=True)]))
            add(hs, whitespace(h["innerTrailingWhitespace"]))
        else:
            need(h["class"] == "centered smallCaps" and h["body"]["kind"] == "text"
                 and h["leadingWhitespace"] == h["innerTrailingWhitespace"] == "")
            add(hs, string(h["body"]["text"],nonblank=True))
        parts = []
        add(parts, whitespace(item["leadingWhitespace"]))
        add(parts, node("h3" if cross else "h4", children=hs))
        add(parts, whitespace(h["followingWhitespace"]))
        ps = item["paragraphs"]
        need(type(ps) is list and ((cross and len(ps)==0) or (not cross and 1<=len(ps)<=32)))
        count += 2 + len(ps) + int(cross)
        need(count <= 1024)
        for p in ps:
            exact(p, {"class","style","atoms","followingWhitespace"})
            need(p["class"] == "indent0" and p["style"] == "-uslm-lc:I21"
                 and type(p["atoms"]) is list and 1 <= len(p["atoms"]) <= 256)
            count += len(p["atoms"])
            need(count <= 1024)
            atoms = []
            nonempty = False
            for a in p["atoms"]:
                need(type(a) is dict and a.get("kind") in ("text","date","ref"))
                if a["kind"] == "text":
                    exact(a, {"kind","text"})
                    t = string(a["text"])
                    need(bool(t))
                    nonempty = nonempty or bool(t.strip(XML_SPACE))
                    add(atoms,t)
                elif a["kind"] == "date":
                    exact(a, {"kind","iso","text"})
                    iso = string(a["iso"],10,True)
                    need(re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}",iso))
                    date.fromisoformat(iso)
                    add(atoms,node("time",{"datetime":iso},[string(a["text"],nonblank=True)]))
                    nonempty = True
                else:
                    exact(a, {"kind","locator","text"})
                    # Literal inert attribute, never a navigation target or fetch.
                    locator = string(a["locator"],1024,True)
                    add(atoms,node("span",{"data-source-locator":locator},[string(a["text"],nonblank=True)]))
                    nonempty = True
            need(nonempty)
            add(parts,node("p",children=atoms))
            add(parts,whitespace(p["followingWhitespace"]))
        add(whole,node("div",{"data-source-note-id":uid},parts))
        add(whole,whitespace(item["followingWhitespace"]))
    contents = [node("section",{"data-source-notes-id":wid},whole)]
    add(contents,whitespace(wrapper["followingWhitespace"]))
    return node("main",{"id":ROOT_ID},contents)


class Parsed(HTMLParser):
    """Small exact grammar; no browser error repair or unknown active elements."""
    VOID = {"meta"}
    TAGS = {"html","head","body","meta","title","main","section","div","h3","h4","strong","p","time","span"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.roots = []
        self.stack = []
        self.seen_doctype = False
        self.nodes = 0

    def handle_decl(self, decl):
        need(not self.seen_doctype and not self.roots and not self.stack and decl.lower() == "doctype html")
        self.seen_doctype = True

    def handle_starttag(self, tag, attrs):
        self.nodes += 1
        need(self.seen_doctype and tag in self.TAGS and self.nodes <= 4096 and len(self.stack) < 12
             and len(attrs) <= 4 and all(type(k) is str and type(v) is str for k,v in attrs)
             and len(dict(attrs)) == len(attrs))
        value = node(tag,attrs)
        if self.stack:
            add(self.stack[-1][2],value)
        else:
            need(not self.roots and tag == "html")
            self.roots.append(value)
        if tag not in self.VOID:
            self.stack.append(value)

    def handle_startendtag(self, tag, attrs):
        need(tag in self.VOID)
        self.handle_starttag(tag,attrs)

    def handle_endtag(self, tag):
        need(self.stack and self.stack[-1][0] == tag)
        self.stack.pop()

    def handle_data(self, data):
        string(data,HTML_CAP)
        if not self.stack:
            whitespace(data)
        else:
            add(self.stack[-1][2],data)

    def handle_comment(self, data):
        need(False)

    def handle_pi(self, data):
        need(False)

    def unknown_decl(self, data):
        need(False)


def direct_blocks(children):
    # Outside the private root only, allow inter-element formatting whitespace.
    result=[]
    for c in children:
        if type(c) is str:
            whitespace(c)
        else:
            result.append(c)
    return result


def verify_neutral_notes_dom(ast_raw, ast_bytes, ast_sha256, binding, html_raw):
    expected = expected_root(ast_raw,ast_bytes,ast_sha256,binding)
    need(type(html_raw) is bytes and 0 < len(html_raw) <= HTML_CAP)
    parser = Parsed()
    parser.feed(html_raw.decode("utf-8","strict"))
    parser.close()
    need(parser.seen_doctype and not parser.stack and len(parser.roots)==1)
    html = parser.roots[0]
    need(html[:2] == ["html",{"lang":"en"}])
    parts = direct_blocks(html[2])
    need(len(parts)==2 and parts[0][:2]==["head",{}] and parts[1][:2]==["body",{}])
    head = direct_blocks(parts[0][2])
    need(head == [node("meta",{"charset":"utf-8"}),node("meta",{"name":"robots","content":"noindex,nofollow"}),
                  node("title",children=[TITLE])])
    body = direct_blocks(parts[1][2])
    need(body == [expected])
    return dict(schema="usct.private-neutral-notes-dom-receipt/v1",astSha256=ast_sha256,astBytes=ast_bytes,
                htmlSha256=digest(html_raw),htmlBytes=len(html_raw),ownerOrdinal=binding["ownerOrdinal"],
                scopeSha256=binding["scopeSha256"],notesDOMVerified=True,fullBodyDOMVerified=False,**FLAGS)
