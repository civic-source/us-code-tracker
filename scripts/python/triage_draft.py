"""Replay a bounded, clearly marked synthetic draft with separate review decisions."""
import hashlib
import json
import os
from pathlib import Path
import stat
import subprocess

ROOT = Path(__file__).resolve().parents[2]
MODEL = "synthetic-quality-triage-v1"
METRICS = ("confirmed_detections", "false_positives", "missed_seeded", "unsupported_claims", "reviewer_seconds")


def canonical(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def evidence_id(corpus_sha256, case_id):
    return "ev-" + digest(corpus_sha256 + "/" + case_id)[:32]


def read_fixture(path):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as stream:
        info = os.fstat(stream.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_size > 64 * 1024:
            raise ValueError("Draft receipt must be a bounded regular file")
        raw = stream.read(64 * 1024 + 1)
        if len(raw) != info.st_size:
            raise ValueError("Draft receipt changed while reading")
    return json.loads(raw)


def project(mapping, keys):
    return {key: mapping[key] for key in keys if key in mapping}


def observed_evidence(case, result, corpus_sha256, inputs):
    # Only evidence from the actual comparison can enter the prompt. File names can reveal a seeded mutation.
    witness = result["witness"]
    observations = project(witness, ("section", "source_xml_sha256", "html_sha256", "scope",
                                     "expected_count", "observed_count"))
    issues = []
    for issue in witness["issues"]:
        observed = project(issue, ("reason", "lane", "locator", "provision", "parent", "expected", "observed",
                                   "actual", "first_difference", "expected_occurrences", "occurrences", "count"))
        if "nodes" in issue:
            observed["nodes"] = [project(node, ("element", "locator")) for node in issue["nodes"]]
        issues.append(observed)
    observations["issues"] = issues
    source_digests = [inputs[key]["sha256"] for key in case["evidence"]]
    artifact = {"input_sha256": source_digests, "observations": observations}
    excerpt = canonical(observations)
    if len(excerpt) > 4000:
        raise ValueError("Case observation exceeds the evidence-span limit")
    return {"schemaVersion": "usct.evidence-span/v1", "evidenceId": evidence_id(corpus_sha256, case["id"]),
            "sourceSnapshotId": "sha256:" + corpus_sha256, "locatorKind": "json_pointer",
            "locatorValue": "/observations", "artifactSha256": digest(canonical(artifact)),
            "excerpt": excerpt, "excerptSha256": digest(excerpt), "extractorVersion": "quality-triage-observation/v1"}


def replay_rows(rows):
    runner = ROOT / "node_modules/.bin/tsx"
    if not runner.is_file():
        raise RuntimeError("Tracker's locked tsx installation is required for optional draft replay")
    completed = subprocess.run([str(runner), str(ROOT / "scripts/replay-quality-draft.ts")], cwd=ROOT,
                               input=canonical(rows), text=True, capture_output=True, timeout=30)
    if completed.returncode:
        raise ValueError("Draft replay failed adapter validation")
    return json.loads(completed.stdout)


def disposition(row, adapter):
    if not adapter["validationPassed"]:
        return {"disposition": "reject_invalid_evidence", "reason": "Draft adapter rejected cited evidence"}
    review = row.get("review")
    if review is None:
        return {"disposition": "unreviewed", "reason": "No fixture adjudication recorded"}
    if not isinstance(review, dict) or set(review) != {"disposition", "reason", "output_sha256"}:
        raise ValueError("Invalid synthetic review decision")
    if review["output_sha256"] != adapter["outputHash"]:
        return {"disposition": "unreviewed", "reason": "Review does not bind this exact output and evidence"}
    if review["disposition"] not in {"reject_unsupported", "retain_for_review", "abstain"}:
        raise ValueError("Unknown synthetic review disposition")
    if not isinstance(review["reason"], str) or not 0 < len(review["reason"].strip()) <= 1000:
        raise ValueError("A bounded review reason is required")
    return review


def evaluate(fixture, corpus_sha256, rubric_sha256, cases, deterministic, inputs):
    if (not isinstance(fixture, dict) or set(fixture) !=
            {"schema_version", "model_id", "corpus_sha256", "rubric_sha256", "cases"}
            or fixture["schema_version"] != "usct.synthetic-quality-draft/v1" or fixture["model_id"] != MODEL
            or fixture["corpus_sha256"] != corpus_sha256 or fixture["rubric_sha256"] != rubric_sha256):
        raise ValueError("Synthetic receipt must match the frozen corpus, rubric and model fixture")
    rows = fixture["cases"]
    if not isinstance(rows, list) or not 1 <= len(rows) <= 32:
        raise ValueError("Invalid number of synthetic draft cases")
    corpus = {c["id"]: c for c in cases}
    results = {r["id"]: r for r in deterministic["cases"]}
    requests, seen = [], set()
    for row in rows:
        if not isinstance(row, dict) or set(row) not in ({"id", "output"}, {"id", "output", "review"}):
            raise ValueError("Invalid synthetic draft case")
        key = row["id"]
        if not isinstance(key, str) or key not in corpus or key not in results or key in seen:
            raise ValueError("Draft case is absent or duplicated")
        seen.add(key)
        requests.append({"evidence": observed_evidence(corpus[key], results[key], corpus_sha256, inputs),
                         "output": row["output"]})
    receipts = []
    for row, replay in zip(rows, replay_rows(requests), strict=True):
        sources = [inputs[key] for key in corpus[row["id"]]["evidence"]]
        receipts.append({"id": row["id"], **replay, "source_inputs": sources,
                         "review": disposition(row, replay["adapter"])})
    return receipts


def summarize_draft(path, corpus_sha256, rubric_sha256, cases, deterministic, inputs):
    report = {"state": "not_run", "measured": dict.fromkeys(METRICS), "receipts": [],
              "measurement_limit": "No paired model inference or independently timed human review."}
    if path is None:
        return report
    try:
        receipts = evaluate(read_fixture(path), corpus_sha256, rubric_sha256, cases, deterministic, inputs)
    except OSError:
        return dict(report, state="invalid_receipt", error="Optional draft input or replay executable could not be opened.")
    except (ValueError, TypeError, KeyError, RecursionError):
        return dict(report, state="invalid_receipt", error="Optional draft failed format, evidence or freeze validation.")
    except (RuntimeError, subprocess.TimeoutExpired):
        return dict(report, state="replay_unavailable", error="Optional offline draft runner is unavailable or timed out.")
    return dict(report, state="synthetic_replay", corpus_sha256=corpus_sha256, rubric_sha256=rubric_sha256,
                receipts=receipts, synthetic_counts={"reviewed_cases": sum(item["review"]["disposition"] not in
                    {"unreviewed", "reject_invalid_evidence"} for item in receipts),
                    "unsupported_claims": sum(item["review"]["disposition"] == "reject_unsupported" for item in receipts)})
