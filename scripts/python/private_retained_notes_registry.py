"""Private retained Notes purpose ledger; no source reads, process launch or authority.

Callers must independently review source, work order, registry bootstrap, stage and
true process/receipt lineage. Claim creation consumes scope permanently, even if
no child starts. This is separate from the restored-member acquisition registry.
"""
import fcntl
import os
import re
import stat

from private_restored_batch_runner import exact_dir, exclusive, ident, leaf, named, obj, sha, stamp, wire

MODES = ("frame-pins", "independent-et", "candidate-frame")
HEX = re.compile(r"[0-9a-f]{64}")
ID = re.compile(r"id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")
ED = re.compile(r"Online@[1-9][0-9]{0,2}-[1-9][0-9]{0,4}(?:not[1-9][0-9]{0,4})?")
MEMBER = re.compile(r"usc(?:0[1-9]|[1-9][0-9])\.xml")
AUTH = "usct.private-retained-notes-scope-approval/v1"
CLAIM = "usct.private-retained-notes-scope-claim/v1"
HISTORY = "usct.private-retained-notes-scope-history/v1"
TERMINAL = "usct.private-retained-notes-scope-terminal/v1"
CAP = 65536
MAX_LEAVES = 4096


def need(ok):
    if not ok:
        raise ValueError("private-retained-notes-scope-held")


def exact(v, keys):
    return type(v) is dict and set(v) == set(keys)


def pin(v):
    return type(v) is str and HEX.fullmatch(v) is not None


def owner_row(row):
    need(exact(row, ("ownerOrdinal", "owner", "coordinateSha256"))
         and type(row["ownerOrdinal"]) is int and 0 <= row["ownerOrdinal"] < 250000
         and type(row["owner"]) is str and ID.fullmatch(row["owner"]) and pin(row["coordinateSha256"]))
    return row


def identity(v):
    need(type(v["edition"]) is str and ED.fullmatch(v["edition"])
         and type(v["member"]) is str and MEMBER.fullmatch(v["member"])
         and pin(v["memberSha256"]) and v["mode"] in MODES)
    return (v["edition"], v["memberSha256"], v["mode"])


def targets(v):
    edition, member, mode = identity(v)
    rows = v["owners"]
    need(type(rows) is list and 1 <= len(rows) <= 8)
    result = []
    prev = -1
    identities = set()
    for row in rows:
        owner_row(row)
        need(row["ownerOrdinal"] > prev and row["owner"] not in identities)
        prev = row["ownerOrdinal"]
        identities.add(row["owner"])
        # The stable owner tuple separately refuses contradictory coordinate repins.
        stable = (edition, member, row["owner"], mode)
        key = sha(wire([*stable, row["coordinateSha256"]]))
        result.append((stable, key))
    return result


def approval(v):
    need(exact(v, ("schema", "edition", "member", "memberSha256", "mode", "owners",
                   "workOrderSha256", "stageControlSha256", "rosterSha256", "coordinateWitnessSha256",
                   "scopeReviewSha256", "dependency"))
         and v["schema"] == AUTH and all(pin(v[k]) for k in ("workOrderSha256", "stageControlSha256",
              "rosterSha256", "coordinateWitnessSha256", "scopeReviewSha256")))
    keys = targets(v)
    dep = v["dependency"]
    if v["mode"] == "candidate-frame":
        need(exact(dep, ("claimSha256", "terminalSha256", "expectedResultSha256",
                        "reviewedEtReceiptSha256", "independentPostflightSha256"))
             and all(pin(x) for x in dep.values()))
    else:
        need(dep is None)
    return keys


def claim(raw):
    v = obj(raw)
    need(exact(v, ("schema", "approval", "approvalSha256")) and v["schema"] == CLAIM
         and pin(v["approvalSha256"]) and sha(wire(v["approval"])) == v["approvalSha256"])
    return v, approval(v["approval"])


def terminal(raw, claim_id, a):
    v = obj(raw)
    need(exact(v, ("schema", "claimSha256", "state", "workerReturncode", "wrapperReturncode",
                   "resultSha256", "etReceiptSha256", "supportedOwners"))
         and v["schema"] == TERMINAL and v["claimSha256"] == claim_id
         and v["state"] in ("returned", "held")
         and all(x is None or type(x) is int and -255 <= x <= 255
                 for x in (v["workerReturncode"], v["wrapperReturncode"]))
         and all(x is None or pin(x) for x in (v["resultSha256"], v["etReceiptSha256"]))
         and type(v["supportedOwners"]) is list)
    if v["state"] == "returned":
        need(v["workerReturncode"] == v["wrapperReturncode"] == 0 and pin(v["resultSha256"]))
        if a["mode"] == "independent-et":
            need(pin(v["etReceiptSha256"]))
            ids = {x["owner"]: x for x in a["owners"]}
            for x in v["supportedOwners"]:
                owner_row(x)
                need(x["owner"] in ids and x == ids[x["owner"]])
            # Exact ordered subset, no repeats; empty supported set remains a consumed result.
            selected = {x["owner"] for x in v["supportedOwners"]}
            need(v["supportedOwners"] == [x for x in a["owners"] if x["owner"] in selected])
        else:
            need(v["etReceiptSha256"] is None and v["supportedOwners"] == [])
    else:
        need(v["supportedOwners"] == [])
    return v


def scan(reg, history_sha):
    raw, _ = leaf(reg, "history.json", CAP)
    need(pin(history_sha) and sha(raw) == history_sha)
    history = obj(raw)
    need(exact(history, ("schema", "reviewSha256", "consumed")) and history["schema"] == HISTORY
         and pin(history["reviewSha256"]) and type(history["consumed"]) is list and len(history["consumed"]) <= 512)
    stable, keys = set(), set()
    def add(rows):
        for owner, key in rows:
            need(owner not in stable and key not in keys)
            stable.add(owner); keys.add(key)
    for tombstone in history["consumed"]:
        need(exact(tombstone, ("edition", "member", "memberSha256", "mode", "owners", "evidenceSha256"))
             and pin(tombstone["evidenceSha256"]))
        add(targets(tombstone))
    names = os.listdir(reg)
    need(len(names) <= MAX_LEAVES and "lock" in names and "history.json" in names)
    claims, terminals = {}, {}
    for n in names:
        if n in ("lock", "history.json"):
            continue
        m = re.fullmatch(r"claim-([0-9a-f]{64})\.json", n)
        t = re.fullmatch(r"terminal-([0-9a-f]{64})\.json", n)
        need(m is not None or t is not None)
        body, _ = leaf(reg, n, CAP)
        if m:
            need(sha(body) == m[1])
            v, rows = claim(body)
            add(rows); claims[m[1]] = v["approval"]
        else:
            terminals[t[1]] = body
    for k, b in terminals.items():
        need(k in claims)
        terminal(b, k, claims[k])
    # Validate every prior candidate dependency too, not only the requested one.
    for a in claims.values():
        dependency(a, claims, terminals)
    return stable, keys, claims, terminals


def dependency(a, claims, terminals):
    if a["mode"] != "candidate-frame":
        return
    d = a["dependency"]; k = d["claimSha256"]
    need(k in claims and k in terminals and sha(terminals[k]) == d["terminalSha256"])
    prev = claims[k]
    t = terminal(terminals[k], k, prev)
    need(prev["mode"] == "independent-et" and t["state"] == "returned"
         and all(a[x] == prev[x] for x in ("edition", "member", "memberSha256",
                                         "rosterSha256", "coordinateWitnessSha256", "workOrderSha256"))
         and t["resultSha256"] == d["expectedResultSha256"]
         and t["etReceiptSha256"] == d["reviewedEtReceiptSha256"]
         and a["owners"] == t["supportedOwners"])


def with_registry(path, registry_id, lock_stamp, history_sha, fn):
    reg = exact_dir(path, registry_id)
    try:
        lock = os.open("lock", os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_CLOEXEC, dir_fd=reg)
        try:
            s = os.fstat(lock)
            need(stat.S_ISREG(s.st_mode) and stat.S_IMODE(s.st_mode) == 0o600 and s.st_nlink == 1
                 and s.st_uid == os.geteuid() and stamp(s) == lock_stamp == stamp(named(reg,"lock")))
            fcntl.flock(lock, fcntl.LOCK_EX)
            def live():
                need(ident(os.fstat(reg)) == registry_id == ident(os.lstat(path)) and
                     stamp(os.fstat(lock)) == lock_stamp == stamp(named(reg,"lock")))
            live()
            state = scan(reg, history_sha)
            live()
            result = fn(reg, state)
            live()
            return result
        finally:
            os.close(lock)
    finally:
        os.close(reg)


def reserve(*, path, registry_id, lock_stamp, history_sha, approval_raw, approval_sha):
    """Consume one entire ordered scope. Caller must NOT adopt a pre-existing claim."""
    need(type(approval_raw) is bytes and 0 < len(approval_raw) <= CAP and pin(approval_sha)
         and sha(approval_raw) == approval_sha)
    a = obj(approval_raw); requested = approval(a)
    body = wire(dict(schema=CLAIM, approval=a, approvalSha256=approval_sha))
    need(len(body) <= CAP)
    claim_id = sha(body)
    def commit(reg, state):
        stable, keys, claims, terminals = state
        dependency(a, claims, terminals)
        need(all(owner not in stable and key not in keys for owner, key in requested))
        exclusive(reg, "claim-"+claim_id+".json", body)
        return claim_id, body
    return with_registry(path, registry_id, lock_stamp, history_sha, commit)


def record_terminal(*, path, registry_id, lock_stamp, history_sha, claim_id, terminal_raw):
    """Only the owning parent may call after recording actual true exit transport.
    This validates immutable metadata joins, not truth or independent proof.
    Missing/failed terminal never unconsumes the claim.
    """
    need(pin(claim_id) and type(terminal_raw) is bytes and 0 < len(terminal_raw) <= CAP)
    def commit(reg, state):
        _, _, claims, terminals = state
        need(claim_id in claims and claim_id not in terminals)
        terminal(terminal_raw, claim_id, claims[claim_id])
        exclusive(reg, "terminal-"+claim_id+".json", terminal_raw)
        return sha(terminal_raw)
    return with_registry(path, registry_id, lock_stamp, history_sha, commit)
