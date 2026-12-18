"""Private candidate-only paired in-memory comparator; see exact hook handoff."""
import json
from hashlib import sha256
from xml.parsers import expat
from zlib import crc32

from appendix_owner_inventory import _read_title18a_edition_pair_member

PINS = (
    ("119-154", 2034700, 0xaf5540f7, "fcc5809f248e3b1cea51546bf65c2d961b2c5bf4ca567a76012f64aa38e6eda1"),
    ("119-162not155", 2034712, 0xc0819bf3, "06bbd4cf1ce9b567d85a5a34a723fd00d2f94c2b8830750b9ab1af7b52bde388"),
)
NS = "{http://xml.house.gov/schemas/uslm/1.0}"
# Exact decoded pre-root token witness for the two fixed member SHAs above.
_STYLESHEET_TOKEN_SHA = "cbafde91eed6a9f745cd9740f0597f9ac6fe5f836c49563fb677cb1edad8639e"


class Hold(ValueError):
    pass


def seal(value):
    return sha256(json.dumps(value, ensure_ascii=False, separators=(",", ":"),
                             sort_keys=True, allow_nan=False).encode("utf-8")).hexdigest()


def check_xml(raw, size, crc, wanted):
    if (type(raw) is not bytes or len(raw) != size or crc32(raw) != crc or
            sha256(raw).hexdigest() != wanted):
        raise Hold("member-pin")
    p = expat.ParserCreate(encoding="UTF-8", namespace_separator=" ")
    level = nodes = 0
    root_start = None
    allowed = any(wanted == pin[3] for pin in PINS)
    seen = False

    def start(_name, attrs):
        nonlocal level, nodes, root_start
        if level == 0:
            root_start = p.CurrentByteIndex
        level += 1
        nodes += 1
        if level > 96 or nodes > 100000 or len(attrs) > 64:
            raise Hold("xml-limits")

    def end(_name):
        nonlocal level
        level -= 1

    def refuse(*_):
        # The maintained ElementTree walk discards comments/PIs. HOLD rather
        # than silently treating this reduced decoded representation as whole.
        raise Hold("unsupported-xml-token")

    def processing_instruction(target, value):
        nonlocal seen
        if not allowed or seen or root_start is not None or target != "xml-stylesheet":
            refuse()
        payload = seal([target, value])
        line = json.dumps(["before-root/PI", True, payload], separators=(",", ":")) + "\n"
        if sha256(line.encode("utf-8")).hexdigest() != _STYLESHEET_TOKEN_SHA:
            refuse()
        seen = True

    p.StartElementHandler = start
    p.EndElementHandler = end
    p.CommentHandler = refuse
    p.ProcessingInstructionHandler = processing_instruction
    p.StartDoctypeDeclHandler = refuse
    p.EntityDeclHandler = refuse
    p.ExternalEntityRefHandler = refuse
    try:
        p.Parse(raw, True)
    except expat.ExpatError:
        raise Hold("xml-parse") from None
    if root_start is None or allowed != seen:
        raise Hold("unsupported-xml-token")
    # Includes XML declaration, exact PI spelling, and all original framing.
    return sha256(raw[:root_start]).hexdigest()


def lattice(root, pairs):
    """pairs: maintained source rows and the exact Element objects they classified."""
    if root.tag != NS + "uscDoc" or [n.tag for n in root] != [NS+"meta", NS+"appendix"]:
        raise Hold("root-structure")
    meta = root[0]
    owners = {}
    by_element = {}
    for row, element in pairs:
        key = row["publisherId"]
        if (not key or key in owners or element in by_element or
                element.get("id") != key or element.tag != NS + row["role"]):
            raise Hold("owner-identity")
        owners[key] = row
        by_element[element] = key

    def tree(node):
        return [node.tag, sorted(node.attrib.items()), node.text,
                [[tree(c), c.tail] for c in node]]

    found = {}
    def outside(node, scope=(), path=()):
        if node is meta:
            return ["metadata-not-compared", node.tag, list(path)]
        here = [node.tag, sorted(node.attrib.items()), node.text]
        key = by_element.get(node)
        if key is not None:
            if key in found or any(not a[0].startswith(NS) for a in scope):
                raise Hold("owner-scope")
            role_seals = [[i, c.tag, seal([tree(c), c.tail])] for i,c in enumerate(node)]
            found[key] = [seal([list(path), list(scope), owners[key]]),
                          seal(tree(node)), seal(role_seals)]
            return ["owner", key, list(path)]
        return [*here, [[outside(c, (*scope, here), (*path, i)), c.tail]
                        for i,c in enumerate(node)]]

    residual = seal(outside(root))
    if list(found) != list(owners):
        raise Hold("classifier-roster-order")
    return found, residual


def compare(old, new):
    try:
        out, prologs = [], []
        for raw, (edition, size, crc, digest) in zip((old,new), PINS):
            prologs.append(check_xml(raw, size, crc, digest))
            root, pairs = _read_title18a_edition_pair_member(raw, edition=edition)
            out.append(lattice(root, pairs))
    except (Hold, ValueError) as exc:
        return {"status": "HOLD", "cause": str(exc) if type(exc) is Hold else "maintained-source-classifier",
                "releaseEligible": False}
    (a, sa), (b, sb) = out
    shared = set(a) & set(b)
    return {"status": "COMPARISON_ONLY",
            "counts": {"old": len(a), "new": len(b), "removed": len(set(a)-set(b)),
                       "added": len(set(b)-set(a)), "matched": len(shared),
                       "scopeChanged": sum(a[k][0]!=b[k][0] for k in shared),
                       "nativeChanged": sum(a[k][1]!=b[k][1] for k in shared),
                       "directRolesChanged": sum(a[k][2]!=b[k][2] for k in shared)},
            "orderedOwnersSame": list(a)==list(b),
            "orderedOwnerSeals": [seal(list(a.items())), seal(list(b.items()))],
            "residualSame": sa==sb, "residualSha256": [sa,sb],
            "rawPrologSha256": prologs, "rawPrologSame": prologs[0] == prologs[1],
            "metadataEquivalenceEstablished": False, "releaseEligible": False}
