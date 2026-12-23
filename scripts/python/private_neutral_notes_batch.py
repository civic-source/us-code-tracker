"""Opt-in transport for independent ET / candidate frame Notes batches.

The detached control pin proves integrity, not authorization. External review,
scope-overlap reservation and bounded isolated process execution are required
before real use. Only a local one-shot marker is enforced here. All output
(including a receipt left by a failed call) is private candidate evidence until
an external true-exit and complete custody review; no publication authority.
"""
from contextlib import ExitStack
import json
import os
import stat

from current_owner_frame_fold import canon, digest, validate_frame
from neutral_notes_ast_oracle import (
    BATCH_MODEL_CAP, FLAGS, MODEL_CAP, PLAN_SCHEMA, issue_retained_neutral_notes_ast_plan,
)
from private_restored_batch_runner import exact_dir, exclusive, ident, leaf, stamp
from regular_chapter_frame_pin_oracle import _plan
from regular_native_notes_observation import MAX_FRAME, _selected, observe_retained_regular_native_notes
from regular_ordered_census import HEX, MAX_ROSTER, N, read_roster
from regular_ordinary_notes_oracle import INVENTORY_CAP, SCOPE_REPORT

CAP = 16 * 1024
FILES = {"selection.json": 8192, "roster.ndjson": MAX_ROSTER, "scopes.json": 64 * 1024}
MODES = ("independent-et", "candidate-frame")
ROW_PHASES = ("neutral-ast-plan-row", "neutral-ast-notes-absent", "neutral-ast-source-shape-held")


def need(ok):
    if not ok:
        raise ValueError("private-neutral-notes-batch-held")


def wire(value):
    return canon(value) + b"\n"


def pin(raw):
    return [len(raw), digest(raw)]


def canonical(raw, lf=False):
    obj = json.loads(raw)
    need(type(obj) is dict and (wire(obj) if lf else canon(obj)) == raw)
    return obj


def path_binding(value, fields):
    need(type(value) is list and len(value) == 2 and type(value[0]) is str and
         0 < len(value[0]) <= 1024 and os.path.isabs(value[0]) and os.path.realpath(value[0]) == value[0] and
         type(value[1]) is list and len(value[1]) == fields and all(type(x) is int for x in value[1]))
    return value


def dir_stable(fd, binding):
    path, expected = binding
    need(os.path.realpath(path) == path and ident(os.fstat(fd)) == expected == ident(os.lstat(path)))


def source_stable(binding, member_bytes):
    path, expected = binding
    actual = os.lstat(path)
    need(os.path.realpath(path) == path and stamp(actual) == expected and stat.S_ISREG(actual.st_mode) and
         stat.S_IMODE(actual.st_mode) == 0o400 and actual.st_uid == os.geteuid() and
         actual.st_nlink == 1 and actual.st_size == member_bytes)


def read_inputs(fd, pins, caps):
    need(type(pins) is dict and set(pins) == set(caps) == set(os.listdir(fd)))
    result = {}
    for name, cap in caps.items():
        raw, state = leaf(fd, name, cap)
        need(type(pins[name]) is list and len(pins[name]) == 2 and type(pins[name][0]) is int and
             pins[name] == pin(raw))
        result[name] = raw, state
    return result


def selection(raw, scope_raw, roster_raw):
    p, _ = _plan(raw, digest(raw))
    read_roster(roster_raw, p["rosterSha256"])
    bundle = canonical(scope_raw, lf=True)
    need(set(bundle) == {"report", "scopes"} and canon(bundle["report"]) == canon(SCOPE_REPORT) and
         type(bundle["scopes"]) is list and len(bundle["scopes"]) == p["count"])
    pairs = []
    for item in bundle["scopes"]:
        need(type(item) is list and len(item) == 2)
        pairs.append((canon(item[0]), item[1]))
    selected = _selected(tuple(pairs), dict(member=p["member"], edition=p["edition"], member_sha256=p["memberSha256"]))
    scopes = [s for s, _, _ in selected.values()]
    need(len(scopes) == p["count"] and all(len(s["physicalOrdinals"]) == 5 for s in scopes) and
         len({s["frameSha256"] for s in scopes}) == len(scopes))
    return p, tuple(pairs), scopes


def validated_expected(report, expected, raws, p, scopes):
    need(type(report) is dict and set(report) == {"phase", "rows", *FLAGS} and
         all(report[k] is False for k in FLAGS) and type(report["rows"]) is list and
         len(report["rows"]) == len(scopes))
    for row, scope in zip(report["rows"], scopes, strict=True):
        need(type(row) is dict and set(row) == {"ownerOrdinal", "phase"} and type(row["ownerOrdinal"]) is int and
             row["ownerOrdinal"] == scope["ownerOrdinal"] and row["phase"] in ROW_PHASES)
    selected = [s for row, s in zip(report["rows"], scopes, strict=True) if row["phase"] == ROW_PHASES[0]]
    if not selected:
        need(report["phase"] == "neutral-ast-no-supported-rows" and expected is None)
        return []
    need(report["phase"] == "neutral-ast-plan-ready" and type(expected) is bytes and 0 < len(expected) <= CAP)
    obj = canonical(expected)
    need(set(obj) == {"schema", "selectionSha256", "scopeFileSha256", "inventorySha256", "memberSha256",
                     "edition", "owners"} and obj["schema"] == PLAN_SCHEMA and
         obj["selectionSha256"] == digest(raws["selection.json"]) and
         obj["scopeFileSha256"] == digest(raws["scopes.json"]) and
         obj["inventorySha256"] == digest(raws["inventory.json"]) and
         obj["memberSha256"] == p["memberSha256"] and obj["edition"] == p["edition"] and
         type(obj["owners"]) is list and len(obj["owners"]) == len(selected))
    total = 0
    for item, s in zip(obj["owners"], selected, strict=True):
        need(type(item) is dict and set(item) == {"owner", "ownerOrdinal", "scopeSha256", "modelBytes", "modelSha256"} and
             item["owner"] == s["owner"] and type(item["ownerOrdinal"]) is int and
             item["ownerOrdinal"] == s["ownerOrdinal"] and item["scopeSha256"] == digest(canon(s)) and
             type(item["modelBytes"]) is int and 0 < item["modelBytes"] <= MODEL_CAP and
             type(item["modelSha256"]) is str and HEX.fullmatch(item["modelSha256"]))
        total += item["modelBytes"]
    need(total <= BATCH_MODEL_CAP)
    return selected


def expected_files(source, raws, p, scopes):
    report, expected = issue_retained_neutral_notes_ast_plan(
        source, selection_raw=raws["selection.json"], selection_sha256=digest(raws["selection.json"]),
        roster_raw=raws["roster.ndjson"], scopes_raw=raws["scopes.json"], scopes_sha256=digest(raws["scopes.json"]),
        inventory_raw=raws["inventory.json"], inventory_sha256=digest(raws["inventory.json"]))
    selected = validated_expected(report, expected, raws, p, scopes)
    return report, {"expected.json": expected} if selected else {}


def ordered_scopes(scopes):
    return [dict(ownerOrdinal=s["ownerOrdinal"], scopeSha256=digest(canon(s))) for s in scopes]


def reviewed_expected(raws, reviewed_pin, p, scopes, pairs):
    """The independently reviewed ET receipt pin is supplied by the external caller."""
    receipt_raw, expected = raws["et-receipt.json"], raws["expected.json"]
    need(type(reviewed_pin) is str and HEX.fullmatch(reviewed_pin) and digest(receipt_raw) == reviewed_pin)
    r = canonical(receipt_raw, lf=True)
    need(set(r) == {"schema","mode","controlSha256","attemptSha256","memberSha256","edition","report",
                    "orderedScopes","outputs","candidateOnly",*FLAGS} and
         r["schema"] == "usct.private-neutral-notes-batch-receipt/v2" and r["mode"] == MODES[0] and
         all(type(r[k]) is str and HEX.fullmatch(r[k]) for k in ("controlSha256","attemptSha256")) and
         r["memberSha256"] == p["memberSha256"] and r["edition"] == p["edition"] and
         canon(r["orderedScopes"]) == canon(ordered_scopes(scopes)) and
         canon(r["outputs"]) == canon({"expected.json":pin(expected)}) and
         r["candidateOnly"] is True and all(r[k] is False for k in FLAGS))
    selected = validated_expected(r["report"], expected, raws, p, scopes)
    need(bool(selected))
    wanted = {s["ownerOrdinal"] for s in selected}
    subset = tuple(pair for s, pair in zip(scopes, pairs, strict=True) if s["ownerOrdinal"] in wanted)
    need(len(subset) == len(selected))
    return r["report"], subset, selected


def frame_files(source, roster, p, pairs, scopes):
    report, frames = observe_retained_regular_native_notes(
        source, selected_scopes=pairs, member=p["member"], edition=p["edition"],
        member_bytes=p["memberBytes"], member_sha256=p["memberSha256"], member_crc32=p["memberCrc32"],
        expected_roster=roster, expected_roster_bytes=len(roster), expected_roster_sha256=p["rosterSha256"],
        full_frames=True)
    need(canon(report) == canon(dict(phase="neutral-owner-notes-observed", custody="retained-member-bytes-verified",
                                    memberEofVerified=True, roleAuthority=False, releaseAuthority=False)) and
         type(frames) is tuple and len(frames) == len(scopes))
    files = {}
    for i, ((ordinal, scope_pin, raw), scope) in enumerate(zip(frames, scopes, strict=True)):
        need(type(ordinal) is int and ordinal == scope["ownerOrdinal"] and scope_pin == digest(canon(scope)) and
             type(raw) is bytes and 0 < len(raw) <= MAX_FRAME and digest(raw) == scope["frameSha256"])
        validate_frame(raw)
        frame = canonical(raw)
        need(frame["ownerOrdinal"] == ordinal and frame["context"] == [
            [N + "title", "/us/usc/t" + str(int(p["member"][3:-4])), p["titleId"]],
            [N + "chapter", p["chapterIdentifier"], p["chapterId"]]])
        files[f"frame-{i:04d}.json"] = raw
    return report, files


def run_batch(control_raw, control_sha256):
    """Bind an externally pinned control and write bounded private outputs, never raw stdout."""
    try:
        need(type(control_raw) is bytes and 0 < len(control_raw) <= CAP and digest(control_raw) == control_sha256)
        c = canonical(control_raw, lf=True)
        need(c.get("mode") in MODES and c.get("schema") == "usct.private-neutral-notes-batch-control/v2")
        candidate = c["mode"] == MODES[1]
        need(set(c) == {"schema", "mode", "source", "inputs", "output", "files"} |
             ({"reviewedEtReceiptSha256"} if candidate else set()))
        source, inputs, output = path_binding(c["source"], 9), path_binding(c["inputs"], 5), path_binding(c["output"], 5)
        # Distinct private directories and one retained source. No ancestor aliases.
        for a, b in ((inputs, output), (inputs, source), (output, source)):
            need(os.path.commonpath([a[0], b[0]]) not in (a[0], b[0]))
        caps = FILES | {"inventory.json": INVENTORY_CAP}
        if candidate:
            caps |= {"expected.json": CAP, "et-receipt.json": CAP}
        with ExitStack() as stack:
            stage_fd = exact_dir(*inputs)
            stack.callback(os.close, stage_fd)
            out_fd = exact_dir(*output)
            stack.callback(os.close, out_fd)
            need(os.listdir(out_fd) == [])
            snapshots = read_inputs(stage_fd, c["files"], caps)
            raws = {n: v[0] for n, v in snapshots.items()}
            p, pairs, scopes = selection(raws["selection.json"], raws["scopes.json"], raws["roster.ndjson"])
            if candidate:
                independent_report, selected_pairs, selected = reviewed_expected(
                    raws, c["reviewedEtReceiptSha256"], p, scopes, pairs)
            source_stable(source, p["memberBytes"])
            attempt = wire(dict(schema="usct.private-neutral-notes-batch-attempt/v1",
                                controlSha256=control_sha256, mode=c["mode"], candidateOnly=True))
            state = {"attempt.json": (attempt, exclusive(out_fd, "attempt.json", attempt))}
            if not candidate:
                report, files = expected_files(source[0], raws, p, scopes)
            else:
                report, files = frame_files(source[0], raws["roster.ndjson"], p, selected_pairs, selected)
            def precheck():
                source_stable(source, p["memberBytes"])
                dir_stable(stage_fd, inputs)
                dir_stable(out_fd, output)
                need(read_inputs(stage_fd, c["files"], caps) == snapshots and set(os.listdir(out_fd)) == set(state))
                need(all(leaf(out_fd, n, len(v[0])) == v for n,v in state.items()))
            precheck()
            receipt = dict(schema="usct.private-neutral-notes-batch-receipt/v2", mode=c["mode"],
                           controlSha256=control_sha256, attemptSha256=digest(attempt),
                           memberSha256=p["memberSha256"], edition=p["edition"], report=report,
                           orderedScopes=ordered_scopes(scopes),
                           outputs={n:pin(v) for n,v in files.items()}, candidateOnly=True, **FLAGS)
            if candidate:
                receipt.update(reviewedEtReceiptSha256=c["reviewedEtReceiptSha256"],
                               expectedSha256=digest(raws["expected.json"]), independentReport=independent_report,
                               observedScopes=ordered_scopes(selected))
            terminal = wire(receipt)
            need(0 < len(terminal) <= CAP)
            for n, raw in files.items():
                state[n] = raw, exclusive(out_fd, n, raw)
            precheck()
            state["receipt.json"] = terminal, exclusive(out_fd, "receipt.json", terminal)
            precheck()
            return receipt
    except (ValueError, TypeError, KeyError, IndexError, OSError, EOFError, RecursionError, UnicodeError):
        raise ValueError("private-neutral-notes-batch-held") from None
