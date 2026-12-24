"""Invented-only finite native table geometry tests."""

import copy
import json
import unittest

from private_native_table_grid import native_table_grid


def c(kind="td", rs=1, cs=1):
    return {"kind": kind, "rowSpan": rs, "colSpan": cs}


def g(kind, *rows):
    return {"kind": kind, "rows": list(rows)}


class NativeTableGridTest(unittest.TestCase):
    def test_exact_single_header_and_body(self):
        groups = [g("thead", [c("th", cs=3)]),
                  g("tbody", [c("th"), c(), c()])]
        saved = copy.deepcopy(groups)
        got = native_table_grid(groups, explicit_width=3)
        self.assertEqual(got, {
            "schema": "usct.private-native-table-grid/v1", "width": 3, "rows": 2,
            "placements": [
                {"ordinal": 0, "group": 0, "row": 0, "cell": 0, "kind": "th",
                 "column": 0, "rowSpan": 1, "colSpan": 3},
                {"ordinal": 1, "group": 1, "row": 0, "cell": 0, "kind": "th",
                 "column": 0, "rowSpan": 1, "colSpan": 1},
                {"ordinal": 2, "group": 1, "row": 0, "cell": 1, "kind": "td",
                 "column": 1, "rowSpan": 1, "colSpan": 1},
                {"ordinal": 3, "group": 1, "row": 0, "cell": 2, "kind": "td",
                 "column": 2, "rowSpan": 1, "colSpan": 1},
            ], "occupancy": [[0, 0, 0], [1, 2, 3]], "geometryOnly": True,
            "candidateOnly": True, "acquisitionAuthority": False,
            "censusAuthority": False, "roleAuthority": False, "releaseAuthority": False})
        self.assertEqual(groups, saved)
        self.assertEqual(json.dumps(got, sort_keys=True, separators=(",", ":")),
                         json.dumps(native_table_grid(groups), sort_keys=True, separators=(",", ":")))

    def test_exact_two_header_rows_with_rowspan(self):
        got = native_table_grid([g("thead", [c("th", rs=2), c("th", cs=2)],
                                                   [c("th"), c("th")]),
                                 g("tbody", [c(), c(), c()])], explicit_width=3)
        self.assertEqual(got["occupancy"], [[0, 1, 1], [0, 2, 3], [4, 5, 6]])
        self.assertEqual([(p["group"], p["row"], p["cell"], p["column"])
                          for p in got["placements"]],
                         [(0, 0, 0, 0), (0, 0, 1, 1), (0, 1, 0, 1), (0, 1, 1, 2),
                          (1, 0, 0, 0), (1, 0, 1, 1), (1, 0, 2, 2)])

    def test_multiple_body_groups_and_footer(self):
        got = native_table_grid([g("tbody", [c(), c()]), g("tbody", [c(cs=2)]),
                                 g("tfoot", [c("th"), c()])])
        self.assertEqual(got["occupancy"], [[0, 1], [2, 2], [3, 4]])
        self.assertEqual([p["group"] for p in got["placements"]], [0, 0, 1, 2, 2])
        self.assertEqual(got["placements"][-2]["kind"], "th")

    def test_exact_maximum_rectangular_geometry(self):
        got = native_table_grid([g("tbody", *[[c() for _ in range(16)]
                                                for _ in range(128)])], explicit_width=16)
        self.assertEqual((got["width"], got["rows"], len(got["placements"])), (16, 128, 2048))
        self.assertEqual(got["occupancy"][-1], list(range(2032, 2048)))

    def test_closed_typing_and_span_bounds(self):
        for v in (0, -1, 17, True, 1.0, "1", None, [], {}):
            with self.subTest(value=v), self.assertRaisesRegex(ValueError, "private-native-table-grid-held"):
                native_table_grid([g("tbody", [c(rs=v)])])
            with self.subTest(value=v), self.assertRaises(ValueError):
                native_table_grid([g("tbody", [c(cs=v)])])
        for v in (0, -1, 17, True, 1.0, "1", []):
            with self.subTest(width=v), self.assertRaises(ValueError):
                native_table_grid([g("tbody", [c()])], explicit_width=v)
        for bad in ({"kind": "td", "rowSpan": 1, "colSpan": 1, "css": "invented"},
                    c("foreign:td"), c([]), None):
            with self.subTest(cell=bad), self.assertRaises(ValueError):
                native_table_grid([g("tbody", [bad])])

    def test_overlap_and_group_crossing_hold(self):
        for groups in (
            [g("thead", [c("th", rs=2)]), g("tbody", [c()])],
            [g("tbody", [c(), c(rs=2)], [c(cs=2)])],
            [g("tbody", [c(cs=16), c()])],
            [g("tbody", [c(rs=2)])],
            [g("tbody", [c(rs=2), c()], [])],
        ):
            with self.subTest(groups=groups), self.assertRaises(ValueError):
                native_table_grid(groups)

    def test_holes_mixed_width_and_group_order_hold(self):
        for groups in (
            [g("tbody", [c(), c()], [c()])],
            [g("tbody", [c()]), g("tbody", [c(), c()])],
            [g("thead", [c("th")])],
            [g("tbody", [c()]), g("thead", [c("th")])],
            [g("thead", [c("th")]), g("thead", [c("th")]), g("tbody", [c()])],
            [g("tbody", [c()]), g("tfoot", [c()]), g("tfoot", [c()])],
            [g("tbody", [c()]), g("tfoot", [c()]), g("tbody", [c()])],
            [g("direct", [c()])],
            [g([], [c()])],
            [{"kind": "tbody", "rows": [[c()]], "extra": 1}],
            [], [g("tbody")], [g("tbody", [])], [None],
        ):
            with self.subTest(groups=groups), self.assertRaises(ValueError):
                native_table_grid(groups)
        with self.assertRaises(ValueError):
            native_table_grid([g("tbody", [c(), c()])], explicit_width=3)

    def test_caps_hold(self):
        with self.assertRaises(ValueError):
            native_table_grid([g("tbody", [c()]) for _ in range(17)])
        with self.assertRaises(ValueError):
            native_table_grid([g("tbody", *[[c()] for _ in range(129)])])
        with self.assertRaises(ValueError):
            native_table_grid([g("tbody", [c() for _ in range(17)])])


if __name__ == "__main__":
    unittest.main()
