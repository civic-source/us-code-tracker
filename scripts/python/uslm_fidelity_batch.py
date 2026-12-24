"""Bounded public batches reuse the standalone oracle's prepared source and rules."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
from pathlib import Path
import sys
import xml.etree.ElementTree as ET

from uslm_fidelity import (SOURCE_KNOWN, local, normalized, prepare_source, read_bounded,
                           source_locator, source_text, verify_prepared)
from uslm_fidelity_inventory import source_inventory
from uslm_fidelity_deep_items import inventory_deep_items, exclusive_deep_items, qualify_reviewed_deep_items
from uslm_fidelity_operative_blanks import inventory_operative_blanks
from uslm_fidelity_notes_tables import observe_notes_tables, table_alias_counts, qualify_reviewed_notes_tables
from uslm_fidelity_footnotes import derive_single_pair, verify_single_pair_html, pair_alias_counts


def require_regular(path: Path) -> None:
    info = path.lstat()
    if path.is_symlink() or not path.is_file() or info.st_nlink != 1:
        raise ValueError("Batch transport must use regular single-link files")


def transport_html(directory: Path, relative: str) -> Path:
    current = directory
    for part in [None] + relative.split("/")[:-1]:
        if part is not None:
            current = current / part
        info = current.lstat()
        if current.is_symlink() or not current.is_dir() or info.st_uid != os.getuid() or info.st_mode & 0o022:
            raise ValueError("Batch HTML ancestry must remain in its owned transport directory")
    path = current / relative.split("/")[-1]
    require_regular(path)
    return path


def editorial_signature_unknown(source,section):
    """Independent native signature role observation, no rendering authority."""
    ns = "{http://xml.house.gov/schemas/uslm/1.0}"
    if section.tag != ns + "section":
        return None
    parents = {child: parent for parent in section.iter() for child in parent}
    signatures = [node for node in section.iter() if local(node) == "signature"]
    if len(signatures) != 1 or signatures[0].tag != ns + "signature":
        return None
    signature = signatures[0]
    note = parents.get(signature)
    wrapper = parents.get(note) if note is not None else None
    if (note is None or note.tag != ns + "note" or wrapper is None or wrapper.tag != ns + "notes"
            or parents.get(wrapper) is not section
            or len([node for node in section if local(node) == "notes"]) != 1
            or set(note.attrib) != {"id", "style", "topic"}
            or note.get("style") != "-uslm-lc:I86" or note.get("topic") != "executiveOrder"):
        return None
    identity = note.get("id", "")
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,96}", identity):
        return None
    matches = sum(1 for element in source.document.iter() for key, value in element.attrib.items()
                  if key.rsplit("}", 1)[-1].casefold() == "id"
                  and value.strip(" \t\r\n").casefold() == identity.casefold())
    if matches != 1 or signature.attrib or len(signature) != 1:
        return None
    name = signature[0]
    if (name.tag != ns + "name" or name.attrib or len(name)
            or any((text or "").strip(" \t\r\n") for text in (signature.text, signature.tail, name.tail))
            or not normalized(name.text or "") or re.search(r"[<>\[\]*_`\\]", name.text or "")):
        return None
    # Observe the exact unknown inventory for these two nodes. Only the later
    # original-source/DOM witness can remove its corresponding issue; this
    # inventory helper does not confer acceptance.
    unknown_nodes = [node for node in section.iter()
                     if local(node) not in SOURCE_KNOWN and normalized(source_text(node))]
    if unknown_nodes != [signature, name]:
        return None
    expected_unknown = [{"element": local(node), "locator": source_locator(node, parents),
                         "text": normalized(source_text(node))[:100]} for node in unknown_nodes]
    return expected_unknown


def qualify_aggregate_editorial_signature(source, section_id: str, result: dict) -> dict:
    """Remove only the exact independently observed signature unknown role."""
    expected_unknown=editorial_signature_unknown(source,source.section(section_id))
    if expected_unknown is None:return result
    if result["unknown_elements"] != expected_unknown:
        return result
    target = {"reason": "unclassified_source_elements", "count": 2}
    if result["issues"].count(target) != 1:
        return result
    issues = [issue for issue in result["issues"] if issue != target]
    return {**result, "issues": issues, "unknown_elements": [], "accepted": not issues}


def inventory_footnotes(source, result: dict) -> None:
    """Observe source-native selected pair geometry during the existing complete
    inventory, without authorizing a candidate body or publication."""
    selected = []
    for row in result["records"]:
        if row["identityState"] != "canonical_single":
            continue
        try:
            section = source.section(row["identifier"])
        except ValueError:
            # A hidden nested/foreign duplicate can make a single top-level
            # inventory row unresolved in the existing per-check verifier.
            # Optional footnote discovery must not stop the entire inventory.
            continue
        selected.append((row, section))
    aliases = pair_alias_counts(source.document, (section for _, section in selected))
    for row, section in selected:
        if not any(node.get("class") == "footnoteRef" for node in section.iter()):
            continue
        try:
            pair = derive_single_pair(source.document, section, aliases)
        except ValueError:
            continue
        if not 2 <= len(pair.content_path) <= 8 or any(not 0 <= slot <= 511 for slot in pair.content_path):
            continue
        row["footnote"] = {"ownerIdentifier": pair.owner, "publisherId": pair.publisher_id,
                           "parentPublisherId": pair.parent_publisher_id, "contentPath": list(pair.content_path),
                           "profile": pair.profile, "noteId": pair.id, "marker": pair.marker,
                           "occurrenceLocator": pair.occurrence_locator}


def inventory_notes_tables(source,result):
    selected=[]
    for row in result["records"]:
        if row["identityState"]!="canonical_single" or "footnote" in row:continue
        try:section=source.section(row["identifier"])
        except ValueError:continue
        if any(node.get("class")=="footnoteRef" for node in section.iter()):continue
        if not any(local(node)=="table" for node in section.iter()):continue
        # A mixed table/signature plan is eligible only for the already reviewed
        # native signature shape; the original signature witness remains separate.
        if any(local(node)=="signature" for node in section.iter()) and editorial_signature_unknown(source,section) is None:continue
        selected.append((row,section))
    aliases=table_alias_counts(source.document,(section for _,section in selected))
    for row,section in selected:
        try:row["notesTables"]=observe_notes_tables(source.document,section,aliases)
        except ValueError:continue


def qualify_aggregate_footnote(source, section_id: str, path: Path, fragment: bool, result: dict, aliases=None) -> dict:
    """Remove only the exact paired definition hold after independent DOM proof.
    Every original source-to-DOM lane and structural issue remains authoritative."""
    section = source.section(section_id)
    parents = {child: parent for parent in section.iter() for child in parent}
    html = read_bounded(path, 16 * 1024 * 1024)
    if hashlib.sha256(html).hexdigest() != result["html_sha256"]:
        raise ValueError("Audit footnote HTML differs from original witness")
    try:
        pair = verify_single_pair_html(source.document, section, html.decode("utf-8"), fragment, aliases)
    except ValueError:
        return result
    target = {"reason": "table_or_footnote_structure_not_qualified",
              "nodes": [{"element": "note", "locator": source_locator(pair.note, parents)}]}
    if result["issues"].count(target) != 1:
        return result
    issues = [issue for issue in result["issues"] if issue != target]
    return {**result, "issues": issues, "accepted": not issues}


def batch_checks(source, manifest: Path, aggregate_editorial: bool = False, aggregate_footnotes: bool = False, aggregate_notes_tables: bool = False) -> dict:
    require_regular(manifest)
    value = json.loads(read_bounded(manifest, 1024 * 1024))
    if not isinstance(value, dict) or set(value) != {"schemaVersion", "checks"}:
        raise ValueError("Invalid fidelity batch envelope")
    checks = value["checks"]
    if value["schemaVersion"] != "usct.fidelity-batch/v1" or not isinstance(checks, list) or not 1 <= len(checks) <= 200:
        raise ValueError("Batch requires 1–200 checks for at most 100 source sections")
    ids = set()
    sections = set()
    for item in checks:
        if not isinstance(item, dict) or set(item) != {"id", "section", "html", "fragment"}:
            raise ValueError("Invalid fidelity check envelope")
        if any(not isinstance(item[key], str) or not 0 < len(item[key]) <= 4096 for key in ["id", "section", "html"]):
            raise ValueError("Invalid fidelity check identity or path")
        if not isinstance(item["fragment"], bool) or item["id"] in ids:
            raise ValueError("Duplicate check identity or invalid fragment flag")
        if (not re.fullmatch(r"[A-Za-z0-9_./-]+", item["html"]) or item["html"].startswith("/")
                or any(part in {"", ".", ".."} for part in item["html"].split("/"))):
            raise ValueError("Batch HTML paths must stay inside the manifest transport directory")
        ids.add(item["id"])
        sections.add(item["section"])
    if len(sections) > 100:
        raise ValueError("Batch exceeds 100 selected source sections")
    selected = []
    if aggregate_footnotes or aggregate_notes_tables:
        for identity in sections:
            try:
                selected.append(source.section(identity))
            except ValueError:
                pass  # The existing per-check identity refusal is preserved.
    aliases = pair_alias_counts(source.document, selected) if aggregate_footnotes else None
    table_aliases=table_alias_counts(source.document,selected) if aggregate_notes_tables else None
    return {"schemaVersion": "usct.fidelity-batch-result/v1", "source_xml_sha256": source.sha256,
            "checks": [check_page(source, item, manifest.parent, aggregate_editorial, aggregate_footnotes, aliases, aggregate_notes_tables, table_aliases) for item in checks]}


def check_page(source, item: dict, directory: Path, aggregate_editorial: bool = False, aggregate_footnotes: bool = False, aliases=None, aggregate_notes_tables: bool = False, table_aliases=None) -> dict:
    try:
        path = transport_html(directory, item["html"])
        result = verify_prepared(source, item["section"], path, item["fragment"])
        # Admit only the exact exclusive operative profile, and only after
        # the original independent native text/placement witness already ran.
        if aggregate_footnotes and aggregate_notes_tables and result["unknown_elements"] and all(u.get("element") in {"item","subitem"} for u in result["unknown_elements"]):
            try:
                exclusive_deep_items(source, source.section(item["section"]))
            except (ValueError, RecursionError):
                pass
            else:
                result = qualify_reviewed_deep_items(source,item["section"],read_bounded(path,16*1024*1024),item["fragment"],result)
        signature_qualified=False
        if aggregate_editorial:
            original_unknowns=result["unknown_elements"]
            result = qualify_aggregate_editorial_signature(source, item["section"], result)
            signature_qualified=bool(original_unknowns) and not result["unknown_elements"]
        if aggregate_notes_tables and not result['unknown_elements'] and any(issue.get('reason')=='table_or_footnote_structure_not_qualified' for issue in result['issues']):
            section=source.section(item['section'])
            signature_present=any(local(node)=='signature' for node in section.iter())
            if (not signature_present or signature_qualified) and not any(node.get('class')=='footnoteRef' for node in section.iter()):
                result=qualify_reviewed_notes_tables(source,item['section'],read_bounded(path,16*1024*1024),item['fragment'],result,table_aliases)
        if aggregate_footnotes and any(issue.get("reason") == "table_or_footnote_structure_not_qualified" for issue in result["issues"]):
            result = qualify_aggregate_footnote(source, item["section"], path, item["fragment"], result, aliases)
        if len(json.dumps(result, ensure_ascii=False).encode("utf-8")) > 2 * 1024 ** 2:
            raise ValueError("Independent witness exceeds 2 MiB")
        code = 0 if result["accepted"] else 1
    except (OSError, ValueError, ET.ParseError, RecursionError) as error:
        result = {"accepted": False, "state": "inconclusive", "error": str(error)}
        code = 2
    return {"id": item["id"], "exitCode": code, "result": result}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--xml", type=Path, required=True)
    parser.add_argument("--expected-source-sha256", required=True)
    operation = parser.add_mutually_exclusive_group(required=True)
    operation.add_argument("--manifest", type=Path)
    operation.add_argument("--inventory", action="store_true")
    parser.add_argument("--aggregate-editorial", action="store_true")
    parser.add_argument("--aggregate-footnotes", action="store_true")
    parser.add_argument("--aggregate-notes-tables",action="store_true")
    parser.add_argument("--unqualified-notes-fallback",action="store_true")
    parser.add_argument("--title")
    parser.add_argument("--release")
    args = parser.parse_args()
    try:
        if args.unqualified_notes_fallback and not (args.inventory and args.aggregate_footnotes and args.aggregate_notes_tables):
            raise ValueError("Unqualified Notes fallback is inventory-only aggregate")
        require_regular(args.xml)
        source = prepare_source(args.xml, args.expected_source_sha256)
        if args.inventory:
            if args.aggregate_editorial or not args.title or not args.release:
                raise ValueError("Inventory requires explicit title and release")
            result = source_inventory(source, args.title, args.release,
                                      aggregate_subdivisions=args.aggregate_footnotes and args.aggregate_notes_tables)
            if args.aggregate_footnotes:
                inventory_footnotes(source, result)
            if args.aggregate_notes_tables:
                inventory_notes_tables(source,result)
            if args.aggregate_footnotes and args.aggregate_notes_tables:
                inventory_operative_blanks(source,result)
                inventory_deep_items(source,result)
            if args.unqualified_notes_fallback:
                from uslm_fidelity_unqualified_notes_table_role import inventory_unqualified_notes_roles
                inventory_unqualified_notes_roles(source,result)
        else:
            result = batch_checks(source, args.manifest, args.aggregate_editorial, args.aggregate_footnotes,args.aggregate_notes_tables)
        raw = json.dumps(result, ensure_ascii=False, sort_keys=True)
        if len(raw.encode("utf-8")) > 32 * 1024 ** 2:
            raise ValueError("Fidelity batch result exceeds 32 MiB")
    except (OSError, ValueError, ET.ParseError, RecursionError) as error:
        print(json.dumps({"accepted": False, "state": "inconclusive", "error": str(error)}))
        return 2
    print(raw)
    return 0 if args.inventory else max(item["exitCode"] for item in result["checks"])


if __name__ == "__main__":
    sys.exit(main())
