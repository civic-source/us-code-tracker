"""Replay a bounded, pinned USLM comparison manifest and emit canonical JSON."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import sys
import unicodedata
from xml.etree.ElementTree import ParseError

import uslm_fidelity as oracle
import uslm_fidelity_inventory as inventory


def required(obj, key):
    value = obj[key]
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"Invalid {key}")
    return value


def artifact(root, spec):
    name = required(spec, "path")
    path = (root / name).resolve()
    if not path.is_relative_to(root) or Path(name).is_absolute():
        raise ValueError("Artifact outside manifest directory")
    if path.exists() and not path.is_file():
        raise ValueError("Expected regular artifact file")
    digest = required(spec, "sha256")
    if not re.fullmatch("[0-9a-f]{64}", digest):
        raise ValueError("Invalid artifact SHA-256")
    return path, digest


def row_for(manifest, entry):
    return {
        **{key: required(manifest, key) for key in ("dataset", "unit", "version")},
        "provision": required(entry, "id"), "aliases": entry.get("aliases", []),
        "source_sha256": manifest["source"]["sha256"], "source_locator": entry["id"],
        "rule": "uslm.rendered_fidelity", "rule_version": "1",
        "severity": "info", "expected": "", "observed": "",
        "numerator": 0, "denominator": 1, "disposition": "inconclusive",
    }


def scoped_decision(root, spec, row):
    path, digest = artifact(root, spec)
    raw = oracle.read_bounded(path, 16 * 1024)
    if hashlib.sha256(raw).hexdigest() != digest:
        raise ValueError("Scope receipt digest mismatch")
    receipt = json.loads(raw)
    if any(receipt[key] != row[key] for key in ("dataset", "unit", "version", "provision", "source_sha256")):
        raise ValueError("Scope receipt identity mismatch")
    status = receipt["disposition"]
    if status not in {"out_of_scope", "intentional_absence", "acquisition_gap", "stale", "unsupported"}:
        raise ValueError("Invalid scope decision")
    excluded = status in {"out_of_scope", "intentional_absence"}
    return dict(row, disposition=status, denominator=int(not excluded), expected="declared scope",
                observed=required(receipt, "reason"), evidence_locator=required(receipt, "locator"),
                evidence={"scope_receipt_sha256": digest}, rule="scope.recorded_decision")


def sections_by_identity(source):
    if source is None:
        return {}
    parents = {child: node for node in source.document.iter() for child in node}
    index = {}
    for section in source.document.iter():
        if oracle.local(section) != "section" or inventory.nested_section(section, parents):
            continue
        identifier = section.get("identifier", "")
        for key in {identifier, *identifier.split()}:
            index.setdefault(key, []).append(section)
    return index


def selected_section(index, identifier):
    matches = index.get(identifier, [])
    if len(matches) != 1 or matches[0].get("identifier") != identifier:
        raise ValueError("Top-level source identity missing or ambiguous")
    section = matches[0]
    if any(len(index[key]) != 1 for key in identifier.split()):
        raise ValueError("Conflicting publisher alias")
    return section


def is_deletion(section, path, witness, issue):
    """Classify only a deletion certified over both complete normalized lane texts."""
    if issue["reason"] != "text_mismatch":
        return False
    raw = oracle.read_bounded(path, 16 * 1024 * 1024)
    if hashlib.sha256(raw).hexdigest() != witness["html_sha256"]:
        raise ValueError("Compared page changed during classification")
    parser = oracle.PageParser()
    parser.feed(raw.decode("utf-8"))
    parser.close()
    root = parser.root
    if witness["html_kind"] == "statute_page":
        root, = (n for n in oracle.walk(root) if n.attrs.get("id") == "current-statute-body")
    parents = {child: parent for parent in section.iter() for child in parent}
    lane = issue["lane"]
    expected = oracle.source_lanes(section, parents)[lane]
    actual = oracle.page_lanes(root)[0][lane]
    offset = issue["first_difference"]
    removed = len(expected) - len(actual)
    return removed > 0 and expected[offset + removed:] == actual[offset:]


def compare(root, source, index, entry, row):
    if "scope_receipt" in entry:
        if "page" in entry:
            raise ValueError("Ambiguous scope receipt and page")
        return scoped_decision(root, entry["scope_receipt"], row)
    page = entry["page"]
    path, digest = artifact(root, page)
    row["page_sha256"] = digest
    if source is None:
        return dict(row, disposition="acquisition_gap", expected=row["source_sha256"], observed="source unavailable")
    if required(page, "version") != row["version"]:
        return dict(row, disposition="edition_mismatch", expected=row["version"], observed=page["version"])
    if not path.exists():
        return dict(row, disposition="acquisition_gap", expected=digest, observed="page unavailable")
    section = selected_section(index, row["provision"])
    selected = oracle.PreparedSource(section, source.sha256)
    kind = page.get("kind", "statute_page")
    if kind not in {"statute_page", "renderer_fragment"}:
        raise ValueError("Unknown rendered witness kind")
    witness = oracle.verify_prepared(selected, row["provision"], path, kind == "renderer_fragment")
    if witness["html_sha256"] != digest:
        raise ValueError("Pinned page digest mismatch")
    if section.get("status"):
        row["publisher_status"] = section.get("status")
    issues = witness["issues"]
    row.update(evidence=witness, expected="equal lanes and qualified structure",
               observed="equal lanes and qualified structure", disposition="verified", numerator=1)
    if not issues:
        return row
    first = issues[0]
    unsupported = {"unclassified_source_elements", "table_or_footnote_structure_not_qualified",
                   "unqualified_missing_source_marker"}
    if all(issue["reason"] in unsupported for issue in issues):
        return dict(row, disposition="unsupported", numerator=0, observed=first["reason"])
    missing = is_deletion(section, path, witness, first)
    return dict(row, disposition="verified_missing" if missing else "mismatch", severity="error",
                expected=first.get("expected", "source structure"), observed=first.get("actual", first["reason"]))


def bind_provenance(manifest, root):
    path, digest = artifact(root, manifest["provenance"])
    raw = oracle.read_bounded(path, 256 * 1024)
    if hashlib.sha256(raw).hexdigest() != digest:
        raise ValueError("Provenance receipt digest mismatch")
    receipt = json.loads(raw)
    if (receipt["release"] != manifest["version"]
            or receipt["derived"]["sha256"] != manifest["source"]["sha256"]
            or any(receipt[key] != manifest[key] for key in ("dataset", "unit"))):
        raise ValueError("Publisher provenance scope mismatch")
    pages = {(p["provision"], p["sha256"], p["version"], p.get("kind") == "renderer_fragment") for p in receipt["pages"]}
    for entry in manifest["provisions"]:
        if "page" in entry:
            page = entry["page"]
            if (entry["id"], page["sha256"], page["version"], page.get("kind") == "renderer_fragment") not in pages:
                raise ValueError("Page has no matching edition receipt")
    return digest


def check_source_encoding(path, digest):
    # Bind the preflight to the same bytes that the independent oracle checks and parses.
    raw = oracle.read_bounded(path, 128 * 1024 * 1024)
    if hashlib.sha256(raw).hexdigest() != digest:
        raise ValueError("Pinned source XML digest mismatch")
    if b"\x00" in raw:
        raise ValueError("Source XML contains NUL")


def scan(path, report):
    if not path.is_file():
        raise ValueError("Expected regular manifest file")
    raw = oracle.read_bounded(path, 256 * 1024)
    report["manifest_sha256"] = hashlib.sha256(raw).hexdigest()
    manifest = json.loads(raw)
    root = path.resolve().parent
    if manifest["dataset"] == "us-code" or "provenance" in manifest:
        report["provenance_sha256"] = bind_provenance(manifest, root)
    source_path, digest = artifact(root, manifest["source"])
    try:
        check_source_encoding(source_path, digest)
        source = oracle.prepare_source(source_path, digest)
    except FileNotFoundError:
        source = None
    entries = manifest["provisions"]
    if not isinstance(entries, list) or not 1 <= len(entries) <= 100:
        raise ValueError("Expected 1 to 100 scoped provisions")
    index = sections_by_identity(source)
    ids = set()
    rows = []
    for entry in entries:
        row = row_for(manifest, entry)
        aliases = row["aliases"]
        if not isinstance(aliases, list) or not all(isinstance(a, str) and a for a in aliases):
            raise ValueError("Invalid aliases")
        keys = [row["provision"], *aliases]
        if ids.intersection(keys) or len(set(keys)) != len(keys):
            raise ValueError("Ambiguous provision identity")
        expected_aliases = row["provision"].split()
        if aliases != (expected_aliases if len(expected_aliases) > 1 else []):
            raise ValueError("Aliases disagree with grouped source identifier")
        ids.update(keys)
        rows.append(compare(root, source, index, entry, row))
    counts = Counter(row["disposition"] for row in rows)
    examined = sum(row["numerator"] for row in rows)
    eligible = sum(row["denominator"] for row in rows)
    report.update(findings=rows, coverage={"numerator": examined, "denominator": eligible},
                  dispositions=dict(counts), state="completed" if examined == eligible else "inconclusive")
    if report["state"] == "inconclusive":
        return 2
    return int(any(row["severity"] == "error" for row in rows))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    args = parser.parse_args()
    report = {"format": "quality-run/v1", "state": "failed", "findings": [], "coverage": None}
    report["recipe"] = {
        "python": sys.version.split()[0], "unicode": unicodedata.unidata_version,
        "oracle_sha256": hashlib.sha256(Path(oracle.__file__).read_bytes()).hexdigest(),
        "inventory_sha256": hashlib.sha256(Path(inventory.__file__).read_bytes()).hexdigest(),
        "reporter_sha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
    }
    try:
        code = scan(args.manifest, report)
    except (ValueError, OSError, ParseError, KeyError, TypeError, RecursionError) as error:
        report["error"] = error.strerror if isinstance(error, OSError) else str(error)
        code = 3
    print(json.dumps(report, ensure_ascii=False, sort_keys=True, separators=(",", ":")))
    return code


if __name__ == "__main__":
    sys.exit(main())
