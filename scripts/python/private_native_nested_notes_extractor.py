"""Candidate-only closed native ET extraction to the independently authored
nested Notes reference DTO. No source I/O, rendering, or admission.
Caller must bind exact source/edition/owner/scope to independent inventory.
The explicit narrow profile does not infer the publisher's unsupported forms.
"""
from collections import Counter
import hashlib
import re
from uslm_fidelity_inventory import U, SUBDIVISION_CONTAINERS
from private_nested_notes_reference import (
    MAX_BYTES, MAX_NODES, MAX_DEPTH, HEX, ID, LOCATOR, literal, wire, need,
    private_nested_notes_reference,
)

MAX_DOCUMENT_NODES = 1_000_000
MAX_DOCUMENT_DEPTH = 128
XML_WS = " \t\r\n"
OWNER = re.compile(r"/us/usc/t([1-9][0-9]*[a-z]?)/s[1-9][0-9]*[A-Za-z]*")
TAGS = {
    "notes": ("notes", {"id"}),
    "note": ("note", {"id"}),
    "quotedContent": ("quoted-block", set()),
    "section": ("nested-section", {"id", "identifier"}),
    "num": ("num", set()),
    "heading": ("heading", set()),
    "p": ("p", set()),
    "ref": ("ref", {"href"}),
}

def extract_native_nested_notes(source, *, source_sha256, owner_identifier,
                                owner_id, notes_id, scope_sha256, chapter_identifier=None):
    """Return exact canonical candidate DTO bytes, not expected evidence.

    Only direct native notes of a prepared top-level native section are
    eligible. The root wrapper tail is outside this lane and must be XML
    whitespace. No topics/styles/roles/aliases are silently normalized.
    """
    need(type(source_sha256) is str and HEX.fullmatch(source_sha256)
         and source.sha256 == source_sha256)
    need(type(scope_sha256) is str and HEX.fullmatch(scope_sha256))
    match = OWNER.fullmatch(owner_identifier) if type(owner_identifier) is str else None
    need(match and type(owner_id) is str and ID.fullmatch(owner_id)
         and type(notes_id) is str and ID.fullmatch(notes_id))
    owner = source.section(owner_identifier, publisher_id=owner_id)
    need(owner.tag == U + "section" and owner.get("identifier") == owner_identifier
         and owner.get("id") == owner_id)
    # Fold local aliases on the actual selected owner; do not accept namespace
    # prefix stripping, wrong case, or multiple aliases.
    def relevant(e):
        for key, value in e.attrib.items():
            name = key.rsplit("}", 1)[-1].casefold()
            if name in {"id", "identifier"}:
                yield key, name, value
    def exact_aliases(e):
        need(all(key == name for key, name, _ in relevant(e)))
    exact_aliases(owner)
    wrappers = [e for e in owner if isinstance(e.tag, str)
                and e.tag.rsplit("}", 1)[-1].casefold() == "notes"]
    need(len(wrappers) == 1 and wrappers[0].tag == U + "notes")
    root = wrappers[0]
    need(root.get("id") == notes_id and all(c in XML_WS for c in (root.tail or "")))

    count = 0
    text_bytes = 0
    ids = {owner_id.casefold(): owner}
    identifiers = {owner_identifier.casefold(): owner}
    def tick(depth):
        nonlocal count
        count += 1
        need(count <= MAX_NODES and depth <= MAX_DEPTH)
    def text_node(value, depth):
        nonlocal text_bytes
        if value is None or value == "":
            return []
        tick(depth)
        need(type(value) is str and len(value) <= MAX_BYTES)
        value = literal(value)
        text_bytes += len(value.encode("utf-8"))
        need(text_bytes <= MAX_BYTES)
        return [{"kind": "text", "text": value}]
    def identity_token(e, attr, domain, pattern, cap):
        value = literal(e.get(attr), cap)
        folded = value.strip(XML_WS).casefold()
        need(pattern.fullmatch(value) and folded not in domain)
        domain[folded] = e
        return value
    def project(e, depth):
        tick(depth)
        need(type(e.tag) is str and e.tag.startswith(U))
        name = e.tag[len(U):]
        need(name in TAGS)
        kind, attrs = TAGS[name]
        need(set(e.attrib) == attrs and len(e) <= MAX_NODES - count)
        if kind == "ref":
            need(len(e) == 0)
            loc = literal(e.get("href"), 1024)
            need(LOCATOR.fullmatch(loc))
            value = literal(e.text)
            # Ref text is represented as one DTO node (not a child text node).
            nonlocal text_bytes
            text_bytes += len(value.encode("utf-8"))
            need(text_bytes <= MAX_BYTES)
            return {"kind": "ref", "locator": loc, "text": value}
        out = {"kind": kind}
        if "id" in attrs:
            out["id"] = identity_token(e, "id", ids, ID, 38)
        if "identifier" in attrs:
            out["identifier"] = identity_token(e, "identifier", identifiers, LOCATOR, 1024)
        children = text_node(e.text, depth + 1)
        for child in e:
            children.append(project(child, depth + 1))
            children.extend(text_node(child.tail, depth + 1))
        out["children"] = children
        return out
    model = {"schema": "usct.private-nested-notes-invented/v1",
             "scopeSha256": scope_sha256, "root": project(root, 0)}
    raw = wire(model)
    need(len(raw) <= MAX_BYTES)
    # Reuse the reference grammar as a shape-only check. This local hash is
    # not an independent expected pin; no witness or grant is returned.
    private_nested_notes_reference(raw, hashlib.sha256(raw).hexdigest(), scope_sha256)

    # First bind the actual selected native chain without storing the document
    # parent map. A second bounded walk compares every selected/ancestor
    # literal id and identifier against all folded aliases in the same member.
    ancestry = None
    visited = 0
    path = []
    stack = [(source.document, iter(()), False)]
    while stack:
        e, children, entered = stack[-1]
        if not entered:
            path.append(e)
            visited += 1
            need(visited <= MAX_DOCUMENT_NODES and len(path) <= MAX_DOCUMENT_DEPTH)
            if e is owner:
                need(ancestry is None)
                ancestry = path[:-1]
            stack[-1] = (e, iter(e), True)
        else:
            child = next(children, None)
            if child is None:
                path.pop()
                stack.pop()
            else:
                stack.append((child, iter(()), False))
    canonical_title = "/us/usc/t"+match.group(1)
    need(ancestry is not None and len(ancestry) >= 4
         and [n.tag for n in ancestry[:3]] == [U+"uscDoc", U+"main", U+"title"]
         and ancestry[2].get("identifier") == canonical_title
         and all(n.tag in SUBDIVISION_CONTAINERS - {U+"subdivision"} for n in ancestry[3:]))
    chapters = [n for n in ancestry[3:] if n.tag == U+"chapter"]
    need(len(chapters) == 1)
    actual_chapter = chapters[0].get("identifier")
    need(type(actual_chapter) is str and re.fullmatch(
        re.escape(canonical_title)+r"/(?:[A-Za-z0-9-]+/)*ch[A-Za-z0-9-]+", actual_chapter))
    if chapter_identifier is not None:
        need(type(chapter_identifier) is str and chapter_identifier == actual_chapter)
    targets = {(name, value): [e] for name, domain in (("id", ids), ("identifier", identifiers))
               for value, e in domain.items()}
    for e in ancestry:
        exact_aliases(e)
        for name in ("id", "identifier"):
            value = e.get(name)
            if value is None:
                continue
            need(type(value) is str and 0 < len(value) <= 512
                 and len(value.encode("utf-8")) <= 512 and value.strip() == value)
            key = (name, value.casefold())
            owners = targets.setdefault(key, [])
            # The only canonical duplicate is the literal document root/title
            # identifier pair (same native title, no folded or foreign alias).
            if owners:
                need(key == ("identifier", canonical_title.casefold())
                     and value == canonical_title and owners == [source.document]
                     and e is ancestry[2] and source.document.get("identifier") == canonical_title)
            owners.append(e)
    counts = Counter()
    visited = 0
    for e in source.document.iter():
        visited += 1
        need(visited <= MAX_DOCUMENT_NODES)
        for key, name, value in relevant(e):
            need(type(value) is str)
            target_key = (name, value.strip(XML_WS).casefold())
            allowed = targets.get(target_key)
            if allowed is not None:
                need(key == name and any(e is target for target in allowed))
                counts[target_key] += 1
    need(all(counts[key] == len(allowed) for key, allowed in targets.items()))
    return raw
