"""Private XHTML table geometry extraction for an already bound ET element.
No I/O, CSS interpretation, source admission, or renderer. Existing HNR callers
are unchanged. Exact owner/namespace/role/edition custody is external.
"""
import re
import xml.etree.ElementTree as ET

from private_native_table_grid import native_table_grid, MAX_COLUMNS, MAX_ROWS, MAX_GROUPS

X = "{http://www.w3.org/1999/xhtml}"
XML_WS = " \t\r\n"
SPAN = re.compile(r"[1-9][0-9]?")
MAX_ELEMENTS = 4096
MAX_CONTENT_DEPTH = 16
# Bounded literal inline content, not a semantic projection. A separate
# independently matched cell-content model is required before rendering.
INLINE = {"p", "span", "b", "i", "em", "strong", "sub", "sup", "br"}


def need(ok):
    if not ok:
        raise ValueError("private-native-xhtml-grid-held")


def local(e):
    need(type(e.tag) is str and e.tag.startswith(X))
    return e.tag[len(X):]


def gap(v):
    need(v is None or all(c in XML_WS for c in v))


def span(e, name):
    v = e.get(name)
    if v is None:
        return 1
    need(type(v) is str and SPAN.fullmatch(v))
    n = int(v)
    need(1 <= n <= MAX_COLUMNS)
    return n


def structure(e, kind, allowed_attrs=()):
    need(local(e) == kind and set(e.attrib) <= set(allowed_attrs))
    gap(e.text)
    for child in e:
        gap(child.tail)


def extract_xhtml_grid(table):
    """Project exact expanded XHTML table geometry, ignoring no structural children.

    This is intentionally a conservative structural subset: one optional
    text/inline caption; ordered colgroups with a positive span or native cols;
    explicit ordered rowgroups; positive lexical cell spans. Styling and
    authored semantic attrs (including scope/headers) are held rather than
    interpreted or discarded. Native USLM same-local tags are not this profile.
    """
    need(isinstance(table, ET.Element))
    structure(table, "table")
    count = 0

    def count_node(e):
        nonlocal count
        count += 1
        need(count <= MAX_ELEMENTS)
        return local(e)

    def content(e, depth=0):
        # Content remains in original ET, never flattened into this geometry.
        # Refuse nested tables/foreign nodes, any attrs/unknown role shapes.
        need(depth <= MAX_CONTENT_DEPTH)
        for child in e:
            name = count_node(child)
            need(name in INLINE and not child.attrib)
            if name == "br":
                need(len(child) == 0 and child.text in (None, ""))
            content(child, depth + 1)

    count_node(table)
    caption_seen = False
    group_seen = False
    widths = []
    groups = []
    row_count = 0
    for child in table:
        k = count_node(child)
        if k == "caption":
            need(not caption_seen and not widths and not group_seen and not child.attrib)
            caption_seen = True
            content(child)
            continue
        if k == "colgroup":
            need(not group_seen)
            structure(child, "colgroup", ("span",))
            if len(child):
                need("span" not in child.attrib)
                width = 0
                for col in child:
                    need(count_node(col) == "col")
                    structure(col, "col", ("span",))
                    need(len(col) == 0)
                    width += span(col, "span")
                    need(width <= MAX_COLUMNS)
            else:
                width = span(child, "span")
            widths.append(width)
            need(sum(widths) <= MAX_COLUMNS)
            continue
        need(k in {"thead", "tbody", "tfoot"})
        group_seen = True
        need(len(groups) < MAX_GROUPS)
        structure(child, k)
        rows = []
        for row in child:
            need(count_node(row) == "tr")
            structure(row, "tr")
            row_count += 1
            need(row_count <= MAX_ROWS)
            cells = []
            for cell in row:
                cell_kind = count_node(cell)
                need(cell_kind in {"th", "td"}
                     and set(cell.attrib) <= {"rowspan", "colspan"})
                need(len(cells) < MAX_COLUMNS)
                rs, cs = span(cell, "rowspan"), span(cell, "colspan")
                content(cell)
                cells.append({"kind": cell_kind, "rowSpan": rs, "colSpan": cs})
            rows.append(cells)
        groups.append({"kind": k, "rows": rows})
    explicit_width = sum(widths) if widths else None
    grid = native_table_grid(groups, explicit_width=explicit_width)
    return {"schema": "usct.private-xhtml-table-geometry/v1",
            "captionPresent": caption_seen, "explicitColumnGroups": widths,
            "grid": grid, "geometryOnly": True, "candidateOnly": True,
            "acquisitionAuthority": False, "censusAuthority": False,
            "roleAuthority": False, "releaseAuthority": False}
