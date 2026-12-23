"""Independent bounded tree-walk oracle for selected direct chapter neutral owner frames."""
from collections import Counter
import json
import re

from current_owner_frame_fold import canon, digest, validate_frame
from olrc_archive_member import read_retained_member
from regular_ordered_census import EDITION, HEX, N, NS, OWNER, _source_rows, need, read_roster

MAX_ORACLE_MEMBER = 2 * 1024**2
MAX_ORACLE_SCOPES = 8
FRAME_BYTES = 64 * 1024
FRAME_EVENTS = 4096
PLAN_KEYS = {"schema", "member", "memberBytes", "memberSha256", "memberCrc32", "edition",
             "rosterSha256", "titleId", "chapterId", "chapterIdentifier", "start", "count"}


def _plan(raw, pin):
    need(type(raw) is bytes and 0 < len(raw) <= 8192 and type(pin) is str and HEX.fullmatch(pin) and
         digest(raw) == pin, "oracle-plan-pin")
    p = json.loads(raw)
    need(type(p) is dict and p.keys() == PLAN_KEYS and canon(p) == raw and
         p["schema"] == "usct.private-regular-chapter-frame-selection/v1", "oracle-plan-wire")
    match = re.fullmatch(r"usc(0[1-9]|[1-9][0-9])\.xml", p["member"]) if type(p["member"]) is str else None
    need(match is not None and type(p["memberBytes"]) is int and 0 < p["memberBytes"] <= MAX_ORACLE_MEMBER and
         all(type(p[k]) is str and HEX.fullmatch(p[k]) for k in ("memberSha256", "rosterSha256")) and
         type(p["memberCrc32"]) is str and re.fullmatch(r"[a-f0-9]{8}", p["memberCrc32"]) and
         type(p["edition"]) is str and EDITION.fullmatch(p["edition"]) and
         all(type(p[k]) is str and OWNER.fullmatch(p[k]) for k in ("titleId", "chapterId")) and
         p["titleId"] != p["chapterId"] and type(p["start"]) is int and 0 <= p["start"] < 250000 and
         type(p["count"]) is int and 0 < p["count"] <= MAX_ORACLE_SCOPES and
         p["start"] + p["count"] <= 250000, "oracle-plan-scope")
    title = str(int(match[1]))
    need(type(p["chapterIdentifier"]) is str and re.fullmatch(r"/us/usc/t"+title+r"/ch[1-9][0-9]*[A-Za-z]*",
         p["chapterIdentifier"]), "oracle-plan-scope")
    return p, title


def _frame(owner, where, ordinal):
    context = [[N + name.removeprefix(NS + " "), ident, uid] for name, _, ident, uid in where[2:-1]]
    events = []
    width = 0
    direct_notes = 0
    def put(event):
        nonlocal width
        width += len(canon(event)) + 1
        need(width <= FRAME_BYTES and len(events) < FRAME_EVENTS, "oracle-frame-cap")
        events.append(event)
    def walk(node, depth):
        nonlocal direct_notes
        local = node.tag.rsplit("}", 1)[-1]
        need(depth == 0 or (local not in ("section", "courtRule") and
             (depth != 1 or node.tag.startswith(N))), "oracle-nested-owner-or-role")
        if local == "notes":
            direct_notes += 1
            need(depth == 1 and node.tag == N + "notes" and direct_notes == 1, "oracle-notes-scope")
        put(["open", node.tag, [list(x) for x in sorted(node.attrib.items())]])
        if node.text:
            put(["text", node.text])
        for child in node:
            walk(child, depth+1)
            if child.tail:
                put(["tail", child.tail])
        put(["close", node.tag])
    walk(owner, 0)
    frame = canon(dict(context=context, events=events, ownerOrdinal=ordinal, outcome="ordinary"))
    need(len(frame) <= FRAME_BYTES, "oracle-frame-cap")
    validate_frame(frame)
    return digest(frame)


class _ChapterSelection:
    def __init__(self, p, progress=None):
        self.p = p
        self.progress = progress if progress is not None else lambda _: None
        self.id_counts = Counter()
        self.chapter_count = 0
        self.offset = 0
        self.selected = []

    def element(self, node):
        for key, value in node.attrib.items():
            if key.rsplit("}", 1)[-1] == "id" and OWNER.fullmatch(value.strip().lower()):
                self.id_counts[value.strip().lower()] += 1
        if node.get("id") == self.p["titleId"]:
            need(node.tag == N + "title" and node.get("status") is None, "oracle-title-identity")
        if node.get("id") == self.p["chapterId"]:
            need(node.tag == N + "chapter" and node.get("identifier") == self.p["chapterIdentifier"] and
                 node.get("status") is None,
                 "oracle-chapter-identity")
            self.chapter_count += 1

    def owner(self, node, where, ordinal):
        if (len(where) != 5 or where[-2][0] != NS + " chapter" or
                tuple(where[-2][2:]) != (self.p["chapterIdentifier"], self.p["chapterId"])):
            return
        need(where[2][0] == NS + " title" and where[2][3] == self.p["titleId"], "oracle-chapter-identity")
        at = self.offset
        self.offset += 1
        if not self.p["start"] <= at < self.p["start"] + self.p["count"]:
            return
        uid = node.get("id")
        need(node.get("status") is None and self.id_counts[uid] == 1, "oracle-owner-status-or-identity")
        self.progress("selected-frame")
        frame_sha = _frame(node,where,ordinal)
        self.progress("tree-or-roster")
        scope = canon(dict(schema="usct.private-owner-notes-frame-scope/v1", member=self.p["member"],
            edition=self.p["edition"], memberSha256=self.p["memberSha256"], frameSha256=frame_sha,
            owner=uid, identifier=node.get("identifier"), ownerOrdinal=ordinal,
            physicalOrdinals=[x[1] for x in where], ownerQName=node.tag, publisherStatus=None))
        need(len(scope) <= 8192, "oracle-output-cap")
        self.selected.append((scope, digest(scope)))


def issue_retained_regular_chapter_frame_pins(source_path, *, plan_raw, plan_sha256, roster_raw, _progress=None):
    """Output scope bytes and neutral frame SHA only, after retained-byte verification."""
    progress = _progress if _progress is not None else lambda _: None
    phase = "oracle-plan-or-roster-held"
    try:
        p, title = _plan(plan_raw, plan_sha256)
        expected = read_roster(roster_raw, p["rosterSha256"])
        phase = "oracle-retained-source-or-scope-held"
        progress("reader-custody")
        def observe(read):
            progress("source-read")
            snapshot = bytearray()
            while chunk := read(32 * 1024):
                snapshot.extend(chunk)
                need(len(snapshot) <= MAX_ORACLE_MEMBER, "oracle-source-cap")
            progress("tree-or-roster")
            witness = _ChapterSelection(p, progress)
            actual = _source_rows(bytes(snapshot), title, p["edition"], _witness=witness)
            need(actual == expected and witness.chapter_count == 1 and
                 witness.id_counts[p["titleId"]] == witness.id_counts[p["chapterId"]] == 1 and
                 len(witness.selected) == p["count"], "oracle-roster-or-selection-mismatch")
            progress("reader-final-custody")
            return tuple(witness.selected)
        scopes = read_retained_member(source_path, p["memberBytes"], p["memberSha256"],
                                     int(p["memberCrc32"], 16), _observer=observe)
        progress("reader-returned")
    except (ValueError, TypeError, KeyError, IndexError, OSError, EOFError, RecursionError, UnicodeError):
        return dict(phase=phase, custody=None, censusAuthority=False, roleAuthority=False, releaseAuthority=False), ()
    return dict(phase="neutral-chapter-frame-pins-observed", custody="retained-member-bytes-verified",
                censusAuthority=False, roleAuthority=False, releaseAuthority=False), scopes


# Optional whole-member coordinate evidence. Existing selected-frame API and census receipt
# wire are unchanged. This uses tracked coordinates, never a digest-to-path reconstruction.
MAX_COORDINATE_WITNESS_BYTES = 2 * 1024**2
CENSUS_RECEIPT_KEYS = {
    "schema", "edition", "member", "memberSha256", "memberBytes", "memberCrc32", "archiveSha256",
    "comparedRosterSha256", "originalMemberEofVerified", "independentMembershipStatusChecked",
    "independentPhysicalOrderChecked", "nativeOwners", "publisherStatuses", "orderedIdentitySha256",
    "nativeCoordinatesSha256", "roleAuthority", "routeAuthority", "searchAuthority", "releaseEligible",
}
STOCK_STATUSES = {"active", "omitted", "repealed", "transferred", "reserved"}


def _reviewed_census(raw, pin, roster_raw):
    from hashlib import sha256
    from regular_ordered_census import MAX_MEMBER, append, wire
    need(type(raw) is bytes and 0 < len(raw) <= 4096 and type(pin) is str and HEX.fullmatch(pin) and
         digest(raw) == pin, "coordinate-census-pin")
    r = json.loads(raw)
    # The signed result is a dictionary. Detached review stores it in compact sorted ASCII.
    canonical = json.dumps(r, ensure_ascii=True, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("ascii")
    need(type(r) is dict and r.keys() == CENSUS_RECEIPT_KEYS and canonical == raw and
         r["schema"] == "usct.private-independent-native-ordered-census/v1" and
         all(r[k] is True for k in ("originalMemberEofVerified", "independentMembershipStatusChecked",
                                     "independentPhysicalOrderChecked")) and
         all(r[k] is False for k in ("roleAuthority", "routeAuthority", "searchAuthority", "releaseEligible")),
         "coordinate-census-wire")
    match = re.fullmatch(r"usc(0[1-9]|[1-9][0-9])\.xml", r["member"]) if type(r["member"]) is str else None
    need(match and type(r["edition"]) is str and EDITION.fullmatch(r["edition"]) and
         type(r["memberBytes"]) is int and 0 < r["memberBytes"] <= MAX_MEMBER and
         type(r["memberCrc32"]) is str and re.fullmatch(r"[a-f0-9]{8}", r["memberCrc32"]) and
         all(type(r[k]) is str and HEX.fullmatch(r[k]) for k in ("memberSha256", "archiveSha256")),
         "coordinate-census-member")
    expected = read_roster(roster_raw, r["comparedRosterSha256"])
    identity = sha256(b"usct-identity-census-v1\0")
    coordinates = sha256(b"usct-coordinates-v1\0")
    for row in expected:
        append(identity, row[:6])
        append(coordinates, row[6])
    counts = Counter(row[5] for row in expected)
    need(set(counts) <= STOCK_STATUSES and type(r["nativeOwners"]) is int and r["nativeOwners"] == len(expected) and
         wire(dict(sorted(counts.items()))) == wire(r["publisherStatuses"]) and
         r["orderedIdentitySha256"] == identity.hexdigest() and
         r["nativeCoordinatesSha256"] == coordinates.hexdigest() and
         len({row[6] for row in expected}) == len(expected), "coordinate-census-roster-mismatch")
    return r, str(int(match[1])), expected


class _CoordinateWitness:
    def __init__(self, expected):
        self.expected = expected
        self.rows = []
        self.ids = Counter()
        self.current_width = 0

    def element(self, node):
        for key, value in node.attrib.items():
            local = key.rsplit("}", 1)[-1].lower()
            if local in ("id", "identifier", "status"):
                need(key == local, "coordinate-shadowed-native-metadata")
            if local == "id" and OWNER.fullmatch(value.strip().lower()):
                self.ids[value.strip().lower()] += 1

    def owner(self, node, where, ordinal):
        from regular_ordered_census import MAX_DEPTH, domain, status_token
        need(ordinal == len(self.rows) < len(self.expected) and 4 <= len(where) <= MAX_DEPTH,
             "coordinate-witness-order")
        expected = self.expected[ordinal]
        # Include explicit root/main UUIDs in the global uniqueness check; nulls stay null.
        need(all(type(v) is list and len(v) == 4 and type(v[0]) is str and v[0].startswith(NS + " ")
                 and type(v[1]) is int and v[1] >= 0 and
                 all(k is None or type(k) is str and len(k.encode()) <= 160 for k in v[2:]) for v in where),
             "coordinate-witness-shape")
        owner, ident = node.get("id"), node.get("identifier")
        need(where[3][1] == expected[0] and where[-1][2:] == [ident,owner] and
             status_token(node.get("status")) == expected[5] and
             domain(b"usct-native-owner-id-v1", owner) == expected[3] and
             domain(b"usct-native-locator-v1", ident) == expected[4] and
             domain(b"usct-large-coordinate-v1", where) == expected[6] and
             all(self.ids[v[3].strip().lower()] == 1 for v in where if v[3] is not None and
                 OWNER.fullmatch(v[3].strip().lower())), "coordinate-witness-owner-mismatch")
        row = dict(ordinal=ordinal, owner=owner, identifier=ident,
                   publisherStatus=expected[5], physical=expected[:2], coordinateSha256=expected[6],
                   coordinates=[part[:] for part in where])
        self.current_width += len(canon(row)) + 1
        need(self.current_width <= MAX_COORDINATE_WITNESS_BYTES, "coordinate-witness-output-cap")
        self.rows.append(row)


def issue_retained_regular_coordinate_preimages(source_path, *, census_raw, census_sha256, roster_raw):
    """One optional exact retained ET pass; no frame/HTML, admission, or source authority."""
    phase = "coordinate-census-or-roster-held"
    flags = dict(censusAuthority=False, roleAuthority=False, routeAuthority=False,
                 searchAuthority=False, releaseAuthority=False)
    try:
        receipt, title, expected = _reviewed_census(census_raw, census_sha256, roster_raw)
        phase = "coordinate-retained-source-held"
        def observe(read):
            snapshot = bytearray()
            while chunk := read(32 * 1024):
                snapshot.extend(chunk)
                need(len(snapshot) <= receipt["memberBytes"], "coordinate-source-cap")
            witness = _CoordinateWitness(expected)
            actual = _source_rows(bytes(snapshot), title, receipt["edition"], _witness=witness)
            need(actual == expected and len(witness.rows) == len(expected), "coordinate-whole-roster-mismatch")
            return tuple(witness.rows)
        rows = read_retained_member(source_path, receipt["memberBytes"], receipt["memberSha256"],
                                    int(receipt["memberCrc32"], 16), _observer=observe)
        phase = "coordinate-witness-output-held"
        raw = canon(dict(schema="usct.private-regular-coordinate-preimages/v1", censusSha256=census_sha256,
                         rosterSha256=receipt["comparedRosterSha256"], member=receipt["member"],
                         memberSha256=receipt["memberSha256"], edition=receipt["edition"], rows=rows, **flags))
        need(len(raw) <= MAX_COORDINATE_WITNESS_BYTES, "coordinate-witness-output-cap")
    except (ValueError, TypeError, KeyError, IndexError, OSError, EOFError, RecursionError, UnicodeError):
        return dict(phase=phase, custody=None, **flags), None
    return dict(phase="regular-coordinate-preimages-observed", custody="retained-member-bytes-verified",
                witnessBytes=len(raw), witnessSha256=digest(raw), **flags), raw
