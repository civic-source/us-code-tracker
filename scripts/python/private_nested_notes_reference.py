"""Invented-only reference projection of a closed nested Notes DTO.

No XML parser, source read, Markdown, CSS, route or publication authority.
A future production caller must separately establish source scope/model identity.
"""
import hashlib
import json
import re

MAX_BYTES = 32768
MAX_NODES = 1024
MAX_DEPTH = 16
HEX = re.compile(r"[0-9a-f]{64}")
ID = re.compile(r"id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")
LOCATOR = re.compile(r"/[A-Za-z0-9/_.:-]+")


def need(ok):
    if not ok:
        raise ValueError("private-nested-notes-held")


def wire(x):
    return json.dumps(x, sort_keys=True, separators=(",", ":"), ensure_ascii=False,
                      allow_nan=False).encode("utf-8")


def literal(v, cap=MAX_BYTES):
    need(type(v) is str and 0 < len(v.encode("utf-8")) <= cap)
    need(all(ord(c) in (9, 10, 13) or 32 <= ord(c) <= 0xd7ff
             or 0xe000 <= ord(c) <= 0xfffd or 0x10000 <= ord(c) <= 0x10ffff for c in v))
    return v


def tag(name, children, attrs=None):
    return {"tag": name, "attrs": {} if attrs is None else attrs, "children": children}


def private_nested_notes_reference(raw, expected_sha, expected_scope):
    need(type(raw) is bytes and 0 < len(raw) <= MAX_BYTES)
    need(type(expected_sha) is str and HEX.fullmatch(expected_sha)
         and hashlib.sha256(raw).hexdigest() == expected_sha)
    need(type(expected_scope) is str and HEX.fullmatch(expected_scope))
    def pairs(items):
        result = {}
        for key, value in items:
            need(key not in result)
            result[key] = value
        return result
    model = json.loads(raw.decode("utf-8", errors="strict"), object_pairs_hook=pairs)
    need(type(model) is dict and set(model) == {"schema", "scopeSha256", "root"}
         and model["schema"] == "usct.private-nested-notes-invented/v1"
         and model["scopeSha256"] == expected_scope and wire(model) == raw)
    ids = set()
    identifiers = set()
    count = 0
    def node(n, parent, depth):
        nonlocal count
        count += 1
        need(count <= MAX_NODES and depth <= MAX_DEPTH and type(n) is dict)
        k = n.get("kind")
        need(type(k) is str)
        allowed = {
            None: {"notes"},
            "notes": {"note", "text"},
            "note": {"heading", "p", "quoted-block", "nested-section", "text"},
            "quoted-block": {"p", "nested-section", "text"},
            "nested-section": {"num", "heading", "p", "quoted-block", "nested-section", "text"},
            "heading": {"text", "ref"}, "num": {"text"}, "p": {"text", "ref"},
        }
        need(parent in allowed and k in allowed[parent])
        if k == "text":
            need(set(n) == {"kind", "text"})
            value = literal(n["text"])
            if parent in {"notes", "note", "quoted-block", "nested-section"}:
                need(all(c in " \t\r\n" for c in value))
            return {"text": value}
        if k == "ref":
            need(set(n) == {"kind", "locator", "text"})
            loc = literal(n["locator"], 1024)
            need(LOCATOR.fullmatch(loc))
            return tag("span", [{"text": literal(n["text"])}], {"data-source-locator": loc})
        attrs = {}
        if k in {"notes", "note", "nested-section"}:
            keys = {"kind", "id", "children"} | ({"identifier"} if k == "nested-section" else set())
            need(set(n) == keys)
            ident = literal(n["id"], 38)
            need(ID.fullmatch(ident) and ident not in ids)
            ids.add(ident)
            attrs["data-source-" + ("nested-id" if k == "nested-section" else k + "-id")] = ident
            if k == "nested-section":
                loc = literal(n["identifier"], 1024)
                need(LOCATOR.fullmatch(loc) and loc not in identifiers)
                identifiers.add(loc)
                attrs["data-source-nested-identifier"] = loc
        else:
            need(set(n) == {"kind", "children"})
        children = n["children"]
        need(type(children) is list and 1 <= len(children) <= MAX_NODES - count)
        observed = [node(ch, k, depth + 1) for ch in children]
        if k in {"notes", "note", "quoted-block", "nested-section"}:
            element_children = [ch for ch in children if ch["kind"] != "text"]
            need(bool(element_children))
            if k == "nested-section":
                names = [ch["kind"] for ch in element_children]
                need(names[0] == "num" and names.count("num") == 1
                     and names.count("heading") <= 1
                     and ("heading" not in names or names[1] == "heading"))
            if k == "note":
                names = [ch["kind"] for ch in element_children]
                need(names.count("heading") <= 1 and ("heading" not in names or names[0] == "heading"))
        tags = {"notes": "section", "note": "div", "quoted-block": "div",
                "nested-section": "section", "heading": "h4", "num": "span", "p": "p"}
        if k in {"quoted-block", "num"}:
            attrs["data-source-shape"] = k
        return tag(tags[k], observed, attrs)
    return {"schema": "usct.private-nested-notes-reference-content/v1",
            "content": [node(model["root"], None, 0)], "candidateOnly": True,
            "acquisitionAuthority": False, "censusAuthority": False,
            "roleAuthority": False, "releaseAuthority": False}
