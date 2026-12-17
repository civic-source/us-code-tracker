"""Replay the frozen #412 quality comparisons and score the labeled partitions offline."""
import argparse
from collections import Counter
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import platform
import unicodedata
import tempfile
from xml.etree.ElementTree import ParseError

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
FIXTURES = HERE / "triage_quality_fixtures"
FREEZE_SHA = "7760ae0481bc2c26671af4cbfb6b667b0cc0e7c280a50e3298e8e5054e104d3e"


def pinned(path, digest):
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW), "rb") as f:
        if not stat.S_ISREG(os.fstat(f.fileno()).st_mode):
            raise ValueError(f"Expected a regular file: {path.name}")
        data = f.read(16 * 1024 * 1024 + 1)
    if len(data) > 16 * 1024 * 1024 or hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f"Size or SHA-256 mismatch: {path.name}")
    return data


def provision_map(data):
    result = {}
    for entry in json.loads(data)["provisions"]:
        key, digest = entry["provision"], entry["sha256"]
        if not isinstance(key, str) or not key.strip() or key in result or not re.fullmatch("[0-9a-f]{64}", digest):
            raise ValueError("Malformed or duplicate provision in capture inventory")
        result[key] = digest
    return result


def inspect(check, inputs, blobs, baseline, oracle):
    if check["type"] == "coverage":
        expected = provision_map(blobs[check["inventory"]])
        observed = provision_map(blobs[check["observed"]])
        issues = []
        for provision in sorted(expected.keys() | observed.keys()):
            if provision not in expected:
                reason = "unexpected_local_provision"
            elif provision not in observed:
                reason = "missing_local_provision"
            elif expected[provision] != observed[provision]:
                reason = "local_digest_mismatch"
            else:
                continue
            issues.append(dict(reason=reason, provision=provision, expected=expected.get(provision),
                               observed=observed.get(provision)))
        witness = dict(issues=issues, expected_count=len(expected), observed_count=len(observed))
        qualified = baseline["qualifiedCaptureReasons"]
    elif check["type"] == "uslm":
        source, page = check["source"], check["page"]
        if b"\x00" in blobs[source]:
            raise ValueError("Invalid NUL in XML")
        with tempfile.TemporaryDirectory() as tmp:
            xml, html = Path(tmp) / "source.xml", Path(tmp) / "page.html"
            xml.write_bytes(blobs[source])
            html.write_bytes(blobs[page])
            prepared = oracle.prepare_source(xml, inputs[source]["sha256"])
            witness = oracle.verify_prepared(prepared, check["section"], html, check["fragment"])
        qualified = baseline["qualifiedOracleReasons"]
    else:
        raise ValueError("Unknown frozen check")
    reasons = sorted({i["reason"] for i in witness["issues"] if i["reason"] in qualified})
    assessment = "defect" if reasons else "inconclusive" if witness["issues"] else "clean"
    return dict(reasons=reasons, flagged=bool(reasons), assessment=assessment, witness=witness)


def fraction(n, d):
    return dict(numerator=n, denominator=d, rate=n / d if d else None)


def measure(truth, rows):
    by_id = {row["id"]: row for row in rows}
    counts = Counter()
    sizes = Counter()
    for case in truth:
        row = by_id[case["id"]]
        kind = case["kind"]
        sizes[kind] += 1
        confirmed = case["label"] == "defect" and bool(set(row["reasons"]) & set(case["expectedSymptoms"]))
        counts["confirmed"] += confirmed
        counts["flags"] += row["flagged"]
        counts["defects"] += case["label"] == "defect"
        counts["false_positives"] += case["label"] == "clean" and row["flagged"]
        counts["inconclusive"] += row["assessment"] == "inconclusive"
        if not confirmed:
            counts["missed_" + kind] += 1
    seeded = ["seeded_structure", "seeded_coverage"]
    return dict(cases=len(truth), by_kind=dict(sizes), inconclusive=counts["inconclusive"],
                confirmed_detections=counts["confirmed"], precision=fraction(counts["confirmed"], counts["flags"]),
                recall=fraction(counts["confirmed"], counts["defects"]),
                clean_false_positives=fraction(counts["false_positives"], sizes["clean"]),
                missed_seeded=fraction(sum(counts["missed_" + k] for k in seeded), sum(sizes[k] for k in seeded)),
                missed_seeded_by_kind={k: fraction(counts["missed_" + k], sizes[k]) for k in seeded},
                missed_historical=fraction(counts["missed_historical"], sizes["historical"]),
                unsupported_claims=None, unsupported_claims_reason="No independent claim adjudication.",
                reviewer_seconds=None, reviewer_seconds_reason="No timed human review.")


def replay():
    freeze = json.loads(pinned(FIXTURES / "freeze.json", FREEZE_SHA))
    corpus, rubric, split = (json.loads(pinned(FIXTURES / name, freeze[name]))
                             for name in ("corpus.json", "rubric.json", "split.json"))
    baseline = rubric["baseline"]
    # Replay the reviewed #412 oracle, never the evolving live verifier.
    pinned(FIXTURES / "uslm_fidelity_412.py", baseline["oracleSha256"])
    from triage_quality_fixtures import uslm_fidelity_412 as oracle
    cases = corpus["cases"]
    if split != [{k: c[k] for k in ("id", "group", "split")} for c in cases]:
        raise ValueError("Frozen case partition differs")
    inputs = corpus["inputs"]
    blobs = {key: pinned(ROOT / entry["path"], entry["sha256"]) for key, entry in inputs.items()}
    rows = []
    for case in cases:
        row = {k: case[k] for k in ("id", "group", "kind", "split", "evidence")}
        row.update(inspect(case["check"], inputs, blobs, baseline, oracle))
        rows.append(row)
    metrics = {part: measure([c for c in cases if c["split"] == part], rows) for part in ("holdout", "calibration")}
    result = dict(schemaVersion="triage-baseline/v1", freeze_sha256=FREEZE_SHA, frozen_inputs=freeze,
                  oracle_sha256=baseline["oracleSha256"],
                  scorer_sha256=hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
                  python_version=platform.python_version(), unicode_version=unicodedata.unidata_version,
                  cases=rows, metrics=metrics)
    return result, corpus, freeze


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    options = parser.add_mutually_exclusive_group()
    options.add_argument("--deterministic-only", action="store_true")
    options.add_argument("--draft-receipt", type=Path)
    args = parser.parse_args()
    try:
        result, corpus, freeze = replay()
    except (ValueError, OSError, KeyError, ParseError):
        print(json.dumps(dict(state="inconclusive", error="Could not verify the pinned baseline inputs.")))
        return 2
    if not args.deterministic_only:
        from triage_draft import summarize_draft
        assisted = summarize_draft(args.draft_receipt, freeze["corpus.json"], freeze["rubric.json"],
                                    corpus["cases"], result, corpus["inputs"])
        result = dict(deterministic=result, draft_assisted=assisted)
    print(json.dumps(result, sort_keys=True, ensure_ascii=False, allow_nan=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
