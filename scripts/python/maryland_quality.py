"""Measure offline possession of the two Maryland excerpts in the reviewed inventory."""
import argparse
from collections import Counter
import hashlib
import json
import os
from pathlib import Path
import stat
import sys

from uslm_fidelity import read_bounded


INVENTORY = Path(__file__).with_name("maryland_fixtures") / "inventory.json"
INVENTORY_SHA256 = "b508890730ed4cb120255a9b3c4d665d8c728125dbec9a43af663f52b291465b"


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def check_excerpt(directory, record):
    name = record["provision"] + ".txt"
    try:
        fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
    except FileNotFoundError:
        return "acquisition_gap", "local excerpt unavailable"
    with os.fdopen(fd, "rb") as stream:
        info = os.fstat(stream.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_size != record["bytes"]:
            raise ValueError("Excerpt type or byte length differs from inventory")
        observed = sha256(stream.read(record["bytes"] + 1))
    if observed != record["sha256"]:
        raise ValueError("Excerpt digest differs from inventory")
    return "verified", observed


def finding(directory, inventory, record):
    status, observed = check_excerpt(directory, record)
    provision = record["provision"]
    return {
        "dataset": "maryland-code", "unit": inventory["article"], "version": inventory["edition"],
        "provision": provision, "rule": "maryland.local_excerpt", "rule_version": "1",
        "source_sha256": inventory["sha256"],
        "source_locator": f'{inventory["url"]}#page={record["page"]} §{provision}',
        "expected": record["sha256"], "observed": observed, "severity": "info",
        "disposition": status, "numerator": int(status == "verified"), "denominator": 1,
        "effective_date": record["effective_date"],
    }


def run(directory_path):
    report = {"format": "quality-run/v1", "state": "failed", "coverage": None, "findings": [],
              "vendor_comparison": "unavailable",
              "recipe": {"reporter_sha256": sha256(Path(__file__).read_bytes()),
                         "python": sys.version.split()[0]}}
    try:
        raw = read_bounded(INVENTORY, 16 * 1024)
        if sha256(raw) != INVENTORY_SHA256:
            raise ValueError("Maryland inventory digest mismatch")
        inventory = json.loads(raw)
        report["manifest_sha256"] = sha256(raw)
        report["observed_at"] = inventory["observed_at"]
        directory = os.open(directory_path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            rows = [finding(directory, inventory, record) for record in inventory["provisions"]]
        finally:
            os.close(directory)
    except (OSError, ValueError, KeyError, TypeError) as error:
        report["error"] = error.strerror if isinstance(error, OSError) else str(error)
        return 3, report
    counts = Counter(row["disposition"] for row in rows)
    incomplete = bool(counts["acquisition_gap"])
    report.update(findings=rows, dispositions=dict(counts),
                  coverage={"numerator": counts["verified"], "denominator": len(rows)},
                  state="inconclusive" if incomplete else "completed")
    return 2 if incomplete else 0, report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="directory containing locally acquired section excerpts")
    code, result = run(parser.parse_args().directory)
    print(json.dumps(result, ensure_ascii=False, sort_keys=True, separators=(",", ":")))
    sys.exit(code)
