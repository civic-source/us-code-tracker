"""Private closed multiple adjacent footnote-pair shape, candidate diagnostic only.

Pure ET helper on independently bound owner/parent; no source I/O, no renderer,
no default caller, no witness issue retirement. Reuse signed single-pair guards.
"""
from uslm_fidelity_footnotes import (
    NS, ID, MARKER, STRUCTURAL, need, plain, xml_s, global_alias_count,
    identity_alias, native_plain_lineages, alias_value, slot_path,
)

MAX_PAIRS = 16
MAX_TEXT_BYTES = 32768
MAX_OWNER_NODES = 4096


def derive_multiple_adjacent_pairs(document, section, attachment, *, expected_scope):
    """Only exact same-parent ordered native ref/note pairs, 2..16.

    Preserve parent leading text, definition text and after-definition tail
    separately. Ref text is a native marker, not an inferred label. All other
    unknown forms hold; caller must independently bind owner, source and scope.
    """
    need(section.tag == NS+"section" and not identity_alias(section)
         and not alias_value(section, "status")
         and section in native_plain_lineages(document, {section}))
    owner_id = section.get("id", "")
    identifier = section.get("identifier", "")
    need(ID.fullmatch(owner_id) and global_alias_count(document, "id", owner_id) == 1
         and global_alias_count(document, "identifier", identifier) == 1)
    nodes = list(section.iter())
    need(len(nodes) <= MAX_OWNER_NODES and attachment in nodes)
    need(all(type(e.tag) is str and e.tag.startswith(NS)
             and e.tag.rsplit("}", 1)[-1] not in {"table","signature","item","subitem","subdivision"}
             and (e is section or e.tag != NS+"section") for e in nodes))
    parents = {child: parent for parent in nodes for child in parent}
    need(attachment in parents)
    if attachment.tag == NS+"p":
        need(attachment.attrib in ({}, {"class":"indent0","style":"-uslm-lc:I11"}))
        content = parents[attachment]
        need(content.tag == NS+"content" and not content.attrib
             and list(content) == [attachment] and xml_s(content.text)
             and xml_s(attachment.tail) and content in parents)
    else:
        need(attachment.tag == NS+"content" and not attachment.attrib)
        content = attachment
    owner = parents[content]
    need(owner is section or owner.tag in STRUCTURAL)
    need(sum(type(e.tag) is str and e.tag.rsplit('}', 1)[-1].casefold()
             in {'content', 'chapeau'} for e in owner) == 1)
    ancestor = owner
    while ancestor is not section:
        need(ancestor.tag in STRUCTURAL and ancestor in parents
             and not identity_alias(ancestor) and not alias_value(ancestor, "status"))
        ancestor = parents[ancestor]
    parent_id = owner.get("id", "")
    need(ID.fullmatch(parent_id) and global_alias_count(document, "id", parent_id) == 1
         and (parent_id == owner_id) == (owner is section))
    path = slot_path(section, attachment, parents)
    need(1 <= len(path) <= 8 and all(0 <= n <= 511 for n in path))
    expected = {"owner": identifier, "ownerId": owner_id, "parentId": parent_id,
                "attachmentPath": path, "attachmentKind": attachment.tag[len(NS):]}
    need(type(expected_scope) is dict and set(expected_scope) == set(expected)
         and type(expected_scope["attachmentPath"]) is list
         and all(type(x) is int for x in expected_scope["attachmentPath"])
         and expected_scope == expected)
    children = list(attachment)
    need(4 <= len(children) <= 2*MAX_PAIRS and len(children) % 2 == 0
         and type(attachment.text) is str and bool(attachment.text.strip()))
    # All selected owner footnote roles must be exactly these pairs. Do not
    # consume an unassociated note from another lane or silently omit a ref.
    def folded_role(e, field, role):
        return any(v.strip(" \t\r\n").casefold() == role
                   for v in alias_value(e, field))
    refs = [e for e in nodes if folded_role(e, "class", "footnoteref")]
    notes = [e for e in nodes if folded_role(e, "type", "footnote")]
    need(refs == children[::2] and notes == children[1::2])
    ids = {owner_id.casefold(), parent_id.casefold()}
    markers = set()
    pairs = []
    width = len(attachment.text.encode("utf-8"))
    for i in range(0, len(children), 2):
        ref, note = children[i:i+2]
        marker = plain(ref, "ref", {"class","idref"})
        need(MARKER.fullmatch(marker) and marker not in markers
             and ref.get("class") == "footnoteRef"
             and note.tag == NS+"note" and set(note.attrib) == {"id","type"}
             and note.get("type") == "footnote" and ref.tail in (None,"")
             and note.text in (None,"") and len(note) == 1
             and plain(note[0], "num", set()) == marker)
        note_id = note.get("id", "")
        need(ID.fullmatch(note_id) and note_id.casefold() not in ids
             and ref.get("idref") == note_id
             and global_alias_count(document,"id",note_id) == 1
             and global_alias_count(document,"idref",note_id) == 1)
        need(type(note[0].tail) is str and bool(note[0].tail.strip())
             and type(note.tail) is str and bool(note.tail.strip()))
        markers.add(marker)
        ids.add(note_id.casefold())
        width += sum(len(x.encode("utf-8")) for x in (marker, note[0].tail, note.tail))
        need(width <= MAX_TEXT_BYTES)
        pairs.append({"ordinal": i//2, "refSlot": i, "noteSlot": i+1, "id": note_id,
                      "marker": marker, "definitionText": note[0].tail,
                      "followingText": note.tail})
    return {"schema":"usct.private-multiple-adjacent-footnote-shape/v1",
            "owner":identifier, "ownerId":owner_id, "parentId":parent_id,
            "attachmentPath":path, "attachmentKind":attachment.tag[len(NS):],
            "leadingText":attachment.text, "pairs":pairs,
            "candidateOnly":True, "roleAuthority":False, "releaseAuthority":False}
