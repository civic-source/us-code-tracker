"""Independent native operative item/subitem scope and strict rendered witness.
No publisher data access on import; explicit aggregate private caller only.
"""
from collections import Counter
from copy import deepcopy
from hashlib import sha256
import re
from uslm_fidelity import (PageParser, Node, VOID_TAGS, walk, local, normalized,
                           source_text, source_locator, source_lanes, page_lanes, page_text,
                           structural_issues)

U = "{http://xml.house.gov/schemas/uslm/1.0}"
SCHEMA = "usct.private-native-deep-items/v1"
ROLES = ("subsection", "paragraph", "subparagraph", "clause", "subclause", "item", "subitem")
DEEP = {"item", "subitem"}
MARKER = re.compile(r"\([A-Za-z0-9]+\)")
MAX_ITEMS = 512


def need(ok):
    if not ok:
        raise ValueError("Reviewed operative deep item held")


def opaque(value, nullable=False):
    return (nullable and value is None or type(value) is str and 0 < len(value.encode("utf-8")) <= 512
            and value.strip() == value)


def source_marker(element):
    nums = [child for child in element if local(child) == "num"]
    need(len(nums) == 1 and nums[0].tag == U + "num" and not len(nums[0]))
    marker = (nums[0].text or "").strip(" \t\r\n")
    need(MARKER.fullmatch(marker))
    return marker


def source_scope(document, section):
    owner = section.get("identifier")
    pid = section.get("id")
    need(section.tag == U + "section" and type(owner) is str
         and re.fullmatch(r"/us/usc/t[1-9][0-9]*/s[0-9]+[A-Za-z]*", owner) and opaque(pid))
    targets = {("id", pid.casefold()), ("identifier", owner.casefold())}
    target_owners = {key: section for key in targets}
    # A status on any element inside this conservative operative profile is
    # outside its authored grammar, including otherwise invisible aliases.
    need(not any(k.rsplit("}", 1)[-1].casefold() == "status"
                 for e in section.iter() for k in e.attrib))
    seen_markers = set()
    found = []
    count = 0

    def visit(parent, path, chain):
        nonlocal count
        for slot, child in enumerate(parent):
            count += 1
            need(count <= 100000 and len(chain) < 64 and slot <= 4095)
            address = path + [slot]
            ancestry = chain + [child]
            role = local(child)
            if role in DEEP:
                # Only operative descendants in the exact native seven-level
                # hierarchy. No Notes, quotedContent, foreign aliases or gaps.
                need(len(ancestry) == (6 if role == "item" else 7)
                     and [e.tag for e in ancestry] == [U + tag for tag in ROLES[:len(ancestry)]])
                need(all(not any(k.rsplit("}", 1)[-1].casefold() in {"id", "identifier"} and k not in {"id", "identifier"}
                                 for k in e.attrib) for e in [section, *ancestry]))
                markers = [source_marker(e) for e in ancestry]
                need(re.fullmatch(r"\([a-z]{2}\)" if role == "item" else r"\([A-Z]{2}\)", markers[-1]))
                key = tuple(markers)
                node_id, identifier = child.get("id"), child.get("identifier")
                need(opaque(node_id, True) and opaque(identifier, True) and key not in seen_markers and len(found) < MAX_ITEMS)
                seen_markers.add(key)
                for ancestor in ancestry:
                    for field in ("id", "identifier"):
                        value = ancestor.get(field)
                        if value is not None:
                            need(opaque(value))
                            alias = (field, value.casefold())
                            need(alias not in target_owners or target_owners[alias] is ancestor)
                            targets.add(alias)
                            target_owners[alias] = ancestor
                found.append((child, dict(role=role, path=address, markers=markers, publisherId=node_id, identifier=identifier)))
            visit(child, address, ancestry)

    visit(section, [], [])
    need(bool(found))
    # No ambiguous publisher ID/shadow alias across the full already pinned member,
    # including unsupported, nested, foreign and editorial nodes.
    counts = Counter()
    for element in document.iter():
        for k, v in element.attrib.items():
            key = (k.rsplit("}", 1)[-1].casefold(), v.strip(" \t\r\n").casefold())
            if key in targets:
                counts[key] += 1
    need(all(counts[key] == 1 for key in targets))
    return dict(schema=SCHEMA, ownerIdentifier=owner, publisherId=pid,
                items=[r for _, r in found]), found


def observe_deep_items(document, section):
    return source_scope(document, section)[0]


class StrictDeepParser(PageParser):
    def handle_starttag(self, tag, attrs):
        names = [name.casefold() for name, _ in attrs]
        need(len(names) == len(set(names)))
        super().handle_starttag(tag, attrs)

    def handle_startendtag(self, tag, attrs):
        need(tag in VOID_TAGS)
        self.handle_starttag(tag, attrs)


def direct_marker(li):
    parts = [c for c in li.children if not isinstance(c, str) or c.strip()]
    if not parts:
        return None
    first = parts[0]
    if isinstance(first, Node) and first.tag == "p":
        p = [c for c in first.children if not isinstance(c, str) or c.strip()]
        first = p[0] if p else None
    if not isinstance(first, Node) or first.tag != "strong" or first.attrs or any(not isinstance(c, str) for c in first.children):
        return None
    value = "".join(first.children)
    return value if MARKER.fullmatch(value) else None


def strict_marker_path(li):
    markers = []
    current = li
    while current is not None and current.tag == "li":
        need(not {"style", "hidden", "aria-hidden", "inert"}.intersection(current.attrs))
        marker = direct_marker(current)
        if marker is None:
            return None
        markers.append(marker)
        parent = current.parent
        need(parent is not None and parent.tag in {"ul", "ol"}
             and not {"style", "hidden", "aria-hidden", "inert"}.intersection(parent.attrs))
        current = parent.parent
    return list(reversed(markers))


def depth_of(li):
    depth = 0
    cursor = li
    while cursor is not None:
        depth += cursor.tag == "li"
        cursor = cursor.parent
    return depth


def own_source_text(element):
    text = element.text or ""
    for child in element:
        if local(child) not in DEEP:
            text += source_text(child)
        text += child.tail or ""
    return normalized(text)


def verify_reviewed_deep_items(source, section_id, html, fragment):
    section = source.section(section_id)
    plan, found = source_scope(source.document, section)
    need(type(html) is bytes and 0 < len(html) <= 16 * 1024 ** 2)
    parser = StrictDeepParser()
    parser.feed(html.decode("utf-8", "strict"))
    parser.close()
    roots = [parser.root] if fragment else [n for n in walk(parser.root) if n.attrs.get("id") == "current-statute-body"]
    need(len(parser.stack) == 1 and len(roots) == 1)
    root = roots[0]
    parents = {c: p for p in section.iter() for c in p}
    expected = source_lanes(section, parents)
    rendered, nodes = page_lanes(root)
    need(expected == rendered)
    leaves = [n for n in nodes if n.tag == "li" and depth_of(n) >= 6]
    need(len(leaves) == len(found))
    for (element, scope), li in zip(found, leaves, strict=True):
        ancestor = li
        while ancestor is not None:
            need(not {"style", "hidden", "aria-hidden", "inert"}.intersection(ancestor.attrs)
                 and ancestor.tag not in {"template", "script", "style", "head", "details", "dialog", "noscript"})
            ancestor = ancestor.parent
        for descendant in walk(li):
            need(not {"style", "hidden", "aria-hidden", "inert"}.intersection(descendant.attrs)
                 and descendant.tag not in {"template", "script", "style", "head", "details", "dialog", "noscript"})
        need(strict_marker_path(li) == scope["markers"] and depth_of(li) == len(scope["markers"])
             and normalized(page_text(li, True)) == own_source_text(element))
    # Existing complete heading/continuation and ordinary marker-count oracle
    # on an independent ET copy: locally map only the already checked deep
    # tags to the existing structural role. All original marker paths and
    # order are retained, while the original member is never modified.
    copied = deepcopy(section)
    for _, scope in found:
        node = copied
        for slot in scope["path"]:
            node = node[slot]
        need(node.tag == U + scope["role"])
        node.tag = U + "subclause"
    copy_parents = {c: p for p in copied.iter() for c in p}
    need(not structural_issues(copied, copy_parents, nodes))
    return plan, found, structural_issues(section, parents, nodes)


def qualify_reviewed_deep_items(source, section_id, html, fragment, result):
    """Only private aggregate opt-in after ordinary witness, no issue erasure
    without exact original-source lanes and all seven-level DOM placements.
    Mixed unknowns and unrelated roles stay held.
    """
    if sha256(html).hexdigest() != result["html_sha256"] or result["source_xml_sha256"] != source.sha256 or result["section"] != section_id or result["html_kind"] != ("renderer_fragment" if fragment else "statute_page") or result["scope"] != "text-lanes-and-list-placement-v1":
        raise ValueError("Deep item HTML/source differs from original witness")
    try:
        _, found, original_structure_issues = verify_reviewed_deep_items(source, section_id, html, fragment)
    except (ValueError, UnicodeError):
        return result
    section = source.section(section_id)
    parents = {c: p for p in section.iter() for c in p}
    known = [dict(element=local(element), locator=source_locator(element, parents),
                  text=normalized(source_text(element))[:100]) for element, _ in found]
    unknowns = result["unknown_elements"]
    matched = [u for u in unknowns if u in known]
    if matched != known or len(known) != len(matched):
        return result
    remaining = [u for u in unknowns if u not in known]
    unknown_issue = {"reason": "unclassified_source_elements", "count": len(unknowns)}
    if result["issues"].count(unknown_issue) != 1:
        return result
    issues = list(result["issues"])
    # Recomputed original structure issues can be retired only when the exact
    # full structure passes with the verified new native levels. Unrelated
    # issues are never removed.
    for issue in original_structure_issues:
        if issue not in issues:
            return result
        issues.remove(issue)
    at = issues.index(unknown_issue)
    issues.pop(at)
    if remaining:
        issues.insert(at, {"reason": "unclassified_source_elements", "count": len(remaining)})
    return {**result, "unknown_elements": remaining, "issues": issues, "accepted": not issues}


def exclusive_deep_items(source, section):
    """Independent source-only eligibility, conservative exclusive repair."""
    need(not any(k.rsplit('}',1)[-1].casefold() == 'status' for k in section.attrib))
    need(not any(local(n) in {"table", "signature", "quotedContent"} or n.get("class") == "footnoteRef" or (local(n)=="note" and n.get("type")=="footnote") for n in section.iter()))
    need(not any("_" in (n.text or "") or "_" in (n.tail or "") for n in section.iter()))
    parents = {child: parent for parent in source.document.iter() for child in parent}
    ancestor = parents.get(section)
    while ancestor is not None and ancestor.tag != U + "title":
        need(ancestor.tag in {U + name for name in ("chapter","subchapter","part","subpart","division","subtitle")})
        ancestor = parents.get(ancestor)
    need(ancestor is not None and parents.get(ancestor) is not None and parents[ancestor].tag == U + "main" and parents.get(parents[ancestor]) is source.document)
    plan = observe_deep_items(source.document, section)
    return plan


def inventory_deep_items(source, inventory):
    for row in inventory["records"]:
        if row["identityState"] != "canonical_single" or any(k in row for k in ("footnote","notesTables","nativeSubdivision","operativeBlank","paragraphPlain")):
            continue
        try:
            section = source.section(row["identifier"])
            if not any(local(n) in DEEP for n in section.iter()):
                continue
            row["deepItems"] = exclusive_deep_items(source, section)
        except (ValueError, RecursionError):
            continue
