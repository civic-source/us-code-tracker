"""Opt-in structural Notes AST oracle. Exact inert metadata, no role or release admission."""
from datetime import date
import json
import re

from current_owner_frame_fold import canon, digest
from olrc_archive_member import read_retained_member
from regular_chapter_frame_pin_oracle import MAX_ORACLE_MEMBER, _plan
from regular_ordinary_notes_oracle import (_TypedSelection, SCOPE_REPORT, bind_inventory, inventory, pinned)
from regular_ordered_census import HEX, N, OWNER, _source_rows, need, read_roster

SCHEMA = "usct.private-neutral-notes-ast/v1"
PLAN_SCHEMA = "usct.private-neutral-notes-ast-plan/v1"
MODEL_CAP = 32 * 1024
BATCH_MODEL_CAP = 64 * 1024
MAX_NOTES = 32
MAX_PARAGRAPHS = 32
MAX_ATOMS = 256
MAX_NODES = 1024
XML_SPACE = " \t\r\n"
FLAGS = dict(censusAuthority=False, roleAuthority=False, routeAuthority=False,
             searchAuthority=False, releaseAuthority=False)


def string(value, cap, *, nonblank=False):
    need(type(value) is str and len(value) <= cap, "neutral-ast-string")
    need(all(c in XML_SPACE or 0x20 <= ord(c) <= 0xd7ff or
             0xe000 <= ord(c) <= 0xfffd or 0x10000 <= ord(c) <= 0x10ffff for c in value),
         "neutral-ast-xml-character")
    need(len(value.encode("utf-8")) <= cap and (not nonblank or value.strip(XML_SPACE)), "neutral-ast-string")
    return value


def whitespace(value):
    value = string(value or "", MODEL_CAP)
    need(not value.strip(XML_SPACE), "neutral-ast-structural-whitespace")
    return value


def exact(node, local, attrs):
    need(node.tag == N + local and node.attrib == attrs, "neutral-ast-node")


def identity(node, counts, used):
    value = node.get("id")
    need(type(value) is str and OWNER.fullmatch(value) and counts[value] == 1 and value not in used,
         "neutral-ast-native-identity")
    used.add(value)
    return value


def literal(node):
    need(len(node) == 0, "neutral-ast-literal")
    return string(node.text or "", MODEL_CAP, nonblank=True)


def heading(node, cross):
    cls = "centered" if cross else "centered smallCaps"
    exact(node, "heading", {"class": cls})
    if cross:
        need(len(node) == 1, "neutral-ast-crossheading")
        bold = node[0]
        exact(bold, "b", {})
        body = dict(kind="strong", text=literal(bold))
        before, after = whitespace(node.text), whitespace(bold.tail)
    else:
        body = dict(kind="text", text=literal(node))
        before = after = ""
    return dict(**{"class": cls}, body=body, leadingWhitespace=before,
                innerTrailingWhitespace=after, followingWhitespace=whitespace(node.tail))


def paragraph(node, count):
    exact(node, "p", {"class": "indent0", "style": "-uslm-lc:I21"})
    atoms = []
    def put(atom):
        need(len(atoms) < MAX_ATOMS, "neutral-ast-atom-cap")
        count[0] += 1
        need(count[0] <= MAX_NODES, "neutral-ast-node-cap")
        atoms.append(atom)
    if node.text:
        put(dict(kind="text", text=string(node.text, MODEL_CAP)))
    for child in node:
        if child.tag == N + "date":
            iso = child.get("date")
            need(type(iso) is str and re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", iso), "neutral-ast-date")
            exact(child, "date", {"date": iso})
            date.fromisoformat(iso)
            put(dict(kind="date", iso=iso, text=literal(child)))
        elif child.tag == N + "ref":
            # Inert source metadata only: no URI parsing, normalization, resolution or fetch.
            locator = string(child.get("href"), 1024, nonblank=True)
            exact(child, "ref", {"href": locator})
            put(dict(kind="ref", locator=locator, text=literal(child)))
        else:
            need(False, "neutral-ast-inline-node")
        if child.tail:
            put(dict(kind="text", text=string(child.tail, MODEL_CAP)))
    need(atoms and any(a["kind"] != "text" or a["text"].strip(XML_SPACE) for a in atoms), "neutral-ast-empty-paragraph")
    return dict(**{"class": "indent0"}, style="-uslm-lc:I21", atoms=atoms,
                followingWhitespace=whitespace(node.tail))


def project(node, scope, scope_pin, counts):
    """Source-authenticated owner supplied by the retained ET selection; no locator or legal-role authority."""
    need(type(scope) is dict and set(scope) == {"schema", "member", "edition", "memberSha256", "owner", "identifier",
             "ownerOrdinal", "frameSha256", "physicalOrdinals", "ownerQName", "publisherStatus"}
         and scope["schema"] == "usct.private-owner-notes-frame-scope/v1"
         and type(scope_pin) is str and HEX.fullmatch(scope_pin) and digest(canon(scope)) == scope_pin
         and all(type(scope[k]) is str and HEX.fullmatch(scope[k]) for k in ("memberSha256", "frameSha256"))
         and type(scope["member"]) is str and re.fullmatch(r"usc(?:0[1-9]|[1-9][0-9])\.xml", scope["member"])
         and type(scope["edition"]) is str and re.fullmatch(r"Online@[1-9][0-9]{0,2}-[1-9][0-9]{0,4}(?:not[1-9][0-9]{0,4})?", scope["edition"])
         and type(scope["ownerOrdinal"]) is int and 0 <= scope["ownerOrdinal"] < 250000
         and type(scope["physicalOrdinals"]) is list and len(scope["physicalOrdinals"]) == 5
         and all(type(x) is int and 0 <= x < 250000 for x in scope["physicalOrdinals"])
         and type(scope["owner"]) is str and OWNER.fullmatch(scope["owner"])
         and type(scope["identifier"]) is str and 0 < len(scope["identifier"]) <= 240
         and scope["ownerQName"] == N + "section" and scope["publisherStatus"] is None
         and node.tag == N + "section" and node.get("id") == scope["owner"]
         and node.get("identifier") == scope["identifier"] and node.get("status") is None
         and counts[scope["owner"]] == 1, "neutral-ast-scope")
    candidates = [(i, child) for i, child in enumerate(node) if child.tag == N + "notes"]
    # _TypedSelection's independent frame builder rejects non-USLM direct children,
    # multiple/nested Notes and nested owners before this projector runs.
    if not candidates:
        return None
    need(len(candidates) == 1 and candidates[0][0] < 64, "neutral-ast-wrapper")
    slot, wrapper = candidates[0]
    used = {scope["owner"]}
    wid = identity(wrapper, counts, used)
    exact(wrapper, "notes", {"id": wid, "type": "uscNote"})
    need(1 <= len(wrapper) <= MAX_NOTES, "neutral-ast-note-cap")
    notes = []
    count = [1]
    for item in wrapper:
        nid = identity(item, counts, used)
        topic = string(item.get("topic"), 512, nonblank=True)
        need(len(topic) <= 128, "neutral-ast-topic-cap")
        style, role = item.get("style"), item.get("role")
        need(style in ("-uslm-lc:I74", "-uslm-lc:I86") and role in (None, "crossHeading"),
             "neutral-ast-source-role-style")
        attrs = dict(id=nid, topic=topic, style=style)
        if role is not None:
            attrs["role"] = role
        exact(item, "note", attrs)
        cross = role == "crossHeading"
        need((cross and style == "-uslm-lc:I74" and len(item) == 1) or
             (not cross and 2 <= len(item) <= 1 + MAX_PARAGRAPHS), "neutral-ast-paragraph-count")
        count[0] += 2 + len(item) - 1 + int(cross)
        need(count[0] <= MAX_NODES, "neutral-ast-node-cap")
        notes.append(dict(id=nid, topic=topic, style=style, role=role, leadingWhitespace=whitespace(item.text),
                          heading=heading(item[0], cross),
                          paragraphs=[paragraph(p, count) for p in list(item)[1:]],
                          followingWhitespace=whitespace(item.tail)))
    raw = canon(dict(schema=SCHEMA, member=scope["member"], edition=scope["edition"],
                     memberSha256=scope["memberSha256"], owner=scope["owner"], identifier=scope["identifier"],
                     ownerOrdinal=scope["ownerOrdinal"], frameSha256=scope["frameSha256"], scopeSha256=scope_pin,
                     wrapperSlot=slot, wrapper=dict(id=wid, type="uscNote", leadingWhitespace=whitespace(wrapper.text),
                                                    notes=notes, followingWhitespace=whitespace(wrapper.tail))))
    need(0 < len(raw) <= MODEL_CAP, "neutral-ast-model-cap")
    return raw


def issue_retained_neutral_notes_ast_plan(source_path, *, selection_raw, selection_sha256, roster_raw,
                                         scopes_raw, scopes_sha256, inventory_raw, inventory_sha256):
    """Distinct opt-in plan, exact independent model digest/width only after whole-roster retained EOF."""
    report = dict(phase="neutral-ast-input-held", rows=[], **FLAGS)
    try:
        selection, title = _plan(selection_raw, selection_sha256)
        expected = read_roster(roster_raw, selection["rosterSha256"])
        pinned(scopes_raw, scopes_sha256, 64 * 1024)
        records = inventory(inventory_raw, inventory_sha256, title, "PL " + selection["edition"][7:],
                            selection["memberSha256"])
        report["phase"] = "neutral-ast-custody-roster-or-scope-held"
        def observe(read):
            snapshot = bytearray()
            while chunk := read(32 * 1024):
                snapshot.extend(chunk)
                need(len(snapshot) <= MAX_ORACLE_MEMBER, "neutral-ast-source-cap")
            witness = _TypedSelection(selection)
            actual = _source_rows(bytes(snapshot), title, selection["edition"], _witness=witness)
            need(actual == expected and witness.chapter_count == 1 and
                 witness.id_counts[selection["titleId"]] == witness.id_counts[selection["chapterId"]] == 1 and
                 len(witness.selected) == len(witness.nodes) == selection["count"], "neutral-ast-roster")
            pairs = [[json.loads(raw), pin] for raw, pin in witness.selected]
            need(canon(dict(report=SCOPE_REPORT, scopes=pairs)) + b"\n" == scopes_raw, "neutral-ast-scope")
            outcomes, pins, width = [], [], 0
            for (scope, pin), node in zip(pairs, witness.nodes, strict=True):
                bind_inventory(node, scope, selection, records)
                try:
                    model = project(node, scope, pin, witness.id_counts)
                except ValueError:
                    outcomes.append(dict(ownerOrdinal=scope["ownerOrdinal"], phase="neutral-ast-source-shape-held"))
                    continue
                outcomes.append(dict(ownerOrdinal=scope["ownerOrdinal"],
                                     phase="neutral-ast-plan-row" if model is not None else "neutral-ast-notes-absent"))
                if model is not None:
                    width += len(model)
                    need(width <= BATCH_MODEL_CAP, "neutral-ast-batch-cap")
                    pins.append(dict(owner=scope["owner"], ownerOrdinal=scope["ownerOrdinal"], scopeSha256=pin,
                                     modelBytes=len(model), modelSha256=digest(model)))
            return pins, outcomes
        pins, outcomes = read_retained_member(source_path, selection["memberBytes"], selection["memberSha256"],
                                              int(selection["memberCrc32"], 16), _observer=observe)
        report["rows"] = outcomes
        if not pins:
            report["phase"] = "neutral-ast-no-supported-rows"
            return report, None
        result = canon(dict(schema=PLAN_SCHEMA, selectionSha256=selection_sha256, scopeFileSha256=scopes_sha256,
                            inventorySha256=inventory_sha256, memberSha256=selection["memberSha256"],
                            edition=selection["edition"], owners=pins))
        need(0 < len(result) <= 16 * 1024, "neutral-ast-plan-cap")
        report["phase"] = "neutral-ast-plan-ready"
        return report, result
    except (ValueError, TypeError, KeyError, IndexError, OSError, EOFError, RecursionError, UnicodeError):
        report["rows"] = []
        return report, None
