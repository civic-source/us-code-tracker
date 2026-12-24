"""Invented-only exact XHTML table geometry extraction tests."""
import unittest
import xml.etree.ElementTree as ET

from private_native_xhtml_grid import extract_xhtml_grid

NS = "http://www.w3.org/1999/xhtml"
def table(body, attrs=""):
    return ET.fromstring(f'<table xmlns="{NS}" xmlns:f="urn:invented" {attrs}>{body}</table>')
def body(cells="<td>A</td><td>B</td>"):
    return f"<tbody><tr>{cells}</tr></tbody>"

class NativeXhtmlGridTest(unittest.TestCase):
    def test_exact_caption_colgroups_and_span(self):
        t = table("<caption>Invented <b>caption</b></caption>"
                  '<colgroup><col span="2"/><col/></colgroup>'
                  '<thead><tr><th rowspan="2">A</th><th colspan="2">B</th></tr>'
                  '<tr><th>C</th><th>D</th></tr></thead>'
                  '<tbody><tr><th> E </th><td><p>[literal]</p></td><td>F</td></tr></tbody>'
                  '<tfoot><tr><td colspan="3">End</td></tr></tfoot>')
        before = ET.tostring(t)
        got = extract_xhtml_grid(t)
        self.assertEqual(got["explicitColumnGroups"], [3])
        self.assertTrue(got["captionPresent"])
        self.assertEqual(got["grid"]["occupancy"], [[0,1,1],[0,2,3],[4,5,6],[7,7,7]])
        self.assertEqual(got["grid"]["placements"][4]["kind"], "th")
        self.assertEqual(ET.tostring(t), before)
        self.assertFalse(got["releaseAuthority"])

    def test_colgroup_span_and_absent_explicit_width(self):
        got = extract_xhtml_grid(table('<colgroup span="1"/><colgroup span="1"/>'+body()))
        self.assertEqual(got["explicitColumnGroups"], [1,1])
        self.assertEqual(got["grid"]["width"], 2)
        self.assertEqual(extract_xhtml_grid(table(body()))["explicitColumnGroups"], [])

    def test_namespace_and_closed_role(self):
        for t in (
            ET.fromstring("<table><tbody><tr><td>A</td></tr></tbody></table>"),
            ET.fromstring('<table xmlns="http://xml.house.gov/schemas/uslm/1.0"><tbody><tr><td>A</td></tr></tbody></table>'),
            table("<f:tbody><tr><td>A</td></tr></f:tbody>"),
            table(body("<f:td>A</f:td>")),
            table(body(), 'role="presentation"'),
            table(body(), 'style="-uslm-lc:c3"'),
            table(body('<td f:ROWSPAN="1">A</td><td>B</td>')),
            table(body('<th scope="col">A</th><td>B</td>')),
            table(body('<td><f:span>A</f:span></td><td>B</td>')),
            table(body('<td><table><tbody><tr><td>A</td></tr></tbody></table></td><td>B</td>')),
        ):
            with self.subTest(t=ET.tostring(t)), self.assertRaises(ValueError):
                extract_xhtml_grid(t)

    def test_span_lexical_and_geometry_hold(self):
        for val in ("0", "01", "1.0", "+1", " 1", "17", "100", ""):
            with self.subTest(val=val), self.assertRaises(ValueError):
                extract_xhtml_grid(table(body(f'<td colspan="{val}">A</td><td>B</td>')))
        for b in (
            '<colgroup span="3"/>'+body(),
            '<colgroup span="2"><col/></colgroup>'+body(),
            '<thead><tr><th rowspan="2">A</th></tr></thead>'+body("<td>B</td>"),
            '<tbody><tr><td>A</td><td rowspan="2">B</td></tr><tr><td colspan="2">C</td></tr></tbody>',
        ):
            with self.subTest(b=b), self.assertRaises(ValueError):
                extract_xhtml_grid(table(b))

    def test_direct_order_and_untyped_text_hold(self):
        for b in (
            "<tr><td>A</td></tr>", "raw"+body(), body()+"tail",
            body()+"<caption>Late</caption>", body()+"<colgroup/>",
            "<caption>A</caption><caption>B</caption>"+body(),
            "<tbody>raw<tr><td>A</td></tr></tbody>",
            "<tbody><tr>raw<td>A</td></tr></tbody>",
            "<tbody><tr><td>A</td>raw</tr></tbody>",
        ):
            with self.subTest(b=b), self.assertRaises(ValueError):
                extract_xhtml_grid(table(b))

if __name__ == "__main__":
    unittest.main()
