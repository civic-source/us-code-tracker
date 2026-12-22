"""Opt-in regular native Notes observation. No typed role or publication authority."""
import json
import zlib
from zipfile import BadZipFile

from current_owner_frame_fold import canon, digest
from current_owner_notes_observation import HASH, MAX_FRAME, UUID, observe_owner_notes
from regular_streaming_census import N, NS, _NativeTarget, _verify_regular_streaming, need

CAPTURE_EVENTS = 4096
SCOPE_KEYS = {"schema", "member", "edition", "memberSha256", "frameSha256", "owner",
              "identifier", "ownerOrdinal", "physicalOrdinals", "ownerQName", "publisherStatus"}
CENSUS_KEYS = {"archive_bytes", "archive_sha256", "archive_entries", "member", "member_bytes",
               "member_sha256", "member_crc32", "edition", "expected_roster", "expected_roster_bytes",
               "expected_roster_sha256"}


def _selected(scopes, census):
    need(type(scopes) is tuple and 0 < len(scopes) <= 8, "notes-selection")
    selected = {}
    last = -1
    for item in scopes:
        need(type(item) is tuple and len(item) == 2, "notes-selection")
        raw, pin = item
        need(type(raw) is bytes and 0 < len(raw) <= 8192 and type(pin) is str and
             HASH.fullmatch(pin) and digest(raw) == pin, "notes-selection")
        s = json.loads(raw)
        need(type(s) is dict and s.keys() == SCOPE_KEYS and canon(s) == raw and
             s["schema"] == "usct.private-owner-notes-frame-scope/v1" and
             (s["member"], s["edition"], s["memberSha256"]) ==
             (census["member"], census["edition"], census["member_sha256"]) and
             s["ownerQName"] == N + "section" and s["publisherStatus"] is None and
             type(s["owner"]) is str and UUID.fullmatch(s["owner"]) and s["owner"] not in selected and
             type(s["identifier"]) is str and 0 < len(s["identifier"]) <= 240 and
             type(s["frameSha256"]) is str and HASH.fullmatch(s["frameSha256"]) and
             type(s["ownerOrdinal"]) is int and last < s["ownerOrdinal"] < 250000 and
             type(s["physicalOrdinals"]) is list and len(s["physicalOrdinals"]) in (4, 5, 6) and
             all(type(slot) is int and 0 <= slot < 250000 for slot in s["physicalOrdinals"]), "notes-selection")
        last = s["ownerOrdinal"]
        selected[s["owner"]] = (s, raw, pin)
    return selected


class _SelectedNotes(_NativeTarget):
    def __init__(self, title, edition, roster, selected):
        super().__init__(title, edition, roster)
        self.selected = selected
        self.identities = set()
        self.current = None
        self.events_out = None
        self.modes = []
        self.pending = []
        self.size = 0
        self.results = []

    def _owner(self, tag, attrs, slot):
        ordinal = self.count
        super()._owner(tag, attrs, slot)
        if attrs["id"] not in self.selected:
            return
        s, _, _ = self.selected[attrs["id"]]
        parents = [x.coordinate for x in self.stack]
        want = [NS + " " + x for x in ("uscDoc", "main", "title", "chapter", "subchapter")]
        need(self.current is None and [x[0] for x in parents] == want[:len(parents)] and
             (ordinal, attrs.get("identifier"), attrs.get("status")) ==
             (s["ownerOrdinal"], s["identifier"], None) and
             [x[1] for x in parents] + [slot] == s["physicalOrdinals"], "notes-owner-scope")
        self.current = (attrs["id"], [[N + name.split(" ", 1)[1], ident, uid]
                                      for name, _, ident, uid in parents[2:]])
        self.events_out = []
        self.size = 0

    def _event(self, event):
        if self.pending:
            self.events_out.append([self.modes[-1], "".join(self.pending)])
            self.pending.clear()
        self.size += len(canon(event)) + 1
        need(self.size <= MAX_FRAME and len(self.events_out) < CAPTURE_EVENTS, "notes-frame-cap")
        self.events_out.append(event)

    def start(self, tag, attrs):
        hits = [value.strip().lower() for key, value in attrs.items()
                if key.rsplit("}", 1)[-1] == "id" and value.strip().lower() in self.selected]
        for hit in hits:
            need(hits == [hit] and attrs.get("id") == hit and hit not in self.identities, "notes-id-shadow")
            self.identities.add(hit)
        super().start(tag, attrs)
        if self.current is not None:
            self._event(["open", tag, [list(pair) for pair in sorted(attrs.items())]])
            if self.modes:
                self.modes[-1] = "tail"
            self.modes.append("text")

    def data(self, text):
        super().data(text)
        if self.current is not None and text:
            self.size += len(canon(text)) - 2
            need(self.size <= MAX_FRAME, "notes-frame-cap")
            self.pending.append(text)

    def end(self, tag):
        super().end(tag)
        if self.current is None:
            return
        self._event(["close", tag])
        self.modes.pop()
        if not self.modes:
            owner, context = self.current
            s, raw, pin = self.selected[owner]
            frame = canon(dict(ownerOrdinal=s["ownerOrdinal"], outcome="ordinary",
                               context=context, events=self.events_out))
            self.results.append(observe_owner_notes(frame, frame_sha256=s["frameSha256"], scope=raw, scope_sha256=pin))
            self.current = self.events_out = None

    def close(self):
        result = super().close()
        need(self.current is None and len(self.results) == len(self.selected) and
             self.identities == self.selected.keys(), "notes-selection-incomplete")
        return result


def observe_regular_native_notes(archive_path, *, selected_scopes, **census):
    """Independently pinned whole roster + selected neutral frames; after authenticated EOF only."""
    phase = "selection-held"
    try:
        need(census.keys() == CENSUS_KEYS, "notes-selection")
        selected = _selected(selected_scopes, census)
        targets = []
        def target(title, edition, roster):
            need(not targets, "notes-repeated-parser")
            observer = _SelectedNotes(title, edition, roster, selected)
            targets.append(observer)
            return observer
        phase = "member-or-source-held"
        custody = _verify_regular_streaming(archive_path, **census, _target_factory=target)
        need(custody.get("originalMemberEofVerified") is True and len(targets) == 1 and
             len(targets[0].results) == len(selected), "notes-selection-incomplete")
        rows = tuple(targets[0].results)
    except (ValueError, TypeError, KeyError, IndexError, UnicodeError, RecursionError,
            OSError, EOFError, BadZipFile, zlib.error):
        return dict(phase=phase, memberEofVerified=False, roleAuthority=False, releaseAuthority=False), ()
    return dict(phase="neutral-owner-notes-observed", memberEofVerified=True,
                roleAuthority=False, releaseAuthority=False), rows
