#!/usr/bin/env python3
"""Render one already-qualified private reader capsule, never a release or a complete site.

Obtain the raw capsule and context SHA-256 pins from independent qualification.
The pins prove byte correspondence only; this command does not issue source proof.
Linux, installed Astro and a fresh private scratch directory are required.
"""
import argparse
import hashlib
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import re
import resource
import shutil
import signal
import stat
import subprocess
import sys
import tempfile

REPO = Path(__file__).resolve().parents[1]
CAP = 256 * 1024
OUTPUT_MAX = 2 * 1024 * 1024
SHA256 = re.compile(r"[a-f0-9]{64}")
ROUTE = re.compile(r"statute/title-[1-9][0-9]*/chapter-[1-9][0-9]*/section-[1-9][0-9]*/")
BASE = "/us-code-tracker/"
TITLE_DIRECT_NOTE_MARKERS = frozenset(("data-title-direct-note", "data-source-slot"))
SCHEMA = "usct.private-reader-shard-capsule/v1"
CHAPTER_SCHEMA = "usct.private-reader-chapter-capsule/v1"
MIXED_CHAPTER_SCHEMA = "usct.private-reader-chapter-capsule/v2"
MIXED_AUTHORITY = "usct.private-reader-chapter-authority/v4"
MIXED_PROFILE = "chapter-owned-mixed-notes-v1"
LETTERED_SCHEMA = "usct.private-reader-lettered-capsule/v1"
LETTERED_ROUTE = re.compile(r"statute/title-27/chapter-[1-9][0-9]*/section-[1-9][0-9]*[a-z]/")
COMPONENTS = (
    "src/components/ReaderStatuteBody.astro",
    "src/components/candidate/PrivateOwnerLayout.astro",
    "src/components/candidate/ContentNodes.astro",
)
CONFIG = """export default { base:'/us-code-tracker/', output:'static',
  trailingSlash:'always', compressHTML:true, build:{format:'directory'} };\n"""


class Refused(ValueError):
    pass


def need(ok, message):
    if not ok:
        raise Refused(message)


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def wire(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False,
                      allow_nan=False).encode()


def chapter_context(path, expected):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, 'rb') as stream:
        before = os.fstat(stream.fileno())
        need(stat.S_ISREG(before.st_mode) and 0 < before.st_size <= 32 * 1024,
             "chapter authority is not a bounded regular file")
        raw = stream.read(32 * 1024 + 1)
    need(len(raw) == before.st_size and SHA256.fullmatch(expected) and digest(raw) == expected,
         "independently trusted chapter authority bytes differ")
    model = json.loads(raw)
    extras = {"mixedOwnedNotes"} if type(model) is dict and model.get("schema") == MIXED_AUTHORITY else set()
    need(type(model) is dict and wire(model) == raw and model.keys() == {
        "schema", "edition", "memberSha256", "titleId", "chapterId", "chapterIdentifier",
        "heading", "chapterNotes", "owners"
    } | extras and model["schema"] in ("usct.private-reader-chapter-authority/v1",
                              "usct.private-reader-chapter-authority/v2",
                              "usct.private-reader-chapter-authority/v3", MIXED_AUTHORITY),
         "invalid private chapter authority")
    return model


def chapter_browse(capsule, source):
    need(type(source) is dict and digest(wire(source)) == capsule["contextSha256"],
         "chapter scope requires the separately pinned source authority")
    browse = capsule["browse"]
    need(type(browse) is dict and browse.keys() == {"base", "edition", "route", "approved", "content"},
         "invalid private chapter browse input")
    path = browse["route"]
    match = re.fullmatch(r"browse/title-([1-9][0-9]*)/chapter-([1-9][0-9]*)/", path) if type(path) is str else None
    need(match is not None and len(path) <= 120, "invalid private chapter path")
    title, ch = match.groups()
    need(source["chapterIdentifier"] == f"/us/usc/t{title}/ch{ch}", "unproved publisher chapter parent")
    chapter_notes = source["chapterNotes"]
    content = browse["content"]
    notes_role, notes_id = "none", None
    if source["schema"] in ("usct.private-reader-chapter-authority/v3", MIXED_AUTHORITY):
        need(type(chapter_notes) is dict and chapter_notes.keys() == {"role", "id", "notesIds", "contentSha256"}
             and chapter_notes["role"] == "chapter-amendments"
             and type(content) is dict and content.keys() == {"id", "notes"}
             and content["id"] == chapter_notes["id"] and digest(wire(content)) == chapter_notes["contentSha256"]
             and type(content["notes"]) is list and len(content["notes"]) == 2
             and all(type(note) is dict for note in content["notes"])
             and [note.get("id") for note in content["notes"]] == chapter_notes["notesIds"]
             and len(set(map(str, [content["id"], *chapter_notes["notesIds"]]))) == 3,
             "unproved complete publisher chapter Notes")
        notes_role, notes_id = chapter_notes["role"], chapter_notes["id"]
        chapter_note_events(content)
    else:
        need(chapter_notes is None and content is None, "unproved publisher chapter Notes")
    is_uuid = lambda v: type(v) is str and bool(re.fullmatch(r"id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", v))
    sha = source["memberSha256"]
    edition = source["edition"]
    heading = source["heading"]
    need(is_uuid(source["titleId"]) and is_uuid(source["chapterId"]) and source["titleId"] != source["chapterId"]
         and type(sha) is str and SHA256.fullmatch(sha) and type(heading) is str
         and 0 < len(heading.strip()) <= 240 and browse["base"] == BASE and browse["edition"] == edition,
         "invalid source chapter identity or heading")
    split_label = source["schema"] != "usct.private-reader-chapter-authority/v1"
    owner_keys = {"route", "owner", "identifier", "label", "bodySha256", "hold", "sourceStatus", "disposition"}
    if split_label:
        owner_keys.add("browseLabel")
    owners = source["owners"]
    need(type(owners) is list and 1 <= len(owners) <= 64, "invalid independent chapter owner count")
    bodies = capsule["bodies"]
    ordered = []
    identities = {source["chapterId"], source["titleId"]}
    labels = {}
    selected_rows = {}
    for row in owners:
        need(type(row) is dict and row.keys() == owner_keys,
             "invalid independently qualified chapter owner row")
        r = row["route"]
        m = ROUTE.fullmatch(r) if type(r) is str else None
        need(m is not None and r.startswith(f"statute/title-{title}/chapter-{ch}/") and r not in labels
             and is_uuid(row["owner"]) and row["owner"] not in identities
             and row["sourceStatus"] is None and row["disposition"] == "chapter"
             and row["identifier"] == f"/us/usc/t{title}/s{r.split('/')[-2].removeprefix('section-')}"
             and type(row["label"]) is str and 0 < len(row["label"].strip()) <= 240,
             "duplicate or wrong original chapter owner coordinate")
        need(row["hold"] is None and type(row["bodySha256"]) is str and SHA256.fullmatch(row["bodySha256"]),
             f"chapter still has an unqualified owner: {r}")
        record = bodies.get(r)
        selected = {key: row[key] for key in ("owner", "identifier", "label")}
        selected.update(role="statute", memberSha256=sha)
        need(type(record) is dict and record.keys() == {
            "base", "edition", "route", "selected", "content", "approvedRoutes", "navigation"
        } and record["edition"] == edition and record["selected"] == selected
             and type(record["content"]) is list and digest(wire(record["content"])) == row["bodySha256"],
             "chapter owner or independently pinned whole typed body differs")
        ordered.append(r)
        browse_label = row["browseLabel"] if split_label else row["label"]
        number = r.split("/")[-2].removeprefix("section-")
        prefix = f"§ {number}. "
        printed_label = prefix + row["label"].strip()
        # Only a pinned native dated H1 can own its printed citation already.
        # This is label formatting, not the separately pinned dated-role grant.
        body = record["content"]
        head = body[0] if body and type(body[0]) is dict else {}
        runs = head.get("children")
        if (source["schema"] == MIXED_AUTHORITY and head.get("tag") == "h1"
                and row["label"].startswith("§")
                and type(runs) is list and any(type(x) is dict and x.get("tag") == "time" for x in runs)):
            need(head.keys() == {"tag", "attrs", "children"} and type(head["attrs"]) is dict
                 and head["attrs"].keys() == {"id"} and type(head["attrs"]["id"]) is str
                 and re.fullmatch(r"[A-Za-z0-9_-]{1,192}", head["attrs"]["id"])
                 and len(runs) == 2 and type(runs[0]) is dict and runs[0].keys() == {"text"}
                 and type(runs[0]["text"]) is str and type(runs[1]) is dict
                 and runs[1].keys() == {"tag", "attrs", "children"} and runs[1]["tag"] == "time"
                 and type(runs[1]["attrs"]) is dict and runs[1]["attrs"].keys() == {"datetime"}
                 and type(runs[1]["attrs"]["datetime"]) is str
                 and re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", runs[1]["attrs"]["datetime"])
                 and type(runs[1]["children"]) is list and len(runs[1]["children"]) == 1
                 and type(runs[1]["children"][0]) is dict and runs[1]["children"][0].keys() == {"text"}
                 and type(runs[1]["children"][0]["text"]) is str and runs[1]["children"][0]["text"].strip()
                 and body[1:2] == [{"text": "\n"}], "wrong printed chapter link label")
            label = runs[0]["text"] + runs[1]["children"][0]["text"]
            suffix = label.removeprefix(prefix)
            need(label == row["label"] and suffix != label and suffix == suffix.strip()
                 and suffix and not suffix.startswith("§") and "<" not in suffix and ">" not in suffix,
                 "wrong printed chapter link label")
            printed_label = label
        need(type(browse_label) is str and 0 < len(browse_label.strip()) <= 240
             and (not split_label or browse_label == printed_label),
             "wrong printed chapter link label")
        labels[r] = browse_label
        identities.add(row["owner"])
        selected_rows[r] = selected
    need(set(bodies) == set(ordered), "incomplete or extra chapter owner pages")
    nav = {"edition": edition, "memberSha256": sha, "titleLabel": f"Title {title}",
           "chapterLabel": f"Chapter {ch}", "routes": {path: {"role": "browse-chapter", "links": ordered}}}
    for record in bodies.values():
        approval = record["approvedRoutes"]
        need(record["navigation"] == nav and type(approval) is dict and approval.keys() == selected_rows.keys(),
             "wrong or incomplete chapter-only reciprocal navigation")
        for r, selected in selected_rows.items():
            approved = approval[r]
            need(type(approved) is dict and approved.keys() in (
                selected.keys() | {"externalHrefs"}, selected.keys() | {"externalHrefs", "presentation"}
            ) and {key: approved[key] for key in selected} == selected,
                 "chapter owner registry does not match independent roster")
    browse_rows = {r: {"role": "statute", "label": labels[r]} for r in ordered}
    browse_rows[path] = {"role": "browse-chapter", "label": nav["chapterLabel"], "heading": heading,
                         "links": ordered, "notes": notes_role, "notesId": notes_id}
    need(browse["approved"] == {"edition": edition, "memberSha256": sha, "routes": browse_rows},
         "wrong ordered browse roster or publisher chapter role")
    return ordered


def mixed_chapter_contract(capsule, source):
    seal = source.get("mixedOwnedNotes")
    decl = capsule.get("mixedOwnedNotes")
    fields = {"profile","route","owner","wrapper","position","sourceWrapperSlot",
              "sourceNotesModelSha256","expectedNotesLaneSha256"}
    need(type(seal) is dict and seal.keys() == fields | {"sourceNotesReceiptSha256"}
         and type(decl) is dict and decl.keys() == fields
         and all(decl[k] == seal[k] for k in fields) and seal["profile"] == MIXED_PROFILE
         and all(type(seal[k]) is str and SHA256.fullmatch(seal[k]) for k in
                 ("sourceNotesModelSha256","expectedNotesLaneSha256","sourceNotesReceiptSha256"))
         and all(type(seal[k]) is int and 0 <= seal[k] <= 63 for k in ("position","sourceWrapperSlot"))
         and type(seal["route"]) is str and type(seal["owner"]) is str
         and type(seal["wrapper"]) is str and re.fullmatch(r"id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}",seal["wrapper"]),
         "independent chapter mixed Notes declaration mismatch")
    record = capsule["bodies"].get(seal["route"])
    need(type(record) is dict and record["selected"]["owner"] == seal["owner"]
         and seal["position"] < len(record["content"]), "mixed Notes owner or projected position mismatch")
    lane = record["content"][seal["position"]]
    need(type(lane) is dict and digest(wire(lane)) == seal["expectedNotesLaneSha256"],
         "independent chapter mixed Notes lane differs")
    return seal


def mixed_chapter_projection(model):
    relative = "scripts/private_single_owner_prepare.py"
    raw = snapshot_checkout_payloads({}, ((relative, relative),), cap=16*1024)[relative]
    need(digest(raw) == "517cb3f0851301ba0b80bbd96963d37f4cabbc757fc0db6b5c74dcd444d0d704",
         "exact reviewed mixed Notes projector bytes required")
    scope = {"__file__":relative, "__name__":"_reviewed_private_mixed_projection"}
    exec(compile(raw,relative,"exec"),scope)
    return scope["mixed_notes_lane"](model)


def parse_capsule(raw, expected, context, *, lettered=False, source_chapter=None):
    need(0 < len(raw) <= CAP and SHA256.fullmatch(expected) and digest(raw) == expected,
         "capsule byte envelope or independent pin mismatch")
    val = json.loads(raw)
    keys = {"schema", "contextSha256", "partition", "releaseEligible", "bodies"}
    mixed = source_chapter is not None and source_chapter.get("schema") == MIXED_AUTHORITY
    if source_chapter is not None:
        keys.add("browse")
    if mixed:
        keys.add("mixedOwnedNotes")
    need(type(val) is dict and val.keys() == keys
         and wire(val) == raw, "noncanonical or unexpected capsule")
    schema = MIXED_CHAPTER_SCHEMA if mixed else CHAPTER_SCHEMA if source_chapter is not None else LETTERED_SCHEMA if lettered else SCHEMA
    grammar = LETTERED_ROUTE if lettered else ROUTE
    need(val["schema"] == schema and SHA256.fullmatch(context) and val["contextSha256"] == context
         and val["releaseEligible"] is False and type(val["partition"]) is str
         and re.fullmatch(r"[a-z][a-z0-9-]{0,23}", val["partition"]), "not an admitted dry capsule")
    bodies = val["bodies"]
    need(type(bodies) is dict and 1 <= len(bodies) <= 64, "empty or oversized capsule")
    editions = set()
    for route, record in bodies.items():
        need(len(route) <= 120 and grammar.fullmatch(route) and type(record) is dict
             and record.get("route") == route and record.get("base") == BASE
             and type(record.get("edition")) is str and re.fullmatch(r"pl-[1-9][0-9]*-[1-9][0-9]*(?:not[1-9][0-9]*(?:and[1-9][0-9]*)*)?", record["edition"]),
             "unapproved capsule route or edition")
        editions.add(record["edition"])
    need(len(editions) == 1, "mixed capsule editions")
    if source_chapter is not None:
        chapter_browse(val, source_chapter)
        if mixed:
            need(digest(wire(source_chapter)) == context, "exact independent mixed chapter authority bytes required")
            mixed_chapter_contract(val, source_chapter)
    return val


def title_input_pin(value, sha, cap, label):
    need(type(value) is bytes and 0 < len(value) <= cap and type(sha) is str
         and SHA256.fullmatch(sha) and digest(value) == sha, f"{label} byte envelope or independent pin mismatch")

def title_input_object(value, keys, label):
    try:
        row = json.loads(value)
        canonical = wire(row) == value
    except (UnicodeError, ValueError, RecursionError):
        raise Refused(f"invalid canonical {label}") from None
    need(canonical and type(row) is dict and row.keys() == set(keys.split()),
         f"invalid canonical {label}")
    return row

def parse_title_composition(raw, expected, authority_raw, expected_authority, child_bytes):
    """Verify a bounded, parse-only title graph through existing chapter verification."""
    result, _, _, _ = _verified_title_composition(raw, expected, authority_raw, expected_authority, child_bytes)
    return result


def _verified_title_composition(raw, expected, authority_raw, expected_authority, child_bytes, *, additional_bytes=0):
    def identity(value):
        return type(value) is str and bool(re.fullmatch(r"id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", value))

    def label(value):
        return type(value) is str and 0 < len(value.strip()) <= 240 and len(value) <= 240

    title_input_pin(authority_raw, expected_authority, 32 * 1024, "title authority")
    title_input_pin(raw, expected, 32 * 1024, "title composition")
    authority = title_input_object(authority_raw, "schema edition memberSha256 titleId titleIdentifier rootSha256 children roles orderedEdges",
                      "title authority")
    packet = title_input_object(raw, "schema authoritySha256 children root orderedEdges", "title composition")
    title = re.fullmatch(r"/us/usc/t([1-9][0-9]{0,2})", authority["titleIdentifier"]) \
        if type(authority["titleIdentifier"]) is str else None
    profiles = {"usct.private-reader-title-authority/v1": "usct.private-reader-title-composition/v1",
                "usct.private-reader-title-authority/v2": "usct.private-reader-title-composition/v2"}
    version = authority["schema"]
    mixed_title = version == "usct.private-reader-title-authority/v2"
    need(type(version) is str and version in profiles and packet["schema"] == profiles[version]
         and packet["authoritySha256"] == expected_authority and title and identity(authority["titleId"]),
         "wrong title identity or detached authority")
    root_route = f"browse/title-{title[1]}/"
    root = packet["root"]
    need(type(root) is dict and root.keys() == {"route", "role", "owner", "heading", "notes"}
         and root["route"] == root_route and root["role"] == "browse-title" and root["owner"] is None
         and label(root["heading"]) and digest(wire(root)) == authority["rootSha256"],
         "wrong independently pinned ownerless title root")
    notes = root["notes"]
    need(type(notes) is dict and notes.keys() == {"role", "id", "text"}
         and notes["role"] == "publisher-title-direct" and identity(notes["id"])
         and type(notes["text"]) is str and 0 < len(notes["text"].strip()) <= 4096 and len(notes["text"]) <= 4096
         and notes["id"] != authority["titleId"], "wrong ownerless title root Notes")
    descriptors = authority["children"]
    need(type(descriptors) is list and 1 <= len(descriptors) <= 16 and packet["children"] == descriptors
         and type(child_bytes) in (list, tuple) and len(child_bytes) == len(descriptors),
         "wrong independently pinned ordered title children")
    total = len(raw) + len(authority_raw) + additional_bytes
    descriptor_keys = {"route", "chapterId", "contextSha256", "capsuleSha256"}
    if mixed_title:
        descriptor_keys.add("sourceNotes")
    saw_mixed = False
    for row, pair in zip(descriptors, child_bytes, strict=True):
        need(type(row) is dict and row.keys() == descriptor_keys
             and type(pair) in (list, tuple) and len(pair) == (4 if mixed_title else 2)
             and type(row["route"]) is str and identity(row["chapterId"]), "invalid title child descriptor")
        title_input_pin(pair[0], row["contextSha256"], 32 * 1024, "title child authority")
        title_input_pin(pair[1], row["capsuleSha256"], CAP, "title child capsule")
        total += len(pair[0]) + len(pair[1])
        if mixed_title:
            notes_pins = row["sourceNotes"]
            receipt, projection = pair[2:]
            if notes_pins is None:
                need(receipt is None and projection is None, "unexpected legacy child source Notes evidence")
            else:
                need(type(notes_pins) is dict and notes_pins.keys() == {"profile", "receiptSha256", "modelSha256"}
                     and notes_pins["profile"] == MIXED_PROFILE, "wrong title child source Notes evidence profile")
                need(type(receipt) is bytes and type(projection) is bytes, "missing title child source Notes evidence")
                title_input_pin(receipt, notes_pins["receiptSha256"], 64 * 1024, "title child source Notes receipt")
                title_input_pin(projection, notes_pins["modelSha256"], 8 * 1024, "title child source Notes model")
                total += len(receipt) + len(projection)
                saw_mixed = True
        need(total <= 512 * 1024, "title composition aggregate byte cap")
    need(not mixed_title or saw_mixed, "title v2 requires mixed child source Notes evidence")
    roles = {root_route: "browse-title"}
    ids = {authority["titleId"], notes["id"]}
    root_edges, chapter_edges, owner_edges = [], [], []
    verified_children = []
    for row, pair in zip(descriptors, child_bytes, strict=True):
        child_authority, child_capsule = pair[:2]
        notes_pins = row.get("sourceNotes")
        context_keys = "schema edition memberSha256 titleId chapterId chapterIdentifier heading chapterNotes owners"
        source = title_input_object(child_authority, context_keys + (" mixedOwnedNotes" if notes_pins is not None else ""),
                       "title child authority")
        chapter_schema = MIXED_AUTHORITY if notes_pins is not None else "usct.private-reader-chapter-authority/v1"
        match = re.fullmatch(re.escape(root_route) + r"chapter-([1-9][0-9]*)/", row["route"])
        need(match and row["route"] not in roles and row["chapterId"] not in ids
             and source["schema"] == chapter_schema
             and source["edition"] == authority["edition"] and source["memberSha256"] == authority["memberSha256"]
             and source["titleId"] == authority["titleId"] and source["chapterId"] == row["chapterId"]
             and source["chapterIdentifier"] == f"{authority['titleIdentifier']}/ch{match[1]}",
             "wrong or duplicate title child identity")
        try:
            child = parse_capsule(child_capsule, row["capsuleSha256"], row["contextSha256"], source_chapter=source)
        except (ValueError, UnicodeError, RecursionError, TypeError, KeyError):
            raise Refused("invalid reusable title child capsule") from None
        grant = None
        if notes_pins is not None:
            try:
                grant = admitted_source_notes(child, source, pair[2], notes_pins["receiptSha256"], pair[3])
                require_chapter_role_grant(child, grant)
            except Refused:
                raise
            except (ValueError, UnicodeError, RecursionError, TypeError, KeyError):
                raise Refused("invalid reusable title child source Notes evidence") from None
        browse = child["browse"]
        path = browse["route"]
        need(path == row["route"], "title child placement differs")
        roles[path] = "browse-chapter"
        ids.add(row["chapterId"])
        verified_children.append((child, grant))
        approved = browse["approved"]["routes"]
        root_edges.append([root_route, path, approved[path]["label"]])
        chapter_edges.append([path, root_route, f"Title {title[1]}"])
        for leaf in approved[path]["links"]:
            owner = child["bodies"][leaf]["selected"]["owner"]
            need(leaf not in roles and owner not in ids, "duplicate title child owner or route")
            roles[leaf] = "statute"
            ids.add(owner)
            chapter_edges.append([path, leaf, approved[leaf]["label"]])
            owner_edges.append([leaf, path, approved[path]["label"]])
    edges = root_edges + chapter_edges + owner_edges
    need(roles == authority["roles"] and edges == authority["orderedEdges"] == packet["orderedEdges"],
         "title graph differs from independently expected roles or ordered reciprocal edges")
    return ({"roles": roles, "orderedEdges": edges, "searchEligible": False, "releaseEligible": False},
            authority, root, verified_children)


def title_direct_note_events(direct):
    """One shared prepared-DTO contract for native title sidecar and exact DOM."""
    need(type(direct) is list and len(direct) == 2
         and all(type(note) is dict and note.keys() == {"id", "topic", "sourceSlot", "paragraph"}
                 and type(note["sourceSlot"]) is int and 0 <= note["sourceSlot"] <= 63 for note in direct)
         and [n["topic"] for n in direct] == ["enacting", "miscellaneous"]
         and direct[0]["sourceSlot"] < direct[1]["sourceSlot"], "wrong ordered ownerless direct title Notes")
    out, ids = [], set()
    for note in direct:
        identity = note["id"]
        need(type(identity) is str and identity not in ids
             and re.fullmatch(r"id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", identity),
             "duplicate or invalid title source identity")
        ids.add(identity)
        atoms = note["paragraph"]
        patterns = (None, r"/us/act/[0-9]{4}-[0-9]{2}-[0-9]{2}/ch[1-9][0-9]*/s[1-9][0-9]*",
                    None, r"/us/stat/[1-9][0-9]*/[1-9][0-9]*") if note["topic"] == "enacting" else (None,)
        need(type(atoms) is list and len(atoms) == len(patterns), "wrong direct title Note atom order")
        out.extend((("start", "div", {"id": identity, "data-title-direct-note": note["topic"],
                                      "data-source-slot": str(note["sourceSlot"])}), ("start", "p", {})))
        for atom, ref_pattern in zip(atoms, patterns, strict=True):
            if ref_pattern is None:
                need(type(atom) is dict and atom.keys() == {"kind", "text"} and atom["kind"] == "text",
                     "invalid direct title Note literal")
            else:
                need(type(atom) is dict and atom.keys() == {"kind", "href", "text"} and atom["kind"] == "ref"
                     and type(atom["href"]) is str and re.fullmatch(ref_pattern, atom["href"]),
                     "invalid inert direct title Note locator")
            value = atom["text"]
            need(type(value) is str and bool(value.strip()) and len(value) <= 4096,
                 "invalid direct title Note literal" if ref_pattern is None else "invalid inert direct title Note locator")
            if ref_pattern is not None:
                out.append(("start", "span", {"data-source-locator": atom["href"]}))
            out.append(("text", value))
            if ref_pattern is not None:
                out.append(("end", "span"))
        out.extend((("end", "p"), ("end", "div")))
    return out


def prepare_title_payloads(raw, expected, authority_raw, expected_authority, child_bytes,
                           root_raw, prepare_raw, expected_prepare):
    """Derive explicit route inputs in memory. The current staged routes cannot consume them yet."""
    title_input_pin(prepare_raw, expected_prepare, 32 * 1024, "title preparation authority")
    policy = title_input_object(prepare_raw,
        "schema compositionSha256 compositionAuthoritySha256 rootPresentationSha256 roles orderedEdges",
        "title preparation authority")
    need(policy["schema"] == "usct.private-reader-title-preparation-authority/v1"
         and (policy["compositionSha256"], policy["compositionAuthoritySha256"]) == (expected, expected_authority),
         "title preparation authority does not bind exact composition")
    title_input_pin(root_raw, policy["rootPresentationSha256"], 32 * 1024, "title root presentation")
    graph, title, compact_root, children = _verified_title_composition(
        raw, expected, authority_raw, expected_authority, child_bytes,
        additional_bytes=len(root_raw) + len(prepare_raw))
    need(policy["roles"] == graph["roles"] and policy["orderedEdges"] == graph["orderedEdges"],
         "title preparation graph differs from independent authority")
    root = title_input_object(root_raw, "route owner heading source directNotes content", "title root presentation")
    need(root["route"] == compact_root["route"] and root["owner"] is None and root["heading"] == compact_root["heading"]
         and root["source"] == {k: title[k] for k in ("edition", "memberSha256", "titleId", "titleIdentifier")},
         "wrong title root presentation identity or source")
    path = root["route"]
    occupied = {title["titleId"]}
    def identify(value):
        need(type(value) is str and re.fullmatch(r"id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", value)
             and value not in occupied, "duplicate or invalid title source identity")
        occupied.add(value)
    def fields(obj, keys):
        return type(obj) is dict and obj.keys() == set(keys.split())
    def literal(value, cap=4096):
        return type(value) is str and bool(value.strip()) and len(value) <= cap

    browse_inputs, chapter_frames, owners = {}, {}, {}
    chapter_rows = {}
    for (child, grant), descriptor in zip(children, title["children"], strict=True):
        browse = child["browse"]
        chapter = browse["route"]
        identify(descriptor["chapterId"])
        chapter_frames[chapter] = {"schema": child["schema"], "declaration": child.get("mixedOwnedNotes"), "grant": grant}
        chapter_rows[chapter] = browse["approved"]["routes"][chapter]
        if browse["content"] is not None:
            identify(browse["content"]["id"])
            for note in browse["content"]["notes"]:
                identify(note["id"])
        parent = [edge[1:] for edge in graph["orderedEdges"] if edge[:2] == [chapter, path]]
        need(len(parent) == 1, "missing exact reciprocal title parent backlink")
        browse_inputs[chapter] = {"input": browse, "parent": {"route": path, "label": parent[0][1]},
                                  "directNotes": []}
        for route, body in child["bodies"].items():
            identify(body["selected"]["owner"])
            owners[route] = {"chapter": chapter, "input": body}

    direct = root["directNotes"]
    title_direct_note_events(direct)
    for note in direct:
        identify(note["id"])

    # Ensure the complete native crosswalk container survives. Full paragraph/atom
    # and table-cell grammar remains the existing PrivateBrowseLayout's job.
    content = root["content"]
    topics = ("editorialNotes", "amendments", "miscellaneous", "statutoryNotes", "codification", "repeals")
    need(fields(content, "id notes") and type(content["notes"]) is list
         and len(content["notes"]) == len(topics), "incomplete title crosswalk Notes")
    identify(content["id"])
    for note, topic in zip(content["notes"], topics, strict=True):
        cross_heading = topic in ("editorialNotes", "statutoryNotes")
        keys = "id topic role heading" + ("" if cross_heading else " paragraphs")
        need(fields(note, keys + (" table" if topic == "miscellaneous" else "")) and note["topic"] == topic
             and note["role"] == ("crossHeading" if cross_heading else None) and literal(note["heading"], 240),
             "wrong ordered title crosswalk Note role")
        identify(note["id"])
        if not cross_heading:
            paras = note["paragraphs"]
            need(type(paras) is list and 1 <= len(paras) <= (8 if topic == "amendments" else 1)
                 and all(type(p) is list and 1 <= len(p) <= 32 for p in paras), "incomplete title crosswalk paragraph")
        if topic == "miscellaneous":
            table = note["table"]
            need(fields(table, "id headers rows") and type(table["headers"]) is list and len(table["headers"]) == 3
                 and all(literal(x,240) for x in table["headers"])
                 and type(table["rows"]) is list and 1 <= len(table["rows"]) <= 32
                 and all(type(row) is list and len(row) == 3 and
                         all(type(cell) is list and 1 <= len(cell) <= 32 for cell in row)
                         for row in table["rows"]), "incomplete native three-column title crosswalk")
            identify(table["id"])
    links = list(chapter_rows)
    title_links = [edge[1] for edge in graph["orderedEdges"] if edge[0] == path]
    need(links == title_links, "title chapter source order differs from independent graph")
    approved = {"edition": title["edition"], "memberSha256": title["memberSha256"],
                "routes": {path: {"role": "browse-title", "heading": root["heading"],
                                  "label": f"Title {title['titleIdentifier'].split('/t')[-1]}",
                                  "links": links, "notes": "title-crosswalk", "notesId": content["id"]},
                           **chapter_rows}}
    browse_inputs[path] = {"input": {"base": BASE, "edition": title["edition"], "route": path,
                                    "approved": approved, "content": content},
                           "parent": None, "directNotes": direct}
    need({**dict.fromkeys(owners, "statute"),
          **{route: ("browse-title" if route == path else "browse-chapter") for route in browse_inputs}}
         == graph["roles"], "prepared title route roles differ")
    projection = {**graph, "stageEligible": False, "ownerInputs": owners,
                  "browseInputs": browse_inputs, "chapterFrames": chapter_frames}
    need(len(wire(projection)) <= 512 * 1024, "title prepared projection byte cap")
    return projection


# The source projection uses producer insertion order (not capsule wire order).
def source_notes_model_wire(value):
    return json.dumps(value, separators=(',', ':'), ensure_ascii=False, allow_nan=False).encode()


def notes_input(path, cap):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, 'rb') as stream:
        a = os.fstat(stream.fileno())
        need(stat.S_ISREG(a.st_mode) and 0 < a.st_size <= cap, "unbounded Notes input")
        raw = stream.read(cap + 1)
        b = os.fstat(stream.fileno())
    sig = lambda s: (s.st_dev, s.st_ino, s.st_size, s.st_mtime_ns, s.st_ctime_ns)
    need(len(raw) == a.st_size and sig(a) == sig(b), "stale Notes input descriptor")
    return raw


def source_notes_lane(model, *, derivation_sha256=None):
    def node(tag, attrs, children):
        return {"tag": tag, "attrs": attrs, "children": children}

    def text(value):
        need(type(value) is str and 0 < len(value) <= 4096, "invalid Notes source literal")
        return {"text": value}

    notes = model["notes"]
    if derivation_sha256 is not None:
        raw = source_notes_model_wire(model)
        title_input_pin(raw, derivation_sha256, 8 * 1024, "independent Derivation Notes model")
        need(type(notes) is list and len(notes) == 1 and type(notes[0]) is dict
             and notes[0].keys() == {"id", "topic", "publisherRole", "heading", "paragraph"},
             "unsupported source Derivation wrapper")
        derivation = notes[0]
        need(derivation["topic"] == "derivation" and derivation["publisherRole"] is None
             and type(derivation["heading"]) is dict and type(derivation["heading"].get("level")) is int
             and derivation["heading"].get("strong") is False
             and derivation["heading"] == {"level": 3, "text": "Derivation", "strong": False},
             "unsupported source Derivation heading")
        ids = [model["wrapper"], derivation["id"], model["owner"]]
        need(all(type(i) is str and re.fullmatch(r"id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", i)
                 for i in ids) and len(set(ids)) == 3, "invalid source Derivation identities")
        paragraph = derivation["paragraph"]
        need(type(paragraph) is list and len(paragraph) == 4 and all(type(a) is dict for a in paragraph),
             "unsupported source Derivation paragraph")
        act, comma, stat, end = paragraph
        need(comma == {"kind": "text", "text": ", "} and end == {"kind": "text", "text": "."},
             "unsupported source Derivation punctuation")
        from datetime import date
        n = r"[1-9][0-9]{0,7}"
        patterns = (rf"/us/act/([0-9]{{4}}-[0-9]{{2}}-[0-9]{{2}})/ch{n}/s{n}", rf"/us/stat/{n}/{n}")
        spans = []
        for atom, pattern in zip((act, stat), patterns, strict=True):
            value = atom.get("locator")
            matched = re.fullmatch(pattern, value) if type(value) is str else None
            need(atom.keys() == {"kind", "locator", "text"} and atom["kind"] == "locator" and matched
                 and type(atom["text"]) is str and bool(atom["text"].strip()),
                 "unsupported inert Derivation source locator")
            if matched.lastindex:
                try:
                    valid_date = date.fromisoformat(matched[1]).isoformat() == matched[1]
                except ValueError:
                    valid_date = False
                need(valid_date, "unsupported Derivation Act locator date")
            spans.append(node("span", {"data-source-locator": value}, [text(atom["text"])]))
        return node("div", {"data-editorial-lane": "notes", "data-pagefind-ignore": "all"}, [
            node("section", {"aria-label": "Derivation", "id": ids[0]}, [
                node("div", {"id": ids[1], "data-note-role": "derivation"}, [
                    node("h3", {}, [text("Derivation")]),
                    node("p", {}, [spans[0], text(comma["text"]), spans[1], text(end["text"])])])
            ])
        ])
    need(type(notes) is list and len(notes) == 2, "unsupported source Notes wrapper")
    heading, amend = notes
    keys = {"id", "topic", "publisherRole", "heading", "paragraph"}
    need(all(type(n) is dict and n.keys() == keys for n in notes), "unknown source Note shape")
    if heading["topic"] == "statutoryNotes":
        from datetime import date
        need(heading["publisherRole"] == "crossHeading"
             and heading["paragraph"] is None
             and type(heading["heading"]) is dict
             and type(heading["heading"].get("level")) is int and heading["heading"].get("strong") is True
             and heading["heading"] == {"level": 3, "text": "Statutory Notes and Related Subsidiaries", "strong": True}
             and amend["topic"] == "effectiveDate" and amend["publisherRole"] is None
             and type(amend["heading"]) is dict
             and type(amend["heading"].get("level")) is int and amend["heading"].get("strong") is False
             and amend["heading"] == {"level": 4, "text": "Effective Date", "strong": False},
             "unsupported statutory Effective Date headings")
        ids = [model["wrapper"], heading["id"], amend["id"]]
        need(all(type(i) is str and re.fullmatch(r"id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", i)
                 for i in ids) and len(set(ids)) == 3, "invalid source Notes identities")
        atoms = amend["paragraph"]
        linked = ("text", "date", "text", "locator", "text", "locator", "text")
        two_dates = ("text", "date", *linked)
        quote_head = ("locator", "text", "date", "text", "locator", "text", "quote", "text")
        quote_with_afterword = (*quote_head, "date", "text")
        need(type(atoms) is list and len(atoms) in (7, 8, 9, 10)
             and all(type(a) is dict for a in atoms), "unsupported statutory Effective Date paragraph")
        kinds = tuple(a.get("kind") for a in atoms)
        need(kinds in (linked, two_dates, quote_head, quote_with_afterword), "unsupported statutory Effective Date atom order")
        n = r"[1-9][0-9]*"
        pl, usc, stat = rf"/us/pl/{n}/{n}/s{n}", rf"/us/usc/t{n}/s{n}", rf"/us/stat/{n}/{n}"
        locator_patterns = iter((pl, stat) if kinds in (quote_head, quote_with_afterword) else (pl, usc))

        def literal_atom(a, locator_pattern=None):
            kind = a["kind"]
            if kind == "text":
                need(a.keys() == {"kind", "text"}, "invalid Effective Date literal")
                return text(a["text"])
            if kind == "date":
                iso = a.get("iso")
                need(a.keys() == {"kind", "iso", "text"} and type(iso) is str
                     and date.fromisoformat(iso).isoformat() == iso, "invalid Effective Date ISO")
                return node("time", {"datetime": iso}, [text(a["text"])])
            loc = a.get("locator")
            need(kind == "locator" and a.keys() == {"kind", "locator", "text"} and type(loc) is str
                 and locator_pattern is not None and re.fullmatch(locator_pattern, loc),
                 "invalid Effective Date locator")
            return node("span", {"data-source-locator": loc}, [text(a["text"])])

        leaves = []
        for a in atoms:
            if a["kind"] != "quote":
                leaves.append(literal_atom(a, next(locator_patterns) if a["kind"] == "locator" else None))
                continue
            parts = a.get("children")
            need(a.keys() == {"kind", "origin", "children"}
                 and a["origin"] == atoms[0]["locator"]
                 and type(parts) is list and len(parts) in (1, 3, 5)
                 and all(type(part) is dict for part in parts), "invalid Effective Date quote")
            inside = tuple(part.get("kind") for part in parts)
            if kinds == quote_head:
                need(inside == ("text", "locator", "text", "date", "text")
                     and atoms[-1] == {"kind": "text", "text": "\n"},
                     "invalid Effective Date quote or outside newline")
            else:
                need(inside in (("text",), ("text", "date", "text")), "invalid Effective Date quote")
            leaves.append(node("span", {"class": "editorial-quote", "data-source-quote-origin": a["origin"]},
                               [literal_atom(part, usc if part["kind"] == "locator" else None) for part in parts]))
        label = heading["heading"]["text"]
        return node("div", {"data-editorial-lane": "notes", "data-pagefind-ignore": "all"}, [
            node("section", {"aria-label": label, "id": ids[0]}, [
                node("div", {"id": ids[1], "data-note-role": "statutoryNotes"}, [
                    node("h3", {}, [node("b", {}, [text(label)])])]),
                node("div", {"id": ids[2], "data-note-role": "effectiveDate"}, [
                    node("h4", {}, [text("Effective Date")]), node("p", {}, leaves)])
            ])
        ])
    need(heading["topic"] == "editorialNotes" and heading["publisherRole"] == "crossHeading"
         and heading["paragraph"] is None and type(heading["heading"]) is dict
         and type(heading["heading"].get("level")) is int and heading["heading"].get("strong") is True
         and heading["heading"] == {"level": 2, "text": "Editorial Notes", "strong": True},
         "unsupported source cross heading")
    need(amend["topic"] == "amendments" and amend["publisherRole"] is None
         and type(amend["heading"]) is dict and type(amend["heading"].get("level")) is int
         and amend["heading"].get("strong") is False
         and amend["heading"] == {"level": 3, "text": "Amendments", "strong": False},
         "unsupported amendment heading")
    ids = [model["wrapper"], heading["id"], amend["id"]]
    need(all(type(i) is str and re.fullmatch(r"id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", i) for i in ids)
         and len(set(ids)) == 3, "invalid source Notes identities")
    paragraph = amend["paragraph"]
    need(type(paragraph) is list and 1 <= len(paragraph) <= 24, "unsupported amendment paragraph")
    leaves = []
    for atom in paragraph:
        need(type(atom) is dict, "unsupported editorial atom")
        if atom.keys() == {"kind", "text"} and atom["kind"] == "text":
            leaves.append(text(atom["text"]))
        else:
            need(atom.keys() == {"kind", "text", "locator"} and atom["kind"] == "locator"
                 and type(atom["locator"]) is str
                 and re.fullmatch(r"/us/(?:pl/[1-9][0-9]*/[1-9][0-9]*|usc/t[1-9][0-9]*/s[1-9][0-9]*)", atom["locator"]),
                 "unsupported inert editorial locator")
            leaves.append(node("span", {"data-source-locator": atom["locator"]}, [text(atom["text"])]))
    return node("div", {"data-editorial-lane": "notes", "data-pagefind-ignore": "all"}, [
        node("section", {"aria-label": heading["heading"]["text"], "id": ids[0]}, [
            node("div", {"id": ids[1], "data-note-role": heading["topic"]}, [
                node("h2", {}, [node("b", {}, [text(heading["heading"]["text"])])])]),
            node("div", {"id": ids[2], "data-note-role": amend["topic"]}, [
                node("h3", {}, [text(amend["heading"]["text"])]), node("p", {}, leaves)])
        ])
    ])


def admitted_source_notes(capsule, context, raw_receipt, expected_receipt, raw_model):
    return _admitted_source_notes(capsule, context, raw_receipt, expected_receipt, raw_model)


ORDINARY_PAIRED_ROSTER = "usct.private-chapter-ordinary-paired-notes-roster/v1"
ORDINARY_PAIRED_GRANTS = "usct.private-chapter-ordinary-paired-notes-grants/v1"

def _ordinary_notes_wire_object(raw, fields, label):
    # Source Notes wire preserves established publication key order.
    try:
        model = json.loads(raw)
        valid = source_notes_model_wire(model) == raw
    except (UnicodeError, ValueError, RecursionError):
        raise Refused(f"invalid canonical {label}") from None
    need(valid and type(model) is dict and model.keys() == set(fields.split()),
         f"invalid canonical {label}")
    return model

def _admitted_ordinary_paired_chapter_notes(capsule, context, raw_receipt, expected_receipt,
                                          roster_raw, expected_roster, model_entries):
    """Explicit ordinary-only installation. Caller must independently hold roster and receipt pins."""
    title_input_pin(roster_raw, expected_roster, 64 * 1024, "independent ordinary paired Notes roster")
    roster = title_input_object(roster_raw, "schema capsuleSha256 contextSha256 inventorySha256 rows",
                                "ordinary paired Notes roster")
    need(roster["schema"] == ORDINARY_PAIRED_ROSTER
         and capsule.get("schema") == CHAPTER_SCHEMA
         and context.get("schema") == "usct.private-reader-chapter-authority/v2"
         and roster["capsuleSha256"] == digest(wire(capsule))
         and roster["contextSha256"] == capsule.get("contextSha256") == digest(wire(context))
         and type(roster["inventorySha256"]) is str and SHA256.fullmatch(roster["inventorySha256"])
         and "mixedOwnedNotes" not in capsule and "mixedOwnedNotes" not in context
         and context.get("chapterNotes", False) is None and capsule["browse"].get("content", False) is None,
         "ordinary paired Notes requires exact independent chapter scope and no outer Notes")
    ordered = chapter_browse(capsule, context)
    rows = roster["rows"]
    need(type(rows) is list and type(model_entries) is list
         and 1 <= len(ordered) == len(rows) == len(model_entries) <= 64,
         "incomplete independent ordinary paired Notes collection")
    models = {}
    for entry in model_entries:
        need(type(entry) is tuple and len(entry) == 2 and type(entry[0]) is str
             and entry[0] in ordered and entry[0] not in models
             and type(entry[1]) is bytes and 0 < len(entry[1]) <= 8 * 1024,
             "duplicate or foreign ordinary paired Notes model")
        models[entry[0]] = entry[1]
    fields = {"mode", "route", "owner", "identifier", "wrapper", "sourceWrapperSlot",
              "sourceModelSha256", "bodySha256"}
    for row, owner in zip(rows, context["owners"], strict=True):
        need(type(row) is dict and row.keys() == fields and row["mode"] == "ordinary"
             and all(row[k] == owner[k] for k in ("route", "owner", "identifier", "bodySha256"))
             and type(row["wrapper"]) is str and type(row["sourceWrapperSlot"]) is int,
             "wrong ordered independent ordinary paired Notes row")
        route = row["route"]
        raw_model = models[route]
        model = _ordinary_notes_wire_object(raw_model, "owner identifier edition memberSha256 chapterIdentifier chapterId titleId wrapper wrapperSlot notes",
                                            "ordinary paired source Notes model")
        need(row["sourceModelSha256"] == digest(raw_model)
             and all(row[k] == model[k] for k in ("owner", "identifier", "wrapper"))
             and type(model["wrapperSlot"]) is int and row["sourceWrapperSlot"] == model["wrapperSlot"],
             "independent ordinary Notes model or slot differs")

    title_input_pin(raw_receipt, expected_receipt, 64 * 1024, "independent ordinary source Notes receipt")
    receipt = _ordinary_notes_wire_object(raw_receipt, "schema memberSha256 inventorySha256 title edition owners",
                                 "ordinary source Notes receipt")
    need(receipt["schema"] == "usct.owned-complete-ordered-notes/v1"
         and receipt["inventorySha256"] == roster["inventorySha256"],
         "ordinary source Notes receipt inventory differs")
    # Reuse the exact ordinary validator and owned wrapper projection; no mixed side paths.
    grants = {route: _admitted_source_notes(capsule, context, raw_receipt, expected_receipt, models[route])
              for route in ordered}
    return {"schema": ORDINARY_PAIRED_GRANTS, "grants": grants}


def _paired_notes_installation(capsule, context, raw_receipt, expected_receipt,
                               roster_raw, expected_roster, model_entries):
    title_input_pin(roster_raw, expected_roster, 64 * 1024, "independent paired Notes roster")
    value = json.loads(roster_raw)
    need(type(value) is dict, "invalid canonical paired Notes roster")
    version = value.get("schema")
    args = (capsule, context, raw_receipt, expected_receipt, roster_raw, expected_roster, model_entries)
    if version == ORDINARY_PAIRED_ROSTER:
        return _admitted_ordinary_paired_chapter_notes(*args)
    if version == "usct.private-chapter-paired-notes-roster/v2":
        return _admitted_paired_chapter_notes(*args, for_installation=True)
    need(version == "usct.private-chapter-paired-notes-roster/v1", "unknown paired Notes roster version")
    return {"schema": "usct.private-chapter-paired-notes-grants/v1",
            "grants": _admitted_paired_chapter_notes(*args)}


def _admitted_paired_chapter_notes(capsule, context, raw_receipt, expected_receipt,
                                   roster_raw, expected_roster, model_entries, *, for_installation=False):
    """Pure all-owner admission; the roster pin must come from independent scope."""
    title_input_pin(roster_raw, expected_roster, 64 * 1024, "independent paired Notes roster")
    roster = title_input_object(
        roster_raw, "schema rows datedHeadings" if for_installation else "schema rows", "paired Notes roster")
    schema = ("usct.private-chapter-paired-notes-roster/v2" if for_installation
              else "usct.private-chapter-paired-notes-roster/v1")
    need(capsule["schema"] == MIXED_CHAPTER_SCHEMA and context["schema"] == MIXED_AUTHORITY
         and roster["schema"] == schema
         and type(roster["rows"]) is list and type(model_entries) is list
         and 1 <= len(roster["rows"]) == len(model_entries) == len(context["owners"]) <= 64,
         "incomplete paired Notes collection")
    chapter_browse(capsule, context)
    fields = {"mode", "route", "owner", "identifier", "wrapper", "sourceWrapperSlot",
              "sourceModelSha256", "bodySha256"}
    model_by_route = {}
    for entry in model_entries:
        need(type(entry) is tuple and len(entry) == 2 and type(entry[0]) is str
             and ROUTE.fullmatch(entry[0]) and entry[0] not in model_by_route
             and type(entry[1]) is bytes and 0 < len(entry[1]) <= 8 * 1024,
             "invalid or duplicate paired Notes model route")
        model_by_route[entry[0]] = entry[1]
    need(set(model_by_route) == set(capsule["bodies"]), "foreign or missing paired Notes model route")
    for row, owner in zip(roster["rows"], context["owners"], strict=True):
        need(type(row) is dict and row.keys() == fields
             and all(row[k] == owner[k] for k in ("route", "owner", "identifier", "bodySha256")),
             "wrong ordered independent paired Notes roster row")
    grants = {
        row["route"]: _admitted_source_notes(
            capsule, context, raw_receipt, expected_receipt, model_by_route[row["route"]], paired_row=row
        )
        for row in roster["rows"]
    }
    if not for_installation:
        return grants
    return {"schema":"usct.private-chapter-paired-notes-grants/v2", "grants":grants,
            "datedHeadings":_validated_dated_headings(capsule, grants, roster["datedHeadings"])}


def _validated_dated_headings(capsule, grants, headings):
    need(type(headings) is dict and 1 <= len(headings) <= len(grants) and headings.keys() <= grants.keys(),
         "invalid independent dated heading roster")
    installed = {}
    fields = {"route", "owner", "identifier", "edition", "memberSha256", "bookmark", "lead",
              "iso", "literal", "followingTail"}
    from datetime import date
    for route, record in capsule["bodies"].items():
        body = record["content"]
        root = body[0] if body and type(body[0]) is dict else {}
        children = root.get("children")
        contains_time = (root.get("tag") == "h1" and type(children) is list
                         and any(type(n) is dict and n.get("tag") == "time" for n in children))
        need((route in headings) == contains_time, "missing or unused independent native dated heading")
        if not contains_time:
            continue
        expected = headings[route]
        selected = record["selected"]
        need(type(expected) is dict and expected.keys() == fields
             and all(type(v) is str for v in expected.values())
             and expected["route"] == route and expected["edition"] == record["edition"]
             and all(expected[k] == selected[k] for k in ("owner", "identifier", "memberSha256"))
             and re.fullmatch(r"[A-Za-z0-9_-]{1,192}", expected["bookmark"])
             and expected["followingTail"] == "\n" and expected["lead"].strip() and expected["literal"].strip()
             and expected["lead"] + expected["literal"] == selected["label"]
             and re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", expected["iso"]),
             "unproved independent native dated heading")
        try:
            valid_date = date.fromisoformat(expected["iso"]).isoformat() == expected["iso"]
        except ValueError:
            valid_date = False
        need(valid_date and body[:2] == [
            {"tag":"h1", "attrs":{"id":expected["bookmark"]}, "children":[
                {"text":expected["lead"]}, {"tag":"time", "attrs":{"datetime":expected["iso"]},
                                           "children":[{"text":expected["literal"]}]}]},
            {"text":"\n"},
        ], "exact native dated heading or following tail differs")
        installed[route] = expected
    return installed


def _admitted_source_notes(capsule, context, raw_receipt, expected_receipt, raw_model, *, paired_row=None):
    """Paired rows come only from independently verified scope, not model or receipt.

    No CLI or renderer installs a paired row in this change.
    """
    need(type(context) is dict and capsule["schema"] in (CHAPTER_SCHEMA, MIXED_CHAPTER_SCHEMA)
         and 0 < len(raw_receipt) <= 64 * 1024 and 0 < len(raw_model) <= 8 * 1024
         and SHA256.fullmatch(expected_receipt) and digest(raw_receipt) == expected_receipt,
         "independent source Notes receipt or chapter frame differs")
    receipt, model = json.loads(raw_receipt), json.loads(raw_model)
    need(source_notes_model_wire(receipt) == raw_receipt and source_notes_model_wire(model) == raw_model
         and type(receipt) is dict and receipt.keys() == {"schema", "memberSha256", "inventorySha256", "title", "edition", "owners"}
         and receipt["schema"] == "usct.owned-complete-ordered-notes/v1"
         and type(receipt["inventorySha256"]) is str and SHA256.fullmatch(receipt["inventorySha256"])
         and type(model) is dict and model.keys() == {"owner", "identifier", "edition", "memberSha256",
                 "chapterIdentifier", "chapterId", "titleId", "wrapper", "wrapperSlot", "notes"},
         "unsupported canonical source Notes projection")
    permit = receipt["owners"]
    need(type(permit) is list and 1 <= len(permit) <= 1024
         and all(type(p) is dict and p.keys() == {"owner", "projectionSha256"}
                 and type(p["owner"]) is str and type(p["projectionSha256"]) is str
                 and SHA256.fullmatch(p["projectionSha256"]) for p in permit)
         and len({p["owner"] for p in permit}) == len(permit)
         and type(model["owner"]) is str
         and {p["owner"]: p["projectionSha256"] for p in permit}.get(model["owner"]) == digest(raw_model),
         "source Notes model is not uniquely bound to independent receipt")
    candidates = [p for p in context["owners"] if p["owner"] == model["owner"]]
    need(len(candidates) == 1, "source Notes owner is not in the independent chapter")
    row, = candidates
    route = row["route"]
    coords = ROUTE.fullmatch(route)
    need(coords and receipt["title"] == route.split("/")[1].removeprefix("title-")
         and type(model["wrapperSlot"]) is int and 0 <= model["wrapperSlot"] <= 63
         and receipt["edition"] == model["edition"] == ("PL " + context["edition"].removeprefix("pl-"))
         and receipt["memberSha256"] == model["memberSha256"] == context["memberSha256"]
         and all(model[k] == context[k] for k in ("chapterIdentifier", "chapterId", "titleId"))
         and model["identifier"] == row["identifier"], "mismatched source Notes identity or ancestry")
    record = capsule["bodies"][route]
    need(record["route"] == route and record["base"] == BASE and record["edition"] == context["edition"]
         and record["selected"]["owner"] == model["owner"] and record["selected"]["identifier"] == model["identifier"]
         and record["selected"]["memberSha256"] == model["memberSha256"]
         and digest(wire(record["content"])) == row["bodySha256"], "source Notes rendered owner differs")
    mixed = capsule["schema"] == MIXED_CHAPTER_SCHEMA
    seal = mixed_chapter_contract(capsule,context) if mixed else None
    if paired_row is not None:
        need(mixed and type(paired_row) is dict and paired_row.keys() == {
            "mode", "route", "owner", "identifier", "wrapper", "sourceWrapperSlot",
            "sourceModelSha256", "bodySha256",
        } and paired_row["route"] == route and paired_row["owner"] == model["owner"]
             and paired_row["identifier"] == model["identifier"] and paired_row["wrapper"] == model["wrapper"]
             and type(paired_row["sourceWrapperSlot"]) is int and paired_row["sourceWrapperSlot"] == model["wrapperSlot"]
             and paired_row["sourceModelSha256"] == digest(raw_model)
             and paired_row["bodySha256"] == row["bodySha256"], "wrong independent paired Notes row")
        mixed = seal["route"] == route
        need(paired_row["mode"] == ("mixed" if mixed else "ordinary"), "wrong independent paired Notes mode")
    if mixed:
        need(seal["route"] == route and seal["owner"] == model["owner"]
             and seal["wrapper"] == model["wrapper"] and seal["sourceWrapperSlot"] == model["wrapperSlot"]
             and seal["sourceNotesReceiptSha256"] == expected_receipt
             and seal["sourceNotesModelSha256"] == digest(raw_model),
             "independent mixed Notes receipt/model/slot mismatch")
        lane = mixed_chapter_projection(model)
    else:
        lane = source_notes_lane(model)
    positions = [i for i, n in enumerate(record["content"]) if type(n) is dict and type(n.get("attrs")) is dict
                 and n["attrs"].get("data-editorial-lane") == "notes"]
    need(len(positions) == 1 and wire(record["content"][positions[0]]) == wire(lane),
         "full native source Notes lane differs")
    return {"route": route, "edition": context["edition"], "owner": model["owner"],
            "memberSha256": model["memberSha256"], "identifier": model["identifier"],
            "position": positions[0], "wrapper": model["wrapper"],
            **({"profile": MIXED_PROFILE, "notesLaneSha256": seal["expectedNotesLaneSha256"]} if mixed else {})}


def put(root, relative, raw):
    path = root / relative
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("xb") as f:
        f.write(raw)


def paths_for(root, raw, *, chapter=False, source_notes=None):
    put(root, "package.json", b'{"private":true,"type":"module"}')
    put(root, "astro.config.mjs", CONFIG.encode())
    put(root, "src/inputs/capsule.json", raw)
    put(root, "src/inputs/source-notes-grant.json", wire(source_notes))
    for relative in COMPONENTS:
        put(root, relative, (REPO / "apps/web" / relative).read_bytes())
    put(root, "src/pages/statute/[...slug].astro",
        (REPO / "scripts/private-reader-capsule-route.astro").read_bytes())
    if chapter:
        relative = "src/components/candidate/PrivateBrowseLayout.astro"
        put(root, relative, (REPO / "apps/web" / relative).read_bytes())
        put(root, "src/pages/browse/[...slug].astro",
            (REPO / "scripts/private-reader-capsule-browse-route.astro").read_bytes())


PREPARE_CAP = 512 * 1024


def prepare_payloads(raw, grant, *, ordinary_context_sha256=None):
    """Snapshot only the fixed checkout sources, after cap preflight on all opened descriptors."""
    expected = {"package.json": b'{"private":true,"type":"module"}',
                "astro.config.mjs": CONFIG.encode(), "src/inputs/capsule.json": raw,
                "src/inputs/source-notes-grant.json": wire(grant)}
    paths = [(relative, "apps/web/"+relative) for relative in COMPONENTS]
    paths.extend([
        ("src/pages/statute/[...slug].astro", "scripts/private-reader-capsule-route.astro"),
        ("src/components/candidate/PrivateBrowseLayout.astro",
         "apps/web/src/components/candidate/PrivateBrowseLayout.astro"),
        ("src/pages/browse/[...slug].astro", "scripts/private-reader-capsule-browse-route.astro"),
    ])
    payloads = snapshot_checkout_payloads(expected, paths)
    if ordinary_context_sha256 is not None:
        need(type(grant) is dict and grant.get("schema") == ORDINARY_PAIRED_GRANTS
             and type(ordinary_context_sha256) is str and SHA256.fullmatch(ordinary_context_sha256),
             "private route selector requires independently admitted ordinary Notes")
        route = "src/pages/statute/[...slug].astro"
        selector = b"function requiredOrdinaryContext(): string | null { return null; }"
        need(payloads[route].count(selector) == 1, "ordinary private route selector changed")
        selected = selector.replace(b"return null", b'return "' + ordinary_context_sha256.encode("ascii") + b'"')
        need(sum(map(len, payloads.values())) + len(selected) - len(selector) <= PREPARE_CAP,
             "ordinary private route exceeds prepared input byte cap")
        payloads[route] = payloads[route].replace(selector, selected, 1)
    return payloads


def snapshot_checkout_payloads(expected, paths, *, cap=PREPARE_CAP):
    from contextlib import ExitStack

    total = sum(map(len, expected.values()))
    need(type(cap) is int and 0 <= cap <= PREPARE_CAP and total <= cap, "prepared input exceeds aggregate cap")
    dflags = os.O_RDONLY | os.O_NOFOLLOW | os.O_DIRECTORY | os.O_CLOEXEC
    fflags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC
    def open_leaf(root_fd, relative):
        parents, name = relative.rsplit("/", 1)
        parent = os.dup(root_fd)
        try:
            for part in parents.split("/"):
                new = os.open(part, dflags, dir_fd=parent)
                os.close(parent)
                parent = new
            return os.open(name, fflags, dir_fd=parent)
        finally:
            os.close(parent)
    def stamp(st):
        return (st.st_dev,st.st_ino,st.st_size,st.st_mtime_ns,st.st_ctime_ns)
    with ExitStack() as stack:
        root_fd = os.open(REPO, dflags)
        stack.callback(os.close,root_fd)
        pending = []
        for out, relative in paths:
            fd = open_leaf(root_fd, relative)
            stack.callback(os.close,fd)
            before = os.fstat(fd)
            need(stat.S_ISREG(before.st_mode) and 0 < before.st_size <= min(128*1024,cap-total),
                 "prepared checkout input is nonregular or exceeds byte cap")
            total += before.st_size
            pending.append((out,fd,before))
        # No checkout content is read (and no stage exists) before every bound passes.
        for out, fd, before in pending:
            size = before.st_size
            data = bytearray()
            while len(data) <= size:
                byte = os.read(fd, size+1-len(data))
                if not byte:
                    break
                data.extend(byte)
            need(len(data) == size and stamp(before) == stamp(os.fstat(fd)),
                 "prepared checkout input changed during bounded read")
            expected[out] = bytes(data)
    return expected


def prepared_files(root, payloads, *, private_single_owner=False):
    """Read back the exact private stage through its owned directory descriptor."""
    roles = {"package.json": "private-package", "astro.config.mjs": "private-config",
             "src/inputs/capsule.json": "candidate-capsule",
             "src/inputs/source-notes-grant.json": "source-notes-grant"}
    if private_single_owner:
        roles.update({"src/inputs/single-owner.json": "private-single-owner",
                      "src/inputs/single-owner-policy.json": "private-single-owner-policy"})
    need(sum(map(len,payloads.values())) <= PREPARE_CAP, "prepared source exceeds byte cap")
    flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_DIRECTORY
    root_fd = os.open(root, flags)
    files = {}
    try:
        stage = os.fstat(root_fd)
        need(stage.st_uid == os.geteuid() and stat.S_IMODE(stage.st_mode) == 0o700,
             "prepare-only requires a fresh owned private stage")
        def scan(directory, prefix):
            before = os.fstat(directory)
            need(before.st_dev == stage.st_dev, "unexpected prepared source device")
            planned = {p[len(prefix):].split("/", 1)[0] for p in payloads if p.startswith(prefix)}
            names = set()
            with os.scandir(directory) as entries:
                for e in entries:
                    need(e.name in planned and e.name not in names, "unexpected prepared source path")
                    names.add(e.name)
            need(names == planned, "incomplete prepared source stage")
            for name in sorted(names):
                rel = prefix+name
                if rel not in payloads:
                    fd = os.open(name, flags, dir_fd=directory)
                    try:
                        scan(fd, rel+"/")
                    finally:
                        os.close(fd)
                    continue
                expected = payloads[rel]
                fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
                with os.fdopen(fd, 'rb') as f:
                    st = os.fstat(fd)
                    need(stat.S_ISREG(st.st_mode) and st.st_dev == stage.st_dev and st.st_nlink == 1
                         and st.st_size == len(expected), "wrong prepared source kind, device or size")
                    raw = f.read(len(expected)+1)
                    end = os.fstat(fd)
                    need(raw == expected and (st.st_mtime_ns, st.st_ctime_ns) == (end.st_mtime_ns, end.st_ctime_ns),
                         "changed prepared source bytes")
                role = roles.get(rel) or ("private-route" if rel.startswith("src/pages/") else "private-component")
                files[rel] = {"role":role,"bytes":len(raw),"sha256":digest(raw)}
            after = os.fstat(directory)
            need((before.st_mtime_ns, before.st_ctime_ns) == (after.st_mtime_ns, after.st_ctime_ns),
                 "prepared source changed during enumeration")
        scan(root_fd, "")
    finally:
        os.close(root_fd)
    return dict(sorted(files.items()))


def child_limits():
    resource.setrlimit(resource.RLIMIT_FSIZE, (OUTPUT_MAX, OUTPUT_MAX))


def build(root):
    dep = REPO / "apps/web/node_modules/astro/bin/astro.mjs"
    need(dep.is_file(), "install the existing locked workspace dependencies first")
    (root / "node_modules").mkdir()
    (root / "node_modules/astro").symlink_to(dep.parent.parent.resolve(strict=True), target_is_directory=True)
    node = shutil.which("node")
    unshare = shutil.which("unshare")
    need(node and unshare and sys.platform == "linux", "Linux private network-namespace runner required")
    namespace = os.readlink("/proc/self/ns/net")
    # The new namespace must not see any routable interface. No network fallback.
    gate = ('test "$(readlink /proc/self/ns/net)" != "$1" || exit 60; shift; '
            'test "$(wc -l </proc/net/route)" -le 1 && test "$(wc -l </proc/net/dev)" = 3 '
            '&& grep -q "^ *lo:" /proc/net/dev || exit 61; exec "$@"')
    for name in ("home", "cache", "tmp"):
        (root / name).mkdir()
    env = {"PATH": str(Path(node).parent)+":/usr/bin:/bin", "LANG": "C.UTF-8", "CI": "1",
           "HOME": str(root/"home"), "XDG_CACHE_HOME": str(root/"cache"), "TMPDIR": str(root/"tmp"),
           "ASTRO_TELEMETRY_DISABLED": "1", "DO_NOT_TRACK": "1", "NPM_CONFIG_OFFLINE": "true",
           "NODE_OPTIONS": "--max-old-space-size=704"}
    argv = [unshare, "--user", "--map-root-user", "--net", "/bin/sh", "-ec", gate, "capsule",
            namespace, node, str(dep.resolve(strict=True)), "build", "--root", str(root),
            "--config", "astro.config.mjs"]
    with (root/"build.log").open("xb") as log:
        child = subprocess.Popen(argv, cwd=root, stdin=subprocess.DEVNULL, stdout=log,
                                 stderr=subprocess.STDOUT, env=env, start_new_session=True,
                                 preexec_fn=child_limits)
        try:
            if child.wait(timeout=45) != 0:
                raise Refused("private Astro build failed")
        except subprocess.TimeoutExpired as exc:
            os.killpg(child.pid, signal.SIGKILL)
            child.wait()
            raise Refused("private Astro wall limit") from exc


class ChapterGraphPage(HTMLParser):
    """Conservative readback of the existing generated private DOM, not a browser."""
    allow_title_direct_notes = False
    VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input",
            "link", "meta", "param", "source", "track", "wbr"}

    def __init__(self, raw, *, plain_nav_labels=False, chapter_note_id=None, mixed_note_lane=False,
                 title_boundary=False, nav_count=1, dated_heading=None, dated_next_tag=None, check_credit=False):
        super().__init__(convert_charrefs=True)
        self.plain_nav_labels = plain_nav_labels
        self.chapter_note_id = chapter_note_id
        self.mixed_note_lane = mixed_note_lane
        self.title_boundary = title_boundary
        self.note_events = []
        self.note_depth = None
        self.check_credit = check_credit
        self.credit_depth = None
        self.credit_events = []
        self.credit_lane_order = []
        self.direct_owner_elements = 0
        self.stack = []
        self.nav = []
        self.links = []
        self.link_labels = []
        self.link_nav = []
        self.ids = set()
        self.owners = []
        self.index = []
        self.mains = 0
        self.reader_bodies = []
        self.edition_markers = []
        self.robot_markers = []
        self.h1_count = 0
        self.h1_in_reader_body = False
        self.h1 = []
        self.dated_heading = dated_heading
        self.heading_events = []
        self.heading_lf = False
        self.heading_next_offset = None
        self.dated_next_tag = dated_next_tag
        if dated_heading is not None:
            self.heading_source = raw.decode('utf-8')
            self.heading_lines = [0]
            for newline in re.finditer("\n", self.heading_source):
                self.heading_lines.append(newline.end())
        need(raw.lower().startswith(b"<!doctype html>"), "chapter output lacks standards doctype")
        self.feed(raw.decode('utf-8'))
        self.close()
        need(not self.stack and self.mains == self.h1_count == 1 and len(self.nav) == nav_count,
             "unexpected chapter graph document structure")

    def handle_startendtag(self, tag, attrs):
        need(tag in self.VOID, "unexpected self-closing chapter output node")
        self.handle_starttag(tag, attrs)

    def handle_starttag(self, tag, pairs):
        a = dict(pairs)
        need(len(a) == len(pairs) and tag not in {"base", "script", "template", "noscript", "iframe",
             "svg", "math", "object", "textarea", "select", "astro-island"}, "unexpected chapter output markup")
        if self.title_boundary:
            need(self.allow_title_direct_notes or not TITLE_DIRECT_NOTE_MARKERS & a.keys(),
                 "title direct Notes marker outside title root")
            # This exact title witness is asset-free. Do not reuse this denial
            # list as a general browser or published-site security policy.
            need(tag not in {"link", "style", "img", "picture", "source", "audio", "video", "track",
                             "form", "input", "button", "embed", "canvas", "applet"}
                 and not any(k.startswith("on") or k in {"src", "srcset", "srcdoc", "imagesrcset", "poster",
                            "background", "manifest", "action", "formaction", "ping", "style", "xlink:href"}
                            or (k == "href" and tag != "a") for k in a),
                 "title output has active or resource surface")
            need(not any(k.startswith("data-pagefind") and k != "data-pagefind-ignore" for k in a)
                 and not (tag == "meta" and (a.get("name") or "").lower() == "accepted-release")
                 and not (tag == "link" and "canonical" in (a.get("rel") or "").lower().split()),
                 "title output has indexing or public acceptance metadata")
        if tag == "meta":
            need("http-equiv" not in a, "chapter output cannot redirect")
            marker = (a.get("name") or "").lower()
            if marker in {"candidate-edition", "robots"}:
                need([t for t, _ in self.stack] == ["html", "head"] and a.get("name") == marker,
                     "misplaced or alternate candidate edition or robots marker")
                contents = self.edition_markers if marker == "candidate-edition" else self.robot_markers
                contents.append(a.get("content"))
        hidden = any("hidden" in f or "inert" in f or "popover" in f or f.get("aria-hidden") == "true"
                     for _, f in [*self.stack, (tag, a)])
        nodes = [t for t, _ in self.stack]
        if self.heading_next_offset is not None:
            line, column = self.getpos()
            need(self.heading_lines[line-1] + column == self.heading_next_offset
                 and tag == self.dated_next_tag and tag not in self.VOID
                 and nodes == ["html", "body", "main", "article", "div"],
                 "physical native dated heading following body token differs")
            self.heading_next_offset = None
            self.heading_lf = True
        need(not (self.plain_nav_labels and "nav" in nodes and "a" in nodes),
             "chapter browse navigation requires a direct text link label")
        lane = a.get("data-editorial-lane")
        if self.check_credit:
            direct = (nodes == ["html", "body", "main", "article", "div"] and len(self.reader_bodies) == 1
                      and self.stack[-1][1] is self.reader_bodies[0])
            if lane in ("credit", "notes"):
                need(direct and not hidden and tag == "div", "wrong physical source Credit or Notes lane or owner")
                self.credit_lane_order.append((self.direct_owner_elements, lane))
            if direct:
                self.direct_owner_elements += 1
        if self.check_credit and lane == "credit":
            need(self.credit_depth is None and not self.credit_events, "wrong physical source Credit lane or owner")
            self.credit_depth = len(self.stack)
        if self.check_credit and self.credit_depth is None:
            need(a.get("aria-label") != "Source Credit" and "source-credit" not in (a.get("class") or "").split(),
                 "source Credit marker outside exact owner lane")
        if self.credit_depth is not None:
            need(not hidden and tag not in self.VOID, "hidden or non-content markup in source Credit")
            self.credit_events.append(("start", tag, a))
        if self.mixed_note_lane and a.get("data-editorial-lane") == "notes":
            need(self.note_depth is None and not self.note_events and tag == "div"
                 and nodes == ["html","body","main","article","div"], "wrong mixed Notes document parent")
            self.note_depth = len(self.stack)
        if self.chapter_note_id is not None and a.get("id") == self.chapter_note_id:
            need(self.note_depth is None and not self.note_events and tag == "section"
                 and nodes == ["html", "body", "main"], "wrong chapter Notes document parent")
            self.note_depth = len(self.stack)
        if self.chapter_note_id is not None and self.note_depth is None:
            need(not {"data-note-topic", "data-note-role", "data-source-locator", "data-editorial-notes"} & a.keys(),
                 "publisher chapter Notes marker outside authenticated region")
        if self.mixed_note_lane and self.note_depth is None:
            need(not {"data-note-topic","data-note-role","data-editorial-notes"} & a.keys(),
                 "mixed Notes marker outside exact lane")
        if self.note_depth is not None:
            need(not hidden and tag not in self.VOID and tag != "a", "hidden or active chapter Notes content")
            self.note_events.append(("start", tag, a))
        if tag == "main":
            need(nodes == ["html", "body"] and not hidden, "chapter main is not a visible document child")
            self.mains += 1
        if self.dated_heading is not None and (tag == "h1" or "h1" in nodes):
            if tag == "h1":
                need(nodes == ["html", "body", "main", "article", "div"]
                     and len(self.reader_bodies) == 1 and self.stack[-1][1] is self.reader_bodies[0],
                     "native dated heading moved outside exact owner body")
            self.heading_events.append(("start", tag, a))
        if tag == "h1":
            need("main" in nodes and not hidden, "chapter heading is not in visible main")
            self.h1_count += 1
            if self.title_boundary:
                self.h1_in_reader_body = len(self.reader_bodies) == 1 and any(
                    attrs is self.reader_bodies[0] for _, attrs in self.stack)
        if tag == "nav":
            need(not hidden and nodes in (["html", "body", "header"], ["html", "body", "main"]),
                 "chapter navigation is not in its visible lane")
            self.nav.append((nodes[-1], a.get("aria-label")))
        if "data-publisher-id" in a or "data-candidate-role" in a:
            need(not hidden and tag == "article" and nodes == ["html", "body", "main"],
                 "unexpected chapter source owner node")
            self.owners.append(a)
        if "data-pagefind-body" in a:
            self.index.append((tag, tuple(nodes), a.get("id")))
        if a.get("id") == "current-statute-body":
            need(not hidden and tag == "div" and nodes == ["html", "body", "main", "article"],
                 "chapter body moved outside its physical owner")
            if self.title_boundary:
                need(len(self.owners) == 1 and self.stack[-1][1] is self.owners[0],
                     "title statute body is not attached to exact owner article")
            self.reader_bodies.append(a)
        if "id" in a:
            need(a["id"] and a["id"] not in self.ids, "duplicate chapter document id")
            self.ids.add(a["id"])
        if tag == "a":
            href = a.get("href")
            need(type(href) is str and not hidden and "ping" not in a, "unexpected chapter link markup")
            if self.title_boundary:
                need(href == href.strip() and href.startswith((BASE, "#", "https://")),
                     "unexpected title anchor scheme")
            need("a" not in nodes, "unexpected nested chapter links")
            self.links.append(("nav" in nodes, href))
            self.link_nav.append(self.nav[-1] if "nav" in nodes else None)
            self.link_labels.append([])
        if tag not in self.VOID:
            self.stack.append((tag, a))

    def _reject_dated_non_element(self):
        need(self.credit_depth is None, "unexpected markup in source Credit")
        need(self.heading_next_offset is None
             and (self.dated_heading is None or not any(tag == "h1" for tag, _ in self.stack)),
             "unexpected markup in or immediately after native dated heading")

    def handle_comment(self, data):
        self._reject_dated_non_element()

    def handle_pi(self, data):
        self._reject_dated_non_element()

    def handle_decl(self, decl):
        self._reject_dated_non_element()

    def unknown_decl(self, data):
        self._reject_dated_non_element()

    def handle_data(self, data):
        if self.credit_depth is not None:
            self.credit_events.append(("text", data))
        if self.note_depth is not None:
            self.note_events.append(("text", data))
        if any(tag == "a" for tag, _ in self.stack):
            self.link_labels[-1].append(data)
        if any(tag == "h1" for tag, _ in self.stack):
            self.h1.append(data)
            if self.dated_heading is not None:
                self.heading_events.append(("text", data))

    def handle_endtag(self, tag):
        need(tag not in self.VOID and self.stack and self.stack[-1][0] == tag, "unbalanced chapter output")
        if self.dated_heading is not None and any(node == "h1" for node, _ in self.stack):
            self.heading_events.append(("end", tag))
            if tag == "h1":
                line, column = self.getpos()
                end = self.heading_lines[line-1] + column
                need(self.heading_source.startswith("</h1>\n", end),
                     "physical native dated heading or following LF differs")
                self.heading_next_offset = end + len("</h1>\n")
        self.stack.pop()
        if self.credit_depth is not None:
            self.credit_events.append(("end", tag))
            if len(self.stack) == self.credit_depth:
                self.credit_depth = None
        if self.note_depth is not None:
            self.note_events.append(("end", tag))
            if len(self.stack) == self.note_depth:
                self.note_depth = None


class TitleRootGraphPage(ChapterGraphPage):
    """Capture both visible title Notes lanes separately, with exact placement."""
    allow_title_direct_notes = True
    MAIN = ("html", "body", "main")

    def __init__(self, raw, compound_id):
        self.compound_id = compound_id
        self.compound_sibling = False
        self.compound_depth = None
        self.compound_events = []
        self.chapters_nav_closed = False
        self.direct_note_depth = None
        self.direct_note_events = []
        super().__init__(raw, plain_nav_labels=True, title_boundary=True)

    def direct_event(self, event):
        need(len(self.direct_note_events) < 64, "physical title direct Notes event cap")
        self.direct_note_events.append(event)

    def handle_starttag(self, tag, pairs):
        a = dict(pairs)
        parents = tuple(t for t, _ in self.stack)
        if self.compound_id is not None and a.get("id") == self.compound_id:
            need(parents == self.MAIN and tag == "section" and self.chapters_nav_closed
                 and self.direct_note_depth is None and not self.compound_sibling,
                 "wrong physical title compound Notes placement")
            self.compound_sibling = True
            self.compound_depth = len(self.stack)
        if {"data-note-topic", "data-note-role", "data-source-quote-origin"} & a.keys():
            need(self.compound_depth is not None, "title compound Notes marker outside exact lane")
        if "data-source-locator" in a:
            need(self.compound_depth is not None or self.direct_note_depth is not None,
                 "title Notes locator outside exact lane")
        if TITLE_DIRECT_NOTE_MARKERS & a.keys():
            need(self.direct_note_depth is None and tag == "div" and parents == self.MAIN
                 and self.chapters_nav_closed and not self.compound_sibling,
                 "wrong physical title direct Note placement")
            self.direct_note_depth = len(self.stack)
        if self.direct_note_depth is not None:
            need(tag not in self.VOID, "unexpected physical title direct Note element")
            self.direct_event(("start", tag, a))
        if self.compound_depth is not None:
            need(tag not in self.VOID and tag != "a", "unexpected active or void title compound Notes element")
            self.compound_event(("start", tag, a))
        super().handle_starttag(tag, pairs)

    def compound_event(self, event):
        need(len(self.compound_events) < 4096, "physical title compound Notes event cap")
        self.compound_events.append(event)

    def handle_data(self, data):
        if self.compound_depth is not None:
            # Astro emits XML-S formatting around blocks. Never fold prose,
            # inline tails, or any non-XML-S (e.g. U+2000) in a structural lane.
            formatting = (self.stack[-1][0] in {"section", "div", "table", "thead", "tbody", "tr", "th", "td"}
                          and not data.strip(" \t\r\n"))
            if not formatting:
                need(len(data) <= 4096, "physical title compound Note literal cap")
                self.compound_event(("text", data))
        if self.direct_note_depth is not None:
            need(len(data) <= 4096, "physical title direct Note literal cap")
            self.direct_event(("text", data))
        super().handle_data(data)

    def handle_endtag(self, tag):
        is_chapters_nav = (tag == "nav" and tuple(t for t, _ in self.stack) == (*self.MAIN, "nav")
                           and self.stack[-1][1].get("aria-label") == "Chapters")
        super().handle_endtag(tag)
        if self.direct_note_depth is not None:
            self.direct_event(("end", tag))
            if len(self.stack) == self.direct_note_depth:
                self.direct_note_depth = None
        if self.compound_depth is not None:
            self.compound_event(("end", tag))
            if len(self.stack) == self.compound_depth:
                self.compound_depth = None
        if is_chapters_nav:
            self.chapters_nav_closed = True

    def _reject_dated_non_element(self):
        need(self.direct_note_depth is None, "unexpected markup inside physical title direct Note")
        need(self.compound_depth is None, "unexpected markup inside physical title compound Notes")
        super()._reject_dated_non_element()


def note_events(events):
    result = []
    for event in events:
        if event[0] == "text" and result and result[-1][0] == "text":
            result[-1] = ("text", result[-1][1] + event[1])
        else:
            result.append(event)
    return [("text", " ".join(x[1].split())) if x[0] == "text" else x
            for x in result if x[0] != "text" or x[1].strip()]


def chapter_note_events(content):
    """Expected semantic events of the existing ownerless chapter-amendments template."""
    out = []
    def emit(tag, attrs, content):
        out.append(("start", tag, attrs))
        content()
        out.append(("end", tag))

    def text(value):
        need(type(value) is str and bool(value), "invalid chapter Notes text")
        out.append(("text", value))

    def identity(value):
        need(type(value) is str and re.fullmatch(r"id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", value),
             "invalid publisher chapter Notes identity")
        return value

    def paras(groups):
        need(type(groups) is list and 1 <= len(groups) <= 8, "bad chapter Notes paragraph roster")
        def atoms(group):
            need(type(group) is list and 1 <= len(group) <= 32, "bad chapter Notes paragraph")
            for x in group:
                need(type(x) is dict and type(x.get("text")) is str, "bad chapter Notes atom")
                if x.get("kind") == "text" and x.keys() == {"kind", "text"}:
                    text(x["text"])
                elif x.get("kind") == "ref" and x.keys() == {"kind", "text", "href"}:
                    need(type(x["href"]) is str and re.fullmatch(r"/us/(?:act|pl|usc|stat)/[A-Za-z0-9/–.,-]{1,200}", x["href"]),
                         "bad inert chapter Notes reference")
                    emit("span", {"data-source-locator": x["href"]}, lambda: text(x["text"]))
                elif x.get("kind") == "date" and x.keys() == {"kind", "text", "date"}:
                    need(type(x["date"]) is str and re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", x["date"]),
                         "bad chapter Notes date")
                    from datetime import date
                    need(date.fromisoformat(x["date"]).isoformat() == x["date"], "bad chapter Notes date")
                    emit("time", {"datetime": x["date"]}, lambda: text(x["text"]))
                else:
                    raise Refused("unsupported chapter Notes atom")
        for group in groups:
            emit("p", {}, lambda: atoms(group))

    s = identity(content["id"])
    heading = s + "-heading"
    first, second = content["notes"]
    need(first.keys() == {"id", "heading", "topic", "role"}
         and second.keys() == first.keys() | {"paragraphs"} and first["topic"] == "editorialNotes"
         and first["role"] == "crossHeading" and second["topic"] == "amendments" and second["role"] is None,
         "wrong ordered chapter Notes roles")
    def inside():
        emit("h2", {"id": heading}, lambda: text("Chapter notes"))
        emit("div", {"id": identity(first["id"]), "data-note-topic": first["topic"], "data-note-role": first["role"]},
             lambda: emit("h3", {}, lambda: emit("b", {}, lambda: text(first["heading"]))))
        def amendment():
            emit("h4", {}, lambda: text(second["heading"]))
            paras(second["paragraphs"])
        emit("div", {"id": identity(second["id"]), "data-note-topic": second["topic"]}, amendment)
    emit("section", {"id": s, "aria-labelledby": heading}, inside)
    return note_events(out)


def title_compound_note_events(content):
    """Exact decoded semantic DOM of the bounded ownerless title-crosswalk DTO."""
    from datetime import date

    out, ids = [], set()
    atom_count = 0
    topics = ("editorialNotes", "amendments", "miscellaneous", "statutoryNotes", "codification", "repeals")

    def emit(tag, attrs, body):
        out.append(("start", tag, attrs))
        body()
        out.append(("end", tag))

    def literal(value, cap=240):
        need(type(value) is str and bool(value.strip()) and len(value) <= cap, "bad title compound Notes literal")
        return value

    def text(value, cap=4096):
        need(type(value) is str and 0 < len(value) <= cap, "bad title compound Notes atom text")
        out.append(("text", value))

    def identity(value):
        need(type(value) is str and value not in ids
             and re.fullmatch(r"id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", value),
             "bad title compound Notes identity")
        ids.add(value)
        return value

    def atoms(group, *, table=False):
        nonlocal atom_count
        need(type(group) is list and 1 <= len(group) <= 32, "bad title compound Notes paragraph")
        atom_count += len(group)
        need(atom_count <= 512, "bad title compound Notes aggregate atom count")
        refs = 0
        for atom in group:
            need(type(atom) is dict and type(atom.get("text")) is str, "bad title compound Notes atom")
            kind, value = atom.get("kind"), atom["text"]
            if kind == "text" and atom.keys() == {"kind", "text"}:
                text(value)
            elif kind == "ref" and atom.keys() == {"kind", "text", "href"}:
                href = atom["href"]
                need(type(href) is str and re.fullmatch(r"/us/(?:act|pl|usc|stat)/[A-Za-z0-9/–.,-]{1,200}", href),
                     "bad inert title compound Notes reference")
                emit("span", {"data-source-locator": href}, lambda: text(value))
                refs += 1
            elif not table and kind == "date" and atom.keys() == {"kind", "text", "date"}:
                when = atom["date"]
                need(type(when) is str and re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", when), "bad title compound Notes date")
                try:
                    valid = date.fromisoformat(when).isoformat() == when
                except ValueError:
                    valid = False
                need(valid, "bad title compound Notes date")
                emit("time", {"datetime": when}, lambda: text(value))
            elif not table and kind == "quote" and atom.keys() == {"kind", "text", "origin"}:
                origin = atom["origin"]
                need(type(origin) is str and re.fullmatch(r"/us/(?:act|pl)/[A-Za-z0-9/-]{1,200}", origin),
                     "bad inert title compound Notes quotation")
                emit("span", {"class": "editorial-quote", "data-source-quote-origin": origin}, lambda: text(value))
            else:
                raise Refused("unsupported title compound Notes atom")
        return refs

    def crosswalk(value, tid):
        headers, rows = value["headers"], value["rows"]
        need(type(headers) is list and len(headers) == 3
             and len({literal(x).strip().lower() for x in headers}) == 3
             and type(rows) is list and 1 <= len(rows) <= 32, "bad title compound Notes crosswalk")
        def headings():
            for label in headers:
                emit("th", {"scope":"col"}, lambda: emit("p", {}, lambda: emit("i", {}, lambda: text(label))))
        def cells(row):
            need(type(row) is list and len(row) == 3, "bad title compound Notes crosswalk row")
            for pos, group in enumerate(row):
                emit("td", {}, lambda: emit("p", {}, lambda: need(
                    atoms(group, table=True) == (2 if pos == 1 else 0), "bad title compound Notes crosswalk reference placement")))
        def data_rows():
            for row in rows:
                emit("tr", {}, lambda: cells(row))
        def sections():
            emit("thead", {}, lambda: emit("tr", {}, headings))
            emit("tbody", {}, data_rows)
        emit("table", {"id":tid, "aria-describedby":tid+"-description"}, sections)

    need(type(content) is dict and content.keys() == {"id", "notes"}
         and type(content["notes"]) is list and len(content["notes"]) == len(topics), "bad title compound Notes roster")
    wrapper = identity(content["id"])
    def inside():
        emit("h2", {"id":wrapper+"-heading"}, lambda: text("Title notes"))
        for note, topic in zip(content["notes"], topics, strict=True):
            cross = topic in ("editorialNotes", "statutoryNotes")
            table = topic == "miscellaneous"
            keys = {"id", "heading", "role", "topic"} | (set() if cross else {"paragraphs"}) | ({"table"} if table else set())
            need(type(note) is dict and note.keys() == keys and note["topic"] == topic
                 and note["role"] == ("crossHeading" if cross else None), "bad title compound Notes role")
            nid, label = identity(note["id"]), literal(note["heading"])
            attr = {"id":nid,"data-note-topic":topic}
            if cross:
                attr["data-note-role"] = "crossHeading"
            def inner():
                if cross:
                    emit("h3", {}, lambda: emit("b", {}, lambda: text(label)))
                    return
                emit("h4", {}, lambda: text(label))
                groups = note["paragraphs"]
                need(type(groups) is list and 1 <= len(groups) <= (8 if topic == "amendments" else 1),
                     "bad title compound Notes paragraph roster")
                tid = None
                if table:
                    value = note["table"]
                    need(type(value) is dict and value.keys() == {"id","headers","rows"}, "bad title compound Notes crosswalk")
                    tid = identity(value["id"])
                for group in groups:
                    emit("p", {"id":tid+"-description"} if tid else {}, lambda: atoms(group))
                if tid:
                    crosswalk(value, tid)
            emit("div", attr, inner)
    emit("section", {"id":wrapper,"aria-labelledby":wrapper+"-heading"}, inside)
    return credit_events(out)


def typed_dom_events(tree):
    out = []
    def visit(n):
        if "text" in n:
            out.append(("text",n["text"]))
        else:
            out.append(("start",n["tag"],n["attrs"]))
            for child in n["children"]:
                visit(child)
            out.append(("end",n["tag"]))
    visit(tree)
    return out


def mixed_note_dom_events(tree):
    return note_events(typed_dom_events(tree))


def credit_events(events):
    """Join adjacent parser text callbacks without altering any decoded literal."""
    out = []
    for event in events:
        if event[0] == "text" and out and out[-1][0] == "text":
            out[-1] = ("text", out[-1][1] + event[1])
        else:
            out.append(event)
    return out


def check_chapter_output(raw, route, capsule, *, title_boundary=False, paired_grant=None,
                         dated_heading=None, check_credit=False, require_no_search_body=False):
    browse = capsule["browse"]
    path = browse["route"]
    chapter_notes = browse["content"] if route == path else None
    mixed = capsule.get("mixedOwnedNotes")
    mixed_scope = type(mixed) is dict and mixed["route"] == route
    next_tag = None
    if dated_heading is not None:
        content = capsule["bodies"][route]["content"]
        need(len(content) > 2 and type(content[2]) is dict and type(content[2].get("tag")) is str,
             "physical native dated heading requires the exact next body element")
        next_tag = content[2]["tag"]
    page = ChapterGraphPage(raw, plain_nav_labels=route == path,
                            chapter_note_id=chapter_notes["id"] if chapter_notes is not None else None,
                            mixed_note_lane=mixed_scope or paired_grant is not None, title_boundary=title_boundary,
                            dated_heading=dated_heading, dated_next_tag=next_tag, check_credit=check_credit)
    if require_no_search_body:
        need(not page.index, "private paired chapter output carried an unapproved Pagefind root")
    if check_credit:
        elements = [n for n in capsule["bodies"][route]["content"] if type(n) is dict and "tag" in n]
        lanes = [(position, node) for position, node in enumerate(elements)
                 if type(node.get("attrs")) is dict and node["attrs"].get("data-editorial-lane") in ("credit", "notes")]
        sources = [node for _, node in lanes if node["attrs"]["data-editorial-lane"] == "credit"]
        need(len(sources) <= 1, "ambiguous independently pinned source Credit lane")
        wanted = typed_dom_events(sources[0]) if sources else []
        need(credit_events(page.credit_events) == credit_events(wanted), "physical source Credit tree differs")
        need(page.credit_lane_order == [(position, node["attrs"]["data-editorial-lane"]) for position, node in lanes],
             "physical paired Credit and Notes lane order or direct position differs")
    if dated_heading is not None:
        need(page.heading_lf and page.heading_events == [
            ("start", "h1", {"id": dated_heading["bookmark"]}), ("text", dated_heading["lead"]),
            ("start", "time", {"datetime": dated_heading["iso"]}), ("text", dated_heading["literal"]),
            ("end", "time"), ("end", "h1"),
        ], "physical native dated heading or following LF differs")
    if mixed_scope:
        actual = note_events(page.note_events)
        expected = mixed_note_dom_events(capsule["bodies"][route]["content"][mixed["position"]])
        wrapper = ("start", "div", {"id": mixed["wrapper"], "data-editorial-notes": "", "data-pagefind-ignore": ""})
        # Astro may minimize these empty data attributes. Equate the spellings
        # only at the authenticated wrapper's expected event, never in the HTML or ledger.
        for i, (observed, wanted) in enumerate(zip(actual, expected)):
            if wanted == wrapper and observed[:2] == wanted[:2] and observed[2].get("id") == mixed["wrapper"]:
                attrs = observed[2].copy()
                for marker in ("data-editorial-notes", "data-pagefind-ignore"):
                    if marker in attrs and attrs[marker] is None:
                        attrs[marker] = ""
                actual[i] = (*observed[:2], attrs)
        need(actual == expected, "physical mixed Notes tree differs")
    if paired_grant is not None and not mixed_scope:
        wanted = capsule["bodies"][route]["content"][paired_grant["position"]]
        need(note_events(page.note_events) == mixed_note_dom_events(wanted), "physical ordinary paired Notes tree differs")
    need(page.edition_markers == [browse["edition"]], "missing, duplicate or wrong physical candidate edition")
    need(page.robot_markers == ["noindex,nofollow"], "missing, duplicate or wrong physical private robots marker")
    if route == path:
        roster = browse["approved"]["routes"][route]["links"]
        need(page.nav == [("main", "Sections")] and not page.owners and not page.index and not page.reader_bodies
             and " ".join("".join(page.h1).split()) == " ".join(browse["approved"]["routes"][route]["heading"].split())
             and page.links == [(True, BASE + r) for r in roster]
             and ["".join(parts) for parts in page.link_labels] ==
                 [browse["approved"]["routes"][r]["label"] for r in roster],
             "wrong chapter browse role, label or ordered graph")
        if chapter_notes is not None:
            wanted = chapter_note_events(chapter_notes)
            need(note_events(page.note_events) == wanted and page.ids ==
                 {event[2]["id"] for event in wanted if event[0] == "start" and "id" in event[2]},
                 "wrong visible publisher chapter Notes identity, ordered atoms or scope")
        return
    row = capsule["bodies"][route]
    source = row["selected"]
    need(len(page.owners) == 1 and all(page.owners[0].get(attr) == value for attr, value in {
        "data-publisher-id": source["owner"], "data-candidate-role": "statute",
        "data-source-sha256": source["memberSha256"], "data-publisher-identifier": source["identifier"],
        "data-served-path": BASE + route
    }.items()), "wrong physical chapter owner")
    _, title, chapter, _, _ = route.split("/")
    need(len(page.reader_bodies) == 1 and all(page.reader_bodies[0].get(attr) == value for attr, value in {
        "data-title": title.removeprefix("title-"), "data-chapter": chapter.removeprefix("chapter-"),
        "data-base": BASE
    }.items()), "wrong physical chapter owner body coordinates")
    need(page.nav == [("header", "Source edition browse")]
         and [href for in_nav, href in page.links if in_nav] == [BASE + path]
         and ["".join(parts) for (in_nav, _), parts in zip(page.links, page.link_labels) if in_nav]
             == [row["navigation"]["chapterLabel"]],
         "wrong chapter-only backlink")
    if title_boundary:
        need(page.h1_in_reader_body, "title statute heading is not attached to exact reader body")
        need("".join(page.h1) == source["label"], "wrong title statute owner heading")
    allowed = row["approvedRoutes"][route]["externalHrefs"]
    for in_nav, href in page.links:
        if not in_nav:
            need(href in allowed or (href.startswith("#") and href[1:] in page.ids),
                 "unclosed chapter content link")


def check_title_graph_files(files, prepared):
    """Read back exact private title routes and graph from captured bytes only.

    This augments, but does not replace, independent source Notes and native DOM
    verification. A success is not a stage, search, or release receipt.
    """
    owners, browse = prepared["ownerInputs"], prepared["browseInputs"]
    roles = prepared["roles"]
    expected = {route + "index.html" for route in roles}
    need(type(files) is dict and files.keys() == expected and expected
         and prepared["stageEligible"] is prepared["searchEligible"] is prepared["releaseEligible"] is False,
         "wrong exact private title output path roster or role")
    need(all(type(raw) is bytes and raw for raw in files.values())
         and sum(map(len, files.values())) <= OUTPUT_MAX, "private title output byte cap")
    for rel, raw in files.items():
        route = rel.removesuffix("index.html")
        if roles[route] == "statute":
            owner = owners[route]
            chapter = owner["chapter"]
            frame = prepared["chapterFrames"][chapter]
            child = {"schema": frame["schema"], "browse": browse[chapter]["input"], "bodies": {route: owner["input"]}}
            if frame["declaration"] is not None and frame["declaration"]["route"] == route:
                child["mixedOwnedNotes"] = frame["declaration"]
            check_chapter_output(raw, route, child, title_boundary=True)
            continue
        row = browse[route]
        props = row["input"]
        title = roles[route] == "browse-title"
        need(title or roles[route] == "browse-chapter", "unsupported title browse role")
        approved = props["approved"]["routes"][route]
        source_notes = props["content"]
        note_id = source_notes["id"] if not title and source_notes is not None else None
        if title:
            page = TitleRootGraphPage(raw, source_notes["id"] if source_notes is not None else None)
            need(credit_events(page.direct_note_events) == title_direct_note_events(row.get("directNotes")),
                 "wrong visible publisher title direct Notes identity, slots or ordered atoms")
            need(credit_events(page.compound_events) == title_compound_note_events(source_notes),
                 "wrong visible publisher title compound Notes identity, roles, table or ordered atoms")
        else:
            page = ChapterGraphPage(raw, plain_nav_labels=True, chapter_note_id=note_id,
                                    title_boundary=True, nav_count=2)
        forward = ("main", "Chapters" if title else "Sections")
        expected_nav = [forward] if title else [("header", "Source edition browse"), forward]
        route_edges = [edge[1:] for edge in prepared["orderedEdges"] if edge[0] == route]
        link_nav = [forward if title or dest != row["parent"]["route"] else expected_nav[0]
                    for dest, _ in route_edges]
        need(page.nav == expected_nav and page.link_nav == link_nav and not page.owners and not page.reader_bodies
             and page.edition_markers == [props["edition"]] and page.robot_markers == ["noindex,nofollow"]
             and "".join(page.h1) == approved["heading"]
             and page.links == [(True, BASE + dest) for dest, _ in route_edges]
             and ["".join(parts) for parts in page.link_labels] == [label for _, label in route_edges],
             "wrong physical title browse role, heading or reciprocal graph")
        if note_id is not None:
            wanted = chapter_note_events(source_notes)
            need(note_events(page.note_events) == wanted and page.ids ==
                 {event[2]["id"] for event in wanted if event[0] == "start" and "id" in event[2]},
                 "wrong visible publisher chapter Notes identity, ordered atoms or scope")
        elif not title:
            need(not page.ids, "unexpected Notes identity on an empty chapter browse")
    return {"files": {rel: {"bytes": len(raw), "sha256": digest(raw)} for rel, raw in sorted(files.items())},
            "stageEligible": False, "searchEligible": False, "releaseEligible": False,
            "completeTitleSourceReadback": False}


def read_dist(root, capsule, *, paired_grants=None, paired_installation=None):
    chapter = capsule.get("schema") in (CHAPTER_SCHEMA, MIXED_CHAPTER_SCHEMA)
    headings = {}
    paired_v2 = False
    paired_ordinary = False
    if paired_installation is not None:
        need(paired_grants is None and type(paired_installation) is dict, "ambiguous paired Notes installation")
        version = paired_installation.get("schema")
        paired_v2 = version == "usct.private-chapter-paired-notes-grants/v2"
        paired_ordinary = version == ORDINARY_PAIRED_GRANTS
        if paired_v2:
            need(paired_installation.keys() == {"schema", "grants", "datedHeadings"},
                 "missing exact installed dated heading evidence")
            headings = paired_installation["datedHeadings"]
        else:
            need((version == "usct.private-chapter-paired-notes-grants/v1"
                  or (paired_ordinary and capsule.get("schema") == CHAPTER_SCHEMA
                      and "mixedOwnedNotes" not in capsule))
                 and paired_installation.keys() == {"schema", "grants"}, "unknown paired Notes installation")
        paired_grants = paired_installation["grants"]
        need(type(paired_grants) is dict, "missing exact installed paired Notes grants")
        if version == "usct.private-chapter-paired-notes-grants/v2":
            headings = _validated_dated_headings(capsule, paired_grants, headings)
        else:
            for record in capsule["bodies"].values():
                first = record["content"][0] if record["content"] else None
                need(not (type(first) is dict and first.get("tag") == "h1"
                          and any(type(n) is dict and n.get("tag") == "time" for n in first["children"])),
                     "missing physical dated heading authority")
    if paired_grants is not None:
        need(chapter and type(paired_grants) is dict and paired_grants.keys() == capsule["bodies"].keys()
             and all(type(grant) is dict and grant.get("route") == route for route, grant in paired_grants.items()),
             "paired Notes readback requires exact physical owner grants")
    dist = root / "dist"
    need(dist.is_dir() and not dist.is_symlink(), "missing or redirected output root")
    expected = {p+"index.html" for p in capsule["bodies"]}
    if chapter:
        expected.add(capsule["browse"]["route"] + "index.html")
    files = {}
    total = 0
    for directory, dirs, names in os.walk(dist, followlinks=False):
        for name in dirs:
            need(not Path(directory, name).is_symlink(), "unexpected private output symlink")
        for name in names:
            p = Path(directory, name)
            st = p.lstat()
            rel = p.relative_to(dist).as_posix()
            need(rel in expected and stat.S_ISREG(st.st_mode) and st.st_nlink == 1
                 and 0 < st.st_size <= OUTPUT_MAX-total, "unapproved output path or byte cap")
            raw = p.read_bytes()
            need(len(raw) == st.st_size and b'name="robots" content="noindex,nofollow"' in raw
                 and raw.count(b'id="current-statute-body"') ==
                 (0 if chapter and rel == capsule["browse"]["route"] + "index.html" else 1)
                 and b"<script" not in raw and b"<astro-island" not in raw
                 and b'name="accepted-release"' not in raw and b'rel="canonical"' not in raw,
                 "output exceeds private reader role")
            if chapter:
                route = rel.removesuffix("index.html")
                is_paired_owner = (paired_v2 or paired_ordinary) and route in capsule["bodies"]
                check_chapter_output(raw, route, capsule,
                                     paired_grant=(None if paired_grants is None or route == capsule["browse"]["route"]
                                                   else paired_grants[route]),
                                     dated_heading=headings.get(route),
                                     check_credit=is_paired_owner,
                                     require_no_search_body=paired_ordinary or is_paired_owner)
            total += len(raw)
            files[rel] = {"bytes": len(raw), "sha256": digest(raw)}
    need(files.keys() == expected, "incomplete private output")
    return files


def require_chapter_role_grant(capsule, grant):
    if capsule["schema"] != MIXED_CHAPTER_SCHEMA:
        return
    declaration = capsule["mixedOwnedNotes"]
    selected = capsule["bodies"][declaration["route"]]["selected"]
    need(grant == {"profile":MIXED_PROFILE,"route":declaration["route"],"owner":declaration["owner"],
                   "identifier":selected["identifier"],"edition":capsule["browse"]["edition"],
                   "memberSha256":selected["memberSha256"],"position":declaration["position"],
                   "wrapper":declaration["wrapper"],"notesLaneSha256":declaration["expectedNotesLaneSha256"]},
         "versioned chapter requires its independent mixed Notes grant")


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--capsule-sha256", required=True)
    p.add_argument("--context-sha256", required=True)
    p.add_argument("--scratch-dir", type=Path, required=True)
    mode = p.add_mutually_exclusive_group()
    mode.add_argument("--lettered-title27", action="store_true")
    mode.add_argument("--chapter-context", type=Path)
    p.add_argument("--source-notes-receipt", type=Path)
    p.add_argument("--source-notes-receipt-sha256")
    p.add_argument("--source-notes-model", type=Path)
    p.add_argument("--paired-notes-roster", type=Path)
    p.add_argument("--paired-notes-roster-sha256")
    p.add_argument("--paired-notes-models", type=Path)
    p.add_argument("--prepare-only", action="store_true")
    args = p.parse_args()
    stage = None
    success = False
    try:
        notes_args = (args.source_notes_receipt, args.source_notes_receipt_sha256, args.source_notes_model)
        paired_args = (args.paired_notes_roster, args.paired_notes_roster_sha256, args.paired_notes_models)
        paired = any(x is not None for x in paired_args)
        if paired:
            need(all(x is not None for x in paired_args) and args.chapter_context is not None
                 and args.source_notes_model is None and args.source_notes_receipt is not None
                 and args.source_notes_receipt_sha256 is not None and not args.prepare_only,
                 "paired Notes render requires all independent inputs and no scalar model")
        if args.prepare_only:
            need(args.chapter_context is not None and all(x is not None for x in notes_args),
                 "prepare-only requires an independently qualified chapter and source Notes grant")
        raw = sys.stdin.buffer.read(CAP+1)
        source = chapter_context(args.chapter_context, args.context_sha256) if args.chapter_context else None
        capsule = parse_capsule(raw, args.capsule_sha256, args.context_sha256,
                                lettered=args.lettered_title27, source_chapter=source)
        grant = None
        source_model = None
        if paired:
            bundle_raw = notes_input(args.paired_notes_models, CAP)
            bundle = title_input_object(bundle_raw, "schema entries", "paired Notes model bundle")
            need(bundle["schema"] == "usct.private-chapter-paired-notes-models/v1"
                 and type(bundle["entries"]) is list and 1 <= len(bundle["entries"]) <= 64
                 and all(type(x) is dict and x.keys() == {"route", "model"} and type(x["model"]) is str
                         for x in bundle["entries"]), "invalid paired Notes model bundle")
            grant = _paired_notes_installation(
                capsule, source, notes_input(args.source_notes_receipt, 64 * 1024),
                args.source_notes_receipt_sha256, notes_input(args.paired_notes_roster, 64 * 1024),
                args.paired_notes_roster_sha256, [(x["route"], x["model"].encode("utf-8")) for x in bundle["entries"]])
            grants = grant["grants"]
        elif any(x is not None for x in notes_args):
            need(all(x is not None for x in notes_args) and source is not None,
                 "source Notes admission requires all independent chapter inputs")
            source_model = notes_input(args.source_notes_model, 8 * 1024)
            grant = admitted_source_notes(capsule, source, notes_input(args.source_notes_receipt, 64 * 1024),
                                          args.source_notes_receipt_sha256, source_model)
        ordinary_context = (args.context_sha256
                            if paired and grant.get("schema") == ORDINARY_PAIRED_GRANTS else None)
        if ordinary_context is None:
            require_chapter_role_grant(capsule, grants[capsule["mixedOwnedNotes"]["route"]] if paired else grant)
        if paired:
            need(args.scratch_dir.is_absolute() and args.scratch_dir.resolve(strict=True) == args.scratch_dir,
                 "paired Notes scratch must be a canonical absolute directory")
            parent = args.scratch_dir.lstat()
            need(stat.S_ISDIR(parent.st_mode) and parent.st_uid == os.geteuid()
                 and stat.S_IMODE(parent.st_mode) == 0o700, "paired Notes scratch must be owned and mode 0700")
        scratch = args.scratch_dir.resolve(strict=True)
        need(scratch.is_dir() and not scratch.is_relative_to(REPO) and not REPO.is_relative_to(scratch),
             "scratch must be outside the checkout")
        payloads = None
        if args.prepare_only:
            parent = scratch.lstat()
            need(parent.st_uid == os.geteuid() and stat.S_IMODE(parent.st_mode) == 0o700,
                 "prepare-only scratch must be owned and mode 0700")
        if args.prepare_only or paired:
            # Both chapter modes consume the same bounded, held-FD checkout snapshot.
            payloads = prepare_payloads(raw, grant, ordinary_context_sha256=ordinary_context)
        stage = Path(tempfile.mkdtemp(dir=scratch, prefix="reader-capsule-preview-"))
        if payloads is not None:
            for relative, data in payloads.items():
                put(stage, relative, data)
            staged_inputs = prepared_files(stage, payloads)
        if args.prepare_only:
            print(json.dumps({"schema": "usct.private-reader-chapter-input-stage/v1",
                              "privateDryOnly": True, "releaseEligible": False, "completeSite": False,
                              "rendered": False, "ownershipReceipt": False, "searchEligible": False,
                              "partition": capsule["partition"], "capsuleSha256": args.capsule_sha256,
                              "contextSha256": args.context_sha256, "stage": str(stage), "files": staged_inputs,
                              "stageFilesSha256": digest(wire(staged_inputs)),
                              "sourceNotesReceiptSha256": args.source_notes_receipt_sha256,
                              "sourceNotesModelSha256": digest(source_model)},
                             sort_keys=True))
        else:
            if payloads is None:
                paths_for(stage, raw, chapter=source is not None, source_notes=grant)
            build(stage)
            output = read_dist(stage, capsule, paired_installation=grant if paired else None)
            print(json.dumps({"privateDryOnly": True, "releaseEligible": False, "completeSite": False,
                              "partition": capsule["partition"], "capsuleSha256": args.capsule_sha256,
                              "contextSha256": args.context_sha256, "stage": str(stage), "files": output},
                             sort_keys=True))
        success = True
    except Refused as exc:
        print(f"Refused: {exc}", file=sys.stderr)
    except (OSError, ValueError, RecursionError):
        print("Refused: invalid or inaccessible private input", file=sys.stderr)
    finally:
        if stage is not None and not success:
            shutil.rmtree(stage)
    return 0 if success else 1


if __name__ == "__main__":
    raise SystemExit(main())
