"""Bounded public batches reuse the standalone oracle's prepared source and rules."""
from __future__ import annotations

import argparse
import json
import os
import re
from pathlib import Path
import sys
import xml.etree.ElementTree as ET

from uslm_fidelity import (SOURCE_KNOWN, local, normalized, prepare_source, read_bounded,
                           source_locator, source_text, verify_prepared)
from uslm_fidelity_inventory import source_inventory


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


def qualify_aggregate_editorial_signature(source, section_id: str, result: dict) -> dict:
    """Recognize only this native plain editorial-name shape in the existing
    text/list witness. Do not revise any text, placement or other issue."""
    ns = "{http://xml.house.gov/schemas/uslm/1.0}"
    section = source.section(section_id)
    if section.tag != ns + "section":
        return result
    parents = {child: parent for parent in section.iter() for child in parent}
    signatures = [node for node in section.iter() if local(node) == "signature"]
    if len(signatures) != 1 or signatures[0].tag != ns + "signature":
        return result
    signature = signatures[0]
    note = parents.get(signature)
    wrapper = parents.get(note) if note is not None else None
    if (note is None or note.tag != ns + "note" or wrapper is None or wrapper.tag != ns + "notes"
            or parents.get(wrapper) is not section
            or len([node for node in section if local(node) == "notes"]) != 1
            or set(note.attrib) != {"id", "style", "topic"}
            or note.get("style") != "-uslm-lc:I86" or note.get("topic") != "executiveOrder"):
        return result
    identity = note.get("id", "")
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,96}", identity):
        return result
    matches = sum(1 for element in source.document.iter() for key, value in element.attrib.items()
                  if key.rsplit("}", 1)[-1].casefold() == "id"
                  and value.strip(" \t\r\n").casefold() == identity.casefold())
    if matches != 1 or signature.attrib or len(signature) != 1:
        return result
    name = signature[0]
    if (name.tag != ns + "name" or name.attrib or len(name)
            or any((text or "").strip(" \t\r\n") for text in (signature.text, signature.tail, name.tail))
            or not normalized(name.text or "") or re.search(r"[<>\[\]*_`\\]", name.text or "")):
        return result
    # The base oracle already compared the complete original source and actual
    # DOM lanes. Require the exact unknown inventory for only these two nodes;
    # never remove a text/placement/footnote issue or accept another unknown.
    unknown_nodes = [node for node in section.iter()
                     if local(node) not in SOURCE_KNOWN and normalized(source_text(node))]
    if unknown_nodes != [signature, name]:
        return result
    expected_unknown = [{"element": local(node), "locator": source_locator(node, parents),
                         "text": normalized(source_text(node))[:100]} for node in unknown_nodes]
    if result["unknown_elements"] != expected_unknown:
        return result
    target = {"reason": "unclassified_source_elements", "count": 2}
    if result["issues"].count(target) != 1:
        return result
    issues = [issue for issue in result["issues"] if issue != target]
    return {**result, "issues": issues, "unknown_elements": [], "accepted": not issues}


def batch_checks(source, manifest: Path, aggregate_editorial: bool = False) -> dict:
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
    return {"schemaVersion": "usct.fidelity-batch-result/v1", "source_xml_sha256": source.sha256,
            "checks": [check_page(source, item, manifest.parent, aggregate_editorial) for item in checks]}


def check_page(source, item: dict, directory: Path, aggregate_editorial: bool = False) -> dict:
    try:
        path = transport_html(directory, item["html"])
        result = verify_prepared(source, item["section"], path, item["fragment"])
        if aggregate_editorial:
            result = qualify_aggregate_editorial_signature(source, item["section"], result)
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
    parser.add_argument("--title")
    parser.add_argument("--release")
    args = parser.parse_args()
    try:
        require_regular(args.xml)
        source = prepare_source(args.xml, args.expected_source_sha256)
        if args.inventory:
            if args.aggregate_editorial or not args.title or not args.release:
                raise ValueError("Inventory requires explicit title and release")
            result = source_inventory(source, args.title, args.release)
        else:
            result = batch_checks(source, args.manifest, args.aggregate_editorial)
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
