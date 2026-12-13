"""Independently qualify numbered USLM item placement in the rendered reader."""

from __future__ import annotations

import argparse
from collections import Counter
import hashlib
import json
import re
import xml.etree.ElementTree as ET
from pathlib import Path

import uslm_fidelity as base


MARKER = re.compile(r"\([a-zA-Z0-9]+\)")
USLM = "{http://xml.house.gov/schemas/uslm/1.0}"
OPERATIVE_TAGS = {USLM + name for name in base.STRUCTURAL}
INLINE_TAGS = {USLM + name for name in ("ref", "inline", "i", "b", "sup", "sub", "term", "date")}


def numbered_marker(element: ET.Element) -> str:
    numbers = [child for child in element if child.tag == USLM + "num"]
    return base.normalized(base.source_text(numbers[0])) if len(numbers) == 1 else ""


def position(item: ET.Element, section: ET.Element, parents: dict[ET.Element, ET.Element]) -> tuple[str, ...]:
    markers = [numbered_marker(item)]
    parent = parents[item]
    while parent is not section:
        if parent.tag not in OPERATIVE_TAGS:
            return ()
        markers.append(numbered_marker(parent))
        parent = parents[parent]
    return tuple(reversed(markers)) if all(MARKER.fullmatch(label) for label in markers) else ()


def is_inline_leaf(item: ET.Element) -> bool:
    children = list(item)
    if [child.tag for child in children] != [USLM + "num", USLM + "content"]:
        return False
    if (item.text or "").strip() or any((child.tail or "").strip() for child in children):
        return False
    return all(desc.tag in INLINE_TAGS for child in children
               for desc in child.iter() if desc is not child)


def expected_items(section: ET.Element, parents: dict[ET.Element, ET.Element]) -> tuple[list, list]:
    expected, issues = [], []
    for item in section.iter():
        if base.local(item) != "item" or base.in_note(item, parents):
            continue
        path = position(item, section, parents) if item.tag == USLM + "item" else ()
        if not path or not is_inline_leaf(item):
            issues.append({"reason": "unqualified_item_source", "locator": base.source_locator(item, parents)})
            continue
        expected.append((path, base.normalized(base.source_text(item))))
    return expected, issues


def item_issues(section: ET.Element, parents: dict[ET.Element, ET.Element], nodes: list[base.Node],
                id_counts: Counter) -> list[dict]:
    expected, issues = expected_items(section, parents)
    if not expected:
        return issues or [{"reason": "no_operative_item_witness"}]
    expected_paths = {path for path, _ in expected}
    rendered = [(tuple(base.marker_path(node)), node) for node in nodes if node.tag == "li"]
    rendered = [(path, node) for path, node in rendered if path in expected_paths]
    if [path for path, _ in rendered] != [path for path, _ in expected]:
        issues.append({"lane": "operative", "reason": "item_order_or_parent", "expected_count": len(expected),
                       "matched_count": len(rendered)})
        return issues
    for (path, node), (_, expected_text) in zip(rendered, expected, strict=True):
        anchor = node.attrs.get("id")
        if anchor != "subsec-" + "-".join(label[1:-1] for label in path) or id_counts[anchor] != 1:
            issues.append({"lane": "operative", "reason": "item_anchor_identity", "path": list(path)})
        if any(child.tag == "a" and "href" in child.attrs for child in base.walk(node)):
            issues.append({"lane": "operative", "reason": "item_unqualified_link", "path": list(path)})
        if base.normalized(base.page_text(node, omit_nested_lists=True)) != expected_text:
            issues.append({"lane": "operative", "reason": "item_own_text_mismatch", "path": list(path)})
    return issues


def verify(xml: Path, sha256: str, section_id: str, html_path: Path, fragment: bool) -> dict:
    source = base.prepare_source(xml, sha256)
    sections = [n for n in source.document.iter() if n.tag == USLM + "section"
                and n.get("identifier") == section_id]
    if len(sections) != 1:
        raise ValueError("Source section identity is missing or nonunique")
    section = sections[0]
    parents = {child: parent for parent in section.iter() for child in parent}
    html = base.read_bounded(html_path, 16 * 1024 * 1024)
    page = base.PageParser()
    page.feed(html.decode("utf-8"))
    page.close()
    roots = [page.root] if fragment else [n for n in base.walk(page.root)
                                         if n.attrs.get("id") == "current-statute-body"]
    if len(page.stack) != 1 or len(roots) != 1:
        raise ValueError("The rendered statute root is unbalanced, missing or nonunique")
    source_lanes = base.source_lanes(section, parents)
    rendered_lanes, operative_nodes = base.page_lanes(roots[0])
    issues = [issue for lane in source_lanes
              if (issue := base.compare_text(source_lanes[lane], rendered_lanes[lane], lane))]
    id_counts = Counter(n.attrs["id"] for n in base.walk(page.root) if n.attrs.get("id"))
    issues.extend(item_issues(section, parents, operative_nodes, id_counts))
    return {"accepted": not issues, "section": section_id, "source_xml_sha256": source.sha256,
            "scope": "numbered-item-text-order-and-anchors-v1",
            "html_sha256": hashlib.sha256(html).hexdigest(), "issues": issues}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--xml", type=Path, required=True)
    parser.add_argument("--html", type=Path, required=True)
    parser.add_argument("--section", required=True)
    parser.add_argument("--expected-source-sha256", required=True)
    parser.add_argument("--fragment", action="store_true")
    args = parser.parse_args()
    try:
        result = verify(args.xml, args.expected_source_sha256, args.section, args.html, args.fragment)
    except (OSError, ValueError, ET.ParseError, RecursionError) as error:
        print(json.dumps({"accepted": False, "state": "inconclusive", "error": str(error)}))
        return 2
    print(json.dumps(result, ensure_ascii=False, sort_keys=True))
    return 0 if result["accepted"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
