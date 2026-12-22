"""Opt-in Title 9 remainder observation; neither typed roles nor release authority."""
from io import BytesIO
import json
import re

from current_owner_frame_fold import canon, digest
from olrc_archive_member import read_retained_member
from regular_chapter_frame_pin_oracle import (
    N, NS, OWNER, _CoordinateWitness, _frame, _reviewed_census, _source_rows, need,
)
from regular_native_notes_observation import MAX_RETAINED_NOTES_BYTES, _SelectedNotes, _selected
from regular_streaming_census import _Roster
from uslm_stream_xml import feed_xml

MEMBER_CAP = 2 * 1024**2
NATIVE_GROUPS = ((8, 16), (16, 24), (24, 31), (31, 33))
ROLES = tuple(NS + " " + x for x in ("uscDoc", "main", "title", "chapter", "section"))
FLAGS = dict(censusAuthority=False, roleAuthority=False, routeAuthority=False,
             searchAuthority=False, releaseAuthority=False)


def _coordinate_input(raw, pin, r, census_sha, expected):
    need(type(raw) is bytes and 0 < len(raw) <= 64 * 1024 and
         type(pin) is str and re.fullmatch(r"[0-9a-f]{64}", pin) and digest(raw) == pin,
         "remaining-coordinate-pin")
    w = json.loads(raw)
    need(type(w) is dict and w.keys() == {
        "schema", "censusSha256", "rosterSha256", "member", "memberSha256", "edition", "rows",
        *FLAGS,
    } and canon(w) == raw and w["schema"] == "usct.private-regular-coordinate-preimages/v1" and
         all(w[k] is False for k in FLAGS) and
         (w["member"], w["edition"], w["memberSha256"], w["censusSha256"], w["rosterSha256"]) ==
         (r["member"], r["edition"], r["memberSha256"], census_sha, r["comparedRosterSha256"]) and
         type(w["rows"]) is list and len(w["rows"]) == len(expected) == 33,
         "remaining-coordinate-scope")
    return w["rows"]


class _Remainder(_CoordinateWitness):
    def __init__(self, expected, coordinates, receipt):
        super().__init__(expected)
        self.coordinates, self.receipt = coordinates, receipt
        self.groups = [[] for _ in NATIVE_GROUPS]
        self.held = set()

    def owner(self, node, where, ordinal):
        super().owner(node, where, ordinal)
        need(canon(self.rows[-1]) == canon(self.coordinates[ordinal]), "remaining-coordinate-join")
        if ordinal < 8:
            return
        group = next(i for i, (low, high) in enumerate(NATIVE_GROUPS) if low <= ordinal < high)
        need(tuple(x[0] for x in where) == ROLES and
             where[-2][2] == f"/us/usc/t9/ch{group+1}" and
             all(type(x[3]) is str and OWNER.fullmatch(x[3]) for x in where[2:]) and
             node.get("status") is None, "remaining-owner-group")
        try:
            frame_sha = _frame(node, where, ordinal)
        except (ValueError, RecursionError):
            self.held.add(ordinal)
            return
        scope = canon(dict(schema="usct.private-owner-notes-frame-scope/v1", member=self.receipt["member"],
                           edition=self.receipt["edition"], memberSha256=self.receipt["memberSha256"],
                           frameSha256=frame_sha, owner=node.get("id"), identifier=node.get("identifier"),
                           ownerOrdinal=ordinal, physicalOrdinals=[part[1] for part in where],
                           ownerQName=N+"section", publisherStatus=None))
        self.groups[group].append((scope, digest(scope)))


class _BatchTarget(_SelectedNotes):
    def __init__(self, edition, roster, selected, group_for):
        super().__init__("9", edition, roster, selected, output_cap=4 * MAX_RETAINED_NOTES_BYTES)
        self.group_for = group_for
        self.group_bytes = [0] * len(NATIVE_GROUPS)

    def end(self, tag):
        before = len(self.results)
        super().end(tag)
        if len(self.results) != before:
            report, raw = self.results[-1]
            group = self.group_for[report["ownerOrdinal"]]
            self.group_bytes[group] += len(raw) if raw is not None else 0
            need(self.group_bytes[group] <= MAX_RETAINED_NOTES_BYTES, "remaining-group-output-cap")


def observe_retained_title9_remaining_notes(source_path, *, census_raw, census_sha256,
                                            roster_raw, coordinate_raw, coordinate_sha256):
    """One held retained snapshot, then independent ET and streaming passes over those same bytes.

    A caller authenticates the detached census, coordinate and retained file custody.
    Returned tuples are private, ordered (ordinal, outcome, detached scope, neutral result);
    no caller may treat them as independent typed Notes expectations.
    """
    phase = "remaining-input-held"
    try:
        r, title, expected = _reviewed_census(census_raw, census_sha256, roster_raw)
        need(title == "9" and r["memberBytes"] <= MEMBER_CAP, "remaining-member")
        coords = _coordinate_input(coordinate_raw, coordinate_sha256, r, census_sha256, expected)
        phase = "remaining-source-or-custody-held"

        def observe(read):
            snapshot = bytearray()
            while chunk := read(32 * 1024):
                snapshot.extend(chunk)
                need(len(snapshot) <= r["memberBytes"], "remaining-member-cap")
            raw = bytes(snapshot)
            witness = _Remainder(expected, coords, r)
            need(_source_rows(raw, title, r["edition"], _witness=witness) == expected and
                 len(witness.rows) == 33, "remaining-whole-roster")
            selected, scopes, group_for = {}, {}, {}
            for group, pairs in enumerate(witness.groups):
                if not pairs:
                    continue
                verified = _selected(tuple(pairs), dict(member=r["member"], edition=r["edition"],
                                                        member_sha256=r["memberSha256"]))
                need(not selected.keys() & verified.keys(), "remaining-duplicate-owner")
                selected.update(verified)
                for s, scope, pin in verified.values():
                    ordinal = s["ownerOrdinal"]
                    need(ordinal not in scopes, "remaining-duplicate-ordinal")
                    scopes[ordinal] = (scope, pin)
                    group_for[ordinal] = group
            need(scopes.keys().isdisjoint(witness.held) and
                 scopes.keys() | witness.held == set(range(8, 33)), "remaining-selection-incomplete")
            roster = _Roster(BytesIO(roster_raw), len(roster_raw), r["comparedRosterSha256"])
            target = _BatchTarget(r["edition"], roster, selected, group_for)
            feed_xml(BytesIO(raw).read, target, MEMBER_CAP)
            actual = {report["ownerOrdinal"]: (report, wire) for report, wire in target.results}
            need(actual.keys() == scopes.keys() and list(actual) == sorted(scopes), "remaining-result-order")
            return tuple((i, "independent-frame-held", None, None) if i in witness.held else
                         (i, "neutral-observation-returned", scopes[i], actual[i]) for i in range(8, 33))

        results = read_retained_member(source_path, r["memberBytes"], r["memberSha256"],
                                       int(r["memberCrc32"], 16), _observer=observe)
    except (ValueError, TypeError, KeyError, IndexError, OSError, EOFError, RecursionError, UnicodeError):
        return dict(phase=phase, custody=None, **FLAGS), ()
    return dict(phase="remaining-neutral-scope-observed", custody="retained-member-bytes-verified",
                **FLAGS), results
