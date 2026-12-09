"""Replay two pinned opinion citation spans against reviewed U.S. Code inventory slices."""
import argparse
from collections import Counter
from dataclasses import dataclass
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys
from xml.etree import ElementTree as ET

import uslm_fidelity as oracle
import uslm_fidelity_inventory as uslm


ROOT = Path(__file__).resolve().parent
FIXTURES = ROOT / "opinion_quality_fixtures"
INVENTORY_SHA256 = "7b37bfc4a81f1b9cae6bf730d7f4385006aeb3f997bd3884094ba4e026c52c0c"
NS = "{http://xml.house.gov/schemas/uslm/1.0}"


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def pinned(directory, pin):
    try:
        fd = os.open(pin["path"], os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
    except FileNotFoundError:
        return None
    with os.fdopen(fd, "rb") as stream:
        info = os.fstat(stream.fileno())
        if (not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or
                info.st_size != pin["byteLength"] or info.st_size > 128 * 1024):
            raise ValueError("Local artifact type or length differs from reviewed pin")
        raw = stream.read(info.st_size + 1)
    if digest(raw) != pin["sha256"]:
        raise ValueError("Local artifact digest differs from reviewed pin")
    return raw


@dataclass
class Inventory:
    pin: dict
    sections: dict | None


def target_inventory(directory, pin):
    raw = pinned(directory, pin)
    if raw is None:
        return Inventory(pin, None)
    if b"\x00" in raw or re.search(rb"<!\s*(?:DOCTYPE|ENTITY)\b", raw, re.IGNORECASE):
        raise ValueError("Unsupported XML encoding or declaration")
    document = ET.fromstring(raw.decode("utf-8-sig"))
    source = oracle.PreparedSource(document, pin["sha256"])
    inventory = uslm.source_inventory(source, pin["uscTitle"], pin["edition"])
    records = inventory["records"]
    if ([row["section"] for row in records] != pin["sections"] or
            any(row["identityState"] != "canonical_single" for row in records)):
        raise ValueError("Target scope differs from reviewed inventory")
    parents = {child: parent for parent in document.iter() for child in parent}
    sections = {e.get("identifier"): e for e in document.iter(NS + "section")
                if not uslm.nested_section(e, parents)}
    return Inventory(pin, sections)


def locate(target, occurrence, observed):
    pin = target.pin
    lookup = {"target_inventory_sha256": pin["sha256"], "edition": pin["edition"],
              "candidate_identifier": occurrence["candidateTarget"]}
    if not observed:
        return dict(lookup, state="unresolved", reason="occurrence_unavailable")
    if target.sections is None:
        return dict(lookup, state="unresolved", reason="inventory_unavailable")
    identifier = "/us/usc/t" + pin["uscTitle"] + "/s" + occurrence["section"]
    section = target.sections.get(identifier)
    if section is None:
        return dict(lookup, state="unresolved", reason="section_outside_inventory")
    node = section
    kinds = ("subsection", "paragraph", "subparagraph")
    for marker, kind in zip(occurrence["subsections"], kinds):
        identifier += "/" + marker
        matches = [child for child in node.findall(NS + kind) if child.get("identifier") == identifier]
        if len(matches) != 1:
            return dict(lookup, state="unresolved", reason="exact_path_absent_or_ambiguous")
        node = matches[0]
    if identifier != occurrence["candidateTarget"]:
        raise ValueError("Requested target path exceeds the qualified locator scope")
    return dict(lookup, state="resolved", identifier=identifier, reason="unique_publisher_identifier")


def checked_spans(directory, rep, occurrences):
    raw = pinned(directory, rep)
    if raw is None:
        return False
    spans = json.loads(raw)
    expected = [{"start": o["start"], "end": o["end"], "text": o["literal"]} for o in occurrences]
    if spans != expected:
        raise ValueError("Literal span differs from reviewed evidence")
    if any(not 0 <= s["start"] < s["end"] <= rep["textCodepoints"] or
           s["end"] - s["start"] != len(s["text"]) for s in spans):
        raise ValueError("Span witness differs from the reviewed codepoint interval")
    return True


def representation_id(rep):
    return f'opinion:{rep["opinionId"]}:{rep["textSha256"]}'


def occurrence_id(rep, item):
    return f'{representation_id(rep)}#cp={item["start"]},{item["end"]}'


def finding(manifest, item, targets, observed):
    rep = manifest["primary"]
    occurrence = occurrence_id(rep, item)
    attempts = []
    for name, target in targets:
        attempt = dict(inventory=name, **locate(target, item, observed))
        if attempts:
            attempt["rechecks"] = attempts[-1]["attempt_id"]
        identity = {"occurrence": occurrence, "rule": "opinion.exact_target/v1", **attempt}
        attempt["attempt_id"] = digest(json.dumps(identity, sort_keys=True, separators=(",", ":")).encode())
        attempts.append(attempt)
    return {
        "dataset": "cold-cases", "unit": "selected citation occurrence", "provision": occurrence,
        "version": manifest["source"]["snapshotId"], "rule": "opinion.literal_span", "rule_version": "1",
        "severity": "info", "source_sha256": rep["textSha256"],
        "source_locator": f'{rep["fieldPath"]} [{item["start"]},{item["end"]}) Unicode codepoints',
        "excerpt_sha256": rep["sha256"], "expected": item["literal"],
        "observed": item["literal"] if observed else "reviewed local span witness unavailable",
        "disposition": "verified" if observed else "acquisition_gap", "numerator": int(observed),
        "denominator": 1, "editorial_review": "unreviewed", "resolution_attempts": attempts,
    }


def edge(origin, relation, destination):
    return {"from": origin, "relation": relation, "to": destination}


def source_graph(manifest):
    source, case = manifest["source"], manifest["case"]
    snapshot = "snapshot:" + source["snapshotId"]
    court = "court:" + case["court"]
    case_id, cluster = "case:" + str(case["caseId"]), "cluster:" + str(case["clusterId"])
    nodes = [
        {"id": snapshot, "type": "corpus_snapshot", **source},
        {"id": court, "type": "court", "name": case["court"], "jurisdiction": case["courtJurisdiction"]},
        {"id": case_id, "type": "case", "name": case["caseName"], "filed": case["filingDate"],
         "citations": case["citations"], "url": case["caseUrl"]},
        {"id": cluster, "type": "opinion_cluster", "source_sha256": source["sourceSha256"],
         "record_sha256": case["recordSha256"], "line": case["recordLine"], "start": case["recordStart"],
         "byte_length": case["recordByteLength"]},
    ]
    edges = [edge(snapshot, "contains_record", cluster), edge(cluster, "describes_case", case_id),
             edge(case_id, "decided_by", court)]
    return nodes, edges


def add_representation(graph, manifest, name, items, observed):
    nodes, edges = graph
    rep = manifest[name]
    identifier = representation_id(rep)
    nodes.append({"id": identifier, "type": "opinion_representation", "role": rep["role"],
                  "opinion_id": rep["opinionId"], "field_path": rep["fieldPath"],
                  "text_sha256": rep["textSha256"], "excerpt_sha256": rep["sha256"],
                  "excerpt_available": observed})
    edges.append(edge("cluster:" + str(manifest["case"]["clusterId"]), "contains_representation", identifier))
    if not observed:
        return
    for item in items:
        witness = occurrence_id(rep, item)
        nodes.append({"id": witness, "type": "citation_occurrence", "literal": item["literal"],
                      "start": item["start"], "end": item["end"], "unit": manifest["spanUnit"],
                      "counted": name == "primary", "candidate_identifier": item["candidateTarget"]})
        edges.append(edge(identifier, "contains_occurrence", witness))


def add_target_edges(graph, manifest, findings):
    nodes, edges = graph
    for row in findings:
        match = row["resolution_attempts"][-1]
        if match["state"] != "resolved":
            continue
        identifier = match["identifier"]
        key = f'usc:{match["edition"]}:{identifier}'
        nodes.append({"id": key, "type": "provision_version", "identifier": identifier,
                      "edition": match["edition"], "member_sha256": manifest["targetSource"]["memberSha256"],
                      "inventory_sha256": match["target_inventory_sha256"]})
        edges.append(edge(row["provision"], "matches_identifier_in_edition", key))


def run(directory, manifest, selection):
    primary, alt = manifest["occurrences"], [manifest["alternateOccurrence"]]
    observed = checked_spans(directory, manifest["primary"], primary)
    corroborated = checked_spans(directory, manifest["alternate"], alt)
    names = ("baseline", "expanded") if selection == "expanded" else ("baseline",)
    targets = [(name, target_inventory(directory, manifest["targets"][name])) for name in names]
    rows = [finding(manifest, item, targets, observed) for item in primary]
    graph = source_graph(manifest)
    add_representation(graph, manifest, "primary", primary, observed)
    add_representation(graph, manifest, "alternate", alt, corroborated)
    add_target_edges(graph, manifest, rows)
    total = len(rows)
    resolved = sum(row["resolution_attempts"][-1]["state"] == "resolved" for row in rows)
    modules = (Path(__file__), Path(oracle.__file__), Path(uslm.__file__))
    recipe = {p.name: digest(p.read_bytes()) for p in modules}
    return {
        "format": "quality-run/v1", "state": "completed" if observed else "inconclusive",
        "manifest_sha256": INVENTORY_SHA256, "recipe": {**recipe, "python": sys.version.split()[0]},
        "rights": manifest["rights"], "findings": rows, "dispositions": dict(Counter(r["disposition"] for r in rows)),
        "coverage": {"numerator": sum(r["numerator"] for r in rows), "denominator": total},
        "target_resolution": {"numerator": resolved, "denominator": total},
        "editorial_review": {"numerator": 0, "denominator": total}, "active_target_inventory": selection,
        "target_source": manifest["targetSource"],
        "target_inventories": [
            {"name": name, "sha256": t.pin["sha256"], "declared_sections": t.pin["sections"],
             "available": t.sections is not None, "source_ranges": t.pin["ranges"]}
            for name, t in targets
        ],
        "nodes": graph[0], "edges": graph[1],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="local span and target inventory artifacts")
    parser.add_argument("--target-inventory", choices=("baseline", "expanded"), default="expanded")
    args = parser.parse_args()
    try:
        bundle = os.open(FIXTURES, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            raw = pinned(bundle, {"path": "inventory.json", "byteLength": 5862, "sha256": INVENTORY_SHA256})
        finally:
            os.close(bundle)
        if raw is None:
            raise ValueError("Reviewed inventory unavailable")
        directory = os.open(args.directory, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            report = run(directory, json.loads(raw), args.target_inventory)
        finally:
            os.close(directory)
        code = 0 if report["state"] == "completed" else 2
    except (ValueError, OSError, ET.ParseError, KeyError, TypeError) as error:
        report = {"format": "quality-run/v1", "state": "failed", "findings": [], "coverage": None,
                  "error": error.strerror if isinstance(error, OSError) else str(error)}
        code = 3
    print(json.dumps(report, ensure_ascii=False, sort_keys=True, separators=(",", ":")))
    return code


if __name__ == "__main__":
    sys.exit(main())
