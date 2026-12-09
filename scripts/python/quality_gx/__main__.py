"""Read a canonical report from a file or stdin and emit a separate GX check result."""
import argparse
from collections import Counter
import json
import sys

from . import validate


def counts_match(observed, expected):
    return (isinstance(observed, dict) and all(type(n) is int for n in observed.values())
            and observed == expected)


def run_checks(report, rows):
    totals = {key: sum(row[key] for row in rows) for key in ("numerator", "denominator")}
    counts = Counter(row["disposition"] for row in rows)
    state = "completed" if totals["numerator"] == totals["denominator"] else "inconclusive"
    checks = {
        "run_coverage_totals": counts_match(report.get("coverage"), totals),
        "run_dispositions": counts_match(report.get("dispositions"), counts),
        "run_state": report.get("state") == state,
    }
    return [name for name, passed in checks.items() if not passed]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", nargs="?", type=argparse.FileType("rb"), default=sys.stdin.buffer)
    args = parser.parse_args()
    try:
        limit = 32 * 1024 * 1024
        data = args.report.read(limit + 1)
        if len(data) > limit:
            raise ValueError("Report exceeds 32 MiB")
        report = json.loads(data)
        if report["format"] != "quality-run/v1":
            raise ValueError("Unknown report format")
        rows = report["findings"]
        if not isinstance(rows, list) or not 1 <= len(rows) <= 100:
            raise ValueError("Expected 1 to 100 finding rows")
        result = validate(rows)
        if result["success"]:
            failed = run_checks(report, rows)
            result = {"success": not failed, "failed": failed}
    except (ValueError, KeyError, TypeError, OSError) as error:
        print(json.dumps({"success": False, "error": str(error)}))
        return 2
    print(json.dumps(result, sort_keys=True))
    return 0 if result["success"] else 1


if __name__ == "__main__":
    sys.exit(main())
