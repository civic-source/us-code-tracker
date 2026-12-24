"""Pure geometry-only private native-table checker; no XML, CSS, renderer, I/O or authority."""

MAX_GROUPS = 16
MAX_ROWS = 128
MAX_COLUMNS = 16
MAX_CELLS = 2048
MAX_SLOTS = 2048
MAX_SPAN = 16

_RANK = {"thead": 0, "tbody": 1, "tfoot": 2}


def _need(ok):
    if not ok:
        raise ValueError("private-native-table-grid-held")


def _integer(value, lower, upper):
    return type(value) is int and lower <= value <= upper


def native_table_grid(groups, *, explicit_width=None):
    """Validate an independently supplied, closed ordered geometry DTO.

    A caller, not this function, must prove native namespace, owner identity,
    source order, literal span normalization and optional colgroup width.
    No source or legal-role semantics are inferred from this geometry.
    """
    _need(type(groups) is list and 1 <= len(groups) <= MAX_GROUPS)
    _need(explicit_width is None or _integer(explicit_width, 1, MAX_COLUMNS))
    seen = set()
    last = -1
    total_rows = 0
    cell_count = 0
    placements = []
    grid = []
    for gi, group in enumerate(groups):
        _need(type(group) is dict and set(group) == {"kind", "rows"})
        kind = group["kind"]
        _need(type(kind) is str and kind in _RANK)
        rank = _RANK[kind]
        _need(rank >= last and (kind == "tbody" or kind not in seen))
        seen.add(kind)
        last = rank
        rows = group["rows"]
        _need(type(rows) is list and 1 <= len(rows) <= MAX_ROWS - total_rows)
        total_rows += len(rows)
        slots = [[None] * MAX_COLUMNS for _ in rows]
        for ri, row in enumerate(rows):
            _need(type(row) is list and 1 <= len(row) <= MAX_COLUMNS)
            cursor = 0
            for ci, cell in enumerate(row):
                _need(type(cell) is dict and set(cell) == {"kind", "rowSpan", "colSpan"})
                cell_kind = cell["kind"]
                _need(type(cell_kind) is str and cell_kind in ("th", "td"))
                rs, cs = cell["rowSpan"], cell["colSpan"]
                _need(_integer(rs, 1, MAX_SPAN) and _integer(cs, 1, MAX_SPAN))
                while cursor < MAX_COLUMNS and slots[ri][cursor] is not None:
                    cursor += 1
                _need(cursor + cs <= MAX_COLUMNS and ri + rs <= len(rows))
                _need(all(slots[y][x] is None
                          for y in range(ri, ri + rs)
                          for x in range(cursor, cursor + cs)))
                _need(cell_count < MAX_CELLS)
                for y in range(ri, ri + rs):
                    for x in range(cursor, cursor + cs):
                        slots[y][x] = cell_count
                placements.append({"ordinal": cell_count, "group": gi,
                                   "row": ri, "cell": ci, "kind": cell_kind,
                                   "column": cursor, "rowSpan": rs, "colSpan": cs})
                cell_count += 1
                cursor += cs
        grid.extend(slots)
    _need("tbody" in seen)
    widths = [max((i + 1 for i, value in enumerate(row)
                   if value is not None), default=0) for row in grid]
    width = widths[0]
    _need(1 <= width <= MAX_COLUMNS and all(w == width for w in widths))
    _need(width * total_rows <= MAX_SLOTS)
    _need(all(all(value is not None for value in row[:width]) for row in grid))
    _need(explicit_width is None or explicit_width == width)
    return {"schema": "usct.private-native-table-grid/v1",
            "width": width, "rows": total_rows, "placements": placements,
            "occupancy": [row[:width] for row in grid],
            "geometryOnly": True, "candidateOnly": True,
            "acquisitionAuthority": False, "censusAuthority": False,
            "roleAuthority": False, "releaseAuthority": False}
