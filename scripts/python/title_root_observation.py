"""Independent bounded USLM title-root observation, not rendering or authority."""
import json
import re
import zlib
from dataclasses import dataclass, field
from zipfile import BadZipFile

from olrc_archive_member import read_pinned, read_retained_member
from uslm_stream_xml import CHUNK, feed_xml

NS = "http://xml.house.gov/schemas/uslm/1.0"
N = "{" + NS + "}"
DC_TITLE = "{http://purl.org/dc/elements/1.1/}title"
TOKEN = r"id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}"
LITERALS = frozenset(("num", "heading", "note", "notes", "p", "ref", "table", "thead",
                      "tbody", "tr", "th", "td", "b", "i", "em", "strong", "br", "span"))
XML_SPACE = " \t\r\n"
TITLE_DISPLAY = re.compile(r"(?:TITLE[ \t\u00a0\u2000-\u200a\u202f]+)?([1-9][0-9]?)(?:[ \t\u00a0\u2000-\u200a\u202f]*[.\u2013\u2014-])?",
                           flags=re.IGNORECASE | re.ASCII)
METADATA_FIELDS = frozenset(("docNumberMatches", "publicationMatches", "titleNumValueMatches",
                             "titleNumDisplayMatches", "titleNumShapeMatches"))
ROOT_LANES = frozenset(("num", "heading", "note", "notes"))
IDENTITY = frozenset(("id", "identifier", "status", "href", "role", "topic"))
MAX_MEMBER = 16 * 1024**2
MAX_EVIDENCE = 48 * 1024
MAX_EVENTS = 1_500_000
EDITION = re.compile(r"pl-[1-9][0-9]{1,2}-([1-9][0-9]{0,4})(?:not([1-9][0-9]{0,4}(?:and[1-9][0-9]{0,4}){0,7}))?")


def wire(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"),
                      allow_nan=False).encode("utf-8")


class Rejected(ValueError):
    """Closed input diagnostic, never a source/path message."""


def need(condition, reason):
    if not condition:
        raise Rejected(reason)


def publication_matches(edition, publication):
    # Other reader profiles allow a through-law exclusion; this observation does not.
    if type(edition) is not str or len(edition) > 80 or type(publication) is not str:
        return False
    match = EDITION.fullmatch(edition)
    if not match or publication != "Online@" + edition[3:]:
        return False
    through = int(match[1])
    prior = 0
    exclusions = match[2].split("and") if match[2] else ()
    for exclusion in exclusions:
        value = int(exclusion)
        if not prior < value < through:
            return False
        prior = value
    return True


def qname(tag):
    if tag.startswith("{"):
        namespace, local = tag[1:].split("}", 1)
        return [namespace, local]
    return ["", tag]


def inert_property_role_shape(tag, attrs):
    # https://github.com/usgpo/uslm/blob/808720857a753134bbba02a30a6423f735472634/USLM.xsd
    # USLM 1.0.18 PropertyType inherits optional unqualified role (xsd:string,
    # maxLength 32). Scope/leaf checks are separate; this never interprets role.
    return tag == N + "property" and attrs.keys() == {"role"} and len(attrs["role"]) <= 32


def identity_alias(attrs):
    return any(qname(k)[0] and qname(k)[1] in IDENTITY for k in attrs)


@dataclass
class Frame:
    mode: str
    slot: int = 0
    node: dict | None = None
    value: str = ""


class TitleRootTarget:
    """Read literal candidate boundaries, with no inferred owners or renderer reuse."""
    def __init__(self, number, publication, identifier, title_id):
        self.number, self.publication, self.identifier, self.title_id = number, publication, identifier, title_id
        self.stack = []
        self.document_children = []
        self.main_titles = 0
        self.events = self.captured_count = self.captured_text = 0
        self.metadata = {}
        self.dc_title = False
        self.scanning = False
        self.stylesheet = False
        self.holds = set()
        self.ids = {title_id}
        self.title_attributes = []
        self.slots = []
        self.lanes = []

    def start(self, tag, attrs):
        self.events += 1
        need(self.events <= MAX_EVENTS and len(self.stack) < 64 and len(attrs) <= 24
             and sum(len(k) + len(v) for k, v in attrs.items()) <= 4096, "source-resource")
        namespace, local = qname(tag)
        parent = self.stack[-1] if self.stack else None
        if parent is None:
            need(not self.scanning and tag == N + "uscDoc" and not identity_alias(attrs)
                 and attrs.get("identifier") == self.identifier, "source-envelope")
            self.scanning = True
            frame = Frame("root")
        else:
            slot = parent.slot
            parent.slot += 1
            frame = self.child(parent, tag, namespace, local, attrs, slot)
        self.stack.append(frame)

    def child(self, parent, tag, ns, local, attrs, slot):
        if parent.mode == "root":
            need(tag in (N + "meta", N + "main") and not attrs, "source-envelope")
            self.document_children.append(tag)
            return Frame(local)
        if parent.mode == "main":
            need(tag == N + "title" and not identity_alias(attrs) and attrs.get("id") == self.title_id
                 and attrs.get("identifier") == self.identifier, "source-title-identity")
            self.main_titles += 1
            need(self.main_titles == 1, "source-envelope")
            self.title_attributes = sorted([*qname(k), v] for k, v in attrs.items())
            return Frame("title")
        if parent.mode == "meta" and tag in (N + "docNumber", N + "docPublicationName"):
            need(local not in self.metadata and not attrs, "source-metadata-structure")
            self.metadata[local] = None
            return Frame(local)
        if parent.mode == "meta" and tag == DC_TITLE:
            need(not self.dc_title and not attrs, "source-metadata-structure")
            self.dc_title = True
            return Frame("dc-title")
        if parent.mode == "meta" and inert_property_role_shape(tag, attrs):
            return Frame("inert-metadata-property-role")
        if parent.mode in ("docNumber", "docPublicationName", "dc-title", "inert-metadata-property-role"):
            raise Rejected("source-metadata-structure")
        if parent.mode in ("meta", "meta-other"):
            need(tag != N + "title" and tag != N + "main" and tag != DC_TITLE
                 and not any(qname(k)[1] in IDENTITY for k in attrs), "source-metadata-structure")
            return Frame("meta-other")
        if parent.mode == "title":
            need(len(self.slots) < 1024, "source-resource")
            boundary = {"slot": slot, "name": [ns, local]}
            self.slots.append(boundary)
            if ns == NS and local in ROOT_LANES:
                if identity_alias(attrs) or "identifier" in attrs:
                    self.holds.add("root-identity-alias")
                    boundary["omittedAttributes"] = sorted([qname(k) for k in attrs])
                    return Frame("excluded")
                frame = self.capture(tag, attrs)
                self.lanes.append({"slot": slot, "node": frame.node})
                return frame
            if ns != NS or local not in ("chapter", "toc") or identity_alias(attrs):
                self.holds.add("unknown-title-child")
                boundary["omittedAttributes"] = sorted([qname(k) for k in attrs])
            return Frame("excluded")
        if parent.mode == "capture":
            if ns != NS or local not in LITERALS or "identifier" in attrs or identity_alias(attrs):
                self.holds.add("unknown-root-boundary")
                self.account_node(tag)
                parent.node["events"].append({"omitted": [ns, local],
                                              "attributeNames": sorted([qname(k) for k in attrs])})
                return Frame("excluded")
            frame = self.capture(tag, attrs)
            parent.node["events"].append({"node": frame.node})
            return frame
        return Frame("excluded")

    def account_node(self, tag):
        self.captured_count += 1
        need(self.captured_count <= 512 and len(tag) <= 256, "source-resource")

    def capture(self, tag, attrs):
        self.account_node(tag)
        native_id = attrs.get("id")
        if native_id is not None:
            if not re.fullmatch(TOKEN, native_id) or native_id in self.ids:
                self.holds.add("root-invalid-or-duplicate-id")
            else:
                self.ids.add(native_id)
        node = {"name": qname(tag), "attrs": sorted([*qname(k), v] for k, v in attrs.items()), "events": []}
        return Frame("capture", node=node)

    def data(self, text):
        if not self.stack or not text:
            return
        frame = self.stack[-1]
        if frame.mode in ("docNumber", "docPublicationName"):
            need(len(frame.value) + len(text) <= 256, "source-resource")
            frame.value += text
        elif frame.mode == "capture":
            self.captured_text += len(text.encode("utf-8"))
            need(self.captured_text <= MAX_EVIDENCE, "source-resource")
            events = frame.node["events"]
            if events and "text" in events[-1]:
                events[-1]["text"] += text
            else:
                events.append({"text": text})
        elif frame.mode in ("root", "meta", "main", "title") and text.strip(" \t\r\n"):
            self.holds.add("unexpected-structural-text")

    def end(self, tag):
        frame = self.stack.pop()
        if frame.mode in ("docNumber", "docPublicationName"):
            self.metadata[frame.mode] = frame.value

    def pi(self, target, data):
        need(not self.scanning and not self.stylesheet and target == "xml-stylesheet"
             and data == 'type="text/css" href="usctitle.css"', "source-envelope")
        self.stylesheet = True

    def comment(self, unused):
        if self.stack and self.stack[-1].mode in ("capture", "title"):
            self.holds.add("root-comment")

    def doctype(self, *_):
        raise Rejected("source-envelope")

    def metadata_matches(self):
        # The normalized @value and literal designation are separate USLM lanes
        # (OLRC USLM User Guide §4.5.9 and p. 25). Never rewrite the retained text.
        nodes = [r["node"] for r in self.lanes if r["node"]["name"][1] == "num"]
        attrs, events = (nodes[0]["attrs"], nodes[0]["events"]) if len(nodes) == 1 else ([], [])
        value = [v for ns, key, v in attrs if (ns, key) == ("", "value")]
        plain = len(events) == 1 and events[0].keys() == {"text"}
        match = TITLE_DISPLAY.fullmatch(events[0]["text"].strip(XML_SPACE)) if plain else None
        return {"docNumberMatches": self.metadata.get("docNumber", "").strip(XML_SPACE) == self.number,
                "publicationMatches": self.metadata.get("docPublicationName", "").strip(XML_SPACE) == self.publication,
                "titleNumValueMatches": value == [self.number],
                "titleNumDisplayMatches": match is not None and match[1] == self.number,
                "titleNumShapeMatches": plain and len(attrs) == 1 and len(value) == 1}

    def close(self):
        need(self.document_children == [N + "meta", N + "main"] and self.main_titles == 1, "source-envelope")
        metadata = self.metadata_matches()
        if not all(metadata.values()):
            return {"metadata": metadata, "holds": ["source-metadata"]}
        selected = [r["node"]["name"][1] for r in self.lanes]
        if selected.count("heading") != 1 or selected[:2] != ["num", "heading"]:
            self.holds.add("root-heading-shape")
        notes = selected[2:]
        if notes.count("notes") > 1 or ("notes" in notes and notes[-1] != "notes"):
            self.holds.add("root-notes-order")
        return {"schema": "usct.private-title-root-neutral/v1", "titleAttributes": self.title_attributes,
                "titleSlots": self.slots, "rootLanes": self.lanes, "metadata": metadata,
                "holds": sorted(self.holds)}


def _observe(read, profile):
    target = TitleRootTarget(*profile)
    try:
        evidence = feed_xml(read, target, MAX_MEMBER)
        need(len(wire(evidence)) <= MAX_EVIDENCE, "source-resource")
        if "rootLanes" not in evidence:
            return {"phase": "source-metadata", "privateEvidence": None, "nativeMetadata": evidence["metadata"]}
        return {"phase": "native-shape-held" if evidence["holds"] else "native-observed",
                "privateEvidence": evidence, "nativeMetadata": evidence["metadata"]}
    except Rejected as exc:
        # Do not report a parser or shape failure as authenticated if EOF pin fails.
        while read(CHUNK):
            pass
        return {"phase": str(exc), "privateEvidence": None}
    except ValueError:
        while read(CHUNK):
            pass
        return {"phase": "member-or-xml-rejected", "privateEvidence": None}


def _profile(member, member_bytes, member_sha256, member_crc32, edition_key, publication_literal,
             title_number, title_id, title_identifier):
    need(type(title_number) is int and 1 <= title_number <= 99 and
         title_identifier == f"/us/usc/t{title_number}" and member == f"usc{title_number:02d}.xml"
         and type(member_bytes) is int and 0 < member_bytes <= MAX_MEMBER
         and type(member_sha256) is str and re.fullmatch(r"[0-9a-f]{64}", member_sha256)
         and type(member_crc32) is int and 0 <= member_crc32 <= 0xffffffff
         and type(title_id) is str and re.fullmatch(TOKEN, title_id)
         and publication_matches(edition_key, publication_literal), "scope-rejected")
    return str(title_number), publication_literal, title_identifier, title_id


def _attach_source(result, edition_key, member_sha256, title_id, title_identifier):
    result["schema"] = "usct.private-title-root-observation/v1"
    result["source"] = {"edition": edition_key, "memberSha256": member_sha256,
                        "titleId": title_id, "titleIdentifier": title_identifier}
    return result


def observe_title_root(archive_path, *, archive_bytes, archive_sha256, archive_entries, member,
                       member_bytes, member_sha256, member_crc32, edition_key, publication_literal,
                       title_number, title_id, title_identifier):
    """Single authenticated stream; returned evidence stays private and grants nothing."""
    try:
        need(type(archive_bytes) is int and type(archive_entries) is int, "scope-rejected")
        profile = _profile(member, member_bytes, member_sha256, member_crc32, edition_key,
                           publication_literal, title_number, title_id, title_identifier)
    except Rejected:
        return {"phase": "scope-rejected", "privateEvidence": None}
    try:
        result = read_pinned(archive_path, archive_bytes, archive_sha256, member, member_bytes, member_sha256,
                             archive_entries=archive_entries, member_crc32=member_crc32, verify_only=True,
                             _observer=lambda read: _observe(read, profile))
    except (TypeError, ValueError, OSError, LookupError, RuntimeError, BadZipFile, zlib.error):
        return {"phase": "archive-or-member-rejected", "privateEvidence": None}
    return _attach_source(result, edition_key, member_sha256, title_id, title_identifier)


def observe_retained_title_root(source_path, *, member, member_bytes, member_sha256, member_crc32,
                                edition_key, publication_literal, title_number, title_id, title_identifier):
    """Use independently authenticated retained bytes once. No archive or authority claim."""
    try:
        profile = _profile(member, member_bytes, member_sha256, member_crc32, edition_key,
                           publication_literal, title_number, title_id, title_identifier)
    except Rejected:
        return {"phase": "scope-rejected", "privateEvidence": None}
    try:
        result = read_retained_member(source_path, member_bytes, member_sha256, member_crc32,
                                      _observer=lambda read: _observe(read, profile))
    except (TypeError, ValueError, OSError, LookupError, RuntimeError):
        return {"phase": "retained-member-rejected", "privateEvidence": None}
    result["custody"] = "retained-member-bytes-verified"
    return _attach_source(result, edition_key, member_sha256, title_id, title_identifier)
