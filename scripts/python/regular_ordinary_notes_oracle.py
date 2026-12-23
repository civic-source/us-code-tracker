"""Independent ET expected model digests for bounded direct ordinary Notes.

Never use candidate neutral/model bytes to populate expected projection hashes.
The external pins authenticate exact caller-reviewed input bytes, not authority.
"""
from datetime import date
import json
import re

from current_owner_frame_fold import canon, digest
from olrc_archive_member import read_retained_member
from regular_chapter_frame_pin_oracle import MAX_ORACLE_MEMBER, _ChapterSelection, _plan
from regular_ordered_census import HEX, MAX_ROWS, N, OWNER, _source_rows, need, read_roster
from title_root_observation import publication_matches

XML_SPACE = " \t\r\n"
ACT = re.compile(r"/us/act/[0-9]{4}-[0-9]{2}-[0-9]{2}/ch[0-9]+/s[0-9]+")
STAT = re.compile(r"/us/stat/[0-9]+/[0-9]+")
SINGLE_EXCLUSION_EDITION = re.compile(r"Online@[1-9][0-9]{1,2}-[1-9][0-9]{0,4}(?:not[1-9][0-9]{0,4})?")
MODEL_CAP = 8192
INVENTORY_CAP = 2 * 1024**2
SCOPE_CAP = 64 * 1024
INVENTORY_FIELDS = {"publisherId", "identifier", "label", "chapterIdentifier", "sourceStatus",
                    "disposition", "path", "members"}
SCOPE_REPORT = dict(censusAuthority=False, custody="retained-member-bytes-verified",
                    phase="neutral-chapter-frame-pins-observed", releaseAuthority=False,
                    roleAuthority=False)


def pinned(raw, pin, cap):
    need(type(raw) is bytes and 0 < len(raw) <= cap and type(pin) is str and HEX.fullmatch(pin)
         and digest(raw) == pin, "ordinary-oracle-pin")


def inventory(raw, pin, title, edition, member_pin):
    pinned(raw, pin, INVENTORY_CAP)
    obj = json.loads(raw)
    need(type(obj) is dict and obj.keys() == {"records", "release", "schema", "sourceSha256", "title"}
         and obj["schema"] == "usct.publisher-owner-inventory/v1" and obj["release"] == edition
         and obj["title"] == title and obj["sourceSha256"] == member_pin
         and (raw == canon(obj) or raw == canon(obj) + b"\n")
         and type(obj["records"]) is list and 0 < len(obj["records"]) <= MAX_ROWS, "ordinary-inventory")
    records, prior = {}, ""
    for row in obj["records"]:
        need(type(row) is dict and row.keys() == INVENTORY_FIELDS, "ordinary-inventory")
        uid = row["publisherId"]
        need(type(uid) is str and OWNER.fullmatch(uid) and uid > prior, "ordinary-inventory")
        records[uid] = row
        prior = uid
    return records


def exact_node(node, name, attrs):
    need(node.tag == N+name and node.attrib == attrs, "ordinary-note-shape")


def literal(node):
    need(not len(node) and (node.text or "").strip(XML_SPACE), "ordinary-note-literal")
    return node.text


def structural(node, count):
    need(len(node) == count and not (node.text or "").strip(XML_SPACE)
         and all(not (child.tail or "").strip(XML_SPACE) for child in node), "ordinary-note-shape")
    return list(node)


def publisher_id(node):
    value = node.get("id")
    need(type(value) is str and OWNER.fullmatch(value), "ordinary-note-id")
    return value


def paragraph(p):
    exact_node(p, "p", {"class": "indent0", "style": "-uslm-lc:I21"})
    need(len(p) == 2, "ordinary-note-reference-order")
    atoms = [{"kind": "text", "text": p.text}] if p.text else []
    for child, pattern in zip(p, (ACT, STAT), strict=True):
        href = child.get("href")
        need(type(href) is str and pattern.fullmatch(href), "ordinary-note-reference-order")
        exact_node(child, "ref", {"href": href})
        atoms.append({"kind": "locator", "locator": href, "text": literal(child)})
        if child.tail:
            atoms.append({"kind": "text", "text": child.tail})
    return atoms


def quote_parts(node):
    parts = [node.text] if node.text else []
    for child in node:
        parts.append(child)
        if child.tail:
            parts.append(child.tail)
    return parts


def quote_ref(node, pattern):
    need(not isinstance(node, str), "ordinary-quote-reference")
    href = node.get("href")
    need(type(href) is str and re.fullmatch(pattern, href), "ordinary-quote-reference")
    exact_node(node, "ref", {"href": href})
    return {"kind": "locator", "locator": href, "text": literal(node)}


def quote_date(node):
    need(not isinstance(node, str), "ordinary-quote-date")
    iso = node.get("date")
    need(type(iso) is str and re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", iso), "ordinary-quote-date")
    exact_node(node, "date", {"date": iso})
    date.fromisoformat(iso)
    return {"kind": "date", "iso": iso, "text": literal(node)}


def classless_quote(p):
    exact_node(p, "p", {})
    parts = quote_parts(p)
    need(len(parts) in (8, 10), "ordinary-quote-shape")
    source, comma, signed, comma2, statute, lead, q, tail = parts[:8]
    need(comma == comma2 == ", " and lead == ", provided that: "
         and not isinstance(q, str) and isinstance(tail, str), "ordinary-quote-delimiters")
    publication = quote_ref(source, r"/us/pl/[0-9]+/[0-9]+/s[0-9]+")
    origin = publication["locator"]
    exact_node(q, "quotedContent", {"origin": origin})
    inside = quote_parts(q)
    need(1 <= len(inside) <= 5 and isinstance(inside[0], str) and isinstance(inside[-1], str)
         and inside[0].startswith("“") and inside[-1].endswith("”"), "ordinary-quote-boundary")
    nested, kinds = [], []
    for item in inside:
        if isinstance(item, str):
            nested.append({"kind": "text", "text": item})
        elif item.tag == N+"date":
            nested.append(quote_date(item))
            kinds.append("date")
        else:
            nested.append(quote_ref(item, r"/us/usc/t[0-9]+/s[0-9]+[a-z]?"))
            kinds.append("ref")
    need(kinds in ([], ["date"], ["ref", "date"]), "ordinary-quote-atom-order")
    atoms = [publication, {"kind": "text", "text": comma}, quote_date(signed),
             {"kind": "text", "text": comma2}, quote_ref(statute, r"/us/stat/[0-9]+/[0-9]+"),
             {"kind": "text", "text": lead}, {"kind": "quote", "origin": origin, "children": nested},
             {"kind": "text", "text": tail}]
    if len(parts) == 8:
        need(not tail.strip(XML_SPACE), "ordinary-quote-tail")
    else:
        effective, period = parts[8:]
        need(tail.strip() and period == ".", "ordinary-quote-tail")
        atoms.extend([quote_date(effective), {"kind": "text", "text": period}])
    return atoms


def ordinary_effective_date(groups, counts):
    """Exact native cross-heading and one of two disjoint paragraph profiles."""
    statutory, effective = groups
    sid, eid = publisher_id(statutory), publisher_id(effective)
    exact_node(statutory, "note", {"id": sid, "topic": "statutoryNotes",
                                  "style": "-uslm-lc:I74", "role": "crossHeading"})
    exact_node(effective, "note", {"id": eid, "topic": "effectiveDate", "style": "-uslm-lc:I74"})
    heading, = structural(statutory, 1)
    exact_node(heading, "heading", {"class": "centered"})
    bold, = structural(heading, 1)
    exact_node(bold, "b", {})
    label = literal(bold)
    heading, p = structural(effective, 2)
    exact_node(heading, "heading", {"class": "centered smallCaps"})
    if not p.attrib:
        atoms = classless_quote(p)
    else:
        exact_node(p, "p", {"class": "indent0", "style": "-uslm-lc:I21"})
        need(len(p) in (3, 4), "ordinary-effective-reference-order")
        atoms = [{"kind": "text", "text": p.text}] if p.text else []
        for child in list(p)[:-2]:
            iso = child.get("date")
            need(type(iso) is str and re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", iso),
                 "ordinary-effective-date")
            exact_node(child, "date", {"date": iso})
            # Calendar validity excludes year zero in this deliberately narrow profile.
            date.fromisoformat(iso)
            atoms.append({"kind": "date", "iso": iso, "text": literal(child)})
            if child.tail:
                atoms.append({"kind": "text", "text": child.tail})
        for child, pattern in zip(list(p)[-2:], (r"/us/pl/[0-9]+/[0-9]+/s[0-9]+",
                                                 r"/us/usc/t[0-9]+/s[0-9]+[a-z]?"), strict=True):
            href = child.get("href")
            need(type(href) is str and re.fullmatch(pattern, href), "ordinary-effective-reference-order")
            exact_node(child, "ref", {"href": href})
            atoms.append({"kind": "locator", "locator": href, "text": literal(child)})
            if child.tail:
                atoms.append({"kind": "text", "text": child.tail})
    need(sid != eid and counts[sid] == counts[eid] == 1, "ordinary-note-identity")
    return [
        {"id": sid, "topic": "statutoryNotes", "publisherRole": "crossHeading",
         "heading": {"level": 3, "text": label, "strong": True}, "paragraph": None},
        {"id": eid, "topic": "effectiveDate", "publisherRole": None,
         "heading": {"level": 4, "text": literal(heading), "strong": False}, "paragraph": atoms},
    ]


class _TypedSelection(_ChapterSelection):
    """Reuse authenticated native scope traversal only; model comes from ET nodes."""
    def __init__(self, plan):
        super().__init__(plan)
        self.nodes = []

    def element(self, node):
        super().element(node)
        if node.get("id") == self.p["titleId"]:
            need(node.attrib.keys() == {"id", "identifier"}, "ordinary-title-ancestry")
        elif node.get("id") == self.p["chapterId"]:
            need(node.attrib.keys() <= {"id", "identifier", "style"}
                 and node.get("style") in (None, "-uslm-lc:I81"), "ordinary-chapter-ancestry")
        elif node.tag == N + "main":
            need(not node.attrib, "ordinary-main-ancestry")

    def owner(self, node, where, ordinal):
        before = len(self.selected)
        super().owner(node, where, ordinal)
        if len(self.selected) > before:
            self.nodes.append(node)


def project(node, scope, counts, plan, edition):
    """Independently construct the signed JSON.stringify field order, no DTO input."""
    need(node.attrib.keys() <= {"id", "identifier", "style"}
         and node.get("style") in (None, "-uslm-lc:I80"), "ordinary-section-role")
    candidates = [(slot, child) for slot, child in enumerate(node) if child.tag == N + "notes"]
    if not candidates:
        return None
    need(len(candidates) == 1, "ordinary-note-wrapper")
    slot, wrapper = candidates[0]
    wid = publisher_id(wrapper)
    need(slot < 64 and not (wrapper.tail or "").strip(XML_SPACE), "ordinary-note-slot-tail")
    exact_node(wrapper, "notes", {"id": wid, "type": "uscNote"})
    if len(wrapper) == 2:
        typed = ordinary_effective_date(structural(wrapper, 2), counts)
        ids = [wid, *(group["id"] for group in typed)]
        need(len(set(ids)) == len(ids) and counts[wid] == 1, "ordinary-note-identity")
    else:
        note, = structural(wrapper, 1)
        nid = publisher_id(note)
        need(wid != nid and counts[wid] == counts[nid] == 1, "ordinary-note-identity")
        exact_node(note, "note", {"id": nid, "topic": "derivation", "style": "-uslm-lc:I74"})
        heading, p = structural(note, 2)
        exact_node(heading, "heading", {"class": "centered smallCaps"})
        typed = {"id": nid, "topic": "derivation", "publisherRole": None,
                 "heading": {"level": 3, "text": literal(heading), "strong": False},
                 "paragraph": paragraph(p)}
        typed = [typed]
    model = dict(owner=scope["owner"], identifier=scope["identifier"], edition=edition,
                 memberSha256=plan["memberSha256"], chapterIdentifier=plan["chapterIdentifier"],
                 chapterId=plan["chapterId"], wrapper=wid, notes=typed, titleId=plan["titleId"],
                 wrapperSlot=slot)
    output = json.dumps(model, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")
    need(0 < len(output) <= MODEL_CAP, "ordinary-model-cap")
    return digest(output)


def bind_inventory(node, scope, plan, records):
    uid = scope["owner"]
    ident = scope["identifier"]
    id_prefix = plan["chapterIdentifier"].split("/ch", 1)[0]+"/s"
    need(ident.startswith(id_prefix) and re.fullmatch(r"[1-9][0-9]*[a-z]?", ident[len(id_prefix):]),
         "ordinary-owner-locator")
    nums = [n for n in node if n.tag == N+"num"]
    need(uid in records and len(nums) == 1, "ordinary-inventory-identity")
    row = records[uid]
    need(row["identifier"] == ident and row["chapterIdentifier"] == plan["chapterIdentifier"]
         and row["sourceStatus"] is None and row["disposition"] == "chapter" and row["members"] is None
         and row["label"] == nums[0].get("value") == ident[len(id_prefix):], "ordinary-inventory-identity")


def observe(read, selection, title, expected, scopes_raw, records, edition):
    snapshot = bytearray()
    while chunk := read(32 * 1024):
        snapshot.extend(chunk)
        need(len(snapshot) <= MAX_ORACLE_MEMBER, "ordinary-source-cap")
    witness = _TypedSelection(selection)
    rows = _source_rows(bytes(snapshot), title, selection["edition"], _witness=witness)
    need(rows == expected and witness.chapter_count == 1 and
         witness.id_counts[selection["titleId"]] == witness.id_counts[selection["chapterId"]] == 1
         and len(witness.selected) == len(witness.nodes) == selection["count"], "ordinary-source-roster")
    scopes = [[json.loads(raw), pin] for raw, pin in witness.selected]
    need(canon(dict(report=SCOPE_REPORT, scopes=scopes)) + b"\n" == scopes_raw, "ordinary-source-scope")
    pins, outcomes = [], []
    for (scope, _), node in zip(scopes, witness.nodes, strict=True):
        bind_inventory(node, scope, selection, records)
        ordinal = scope["ownerOrdinal"]
        try:
            projection = project(node, scope, witness.id_counts, selection, edition)
        except ValueError:
            outcomes.append(dict(ownerOrdinal=ordinal, phase="ordinary-source-shape-held"))
            continue
        outcomes.append(dict(ownerOrdinal=ordinal, phase="ordinary-plan-row" if projection else "ordinary-notes-absent"))
        if projection:
            pins.append(dict(owner=scope["owner"], ownerOrdinal=ordinal, projectionSha256=projection))
    return pins, outcomes


def issue_retained_ordinary_notes_plan(source_path, *, selection_raw, selection_sha256, roster_raw,
                                      scopes_raw, scopes_sha256, inventory_raw, inventory_sha256):
    """Return (private report, canonical plan bytes or None) after retained EOF."""
    report = dict(phase="ordinary-input-held", roleAuthority=False, routeAuthority=False,
                  releaseAuthority=False, rows=[])
    try:
        selection, title = _plan(selection_raw, selection_sha256)
        native_edition = selection["edition"]
        need(SINGLE_EXCLUSION_EDITION.fullmatch(native_edition) and
             publication_matches("pl-"+native_edition[7:], native_edition), "ordinary-edition-profile")
        edition = "PL " + native_edition[7:]
        expected = read_roster(roster_raw, selection["rosterSha256"])
        pinned(scopes_raw, scopes_sha256, SCOPE_CAP)
        records = inventory(inventory_raw, inventory_sha256, title, edition, selection["memberSha256"])
        report["phase"] = "ordinary-custody-roster-or-scope-held"
        def evaluate(read):
            return observe(read, selection, title, expected, scopes_raw, records, edition)
        pins, report["rows"] = read_retained_member(source_path, selection["memberBytes"], selection["memberSha256"],
                                                  int(selection["memberCrc32"], 16), _observer=evaluate)
        if not pins:
            report["phase"] = "ordinary-no-supported-rows"
            return report, None
        result = canon(dict(schema="usct.private-ordinary-notes-oracle-plan/v1", scopeFileSha256=scopes_sha256,
                            selectionSha256=selection_sha256, inventorySha256=inventory_sha256,
                            memberSha256=selection["memberSha256"], edition=edition, title=title,
                            titleId=selection["titleId"], chapterId=selection["chapterId"],
                            chapterIdentifier=selection["chapterIdentifier"], owners=pins))
        need(len(result) <= 16 * 1024, "ordinary-plan-cap")
    except (ValueError, TypeError, KeyError, IndexError, OSError, EOFError, RecursionError, UnicodeError):
        report["rows"] = []
        return report, None
    report["phase"] = "ordinary-model-plan-ready"
    return report, result
