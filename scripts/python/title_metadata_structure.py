"""One-pass retained USLM metadata structure diagnostic, not title/Notes observation."""
from collections import Counter
from hashlib import sha256
from dataclasses import dataclass

from olrc_archive_member import read_retained_member
from title_root_observation import (DC_TITLE, IDENTITY, MAX_EVIDENCE, MAX_EVENTS, MAX_MEMBER, N,
                                    XML_SPACE, Rejected, _profile, identity_alias, inert_property_role_shape,
                                    need, qname, wire)
from uslm_stream_xml import CHUNK, feed_xml

SCHEMA = "usct.private-title-metadata-structure/v2"
KNOWN = {N + "docNumber": "docNumberMatches", N + "docPublicationName": "publicationMatches"}
MAX_DIRECT = 128
MAX_SAMPLES = 128
DC = "http://purl.org/dc/elements/1.1/"
DCTERMS = "http://purl.org/dc/terms/"
XML = "http://www.w3.org/XML/1998/namespace"
XSI = "http://www.w3.org/2001/XMLSchema-instance"
NS = N[1:-1]
KNOWN_NAMESPACES = frozenset(("", NS, DC, DCTERMS, XML, XSI))
# Signed observer identity grammar and official USLM guide (metadata, properties,
# ID/reference, style/value). Unknown names remain useful as opaque shape IDs.
ELEMENTS = {
    NS: frozenset(("meta", "main", "title", "num", "property", "set", "docNumber",
                   "docPublicationName", "docReleasePoint", "docTitle")),
    DC: frozenset(("title", "creator", "subject", "description", "publisher", "contributor",
                   "date", "type", "format", "identifier", "source", "language", "relation",
                   "coverage", "rights")),
    DCTERMS: frozenset(("created", "modified", "issued", "title", "publisher", "identifier",
                        "language", "type", "subject", "description", "creator")),
}
ATTRIBUTES = {
    "": IDENTITY | frozenset(("value", "class", "style", "idref", "src", "name", "type",
                             "startValue", "endValue", "date", "startDate", "endDate")),
    XML: frozenset(("base", "id", "lang", "space")),
    XSI: frozenset(("schemaLocation", "noNamespaceSchemaLocation", "type", "nil")),
}


def opaque(value, domain):
    raw = value.encode("utf-8")
    return {"sha256": sha256(b"usct:metadata-structure:v2\0" + domain + b"\0" + raw).hexdigest(),
            "utf8Bytes": len(raw)}


def safe_name(tag, *, attribute=False):
    ns, local = qname(tag)
    known = ATTRIBUTES if attribute else ELEMENTS
    lane = b"attribute" if attribute else b"element"
    return [ns if ns in KNOWN_NAMESPACES else opaque(ns, lane + b":namespace"),
            local if local in known.get(ns, ()) else opaque(local, lane + b":local")]


def names(attrs):
    return sorted((safe_name(key, attribute=True) for key in attrs), key=wire)


@dataclass
class Frame:
    lane: str
    tag: str
    entry: dict | None = None
    literal: str | None = None


class MetadataStructure:
    def __init__(self, profile):
        self.number, self.publication, self.identifier, self.title_id = profile
        self.events = 0
        self.stack = []
        self.started = self.stylesheet = False
        self.doc_children = []
        self.meta_attributes = self.main_attributes = None
        self.title_count = 0
        self.rows = []
        self.row_tags = []
        self.role_candidates = set()
        self.counts = Counter()
        self.literals = {}
        self.nested = []
        self.flags = Counter()

    def start(self, tag, attrs):
        self.events += 1
        need(self.events <= MAX_EVENTS and len(self.stack) < 64 and
             len(attrs) <= 24 and sum(len(k) + len(v) for k, v in attrs.items()) <= 4096,
             "source-resource")
        previous = self.stack[-1] if self.stack else None
        if previous is None:
            need(not self.started and tag == N + "uscDoc" and not identity_alias(attrs)
                 and attrs.get("identifier") == self.identifier, "source-envelope")
            self.started = True
            frame = Frame("root", tag)
        elif previous.lane == "root":
            need(tag in (N + "meta", N + "main"), "source-envelope")
            ordinal = len(self.doc_children)
            need(ordinal < 2 and tag == (N + "meta", N + "main")[ordinal], "source-envelope")
            self.doc_children.append(tag)
            if tag == N + "meta":
                self.meta_attributes = names(attrs)
                frame = Frame("meta", tag)
            else:
                self.main_attributes = names(attrs)
                frame = Frame("main", tag)
            if attrs:
                self.flags["attributed-document-wrapper"] += 1
        elif previous.lane == "main":
            need(self.title_count == 0 and tag == N + "title" and not identity_alias(attrs)
                 and attrs.get("identifier") == self.identifier and attrs.get("id") == self.title_id,
                 "source-title-identity")
            self.title_count += 1
            frame = Frame("body-excluded", tag)
        elif previous.lane == "meta":
            frame = self.direct(tag, attrs)
        elif previous.lane == "metadata-descendant":
            frame = self.descendant(previous.entry, tag, attrs)
        else:
            frame = Frame("body-excluded", tag)
        self.stack.append(frame)

    def classify(self, tag, attrs, *, direct, under_plain_leaf=False):
        flags = []
        if direct and tag in (*KNOWN, DC_TITLE):
            if attrs:
                flags.append("attributed-known-direct-leaf")
        elif any(qname(key)[1] in IDENTITY for key in attrs):
            flags.append("identity-attribute-in-metadata")
        if tag in (N + "title", N + "main"):
            flags.append("native-document-envelope-in-metadata")
        if tag == DC_TITLE and not direct:
            flags.append("nested-dc-title")
        if tag in KNOWN and not direct:
            flags.append("nested-native-metadata-name")
        if under_plain_leaf:
            flags.append("descendant-in-known-leaf")
        return flags

    def direct(self, tag, attrs):
        need(len(self.rows) < MAX_DIRECT and len(tag) <= 256, "source-resource")
        self.counts[tag] += 1
        if inert_property_role_shape(tag, attrs):
            self.role_candidates.add(len(self.rows))
            flags = []
        else:
            flags = self.classify(tag, attrs, direct=True)
        if self.counts[tag] > 1 and tag in (*KNOWN, DC_TITLE):
            flags.append("duplicate-known-direct-leaf")
        self.flags.update(flags)
        entry = {"slot": len(self.rows), "name": safe_name(tag), "attributeNames": names(attrs),
                 "directChildren": 0, "descendants": 0, "classes": flags}
        self.rows.append(entry)
        self.row_tags.append(tag)
        literal = "" if tag in KNOWN and not attrs else None
        return Frame("metadata-descendant", tag, entry, literal)

    def descendant(self, entry, tag, attrs):
        depth = len(self.stack) - 2  # root/meta/direct, then depth 1
        count = entry["descendants"] + 1
        entry["descendants"] = count
        if depth == 1:
            entry["directChildren"] += 1
        top = self.row_tags[entry["slot"]]
        flags = self.classify(tag, attrs, direct=False, under_plain_leaf=(
            top in (*KNOWN, DC_TITLE) or entry["slot"] in self.role_candidates))
        self.flags.update(flags)
        for flag in flags:
            if flag not in entry["classes"]:
                entry["classes"].append(flag)
        if flags:
            need(len(self.nested) < MAX_SAMPLES and len(tag) <= 256, "source-resource")
            self.nested.append({"directSlot": entry["slot"], "depth": depth, "name": safe_name(tag),
                                "attributeNames": names(attrs), "classes": flags})
        return Frame("metadata-descendant", tag, entry)

    def data(self, text):
        if self.stack and self.stack[-1].literal is not None:
            frame = self.stack[-1]
            # Keep a small comparison candidate only; never return literal data.
            if len(frame.literal) + len(text) > 256:
                self.flags["oversized-known-literal"] += 1
                frame.literal = None
            else:
                frame.literal += text

    def end(self, tag):
        frame = self.stack.pop()
        if frame.literal is not None and frame.entry["directChildren"] == 0:
            self.literals[frame.tag] = frame.literal.strip(XML_SPACE)

    def pi(self, target, data):
        need(not self.started and not self.stylesheet and target == "xml-stylesheet"
             and data == 'type="text/css" href="usctitle.css"', "source-envelope")
        self.stylesheet = True

    def doctype(self, *_):
        raise Rejected("source-envelope")

    def close(self):
        need(self.doc_children == [N + "meta", N + "main"] and self.title_count == 1, "source-envelope")
        expected = {N + "docNumber": self.number, N + "docPublicationName": self.publication}
        comparisons = {result: self.literals[tag] == expected[tag] for tag, result in KNOWN.items()
                       if self.counts[tag] == 1 and tag in self.literals}
        for row, tag in zip(self.rows, self.row_tags, strict=True):
            row["occurrences"] = self.counts[tag]
            if row["slot"] in self.role_candidates:
                label = ("identity-attribute-in-metadata" if row["descendants"] else
                         "inert-native-property-role-leaf")
                row["classes"].append(label)
                self.flags[label] += 1
        result = {"schema": SCHEMA, "metadataWrapperAttributeNames": self.meta_attributes,
                  "mainWrapperAttributeNames": self.main_attributes, "direct": self.rows,
                  "nestedRelevant": self.nested, "classes": dict(self.flags), "knownLiterals": comparisons}
        need(len(wire(result)) <= MAX_EVIDENCE, "source-resource")
        return result


def _observe_structure(read, profile):
    try:
        return {"phase": "metadata-structure-observed", "privateDiagnostic": feed_xml(read, MetadataStructure(profile), MAX_MEMBER)}
    except Rejected as exc:
        phase = str(exc)
    except ValueError:
        phase = "member-or-xml-rejected"
    # A malformed input is not an authenticated diagnostic if full EOF custody fails.
    while read(CHUNK):
        pass
    return {"phase": phase, "privateDiagnostic": None}


def diagnose_retained_title_metadata(source_path, *, member, member_bytes, member_sha256, member_crc32,
                                     edition_key, publication_literal, title_number, title_id, title_identifier):
    """Read one held member with independently authenticated pins; return no prose or grant."""
    try:
        profile = _profile(member, member_bytes, member_sha256, member_crc32, edition_key,
                           publication_literal, title_number, title_id, title_identifier)
    except Rejected:
        return {"phase": "scope-rejected", "privateDiagnostic": None}
    try:
        return read_retained_member(source_path, member_bytes, member_sha256, member_crc32,
                                    _observer=lambda read: _observe_structure(read, profile))
    except (TypeError, ValueError, OSError, LookupError, RuntimeError):
        return {"phase": "retained-member-rejected", "privateDiagnostic": None}
