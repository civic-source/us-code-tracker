# Report-only quality expectations on bounded evidence

Status: focused pilot, subject to maintainer review.

ADR 0007's independent fidelity oracle establishes source comparisons. A second consumer needs to check the shape, row identity, completeness and coverage arithmetic of those comparisons. Run Great Expectations Core against an in-memory copy of the evidence rows in an ephemeral Python context. Keep its validation presentation outside canonical evidence and publication decisions. An expectation failure describes the submitted report. Establishing a source defect still requires edition-qualified evidence.

Pin GX and its transitive dependencies in an isolated Python 3.12 project. This avoids coupling the oracle, Node workspace or CI to its dependency lifecycle. Reconsider the dependency if it fails to catch seeded defects, or maintaining the environment costs more than the checks justify.

## Replay contract

From the Tracker root, the first command below writes the canonical JSON report to stdout. Exit 0 means all eligible comparisons concluded without an error finding. Exit 1 means the bounded run completed with an error finding. Exit 2 means an eligible record was unexamined or inconclusive. Exit 3 identifies a failed scan such as a malformed artifact or digest mismatch and emits null coverage. The sample deliberately exits 1.

```sh
python3 scripts/python/quality_report.py scripts/python/quality_fixtures/manifest.json > /tmp/quality.json
uv sync --locked --project scripts/python/quality_gx
PYTHONPATH=scripts/python scripts/python/quality_gx/.venv/bin/python -m quality_gx /tmp/quality.json
```

The versioned `quality-run/v1` envelope binds manifest and recipe hashes, runtime and Unicode version, run state, findings, disposition counts on completed scans, and aggregate coverage. The fixture additionally binds a provenance receipt identifying the original archive, member, byte ranges, derived XML, and local page witnesses. A digest authenticates bytes relative to the retained manifest. Publisher attribution and the selected edition still depend on independently reviewing that receipt. This CLI accepts the specific USLM comparison input, with explicit edition receipts required for the us-code dataset. Other source families need their own acquisition and comparison rules.

Each finding records dataset, unit, provision, edition in `version`, rule and rule version, source artifact digest and locator, severity, expected and observed evidence, disposition and coverage counts. An oracle comparison additionally binds the rendered page digest and full witness. A `verified_missing` text result requires a single contiguous deletion in a complete normalized lane. Other discrepancies remain mismatches. Independent qualification limitations appear in the witness even alongside a confirmed text defect. A completed comparison can identify a defect without qualifying every page feature.

A scope receipt supplies a pinned JSON artifact with dataset, unit, provision, version, source_sha256, disposition, locator and reason. An intentional absence or out-of-scope decision excludes that record from the eligible denominator (0/0 for that row). Acquisition gaps, stale material, unsupported comparisons and edition mismatches contribute 0/1. A clean comparison or confirmed discrepancy contributes 1/1. An empty eligible scope has zero comparisons and no percentage. A missing local artifact provides no evidence of missing law. The pilot writes only stdout and has no publication, scheduling or model integration.
