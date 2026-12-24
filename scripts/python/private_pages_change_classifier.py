"""Pure Pages change classifier. Advisory only; no deployment or gate authority.

The caller must separately authenticate the deployed tree, current signed tree,
live receipt and required-check behavior. A positive result is not a workflow
success. Missing or uncertain controls always mean the full Pages pipeline.
"""
import re

# Narrow initial reviewed candidates, outside apps/web build cwd and signed
# turbo globalDependencies ('scripts/lib/olrc-*.ts', historical modules,
# scripts/python/olrc_*.py and uslm_fidelity.py). No audit runtime module is
# excluded without a complete dependency review. Never infer directory exclusions.
OFFSITE = frozenset({
    "scripts/python/private_qualification_queue.py",
    "scripts/python/test_private_qualification_queue.py",
    "scripts/__tests__/source-audit-python.test.ts",
})
TREE_CAP = 4096
SHA = re.compile("[0-9a-f]{40}")
PATH = re.compile(r"[^\x00-\x1f\x7f]{1,320}")


def tree(rows):
    if type(rows) is not list or not 0 < len(rows) <= TREE_CAP:
        raise ValueError("tree roster")
    result = {}
    for row in rows:
        if type(row) is not dict or row.keys() != {"path", "mode", "type", "sha"}:
            raise ValueError("tree row")
        path, mode, kind, sha = (row[k] for k in ("path", "mode", "type", "sha"))
        if (type(path) is not str or not PATH.fullmatch(path) or path.startswith("/") or
            any(x in ("", ".", "..") for x in path.split("/")) or path in result or
            type(sha) is not str or not SHA.fullmatch(sha) or
            (mode, kind) not in (("100644", "blob"), ("100755", "blob"), ("120000", "blob"), ("160000", "commit"))):
            raise ValueError("tree row")
        result[path] = (mode, kind, sha)
    return result


def classify(*, event, baseline, current, controls):
    """No-op eligibility preview, not authorization. Inputs must be externally verified."""
    try:
        if event != "push" or type(controls) is not dict or controls.keys() != {
            "baselineSigned", "currentSigned", "baselineDeployVerified", "liveReceiptVerified",
            "requiredCheckPolicyVerified", "baselineTreeComplete", "currentTreeComplete",
            "baselineDataSha", "currentDataSha", "liveDataSha"
        }:
            return "full"
        flags=("baselineSigned","currentSigned","baselineDeployVerified","liveReceiptVerified",
               "requiredCheckPolicyVerified","baselineTreeComplete","currentTreeComplete")
        if not all(controls[k] is True for k in flags):
            return "full"
        data=controls["baselineDataSha"]
        if (type(data) is not str or not SHA.fullmatch(data) or
            data != controls["currentDataSha"] or data != controls["liveDataSha"]):
            return "full"
        a,b=tree(baseline),tree(current)
        # Bind the data submodule object independently, not merely a caller label.
        sub="apps/web/content-data"
        if a.get(sub)!=("160000","commit",data) or b.get(sub)!=a[sub]:
            return "full"
        changed={p for p in a.keys()|b.keys() if a.get(p)!=b.get(p)}
        # Mode changes, additions/deletions are held until separately reviewed.
        if not changed or not changed<=OFFSITE or any(
            p not in a or p not in b or a[p][:2]!=("100644","blob") or b[p][:2]!=a[p][:2] for p in changed):
            return "full"
        return "eligible-for-reviewed-noop"
    except (ValueError, TypeError, KeyError, RecursionError):
        return "full"
